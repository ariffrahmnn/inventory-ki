import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { setupAuth } from "./auth";
import { storage } from "./storage";
import { logActivity } from "./audit";
import {
  insertItemSchema,
  insertEmployeeSchema,
  updateEmployeeProfileSchema,
  insertAllocationSchema,
  insertMaintenanceSchema,
  insertItemRequestSchema,
  insertReportSchema,
  updatePermissionsSchema,
  togglePermissionSchema,
  updateUserRoleSchema,
  PERMISSION_CATEGORIES,
  MENU_DEFINITIONS,
  Permissions,
  type MenuName,
  type PermissionAction,
  type Role,
} from "@shared/schema";

function parseIdParam(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

function requirePermission(menuName: MenuName, action: PermissionAction) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const allowed = await storage.hasPermission(req.user.role, menuName, action);
    if (!allowed) {
      const shouldLog =
        menuName === "access_control" ||
        menuName === "activity_log" ||
        req.method !== "GET";

      if (shouldLog) {
        await logActivity({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          activity: "ACCESS_DENIED",
          description: `Akses ditolak pada menu "${menuName}" (aksi: ${action}, endpoint: ${req.method} ${req.path})`,
          status: "FAILED",
        });
      }

      return res.status(403).json({
        message: "Akses ditolak: Anda tidak memiliki izin untuk melakukan tindakan ini.",
      });
    }

    next();
  };
}

export async function registerRoutes(app: Express): Promise<Server> {
  setupAuth(app);

  // Seed default role permissions on startup
  try {
    await storage.seedDefaultPermissions();
  } catch (err) {
    console.error("[Permissions] Failed to seed default permissions:", err);
  }

  // ==================== ACCESS CONTROL ROUTES ====================

  // Get current logged-in user's permissions
  app.get("/api/permissions/me", requireAuth, async (req, res) => {
    const perms = await storage.getPermissionsByRole(req.user!.role);
    res.json(perms);
  });

  // Get all role permissions (Manager only)
  app.get(
    "/api/permissions",
    requirePermission("access_control", "view"),
    async (_req, res) => {
      const perms = await storage.getRolePermissions();
      res.json(perms);
    },
  );

  // Toggle a single permission for Admin or Karyawan (Manager only)
  app.patch(
    "/api/permissions/toggle",
    requirePermission("access_control", "edit"),
    async (req, res) => {
      if (req.body?.role === "MANAGER") {
        return res.status(403).json({
          message: "Permission Manager bersifat protected dan tidak dapat diubah.",
        });
      }

      const parsed = togglePermissionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Data perubahan permission tidak valid",
          errors: parsed.error.flatten(),
        });
      }

      const { role, menuName, action, enabled } = parsed.data;

      if (menuName === "access_control") {
        return res.status(403).json({
          message:
            "Permission Access Control bersifat khusus Manager dan tidak dapat diubah untuk role lain.",
        });
      }

      const updated = await storage.toggleRolePermission(
        role,
        menuName,
        action,
        enabled,
      );

      const permItem = PERMISSION_CATEGORIES.flatMap((c) => c.items).find(
        (i) => i.menuName === menuName && i.action === action,
      );
      const roleLabel = role === "USER" ? "Karyawan" : "Admin";
      const statusText = enabled ? "Mengaktifkan" : "Menonaktifkan";
      const permLabel = permItem
        ? `${permItem.label} (${permItem.code})`
        : `${menuName}.${action}`;

      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "UPDATE_PERMISSION",
        description: `${statusText} permission "${permLabel}" untuk role ${roleLabel}`,
        status: "SUCCESS",
      });

      res.json(updated);
    },
  );

  // Update role permissions in bulk (Manager only)
  app.put(
    "/api/permissions",
    requirePermission("access_control", "edit"),
    async (req, res) => {
      const parsed = updatePermissionsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Data pengaturan hak akses tidak valid",
          errors: parsed.error.flatten(),
        });
      }

      if (parsed.data.permissions.some((p) => p.role === "MANAGER")) {
        return res.status(403).json({
          message: "Permission Manager bersifat protected dan tidak dapat diubah.",
        });
      }

      const menuLabelMap = new Map(
        MENU_DEFINITIONS.map((m) => [m.key, m.label]),
      );

      const changedSummaries: string[] = [];
      const beforeList = await storage.getRolePermissions();
      const beforeMap = new Map(
        beforeList.map((p) => [`${p.role}:${p.menuName}`, p]),
      );

      for (const item of parsed.data.permissions) {
        if (item.menuName === "access_control") {
          continue;
        }
        const prev = beforeMap.get(`${item.role}:${item.menuName}`);
        const updated = await storage.upsertRolePermission(item);

        const changed =
          !prev ||
          prev.canView !== updated.canView ||
          prev.canCreate !== updated.canCreate ||
          prev.canEdit !== updated.canEdit ||
          prev.canDelete !== updated.canDelete;

        if (changed) {
          const activeActions = [
            updated.canView ? "View" : null,
            updated.canCreate ? "Create" : null,
            updated.canEdit ? "Edit" : null,
            updated.canDelete ? "Delete" : null,
          ]
            .filter(Boolean)
            .join(", ");
          const label = menuLabelMap.get(item.menuName) || item.menuName;
          const roleLabel = item.role === "USER" ? "Karyawan" : "Admin";
          changedSummaries.push(
            `${roleLabel} - ${label}: [${activeActions || "Tidak ada izin"}]`,
          );
        }
      }

      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "UPDATE_PERMISSION",
        description:
          changedSummaries.length > 0
            ? `Mengubah hak akses: ${changedSummaries.join("; ")}`
            : "Menyimpan pengaturan hak akses (tidak ada perubahan)",
        status: "SUCCESS",
      });

      const allPerms = await storage.getRolePermissions();
      res.json(allPerms);
    },
  );

  // ==================== ACTIVITY LOG ROUTES (READ-ONLY) ====================

  app.get(
    "/api/activity-logs",
    requirePermission("activity_log", "view"),
    async (req, res) => {
      const username =
        typeof req.query.username === "string" ? req.query.username : undefined;
      const activity =
        typeof req.query.activity === "string" ? req.query.activity : undefined;
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;

      const logs = await storage.getActivityLogs({ username, activity, date });
      res.json(logs);
    },
  );

  // Explicitly block any attempt to modify or delete activity logs
  app.all(["/api/activity-logs", "/api/activity-logs/*"], (_req, res) => {
    return res.status(403).json({
      message: "Catatan aktivitas bersifat permanen dan tidak dapat diubah atau dihapus.",
    });
  });

  // ==================== USER MANAGEMENT ROUTES ====================

  app.get("/api/users", requireAuth, async (req, res) => {
    if (req.user!.role !== "MANAGER" && req.user!.role !== "ADMIN") {
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "ACCESS_DENIED",
        description: `Akses ditolak pada daftar pengguna (endpoint: GET /api/users)`,
        status: "FAILED",
      });
      return res.status(403).json({
        message: "Akses ditolak: hanya Manager atau Admin yang dapat melihat daftar pengguna.",
      });
    }
    const allUsers = await storage.getUsers();
    res.json(allUsers);
  });

  app.patch("/api/users/:id/role", requireAuth, async (req, res) => {
    if (req.user!.role !== "MANAGER") {
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "ACCESS_DENIED",
        description: `Akses ditolak saat mencoba mengubah role pengguna (endpoint: PATCH /api/users/${req.params.id}/role)`,
        status: "FAILED",
      });
      return res.status(403).json({
        message: "Akses ditolak: hanya Manager yang dapat mengubah role pengguna.",
      });
    }

    const id = parseIdParam(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "ID pengguna tidak valid" });
    }

    if (id === req.user!.id) {
      return res.status(400).json({
        message: "Tidak dapat mengubah role akun diri sendiri.",
      });
    }

    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Role tidak valid. Pilih ADMIN, MANAGER, atau USER.",
      });
    }

    const targetUser = await storage.getUser(id);
    if (!targetUser) {
      return res.status(404).json({ message: "Pengguna tidak ditemukan" });
    }

    const updatedUser = await storage.updateUserRole(id, parsed.data.role);
    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      role: req.user!.role,
      activity: "UPDATE_USER_ROLE",
      description: `Mengubah role pengguna "${targetUser.username}" dari ${targetUser.role} menjadi ${parsed.data.role}`,
      status: "SUCCESS",
    });

    res.json(updatedUser);
  });

  // ==================== DASHBOARD SUMMARY ROUTE ====================

  app.get(
    "/api/dashboard/summary",
    requirePermission("dashboard", "view"),
    async (_req, res) => {
      const [items, employees, allocations] = await Promise.all([
        storage.getItems(),
        storage.getEmployees(),
        storage.getAllocations(),
      ]);
      res.json({ items, employees, allocations });
    },
  );

  // ==================== ITEMS ROUTES ====================

  app.get(
    "/api/items",
    requirePermission("items", "view"),
    async (_req, res) => {
      const items = await storage.getItems();
      res.json(items);
    },
  );

  app.post(
    "/api/items",
    requirePermission("items", "create"),
    async (req, res) => {
      const parsed = insertItemSchema.safeParse(req.body);
      if (!parsed.success) {
        await logActivity({
          userId: req.user!.id,
          username: req.user!.username,
          role: req.user!.role,
          activity: "CREATE_ITEM",
          description: `Gagal menambahkan barang: data tidak valid`,
          status: "FAILED",
        });
        return res.status(400).json(parsed.error);
      }

      const item = await storage.createItem(parsed.data);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "CREATE_ITEM",
        description: `Menambahkan barang ATK "${item.name}" (Kategori: ${item.category}, Jumlah: ${item.quantity})`,
        status: "SUCCESS",
      });
      res.status(201).json(item);
    },
  );

  app.patch(
    "/api/items/:id",
    requirePermission("items", "edit"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID barang tidak valid" });
      const existing = await storage.getItem(id);
      if (!existing) {
        return res.status(404).json({ message: "Barang tidak ditemukan" });
      }
      const item = await storage.updateItem(id, req.body);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "UPDATE_ITEM",
        description: `Mengubah data barang "${item.name}" (ID: ${item.id}, Jumlah: ${item.quantity})`,
        status: "SUCCESS",
      });
      res.json(item);
    },
  );

  app.delete(
    "/api/items/:id",
    requirePermission("items", "delete"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID barang tidak valid" });
      const existing = await storage.getItem(id);
      await storage.deleteItem(id);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "DELETE_ITEM",
        description: existing
          ? `Menghapus barang "${existing.name}" (ID: ${id})`
          : `Menghapus barang dengan ID: ${id}`,
        status: "SUCCESS",
      });
      res.sendStatus(204);
    },
  );

  // ==================== EMPLOYEES ROUTES ====================

  app.get(
    "/api/employees",
    requirePermission("employees", "view"),
    async (_req, res) => {
      const employees = await storage.getEmployees();
      res.json(employees);
    },
  );

  app.post(
    "/api/employees",
    requirePermission("employees", "create"),
    async (_req, res) => {
      return res.status(403).json({
        message:
          "Penambahan karyawan manual dinonaktifkan. Data karyawan dibuat otomatis saat pengguna melakukan registrasi.",
      });
    },
  );

  app.patch(
    "/api/employees/:id",
    requirePermission("employees", "edit"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID karyawan tidak valid" });

      const existing = await storage.getEmployee(id);
      if (!existing) {
        return res.status(404).json({ message: "Karyawan tidak ditemukan" });
      }

      const parsed = updateEmployeeProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: parsed.error.errors[0]?.message || "Data karyawan tidak valid",
        });
      }

      const { name, department, status } = parsed.data;

      if (existing.userId) {
        if (existing.userId === req.user!.id && status === "inactive") {
          return res.status(400).json({
            message: "Tidak dapat menonaktifkan akun diri sendiri.",
          });
        }

        // Check username uniqueness if name changed
        const linkedUser = await storage.getUser(existing.userId);
        if (linkedUser && linkedUser.username !== name) {
          const duplicate = await storage.getUserByUsername(name);
          if (duplicate && duplicate.id !== existing.userId) {
            return res.status(400).json({
              message: `Username "${name}" sudah digunakan oleh pengguna lain.`,
            });
          }
        }

        // Synchronize name and activation status with Users table
        if (linkedUser) {
          await storage.updateUserProfile(existing.userId, {
            username: name,
            isActive: status === "active",
          });
          if (status === "inactive") {
            await storage.invalidateUserSessions(existing.userId);
          }
        }
      }

      // Only update allowed fields: name, department, status (code & joinDate are immutable)
      const employee = await storage.updateEmployee(id, {
        name,
        department,
        status,
      });

      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "UPDATE_EMPLOYEE",
        description: `Memperbarui data karyawan "${employee.name}" (Kode: ${employee.code}, Dept: ${employee.department}, Status: ${employee.status === "active" ? "Active" : "Nonaktif"})`,
        status: "SUCCESS",
      });

      if (existing.status !== status) {
        if (status === "active") {
          await logActivity({
            userId: req.user!.id,
            username: req.user!.username,
            role: req.user!.role,
            activity: "EMPLOYEE_ACTIVATED",
            description: `Mengaktifkan akun karyawan "${employee.name}" (Kode: ${employee.code})`,
            status: "SUCCESS",
          });
        } else {
          await logActivity({
            userId: req.user!.id,
            username: req.user!.username,
            role: req.user!.role,
            activity: "EMPLOYEE_DEACTIVATED",
            description: `Menonaktifkan akun karyawan "${employee.name}" (Kode: ${employee.code})`,
            status: "SUCCESS",
          });
        }
      }

      res.json(employee);
    },
  );

  app.delete(
    "/api/employees/:id",
    requirePermission("employees", "delete"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID karyawan tidak valid" });

      const existing = await storage.getEmployee(id);
      if (!existing) {
        return res.status(404).json({ message: "Karyawan tidak ditemukan" });
      }

      if (existing.userId && existing.userId === req.user!.id) {
        return res.status(400).json({
          message: "Tidak dapat menghapus akun diri sendiri.",
        });
      }

      // Remove linked user account & active sessions safely without touching inventory/activity history
      if (existing.userId) {
        await storage.invalidateUserSessions(existing.userId);
        await storage.deleteUser(existing.userId);
      }

      await storage.deleteEmployee(id);

      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "DELETE_EMPLOYEE",
        description: `Menghapus data karyawan "${existing.name}" (Kode: ${existing.code}) beserta akses akunnya`,
        status: "SUCCESS",
      });
      res.sendStatus(204);
    },
  );

  // ==================== ALLOCATIONS & REQUESTS ROUTES ====================

  app.get(
    "/api/allocations",
    requirePermission("allocations", "view"),
    async (_req, res) => {
      const allocations = await storage.getAllocations();
      res.json(allocations);
    },
  );

  app.get(
    "/api/allocations/options",
    requirePermission("allocations", "view"),
    async (_req, res) => {
      const [items, employees] = await Promise.all([
        storage.getItems(),
        storage.getEmployees(),
      ]);
      res.json({ items, employees });
    },
  );

  app.post(
    "/api/allocations",
    requirePermission("allocations", "create"),
    async (req, res) => {
      const parsed = insertAllocationSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(parsed.error);

      const item = await storage.getItem(parsed.data.itemId);
      if (!item) return res.status(404).json({ error: "Item not found" });

      const employee = await storage.getEmployee(parsed.data.employeeId);

      if (item.quantity < parsed.data.quantity) {
        await logActivity({
          userId: req.user!.id,
          username: req.user!.username,
          role: req.user!.role,
          activity: "CREATE_ALLOCATION",
          description: `Gagal distribusi barang "${item.name}" ke "${employee?.name ?? `ID ${parsed.data.employeeId}`}" (diminta: ${parsed.data.quantity}, stok tersedia: ${item.quantity})`,
          status: "FAILED",
        });
        return res.status(400).json({ error: "Insufficient stock" });
      }

      // Update item quantity
      await storage.updateItem(item.id, {
        quantity: item.quantity - parsed.data.quantity,
      });

      const allocation = await storage.createAllocation(parsed.data);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "CREATE_ALLOCATION",
        description: `Mencatat distribusi barang "${item.name}" sebanyak ${parsed.data.quantity} unit ke karyawan "${employee?.name ?? `ID ${parsed.data.employeeId}`}"`,
        status: "SUCCESS",
      });
      res.status(201).json(allocation);
    },
  );

  app.patch(
    "/api/allocations/:id",
    requirePermission("allocations", "edit"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID alokasi tidak valid" });
      const allocation = await storage.updateAllocation(id, req.body);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "UPDATE_ALLOCATION",
        description: `Mengubah status distribusi ID #${id} menjadi "${allocation.status}"`,
        status: "SUCCESS",
      });
      res.json(allocation);
    },
  );

  // Item Request routes
  app.get(
    "/api/requests",
    requirePermission("allocations", "view"),
    async (_req, res) => {
      const requests = await storage.getItemRequests();
      res.json(requests);
    },
  );

  app.get(
    "/api/requests/:id",
    requirePermission("allocations", "view"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID permintaan tidak valid" });
      const request = await storage.getItemRequest(id);
      if (!request) return res.sendStatus(404);
      res.json(request);
    },
  );

  app.post(
    "/api/requests",
    requirePermission("allocations", "create"),
    async (req, res) => {
      const parsed = insertItemRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(parsed.error);
      const request = await storage.createItemRequest(parsed.data);
      const item = await storage.getItem(request.itemId);
      const employee = await storage.getEmployee(request.employeeId);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: "CREATE_REQUEST",
        description: `Mengajukan permintaan ATK "${item?.name ?? `ID ${request.itemId}`}" (${request.quantity} unit) untuk "${employee?.name ?? `ID ${request.employeeId}`}"`,
        status: "SUCCESS",
      });
      res.status(201).json(request);
    },
  );

  app.patch(
    "/api/requests/:id",
    requirePermission("allocations", "edit"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID permintaan tidak valid" });
      const request = await storage.updateItemRequest(id, {
        ...req.body,
        approvedBy: req.body.status === "APPROVED" ? req.user!.id : undefined,
        approvalDate:
          req.body.status === "APPROVED" ? new Date().toISOString() : undefined,
      });

      const activityType =
        req.body.status === "APPROVED"
          ? "APPROVE_REQUEST"
          : req.body.status === "REJECTED"
            ? "REJECT_REQUEST"
            : "UPDATE_ALLOCATION";
      const actionLabel =
        req.body.status === "APPROVED"
          ? "Menyetujui"
          : req.body.status === "REJECTED"
            ? "Menolak"
            : "Mengubah";

      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        role: req.user!.role,
        activity: activityType,
        description: `${actionLabel} permintaan ATK #${id} (Status: ${request.status})`,
        status: "SUCCESS",
      });

      res.json(request);
    },
  );

  // ==================== MAINTENANCE ROUTES ====================

  app.get("/api/maintenance", async (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    const userRole = req.user.role as Role;
    if (!Permissions.canApproveMaintenance(userRole)) return res.sendStatus(403);
    const records = await storage.getMaintenanceRecords();
    res.json(records);
  });

  app.get("/api/maintenance/:id", async (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    const userRole = req.user.role as Role;
    if (!Permissions.canApproveMaintenance(userRole)) return res.sendStatus(403);
    const id = parseIdParam(req.params.id);
    if (!id) return res.status(400).json({ message: "ID maintenance tidak valid" });
    const record = await storage.getMaintenanceRecord(id);
    if (!record) return res.sendStatus(404);
    res.json(record);
  });

  app.post("/api/maintenance", async (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    const userRole = req.user.role as Role;
    if (!Permissions.canApproveMaintenance(userRole)) return res.sendStatus(403);
    const parsed = insertMaintenanceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(parsed.error);
    const record = await storage.createMaintenanceRecord(parsed.data);
    res.status(201).json(record);
  });

  app.patch("/api/maintenance/:id", async (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    const userRole = req.user.role as Role;
    if (!Permissions.canApproveMaintenance(userRole)) return res.sendStatus(403);
    const id = parseIdParam(req.params.id);
    if (!id) return res.status(400).json({ message: "ID maintenance tidak valid" });
    const record = await storage.updateMaintenanceRecord(id, req.body);
    res.json(record);
  });

  // ==================== REPORT ROUTES ====================

  app.get(
    "/api/reports/summary",
    requirePermission("reports", "view"),
    async (_req, res) => {
      const [items, employees, allocations] = await Promise.all([
        storage.getItems(),
        storage.getEmployees(),
        storage.getAllocations(),
      ]);
      res.json({ items, employees, allocations });
    },
  );

  app.get(
    "/api/reports",
    requirePermission("reports", "view"),
    async (_req, res) => {
      const reports = await storage.getReports();
      res.json(reports);
    },
  );

  app.get(
    "/api/reports/:id",
    requirePermission("reports", "view"),
    async (req, res) => {
      const id = parseIdParam(req.params.id);
      if (!id) return res.status(400).json({ message: "ID laporan tidak valid" });
      const report = await storage.getReport(id);
      if (!report) return res.sendStatus(404);
      res.json(report);
    },
  );

  app.post(
    "/api/reports",
    requirePermission("reports", "view"),
    async (req, res) => {
      const parsed = insertReportSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(parsed.error);
      const report = await storage.createReport({
        ...parsed.data,
        generatedBy: req.user!.id,
      });
      res.status(201).json(report);
    },
  );

  const httpServer = createServer(app);
  return httpServer;
}
