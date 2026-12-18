import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express, Request, Response, NextFunction } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { logActivity } from "./audit";
import {
  registerUserSchema,
  type User as SelectUser,
  type SafeUser,
} from "@shared/schema";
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

const MAX_FAILED_LOGIN_ATTEMPTS = 3;
const ACCOUNT_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_REQUESTS = 10;

const scryptAsync = promisify(scrypt);

export function sanitizeUser(user: SelectUser): SafeUser {
  const { password: _password, ...safeUser } = user;
  return safeUser;
}

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(supplied: string, stored: string) {
  const [hashed, salt] = stored.split(".");
  if (!hashed || !salt) return false;
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

// In-memory IP rate limiter for /api/login and /api/register (10 req/min/IP)
const authRateMap = new Map<string, { count: number; resetAt: number }>();

function authRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const entry = authRateMap.get(ip);

  if (!entry || now >= entry.resetAt) {
    authRateMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }

  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.resetAt - now) / 1000),
    );
    res.setHeader("Retry-After", String(retryAfterSeconds));
    return res.status(429).json({
      message: `Terlalu banyak percobaan. Silakan coba lagi dalam ${retryAfterSeconds} detik.`,
    });
  }

  entry.count += 1;
  return next();
}

export function setupAuth(app: Express) {
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret || sessionSecret.trim().length === 0) {
    throw new Error(
      "SESSION_SECRET environment variable must be set for secure session management.",
    );
  }

  const isProduction = process.env.NODE_ENV === "production";
  const secureCookie = isProduction && process.env.COOKIE_SECURE !== "false";

  const sessionSettings: session.SessionOptions = {
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: storage.sessionStore,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  };

  app.set("trust proxy", 1);
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  const terminateSessionForAutoLock = async (
    req: Request,
    res: Response,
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
      // Immediately terminate session if user account has been deactivated
      if (!req.user.isActive) {
        req.logout(() => {
          req.session.destroy(() => {
            res.clearCookie("connect.sid");
            res.status(401).json({
              code: "ACCOUNT_INACTIVE",
              message:
                "Akun Anda berstatus Nonaktif. Silakan hubungi Manager untuk mengaktifkan akun.",
            });
          });
        });
        return;
      }

      const now = Date.now();
      const lastActivity = req.session.lastActivity;

      if (
        typeof lastActivity === "number" &&
        now - lastActivity >= IDLE_TIMEOUT_MS
      ) {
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
      try {
        const user = await storage.getUserByUsername(username);
        if (!user) {
          return done(null, false, { message: "Username atau password salah" });
        }

        // Check temporary lockout
        if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
          return done(null, false, { message: "ACCOUNT_LOCKED" });
        }

        const isValid = await comparePasswords(password, user.password);
        if (!isValid) {
          return done(null, false, { message: "INVALID_PASSWORD" });
        }

        if (!user.isActive) {
          return done(null, false, { message: "ACCOUNT_INACTIVE" });
        }

        return done(null, user);
      } catch (err) {
        return done(err);
      }
    }),
  );

  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: number, done) => {
    try {
      const user = await storage.getUser(id);
      done(null, user);
    } catch (err) {
      done(err);
    }
  });

  // Public registration: always creates role "USER" (Karyawan), isAdmin: false
  app.post("/api/register", authRateLimiter, async (req, res, next) => {
    const parsed = registerUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.errors[0]?.message || "Data registrasi tidak valid",
      });
    }

    const { username, password } = parsed.data;
    const existingUser = await storage.getUserByUsername(username);
    if (existingUser) {
      await logActivity({
        userId: null,
        username,
        role: "USER",
        activity: "REGISTER",
        description: `Registrasi gagal: username "${username}" sudah digunakan`,
        status: "FAILED",
      });
      return res.status(400).json({ message: "Username already exists" });
    }

    const user = await storage.createUser({
      username,
      password: await hashPassword(password),
      role: "USER",
      isAdmin: false,
      isActive: false,
    });

    // Automatically create linked Employee record (Department: "-", Status: "inactive")
    const employee = await storage.createEmployeeForUser(user);

    await logActivity({
      userId: user.id,
      username: user.username,
      role: user.role,
      activity: "REGISTER",
      description: `Pengguna "${user.username}" berhasil registrasi (Kode Karyawan: ${employee.code}, Status: Nonaktif)`,
      status: "SUCCESS",
    });

    // New accounts start as Inactive and must be activated by Manager before logging in
    res.status(201).json({
      user: sanitizeUser(user),
      pendingActivation: true,
      message:
        "Registrasi berhasil! Akun Anda berstatus Nonaktif. Silakan tunggu Manager mengaktifkan akun Anda sebelum login.",
    });
  });

  // Login with brute-force lockout (3 failed attempts -> 15 min lock) & session regeneration
  app.post("/api/login", authRateLimiter, (req, res, next) => {
    passport.authenticate(
      "local",
      async (
        err: any,
        user: SelectUser | false,
        info?: { message?: string },
      ) => {
        if (err) return next(err);

        const attemptedUsername =
          typeof req.body?.username === "string" && req.body.username.trim()
            ? req.body.username.trim()
            : "unknown";

        if (!user) {
          const existing =
            attemptedUsername !== "unknown"
              ? await storage.getUserByUsername(attemptedUsername)
              : undefined;

          // Case 1: Account already locked
          if (
            info?.message === "ACCOUNT_LOCKED" &&
            existing?.lockedUntil &&
            new Date(existing.lockedUntil) > new Date()
          ) {
            const remainingMins = Math.max(
              1,
              Math.ceil(
                (new Date(existing.lockedUntil).getTime() - Date.now()) / 60000,
              ),
            );
            await logActivity({
              userId: existing.id,
              username: existing.username,
              role: existing.role,
              activity: "LOGIN_FAILED",
              description: `Percobaan login ditolak: akun "${existing.username}" sedang terkunci (${remainingMins} menit tersisa)`,
              status: "FAILED",
            });
            return res.status(423).json({
              message: `Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${remainingMins} menit.`,
            });
          }

          // Case 1b: Account is Inactive (Nonaktif)
          if (info?.message === "ACCOUNT_INACTIVE" && existing) {
            await logActivity({
              userId: existing.id,
              username: existing.username,
              role: existing.role,
              activity: "LOGIN_FAILED",
              description: `Percobaan login ditolak: akun "${existing.username}" berstatus Nonaktif`,
              status: "FAILED",
            });
            return res.status(403).json({
              message:
                "Akun Anda berstatus Nonaktif. Silakan hubungi Manager untuk mengaktifkan akun.",
            });
          }

          // Case 2: Wrong password for existing user -> increment counter & lock on 3rd failure
          if (existing && info?.message === "INVALID_PASSWORD") {
            // If previous lockout already expired, start fresh from 1
            const baseAttempts =
              existing.lockedUntil && new Date(existing.lockedUntil) <= new Date()
                ? 0
                : existing.failedLoginAttempts;
            const nextAttempts = baseAttempts + 1;

            if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
              const lockUntil = new Date(Date.now() + ACCOUNT_LOCK_DURATION_MS);
              await storage.updateUserLoginAttempts(
                existing.id,
                nextAttempts,
                lockUntil,
              );
              await logActivity({
                userId: existing.id,
                username: existing.username,
                role: existing.role,
                activity: "ACCOUNT_LOCKED",
                description: `Akun "${existing.username}" dikunci sementara selama 15 menit setelah ${MAX_FAILED_LOGIN_ATTEMPTS} kali percobaan password salah`,
                status: "FAILED",
              });
              return res.status(423).json({
                message:
                  "Akun dikunci sementara selama 15 menit karena 3 kali percobaan login gagal.",
              });
            }

            await storage.updateUserLoginAttempts(existing.id, nextAttempts, null);
          }

          await logActivity({
            userId: existing?.id ?? null,
            username: attemptedUsername,
            role: existing?.role ?? "UNKNOWN",
            activity: "LOGIN_FAILED",
            description: `Percobaan login gagal untuk username "${attemptedUsername}" (username atau password salah)`,
            status: "FAILED",
          });
          return res.status(401).json({
            message: "Username atau password salah",
          });
        }

        // Successful login: reset failed attempts & regenerate session ID to prevent Session Fixation
        if (user.failedLoginAttempts > 0 || user.lockedUntil) {
          await storage.updateUserLoginAttempts(user.id, 0, null);
        }

        req.session.regenerate((regenErr) => {
          if (regenErr) return next(regenErr);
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
            res.status(200).json(
              sanitizeUser({
                ...user,
                failedLoginAttempts: 0,
                lockedUntil: null,
              }),
            );
          });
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
    if (!req.isAuthenticated() || !req.user) return res.sendStatus(401);
    res.json(sanitizeUser(req.user));
  });
}
