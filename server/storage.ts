import {
  users,
  items,
  employees,
  allocations,
  maintenanceRecords,
  itemRequests,
  reports,
  rolePermissions,
  activityLogs,
} from "@shared/schema";
import type {
  User,
  SafeUser,
  InsertUser,
  Item,
  InsertItem,
  Employee,
  InsertEmployee,
  Allocation,
  InsertAllocation,
  MaintenanceRecord,
  InsertMaintenanceRecord,
  ItemRequest,
  InsertItemRequest,
  Report,
  InsertReport,
  RolePermission,
  InsertRolePermission,
  ActivityLog,
  InsertActivityLog,
  MenuName,
  PermissionAction,
  Role,
} from "@shared/schema";
import { db } from "./db";
import { eq, and, desc, ilike, gte, lte, SQL } from "drizzle-orm";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { pool } from "./db";

const PostgresSessionStore = connectPg(session);

export interface IStorage {
  // User operations
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUsers(): Promise<SafeUser[]>;
  createUser(user: InsertUser): Promise<User>;
  updateUserLoginAttempts(
    id: number,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void>;
  updateUserRole(id: number, role: Role): Promise<SafeUser>;
  updateUserProfile(
    id: number,
    data: { username?: string; isActive?: boolean },
  ): Promise<SafeUser>;
  deleteUser(id: number): Promise<void>;
  invalidateUserSessions(userId: number): Promise<void>;

  // Item operations
  getItems(): Promise<Item[]>;
  getItem(id: number): Promise<Item | undefined>;
  createItem(item: InsertItem): Promise<Item>;
  updateItem(id: number, item: Partial<InsertItem>): Promise<Item>;
  deleteItem(id: number): Promise<void>;

  // Employee operations
  getEmployees(): Promise<Employee[]>;
  getEmployee(id: number): Promise<Employee | undefined>;
  getEmployeeByUserId(userId: number): Promise<Employee | undefined>;
  createEmployeeForUser(user: User): Promise<Employee>;
  createEmployee(employee: InsertEmployee): Promise<Employee>;
  updateEmployee(
    id: number,
    employee: Partial<InsertEmployee>,
  ): Promise<Employee>;
  deleteEmployee(id: number): Promise<void>;

  // Allocation operations
  getAllocations(): Promise<Allocation[]>;
  getAllocation(id: number): Promise<Allocation | undefined>;
  createAllocation(allocation: InsertAllocation): Promise<Allocation>;
  updateAllocation(
    id: number,
    allocation: Partial<InsertAllocation>,
  ): Promise<Allocation>;

  // Maintenance operations
  getMaintenanceRecords(): Promise<MaintenanceRecord[]>;
  getMaintenanceRecord(id: number): Promise<MaintenanceRecord | undefined>;
  createMaintenanceRecord(
    record: InsertMaintenanceRecord,
  ): Promise<MaintenanceRecord>;
  updateMaintenanceRecord(
    id: number,
    record: Partial<InsertMaintenanceRecord>,
  ): Promise<MaintenanceRecord>;

  // Item Request operations
  getItemRequests(): Promise<ItemRequest[]>;
  getItemRequest(id: number): Promise<ItemRequest | undefined>;
  createItemRequest(request: InsertItemRequest): Promise<ItemRequest>;
  updateItemRequest(
    id: number,
    request: Partial<InsertItemRequest>,
  ): Promise<ItemRequest>;

  // Report operations
  getReports(): Promise<Report[]>;
  getReport(id: number): Promise<Report | undefined>;
  createReport(report: InsertReport): Promise<Report>;

  // Role Permission operations (Access Control)
  seedDefaultPermissions(): Promise<void>;
  getRolePermissions(): Promise<RolePermission[]>;
  getPermissionsByRole(role: string): Promise<RolePermission[]>;
  hasPermission(
    role: string,
    menuName: MenuName,
    action: PermissionAction,
  ): Promise<boolean>;
  upsertRolePermission(perm: InsertRolePermission): Promise<RolePermission>;
  toggleRolePermission(
    role: "ADMIN" | "USER",
    menuName: MenuName,
    action: PermissionAction,
    enabled: boolean,
  ): Promise<RolePermission>;

  // Activity Log operations (Accountability - append-only)
  createActivityLog(log: InsertActivityLog): Promise<ActivityLog>;
  getActivityLogs(filters?: {
    username?: string;
    activity?: string;
    date?: string;
  }): Promise<ActivityLog[]>;

  // Session store
  sessionStore: session.Store;
}

export class DatabaseStorage implements IStorage {
  public sessionStore: session.Store;

  constructor() {
    this.sessionStore = new PostgresSessionStore({
      pool,
      createTableIfMissing: true,
    });
  }

  // User operations
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, username));
    return user;
  }

  async getUsers(): Promise<SafeUser[]> {
    const rows = await db.select().from(users);
    return rows.map(({ password: _password, ...safe }) => safe);
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUserLoginAttempts(
    id: number,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void> {
    await db
      .update(users)
      .set({ failedLoginAttempts, lockedUntil })
      .where(eq(users.id, id));
  }

  async updateUserRole(id: number, role: Role): Promise<SafeUser> {
    const [updated] = await db
      .update(users)
      .set({ role, isAdmin: role === "ADMIN" })
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw new Error("User not found");
    const { password: _password, ...safe } = updated;
    return safe;
  }

  async updateUserProfile(
    id: number,
    data: { username?: string; isActive?: boolean },
  ): Promise<SafeUser> {
    const [updated] = await db
      .update(users)
      .set(data)
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw new Error("User not found");
    const { password: _password, ...safe } = updated;
    return safe;
  }

  async deleteUser(id: number): Promise<void> {
    await db.delete(users).where(eq(users.id, id));
  }

  async invalidateUserSessions(userId: number): Promise<void> {
    try {
      await pool.query(
        `DELETE FROM session WHERE (sess::jsonb -> 'passport' ->> 'user') = $1`,
        [String(userId)],
      );
    } catch (err) {
      console.error("[Session] Failed to invalidate user sessions:", err);
    }
  }

  // Item operations
  async getItems(): Promise<Item[]> {
    return await db.select().from(items);
  }

  async getItem(id: number): Promise<Item | undefined> {
    const [item] = await db.select().from(items).where(eq(items.id, id));
    return item;
  }

  async createItem(insertItem: InsertItem): Promise<Item> {
    const [item] = await db.insert(items).values(insertItem).returning();
    return item;
  }

  async updateItem(id: number, updateData: Partial<InsertItem>): Promise<Item> {
    const [item] = await db
      .update(items)
      .set(updateData)
      .where(eq(items.id, id))
      .returning();
    if (!item) throw new Error("Item not found");
    return item;
  }

  async deleteItem(id: number): Promise<void> {
    await db.delete(items).where(eq(items.id, id));
  }

  // Employee operations
  async getEmployees(): Promise<Employee[]> {
    return await db.select().from(employees);
  }

  async getEmployee(id: number): Promise<Employee | undefined> {
    const [employee] = await db
      .select()
      .from(employees)
      .where(eq(employees.id, id));
    return employee;
  }

  async getEmployeeByUserId(userId: number): Promise<Employee | undefined> {
    const [employee] = await db
      .select()
      .from(employees)
      .where(eq(employees.userId, userId));
    return employee;
  }

  async createEmployeeForUser(user: User): Promise<Employee> {
    // Prevent duplicate employee records for the same user account
    const existing = await this.getEmployeeByUserId(user.id);
    if (existing) return existing;

    // Generate unique automatic employee code (e.g. EMP-0001)
    let code = `EMP-${String(user.id).padStart(4, "0")}`;
    const [codeConflict] = await db
      .select()
      .from(employees)
      .where(eq(employees.code, code));
    if (codeConflict) {
      code = `EMP-${String(user.id).padStart(4, "0")}-${Date.now().toString().slice(-4)}`;
    }

    const [created] = await db
      .insert(employees)
      .values({
        userId: user.id,
        code,
        name: user.username,
        department: "-",
        joinDate: new Date(),
        status: user.isActive ? "active" : "inactive",
      })
      .returning();

    return created;
  }

  async createEmployee(insertEmployee: InsertEmployee): Promise<Employee> {
    const employee = {
      ...insertEmployee,
      joinDate: new Date(insertEmployee.joinDate),
    };
    const [result] = await db.insert(employees).values(employee).returning();
    return result;
  }

  async updateEmployee(
    id: number,
    updateData: Partial<InsertEmployee>,
  ): Promise<Employee> {
    const { joinDate, ...rest } = updateData;
    const employeeData: Record<string, any> = { ...rest };
    if (joinDate) {
      employeeData.joinDate = new Date(joinDate);
    }
    const [employee] = await db
      .update(employees)
      .set(employeeData)
      .where(eq(employees.id, id))
      .returning();
    if (!employee) throw new Error("Employee not found");
    return employee;
  }

  async deleteEmployee(id: number): Promise<void> {
    await db.delete(employees).where(eq(employees.id, id));
  }

  // Allocation operations
  async getAllocations(): Promise<Allocation[]> {
    return await db.select().from(allocations);
  }

  async getAllocation(id: number): Promise<Allocation | undefined> {
    const [allocation] = await db
      .select()
      .from(allocations)
      .where(eq(allocations.id, id));
    return allocation;
  }

  async createAllocation(allocation: InsertAllocation): Promise<Allocation> {
    const allocationData = {
      ...allocation,
      issueDate: new Date(allocation.issueDate),
      returnDate: allocation.returnDate
        ? new Date(allocation.returnDate)
        : null,
    };
    const [result] = await db
      .insert(allocations)
      .values(allocationData)
      .returning();
    return result;
  }

  async updateAllocation(
    id: number,
    updateData: Partial<InsertAllocation>,
  ): Promise<Allocation> {
    const [allocation] = await db
      .update(allocations)
      .set(updateData)
      .where(eq(allocations.id, id))
      .returning();
    if (!allocation) throw new Error("Allocation not found");
    return allocation;
  }

  // Maintenance Record operations
  async getMaintenanceRecords(): Promise<MaintenanceRecord[]> {
    return await db.select().from(maintenanceRecords);
  }

  async getMaintenanceRecord(
    id: number,
  ): Promise<MaintenanceRecord | undefined> {
    const [record] = await db
      .select()
      .from(maintenanceRecords)
      .where(eq(maintenanceRecords.id, id));
    return record;
  }

  async createMaintenanceRecord(
    record: InsertMaintenanceRecord,
  ): Promise<MaintenanceRecord> {
    const maintenanceData = {
      ...record,
      maintenanceDate: new Date(record.maintenanceDate),
      nextMaintenanceDate: record.nextMaintenanceDate
        ? new Date(record.nextMaintenanceDate)
        : null,
    };
    const [result] = await db
      .insert(maintenanceRecords)
      .values(maintenanceData)
      .returning();
    return result;
  }

  async updateMaintenanceRecord(
    id: number,
    updateData: Partial<InsertMaintenanceRecord>,
  ): Promise<MaintenanceRecord> {
    const recordData = { ...updateData };
    if (updateData.maintenanceDate) {
      recordData.maintenanceDate = new Date(updateData.maintenanceDate);
    }
    if (updateData.nextMaintenanceDate) {
      recordData.nextMaintenanceDate = new Date(updateData.nextMaintenanceDate);
    }
    const [record] = await db
      .update(maintenanceRecords)
      .set(recordData)
      .where(eq(maintenanceRecords.id, id))
      .returning();
    if (!record) throw new Error("Maintenance record not found");
    return record;
  }

  // Item Request operations
  async getItemRequests(): Promise<ItemRequest[]> {
    return await db.select().from(itemRequests);
  }

  async getItemRequest(id: number): Promise<ItemRequest | undefined> {
    const [request] = await db
      .select()
      .from(itemRequests)
      .where(eq(itemRequests.id, id));
    return request;
  }

  async createItemRequest(request: InsertItemRequest): Promise<ItemRequest> {
    const requestData = {
      ...request,
      requestDate: new Date(request.requestDate),
    };
    const [result] = await db
      .insert(itemRequests)
      .values(requestData)
      .returning();
    return result;
  }

  async updateItemRequest(
    id: number,
    updateData: Partial<InsertItemRequest> & { approvalDate?: string },
  ): Promise<ItemRequest> {
    const { requestDate, approvalDate, ...rest } = updateData;
    const requestData: Record<string, any> = { ...rest };
    if (requestDate) {
      requestData.requestDate = new Date(requestDate);
    }
    if (approvalDate) {
      requestData.approvalDate = new Date(approvalDate);
    }
    const [request] = await db
      .update(itemRequests)
      .set(requestData)
      .where(eq(itemRequests.id, id))
      .returning();
    if (!request) throw new Error("Item request not found");
    return request;
  }

  // Report operations
  async getReports(): Promise<Report[]> {
    return await db.select().from(reports);
  }

  async getReport(id: number): Promise<Report | undefined> {
    const [report] = await db.select().from(reports).where(eq(reports.id, id));
    return report;
  }

  async createReport(report: InsertReport): Promise<Report> {
    const [result] = await db
      .insert(reports)
      .values({
        ...report,
        generatedAt: new Date(),
      })
      .returning();
    return result;
  }

  // Role Permission operations (Access Control)
  async seedDefaultPermissions(): Promise<void> {
    const defaults: InsertRolePermission[] = [
      // MANAGER - protected, always full access
      { role: "MANAGER", menuName: "dashboard", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "MANAGER", menuName: "items", canView: true, canCreate: true, canEdit: true, canDelete: true },
      { role: "MANAGER", menuName: "employees", canView: true, canCreate: true, canEdit: true, canDelete: true },
      { role: "MANAGER", menuName: "allocations", canView: true, canCreate: true, canEdit: true, canDelete: false },
      { role: "MANAGER", menuName: "reports", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "MANAGER", menuName: "activity_log", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "MANAGER", menuName: "access_control", canView: true, canCreate: false, canEdit: true, canDelete: false },

      // ADMIN - configurable by Manager (default operational access, no access_control)
      { role: "ADMIN", menuName: "dashboard", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "ADMIN", menuName: "items", canView: true, canCreate: true, canEdit: true, canDelete: true },
      { role: "ADMIN", menuName: "employees", canView: true, canCreate: true, canEdit: true, canDelete: true },
      { role: "ADMIN", menuName: "allocations", canView: true, canCreate: true, canEdit: true, canDelete: false },
      { role: "ADMIN", menuName: "reports", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "ADMIN", menuName: "activity_log", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "ADMIN", menuName: "access_control", canView: false, canCreate: false, canEdit: false, canDelete: false },

      // USER (Karyawan) - configurable by Manager
      { role: "USER", menuName: "dashboard", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "USER", menuName: "items", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "USER", menuName: "employees", canView: true, canCreate: false, canEdit: false, canDelete: false },
      { role: "USER", menuName: "allocations", canView: true, canCreate: true, canEdit: false, canDelete: false },
      { role: "USER", menuName: "reports", canView: false, canCreate: false, canEdit: false, canDelete: false },
      { role: "USER", menuName: "activity_log", canView: false, canCreate: false, canEdit: false, canDelete: false },
      { role: "USER", menuName: "access_control", canView: false, canCreate: false, canEdit: false, canDelete: false },
    ];

    const existing = await db.select().from(rolePermissions);
    const existingKeys = new Set(existing.map((p) => `${p.role}:${p.menuName}`));

    const missing = defaults.filter(
      (d) => !existingKeys.has(`${d.role}:${d.menuName}`),
    );
    if (missing.length > 0) {
      await db.insert(rolePermissions).values(missing);
    }

    // Ensure MANAGER rows stay protected (all active) and non-Manager access_control stays false
    for (const d of defaults) {
      if (d.role === "MANAGER" || d.menuName === "access_control") {
        await db
          .update(rolePermissions)
          .set({
            canView: d.canView,
            canCreate: d.canCreate,
            canEdit: d.canEdit,
            canDelete: d.canDelete,
          })
          .where(
            and(
              eq(rolePermissions.role, d.role),
              eq(rolePermissions.menuName, d.menuName),
            ),
          );
      }
    }
  }

  async getRolePermissions(): Promise<RolePermission[]> {
    return await db.select().from(rolePermissions);
  }

  async getPermissionsByRole(role: string): Promise<RolePermission[]> {
    return await db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.role, role));
  }

  async hasPermission(
    role: string,
    menuName: MenuName,
    action: PermissionAction,
  ): Promise<boolean> {
    // Manager is protected and always has all permissions
    if (role === "MANAGER") {
      return true;
    }

    // Access Control is strictly Manager-only
    if (menuName === "access_control") {
      return false;
    }

    const [perm] = await db
      .select()
      .from(rolePermissions)
      .where(
        and(
          eq(rolePermissions.role, role),
          eq(rolePermissions.menuName, menuName),
        ),
      );

    if (!perm) return false;

    switch (action) {
      case "view":
        return perm.canView;
      case "create":
        return perm.canCreate;
      case "edit":
        return perm.canEdit;
      case "delete":
        return perm.canDelete;
      default:
        return false;
    }
  }

  async upsertRolePermission(
    perm: InsertRolePermission,
  ): Promise<RolePermission> {
    if (perm.role === "MANAGER") {
      throw new Error("Permission Manager bersifat protected dan tidak dapat diubah.");
    }

    // Enforce security rule: access_control stays strictly Manager-only
    const sanitized: InsertRolePermission =
      perm.menuName === "access_control"
        ? {
            ...perm,
            canView: false,
            canCreate: false,
            canEdit: false,
            canDelete: false,
          }
        : perm;

    const [existing] = await db
      .select()
      .from(rolePermissions)
      .where(
        and(
          eq(rolePermissions.role, sanitized.role),
          eq(rolePermissions.menuName, sanitized.menuName),
        ),
      );

    if (existing) {
      const [updated] = await db
        .update(rolePermissions)
        .set({
          canView: sanitized.canView,
          canCreate: sanitized.canCreate,
          canEdit: sanitized.canEdit,
          canDelete: sanitized.canDelete,
        })
        .where(eq(rolePermissions.id, existing.id))
        .returning();
      return updated;
    }

    const [inserted] = await db
      .insert(rolePermissions)
      .values(sanitized)
      .returning();
    return inserted;
  }

  async toggleRolePermission(
    role: "ADMIN" | "USER",
    menuName: MenuName,
    action: PermissionAction,
    enabled: boolean,
  ): Promise<RolePermission> {
    const [existing] = await db
      .select()
      .from(rolePermissions)
      .where(
        and(
          eq(rolePermissions.role, role),
          eq(rolePermissions.menuName, menuName),
        ),
      );

    const base: InsertRolePermission = existing
      ? {
          role,
          menuName,
          canView: existing.canView,
          canCreate: existing.canCreate,
          canEdit: existing.canEdit,
          canDelete: existing.canDelete,
        }
      : {
          role,
          menuName,
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
        };

    if (action === "view") base.canView = enabled;
    if (action === "create") base.canCreate = enabled;
    if (action === "edit") base.canEdit = enabled;
    if (action === "delete") base.canDelete = enabled;

    return await this.upsertRolePermission(base);
  }

  // Activity Log operations (Accountability - append-only, immutable)
  async createActivityLog(log: InsertActivityLog): Promise<ActivityLog> {
    const [result] = await db.insert(activityLogs).values(log).returning();
    return result;
  }

  async getActivityLogs(filters?: {
    username?: string;
    activity?: string;
    date?: string;
  }): Promise<ActivityLog[]> {
    const conditions: SQL[] = [];

    if (filters?.username && filters.username.trim() !== "") {
      conditions.push(ilike(activityLogs.username, `%${filters.username.trim()}%`));
    }

    if (filters?.activity && filters.activity !== "ALL") {
      conditions.push(eq(activityLogs.activity, filters.activity));
    }

    if (filters?.date && filters.date.trim() !== "") {
      const startOfDay = new Date(`${filters.date}T00:00:00.000`);
      const endOfDay = new Date(`${filters.date}T23:59:59.999`);
      if (!isNaN(startOfDay.getTime()) && !isNaN(endOfDay.getTime())) {
        conditions.push(gte(activityLogs.createdAt, startOfDay));
        conditions.push(lte(activityLogs.createdAt, endOfDay));
      }
    }

    if (conditions.length > 0) {
      return await db
        .select()
        .from(activityLogs)
        .where(and(...conditions))
        .orderBy(desc(activityLogs.createdAt));
    }

    return await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt));
  }
}

export const storage = new DatabaseStorage();
