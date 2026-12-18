import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./use-auth";
import type {
  MenuName,
  PermissionAction,
  RolePermission,
} from "@shared/schema";

export function usePermissions() {
  const { user } = useAuth();
  const isManager = user?.role === "MANAGER";
  const isAdmin = user?.role === "ADMIN";

  const { data: permissions = [], isLoading } = useQuery<RolePermission[]>({
    queryKey: ["/api/permissions/me", user?.id],
    queryFn: async () => {
      const res = await fetch("/api/permissions/me", {
        credentials: "include",
      });
      if (res.status === 401) return [];
      if (!res.ok) throw new Error("Failed to load permissions");
      return res.json();
    },
    enabled: Boolean(user),
    staleTime: 15_000,
  });

  const hasPermission = (
    menuName: MenuName,
    action: PermissionAction,
  ): boolean => {
    if (!user) return false;

    // Manager is protected and always has all permissions
    if (user.role === "MANAGER") {
      return true;
    }

    // Access Control is strictly Manager-only
    if (menuName === "access_control") {
      return false;
    }

    const perm = permissions.find((p) => p.menuName === menuName);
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
  };

  return {
    permissions,
    isLoading,
    isManager,
    isAdmin,
    hasPermission,
    canManageUsers: isManager,
    canManageItems:
      hasPermission("items", "create") ||
      hasPermission("items", "edit") ||
      hasPermission("items", "delete"),
    canManageEmployees:
      hasPermission("employees", "create") ||
      hasPermission("employees", "edit") ||
      hasPermission("employees", "delete"),
    canViewReports: hasPermission("reports", "view"),
    canCreateReports: hasPermission("reports", "view") && (isManager || isAdmin),
  };
}
