import { Fragment, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import Layout from "@/components/layout";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  PERMISSION_CATEGORIES,
  type MenuName,
  type PermissionAction,
  type RolePermission,
} from "@shared/schema";
import { Loader2, Shield, ShieldCheck } from "lucide-react";

type EditableRole = "ADMIN" | "USER";

function getActionValue(
  perm: RolePermission | undefined,
  action: PermissionAction,
): boolean {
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

export default function AccessControl() {
  const { toast } = useToast();
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const { data: permissions = [], isLoading } = useQuery<RolePermission[]>({
    queryKey: ["/api/permissions"],
  });

  const toggleMutation = useMutation({
    mutationFn: async (payload: {
      role: EditableRole;
      menuName: MenuName;
      action: PermissionAction;
      enabled: boolean;
      label: string;
    }) => {
      const res = await apiRequest("PATCH", "/api/permissions/toggle", {
        role: payload.role,
        menuName: payload.menuName,
        action: payload.action,
        enabled: payload.enabled,
      });
      return res.json() as Promise<RolePermission>;
    },
    onMutate: async (variables) => {
      const key = `${variables.role}:${variables.menuName}:${variables.action}`;
      setPendingKey(key);

      await queryClient.cancelQueries({ queryKey: ["/api/permissions"] });
      const previous = queryClient.getQueryData<RolePermission[]>([
        "/api/permissions",
      ]);

      queryClient.setQueryData<RolePermission[]>(
        ["/api/permissions"],
        (old = []) => {
          const exists = old.some(
            (p) =>
              p.role === variables.role && p.menuName === variables.menuName,
          );
          const updateFields = (p: RolePermission): RolePermission => ({
            ...p,
            canView:
              variables.action === "view" ? variables.enabled : p.canView,
            canCreate:
              variables.action === "create" ? variables.enabled : p.canCreate,
            canEdit:
              variables.action === "edit" ? variables.enabled : p.canEdit,
            canDelete:
              variables.action === "delete" ? variables.enabled : p.canDelete,
          });

          if (exists) {
            return old.map((p) =>
              p.role === variables.role && p.menuName === variables.menuName
                ? updateFields(p)
                : p,
            );
          }

          return [
            ...old,
            updateFields({
              id: -1,
              role: variables.role,
              menuName: variables.menuName,
              canView: false,
              canCreate: false,
              canEdit: false,
              canDelete: false,
            }),
          ];
        },
      );

      return { previous };
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/permissions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/permissions/me"] });
      queryClient.invalidateQueries({ queryKey: ["/api/activity-logs"] });
      const roleLabel = variables.role === "USER" ? "Karyawan" : "Admin";
      toast({
        title: "Permission diperbarui",
        description: `${variables.label} untuk ${roleLabel} ${
          variables.enabled ? "diaktifkan" : "dinonaktifkan"
        }.`,
      });
    },
    onError: (error: Error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["/api/permissions"], context.previous);
      }
      toast({
        title: "Gagal menyimpan permission",
        description: error.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setPendingKey(null);
    },
  });

  const isEnabled = (
    role: EditableRole,
    menuName: MenuName,
    action: PermissionAction,
  ) => {
    const perm = permissions.find(
      (p) => p.role === role && p.menuName === menuName,
    );
    return getActionValue(perm, action);
  };

  const handleToggle = (
    role: EditableRole,
    menuName: MenuName,
    action: PermissionAction,
    enabled: boolean,
    label: string,
  ) => {
    toggleMutation.mutate({ role, menuName, action, enabled, label });
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2.5 tracking-tight">
              <ShieldCheck className="h-7 w-7 text-blue-600" />
              Access Control
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Kelola hak akses Admin dan Karyawan pada setiap modul sistem
              inventory ATK. Perubahan langsung tersimpan dan diterapkan.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-1.5 text-xs text-blue-700 w-fit">
            <Shield className="h-4 w-4 text-blue-600 fill-blue-100" />
            <span>Protected (Manager selalu aktif)</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-blue-50/90 hover:bg-blue-50/90 border-b border-slate-200">
                    <TableHead className="py-3.5 pl-6 text-slate-800 font-semibold min-w-[280px]">
                      Permission
                    </TableHead>
                    <TableHead className="py-3.5 text-center text-slate-800 font-semibold w-[140px]">
                      Manager
                    </TableHead>
                    <TableHead className="py-3.5 text-center text-slate-800 font-semibold w-[140px]">
                      Admin
                    </TableHead>
                    <TableHead className="py-3.5 pr-6 text-center text-slate-800 font-semibold w-[140px]">
                      Karyawan
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {PERMISSION_CATEGORIES.map((category) => (
                    <Fragment key={category.id}>
                      {/* Category separator row */}
                      <TableRow className="bg-slate-100/80 hover:bg-slate-100/80 border-b border-slate-200">
                        <TableCell
                          colSpan={4}
                          className="py-2.5 pl-6 text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          {category.title}
                        </TableCell>
                      </TableRow>

                      {/* Permission rows */}
                      {category.items.map((item) => {
                        const adminChecked = item.managerOnly
                          ? false
                          : isEnabled("ADMIN", item.menuName, item.action);
                        const userChecked = item.managerOnly
                          ? false
                          : isEnabled("USER", item.menuName, item.action);

                        const adminKey = `ADMIN:${item.menuName}:${item.action}`;
                        const userKey = `USER:${item.menuName}:${item.action}`;

                        return (
                          <TableRow
                            key={item.code}
                            className="border-b border-slate-100 hover:bg-slate-50/60 transition-colors"
                          >
                            <TableCell className="py-3.5 pl-6">
                              <div className="font-semibold text-sm text-slate-900">
                                {item.label}
                              </div>
                              <div className="text-xs text-slate-500 font-mono mt-0.5">
                                {item.code}
                              </div>
                            </TableCell>

                            {/* Manager column: Protected Shield icon */}
                            <TableCell className="py-3.5 text-center">
                              <div
                                className="inline-flex items-center justify-center"
                                title="Protected - Permission Manager selalu aktif"
                              >
                                <Shield className="h-5 w-5 text-blue-600 fill-blue-100" />
                              </div>
                            </TableCell>

                            {/* Admin column: Toggle Switch */}
                            <TableCell className="py-3.5 text-center">
                              <div className="inline-flex items-center justify-center">
                                <Switch
                                  aria-label={`${item.label} untuk Admin`}
                                  checked={adminChecked}
                                  disabled={
                                    item.managerOnly ||
                                    pendingKey === adminKey
                                  }
                                  onCheckedChange={(checked) =>
                                    handleToggle(
                                      "ADMIN",
                                      item.menuName,
                                      item.action,
                                      checked,
                                      item.label,
                                    )
                                  }
                                  className="data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-slate-200 border border-slate-300/80 data-[state=checked]:border-blue-600"
                                />
                              </div>
                            </TableCell>

                            {/* Karyawan column: Toggle Switch */}
                            <TableCell className="py-3.5 pr-6 text-center">
                              <div className="inline-flex items-center justify-center">
                                <Switch
                                  aria-label={`${item.label} untuk Karyawan`}
                                  checked={userChecked}
                                  disabled={
                                    item.managerOnly ||
                                    pendingKey === userKey
                                  }
                                  onCheckedChange={(checked) =>
                                    handleToggle(
                                      "USER",
                                      item.menuName,
                                      item.action,
                                      checked,
                                      item.label,
                                    )
                                  }
                                  className="data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-slate-200 border border-slate-300/80 data-[state=checked]:border-blue-600"
                                />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
