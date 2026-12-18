import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  Package,
  Users,
  FileBarChart,
  FileStack,
  ClipboardList,
  ShieldCheck,
  LogOut,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, logoutMutation } = useAuth();
  const { hasPermission, isManager } = usePermissions();
  const [location] = useLocation();

  const linkClass = (path: string) =>
    `flex items-center gap-2 rounded p-2 transition-colors ${
      location === path
        ? "bg-accent text-accent-foreground font-medium"
        : "hover:bg-accent"
    }`;

  return (
    <div className="min-h-screen">
      <aside className="fixed left-0 top-0 z-40 h-screen w-64 border-r bg-background flex flex-col justify-between">
        <nav className="space-y-1.5 p-4 overflow-y-auto">
          <div className="px-2 pb-3 mb-2 border-b">
            <p className="font-semibold text-sm">ATK Inventory System</p>
            <p className="text-xs text-muted-foreground">Management Panel</p>
          </div>

          {hasPermission("dashboard", "view") && (
            <Link href="/" className={linkClass("/")}>
              <LayoutDashboard size={20} />
              Dashboard
            </Link>
          )}

          {hasPermission("items", "view") && (
            <Link href="/items" className={linkClass("/items")}>
              <Package size={20} />
              Items
            </Link>
          )}

          {hasPermission("employees", "view") && (
            <Link href="/employees" className={linkClass("/employees")}>
              <Users size={20} />
              Employees
            </Link>
          )}

          {hasPermission("allocations", "view") && (
            <Link href="/allocations" className={linkClass("/allocations")}>
              <FileBarChart size={20} />
              Allocations
            </Link>
          )}

          {hasPermission("reports", "view") && (
            <Link href="/reports" className={linkClass("/reports")}>
              <FileStack size={20} />
              Reports
            </Link>
          )}

          {hasPermission("activity_log", "view") && (
            <Link href="/activity-log" className={linkClass("/activity-log")}>
              <ClipboardList size={20} />
              Aktivitas Log
            </Link>
          )}

          {isManager && (
            <Link href="/access-control" className={linkClass("/access-control")}>
              <ShieldCheck size={20} />
              Access Control
            </Link>
          )}
        </nav>

        <div className="p-4 border-t space-y-3">
          {user && (
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-medium truncate">{user.username}</span>
              <Badge variant="outline" className="text-[10px]">
                {user.role}
              </Badge>
            </div>
          )}
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => logoutMutation.mutate()}
          >
            <LogOut className="h-4 w-4 mr-2" />
            Logout
          </Button>
        </div>
      </aside>
      <main className="pl-64">
        <div className="container p-8">{children}</div>
      </main>
    </div>
  );
}
