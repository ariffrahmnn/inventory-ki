import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import Layout from "@/components/layout";
import { Loader2, ShieldAlert } from "lucide-react";
import { Redirect } from "wouter";
import type { MenuName } from "@shared/schema";

interface ProtectedRouteProps {
  children: React.ReactNode;
  menu?: MenuName;
  managerOnly?: boolean;
}

export function ProtectedRoute({
  children,
  menu,
  managerOnly,
}: ProtectedRouteProps) {
  const { user, isLoading: authLoading } = useAuth();
  const { hasPermission, isLoading: permLoading, isManager } = usePermissions();

  if (authLoading || (user && permLoading)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-border" />
      </div>
    );
  }

  if (!user) {
    return <Redirect to="/login" />;
  }

  const isDenied =
    (managerOnly && !isManager) || (menu ? !hasPermission(menu, "view") : false);

  if (isDenied) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
          <div className="rounded-full bg-destructive/10 p-4">
            <ShieldAlert className="h-10 w-10 text-destructive" />
          </div>
          <h1 className="text-2xl font-bold">Akses Ditolak</h1>
          <p className="text-muted-foreground max-w-md">
            Anda tidak memiliki izin untuk membuka halaman ini. Silakan hubungi
            Manager apabila Anda membutuhkan akses.
          </p>
        </div>
      </Layout>
    );
  }

  return <>{children}</>;
}
