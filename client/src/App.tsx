import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "@/lib/protected-route";
import NotFound from "@/pages/not-found";
import AuthPage from "@/pages/auth-page";
import Dashboard from "@/pages/dashboard";
import Items from "@/pages/items";
import Employees from "@/pages/employees";
import Reports from "@/pages/reports";
import Maintenance from "@/pages/maintenance";
import Allocations from "@/pages/allocations";
import AccessControl from "@/pages/access-control";
import ActivityLogPage from "@/pages/activity-log";
import ForbiddenPage from "@/pages/forbidden";

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Switch>
          <Route path="/login">{() => <AuthPage />}</Route>
          <Route path="/">
            {() => (
              <ProtectedRoute menu="dashboard">
                <Dashboard />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/items">
            {() => (
              <ProtectedRoute menu="items">
                <Items />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/employees">
            {() => (
              <ProtectedRoute menu="employees">
                <Employees />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/reports">
            {() => (
              <ProtectedRoute menu="reports">
                <Reports />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/maintenance">
            {() => (
              <ProtectedRoute>
                <Maintenance />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/allocations">
            {() => (
              <ProtectedRoute menu="allocations">
                <Allocations />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/activity-log">
            {() => (
              <ProtectedRoute menu="activity_log">
                <ActivityLogPage />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/access-control">
            {() => (
              <ProtectedRoute menu="access_control" managerOnly>
                <AccessControl />
              </ProtectedRoute>
            )}
          </Route>
          <Route path="/403">{() => <ForbiddenPage />}</Route>
          <Route>{() => <NotFound />}</Route>
        </Switch>
        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
