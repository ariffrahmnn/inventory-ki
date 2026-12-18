import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { logActivity } from "./audit";
import { User as SelectUser } from "@shared/schema";
import dotenv from "dotenv";

dotenv.config();

declare global {
  namespace Express {
    interface User extends SelectUser {}
  }
}

declare module "express-session" {
  interface SessionData {
    lastActivity?: number;
  }
}

const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes (300 seconds)
const IDLE_TIMEOUT_MS =
  Number(process.env.IDLE_TIMEOUT_MS) > 0
    ? Number(process.env.IDLE_TIMEOUT_MS)
    : DEFAULT_IDLE_TIMEOUT_MS;

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(supplied: string, stored: string) {
  const [hashed, salt] = stored.split(".");
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

export function setupAuth(app: Express) {
  const sessionSettings: session.SessionOptions = {

    secret: process.env.SESSION_SECRET!,
    resave: false,
    saveUninitialized: false,
    store: storage.sessionStore,
  };

  app.set("trust proxy", 1);
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  const terminateSessionForAutoLock = async (
    req: Parameters<Express["use"]>[0] extends (req: infer R, ...args: any[]) => any ? R : any,
    res: any,
    statusCode: number,
    body: Record<string, any>,
  ) => {
    const currentUser = req.user as SelectUser | undefined;
    if (currentUser) {
      await logActivity({
        userId: currentUser.id,
        username: currentUser.username,
        role: currentUser.role,
        activity: "SESSION_AUTO_LOCK",
        description: "Sesi dikunci karena tidak aktif selama 5 menit",
        status: "SUCCESS",
      });
    }

    req.logout(() => {
      req.session.destroy(() => {
        res.clearCookie("connect.sid");
        res.status(statusCode).json(body);
      });
    });
  };

  // Backend idle session timeout enforcement for all authenticated API requests
  app.use(async (req, res, next) => {
    if (!req.path.startsWith("/api")) return next();
    if (
      req.path === "/api/login" ||
      req.path === "/api/register" ||
      req.path === "/api/logout" ||
      req.path === "/api/session/auto-lock"
    ) {
      return next();
    }

    if (req.isAuthenticated() && req.user) {
      const now = Date.now();
      const lastActivity = req.session.lastActivity;

      if (typeof lastActivity === "number" && now - lastActivity >= IDLE_TIMEOUT_MS) {
        await terminateSessionForAutoLock(req, res, 401, {
          code: "SESSION_TIMEOUT",
          message:
            "Your session has expired due to inactivity. Please log in again to continue.",
        });
        return;
      }

      // Passive background checks do not reset the idle timer
      const isPassiveBackgroundCheck =
        req.method === "GET" &&
        (req.path === "/api/user" || req.path === "/api/permissions/me");

      if (!isPassiveBackgroundCheck) {
        req.session.lastActivity = now;
      }
    }

    next();
  });

  passport.use(
    new LocalStrategy(async (username, password, done) => {
      const user = await storage.getUserByUsername(username);
      if (!user || !(await comparePasswords(password, user.password))) {
        return done(null, false);
      } else {
        return done(null, user);
      }
    }),
  );

  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: number, done) => {
    const user = await storage.getUser(id);
    done(null, user);
  });

  app.post("/api/register", async (req, res, next) => {
    const existingUser = await storage.getUserByUsername(req.body.username);
    if (existingUser) {
      await logActivity({
        userId: null,
        username: req.body.username || "unknown",
        role: req.body.role || "USER",
        activity: "REGISTER",
        description: `Registrasi gagal: username "${req.body.username}" sudah digunakan`,
        status: "FAILED",
      });
      return res.status(400).send("Username already exists");
    }

    const role = req.body.role || "USER";
    const user = await storage.createUser({
      ...req.body,
      role,
      isAdmin: role === "ADMIN",
      password: await hashPassword(req.body.password),
    });

    await logActivity({
      userId: user.id,
      username: user.username,
      role: user.role,
      activity: "REGISTER",
      description: `Registrasi akun baru "${user.username}" dengan role ${user.role}`,
      status: "SUCCESS",
    });

    req.login(user, (err) => {
      if (err) return next(err);
      req.session.lastActivity = Date.now();
      res.status(201).json(user);
    });
  });

  app.post("/api/login", (req, res, next) => {
    passport.authenticate(
      "local",
      async (err: any, user: SelectUser | false) => {
        if (err) return next(err);
        if (!user) {
          const attemptedUsername =
            typeof req.body?.username === "string" && req.body.username.trim()
              ? req.body.username.trim()
              : "unknown";
          const existing =
            attemptedUsername !== "unknown"
              ? await storage.getUserByUsername(attemptedUsername)
              : undefined;
          await logActivity({
            userId: existing?.id ?? null,
            username: attemptedUsername,
            role: existing?.role ?? "UNKNOWN",
            activity: "LOGIN_FAILED",
            description: `Percobaan login gagal untuk username "${attemptedUsername}" (username atau password salah)`,
            status: "FAILED",
          });
          return res.status(401).send("Username atau password salah");
        }

        req.login(user, async (loginErr) => {
          if (loginErr) return next(loginErr);
          req.session.lastActivity = Date.now();
          await logActivity({
            userId: user.id,
            username: user.username,
            role: user.role,
            activity: "LOGIN",
            description: `Pengguna "${user.username}" berhasil login ke sistem`,
            status: "SUCCESS",
          });
          res.status(200).json(user);
        });
      },
    )(req, res, next);
  });

  app.post("/api/logout", (req, res, next) => {
    const currentUser = req.user;
    req.logout(async (err) => {
      if (err) return next(err);
      if (currentUser) {
        await logActivity({
          userId: currentUser.id,
          username: currentUser.username,
          role: currentUser.role,
          activity: "LOGOUT",
          description: `Pengguna "${currentUser.username}" logout dari sistem`,
          status: "SUCCESS",
        });
      }
      req.session.destroy(() => {
        res.clearCookie("connect.sid");
        res.sendStatus(200);
      });
    });
  });

  // User activity heartbeat (called by frontend on real user interaction)
  app.post("/api/session/heartbeat", (req, res) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.sendStatus(401);
    }
    req.session.lastActivity = Date.now();
    res.status(200).json({ ok: true });
  });

  // Explicit auto-lock endpoint triggered when client idle timer reaches 5 minutes
  app.post("/api/session/auto-lock", async (req, res) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.status(200).json({ locked: true });
    }
    await terminateSessionForAutoLock(req, res, 200, {
      locked: true,
      message:
        "Your session has expired due to inactivity. Please log in again to continue.",
    });
  });

  app.get("/api/user", (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    res.json(req.user);
  });
}
