import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import ForbiddenPage from "@/pages/forbidden";
import { Loader2 } from "lucide-react";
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
    return <ForbiddenPage />;
  }

  return <>{children}</>;
}
