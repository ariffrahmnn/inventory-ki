import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  timestamp,
  jsonb,
  date,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Users table with roles, activation status & brute-force tracking
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("USER"),
  isAdmin: boolean("is_admin").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  failedLoginAttempts: integer("failed_login_attempts").default(0).notNull(),
  lockedUntil: timestamp("locked_until"),
});

export const insertUserSchema = createInsertSchema(users).extend({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["ADMIN", "MANAGER", "USER"]).default("USER"),
});

export const registerUserSchema = z.object({
  username: z.string().trim().min(3, "Username minimal 3 karakter"),
  password: z.string().min(6, "Password minimal 6 karakter"),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(["ADMIN", "MANAGER", "USER"]),
});

// Items table with enhanced tracking
export const items = pgTable("items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  quantity: integer("quantity").notNull(),
  description: text("description"),
  warranty: text("warranty"),
  qrCode: text("qr_code").unique(),
  purchaseDate: date("purchase_date"),
  purchasePrice: integer("purchase_price"),
  expectedLifespan: integer("expected_lifespan"), // in months
  maintenanceInterval: integer("maintenance_interval"), // in days
  minimumStock: integer("minimum_stock"),
  status: text("status").default("ACTIVE"),
});

export const insertItemSchema = createInsertSchema(items).omit({
  id: true,
  qrCode: true,
});

// Employees table (integrated with Users)
export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").unique(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  department: text("department").notNull(),
  joinDate: timestamp("join_date").notNull(),
  status: text("status").notNull(),
});

export const insertEmployeeSchema = createInsertSchema(employees).extend({
  code: z.string().min(1, "Employee code is required"),
  name: z.string().min(1, "Name is required"),
  department: z.string().min(1, "Department is required"),
  status: z.string().min(1, "Status is required"),
  joinDate: z.string().refine((date) => !isNaN(Date.parse(date)), {
    message: "Invalid date format",
  }),
});

export const updateEmployeeProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  department: z.string().trim().min(1, "Department is required"),
  status: z.enum(["active", "inactive"]),
});

// Allocations table with enhanced tracking
export const allocations = pgTable("allocations", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id").notNull(),
  employeeId: integer("employee_id").notNull(),
  quantity: integer("quantity").notNull(),
  issueDate: timestamp("issue_date").notNull(),
  returnDate: timestamp("return_date"),
  status: text("status").notNull(),
  // qrScanData: jsonb("qr_scan_data"),
});

export const insertAllocationSchema = createInsertSchema(allocations)
  .extend({
    issueDate: z.string().transform(date => new Date(date)),
    returnDate: z.string().nullable().transform(date => date ? new Date(date) : null),
  })
  .omit({
    id: true,
  });

// New tables for additional features

// Maintenance Records
export const maintenanceRecords = pgTable("maintenance_records", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id").notNull(),
  maintenanceDate: timestamp("maintenance_date").notNull(),
  type: text("type").notNull(), // SCHEDULED, REPAIR, INSPECTION
  cost: integer("cost"),
  description: text("description"),
  performedBy: text("performed_by"),
  nextMaintenanceDate: timestamp("next_maintenance_date"),
  status: text("status").notNull(), // PENDING, IN_PROGRESS, COMPLETED
});

export const insertMaintenanceSchema = createInsertSchema(
  maintenanceRecords,
).omit({
  id: true,
});

// Item Requests
export const itemRequests = pgTable("item_requests", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull(),
  itemId: integer("item_id").notNull(),
  quantity: integer("quantity").notNull(),
  requestDate: timestamp("request_date").notNull(),
  status: text("status").notNull(), // PENDING, APPROVED, REJECTED
  approvedBy: integer("approved_by"),
  approvalDate: timestamp("approval_date"),
  notes: text("notes"),
});

export const insertItemRequestSchema = createInsertSchema(itemRequests).omit({
  id: true,
  approvalDate: true,
});

// Reports
export const reports = pgTable("reports", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(), // INVENTORY, MAINTENANCE, ALLOCATION, ANALYTICS
  generatedBy: integer("generated_by").notNull(),
  generatedAt: timestamp("generated_at").notNull(),
  parameters: jsonb("parameters"),
  data: jsonb("data").notNull(),
});

export const insertReportSchema = createInsertSchema(reports).omit({
  id: true,
  generatedAt: true,
});

// Role Permissions (Access Control)
export const rolePermissions = pgTable("role_permissions", {
  id: serial("id").primaryKey(),
  role: text("role").notNull(), // ADMIN, MANAGER, USER
  menuName: text("menu_name").notNull(),
  canView: boolean("can_view").default(false).notNull(),
  canCreate: boolean("can_create").default(false).notNull(),
  canEdit: boolean("can_edit").default(false).notNull(),
  canDelete: boolean("can_delete").default(false).notNull(),
});

export const insertRolePermissionSchema = createInsertSchema(rolePermissions).omit({
  id: true,
});

// Activity Logs (Accountability)
export const activityLogs = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  username: text("username").notNull(),
  role: text("role").notNull().default("UNKNOWN"),
  activity: text("activity").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("SUCCESS"), // SUCCESS, FAILED
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertActivityLogSchema = createInsertSchema(activityLogs).omit({
  id: true,
  createdAt: true,
});

// Types
export type User = typeof users.$inferSelect;
export type SafeUser = Omit<User, "password">;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type RegisterUser = z.infer<typeof registerUserSchema>;

export type Item = typeof items.$inferSelect;
export type InsertItem = z.infer<typeof insertItemSchema>;

export type Employee = typeof employees.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;

export type Allocation = typeof allocations.$inferSelect;
export type InsertAllocation = z.infer<typeof insertAllocationSchema>;

export type MaintenanceRecord = typeof maintenanceRecords.$inferSelect;
export type InsertMaintenanceRecord = z.infer<typeof insertMaintenanceSchema>;

export type ItemRequest = typeof itemRequests.$inferSelect;
export type InsertItemRequest = z.infer<typeof insertItemRequestSchema>;

export type Report = typeof reports.$inferSelect;
export type InsertReport = z.infer<typeof insertReportSchema>;

export type RolePermission = typeof rolePermissions.$inferSelect;
export type InsertRolePermission = z.infer<typeof insertRolePermissionSchema>;

export type ActivityLog = typeof activityLogs.$inferSelect;
export type InsertActivityLog = z.infer<typeof insertActivityLogSchema>;

export const ROLES = ["ADMIN", "MANAGER", "USER"] as const;
export type Role = (typeof ROLES)[number];

export const MENU_NAMES = [
  "dashboard",
  "items",
  "employees",
  "allocations",
  "reports",
  "activity_log",
  "access_control",
] as const;
export type MenuName = (typeof MENU_NAMES)[number];

export type PermissionAction = "view" | "create" | "edit" | "delete";

export interface MenuDefinition {
  key: MenuName;
  label: string;
  description: string;
  actions: PermissionAction[];
  adminOnly?: boolean;
}

export interface PermissionMatrixItem {
  code: string;
  label: string;
  menuName: MenuName;
  action: PermissionAction;
  managerOnly?: boolean;
}

export interface PermissionCategory {
  id: string;
  title: string;
  items: PermissionMatrixItem[];
}

export const PERMISSION_CATEGORIES: PermissionCategory[] = [
  {
    id: "dashboard",
    title: "Dashboard",
    items: [
      {
        code: "dashboard.view",
        label: "Melihat dashboard",
        menuName: "dashboard",
        action: "view",
      },
    ],
  },
  {
    id: "items",
    title: "Items / Data Barang",
    items: [
      {
        code: "item.view",
        label: "Melihat daftar barang",
        menuName: "items",
        action: "view",
      },
      {
        code: "item.create",
        label: "Menambahkan barang",
        menuName: "items",
        action: "create",
      },
      {
        code: "item.edit",
        label: "Mengubah data barang",
        menuName: "items",
        action: "edit",
      },
      {
        code: "item.delete",
        label: "Menghapus barang",
        menuName: "items",
        action: "delete",
      },
    ],
  },
  {
    id: "employees",
    title: "Employees / Data Karyawan",
    items: [
      {
        code: "employee.view",
        label: "Melihat data karyawan",
        menuName: "employees",
        action: "view",
      },
      {
        code: "employee.edit",
        label: "Mengubah data karyawan",
        menuName: "employees",
        action: "edit",
      },
      {
        code: "employee.delete",
        label: "Menghapus karyawan",
        menuName: "employees",
        action: "delete",
      },
    ],
  },
  {
    id: "allocations",
    title: "Allocations / Permintaan dan Distribusi",
    items: [
      {
        code: "allocation.view",
        label: "Melihat permintaan & distribusi",
        menuName: "allocations",
        action: "view",
      },
      {
        code: "allocation.create",
        label: "Mengajukan permintaan & mencatat distribusi",
        menuName: "allocations",
        action: "create",
      },
      {
        code: "allocation.edit",
        label: "Mengubah & menyetujui permintaan",
        menuName: "allocations",
        action: "edit",
      },
    ],
  },
  {
    id: "reports",
    title: "Reports",
    items: [
      {
        code: "report.view",
        label: "Melihat laporan",
        menuName: "reports",
        action: "view",
      },
    ],
  },
  {
    id: "activity_log",
    title: "Aktivitas Log",
    items: [
      {
        code: "activity_log.view",
        label: "Melihat aktivitas log",
        menuName: "activity_log",
        action: "view",
      },
    ],
  },
  {
    id: "access_control",
    title: "Access Control",
    items: [
      {
        code: "access_control.view",
        label: "Melihat halaman Access Control",
        menuName: "access_control",
        action: "view",
        managerOnly: true,
      },
      {
        code: "access_control.edit",
        label: "Mengubah permission",
        menuName: "access_control",
        action: "edit",
        managerOnly: true,
      },
    ],
  },
];

export const togglePermissionSchema = z.object({
  role: z.enum(["ADMIN", "USER"]),
  menuName: z.enum(MENU_NAMES),
  action: z.enum(["view", "create", "edit", "delete"]),
  enabled: z.boolean(),
});

export const MENU_DEFINITIONS: MenuDefinition[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "Ringkasan statistik dan informasi inventory",
    actions: ["view"],
  },
  {
    key: "items",
    label: "Items / Data Barang",
    description: "Pengelolaan data barang ATK",
    actions: ["view", "create", "edit", "delete"],
  },
  {
    key: "employees",
    label: "Employees / Data Karyawan",
    description: "Pengelolaan data karyawan",
    actions: ["view", "create", "edit", "delete"],
  },
  {
    key: "allocations",
    label: "Allocations / Permintaan & Distribusi",
    description: "Permintaan dan distribusi barang ATK",
    actions: ["view", "create", "edit"],
  },
  {
    key: "reports",
    label: "Reports / Laporan",
    description: "Laporan stok barang dan alokasi karyawan",
    actions: ["view"],
  },
  {
    key: "activity_log",
    label: "Aktivitas Log",
    description: "Riwayat aktivitas pengguna dalam sistem",
    actions: ["view"],
  },
  {
    key: "access_control",
    label: "Access Control",
    description: "Pengaturan hak akses pengguna (Khusus Manager)",
    actions: ["view", "edit"],
    adminOnly: true,
  },
];

export const updatePermissionItemSchema = z.object({
  role: z.enum(ROLES),
  menuName: z.enum(MENU_NAMES),
  canView: z.boolean(),
  canCreate: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
});

export const updatePermissionsSchema = z.object({
  permissions: z.array(updatePermissionItemSchema).min(1),
});

export const ACTIVITY_LABELS: Record<string, string> = {
  LOGIN: "Login",
  LOGIN_FAILED: "Login Gagal",
  ACCOUNT_LOCKED: "Akun Terkunci",
  LOGOUT: "Logout",
  SESSION_AUTO_LOCK: "Session Auto-Lock",
  REGISTER: "User Registered",
  CREATE_ITEM: "Tambah Barang",
  UPDATE_ITEM: "Ubah Barang",
  DELETE_ITEM: "Hapus Barang",
  CREATE_EMPLOYEE: "Tambah Karyawan",
  UPDATE_EMPLOYEE: "Employee Updated",
  DELETE_EMPLOYEE: "Employee Deleted",
  EMPLOYEE_ACTIVATED: "Employee Activated",
  EMPLOYEE_DEACTIVATED: "Employee Deactivated",
  CREATE_ALLOCATION: "Distribusi Barang",
  UPDATE_ALLOCATION: "Ubah Distribusi",
  CREATE_REQUEST: "Permintaan ATK",
  APPROVE_REQUEST: "Setujui Permintaan",
  REJECT_REQUEST: "Tolak Permintaan",
  UPDATE_PERMISSION: "Ubah Hak Akses",
  UPDATE_USER_ROLE: "Ubah Role / Jabatan",
  ACCESS_DENIED: "Akses Ditolak",
};

// Enhanced permissions (legacy fallback)
export const Permissions = {
  canManageUsers: (role: Role) => role === "ADMIN",
  canManageItems: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canManageEmployees: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canViewReports: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canCreateReports: (role: Role) => role === "ADMIN",
  canApproveMaintenance: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canApproveRequests: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canManageQRCodes: (role: Role) => ["ADMIN", "MANAGER"].includes(role),
  canExportData: (role: Role) => role === "ADMIN",
};
