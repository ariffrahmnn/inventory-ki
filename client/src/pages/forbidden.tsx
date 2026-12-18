import { Link } from "wouter";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

export default function ForbiddenPage() {
  const { user } = useAuth();

  const content = (
    <div className="flex flex-col items-center justify-center min-h-[65vh] text-center space-y-5 px-4">
      <div className="rounded-full bg-destructive/10 p-5">
        <ShieldAlert className="h-12 w-12 text-destructive" />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-widest text-destructive">
          403 Forbidden
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Akses Ditolak</h1>
        <p className="text-muted-foreground max-w-md mx-auto text-sm">
          Anda tidak memiliki izin untuk mengakses halaman atau fitur ini.
          Silakan hubungi Manager apabila Anda memerlukan hak akses tambahan.
        </p>
      </div>
      <Link href={user ? "/" : "/login"}>
        <Button variant="outline">
          <ArrowLeft className="h-4 w-4 mr-2" />
          {user ? "Kembali ke Dashboard" : "Kembali ke Login"}
        </Button>
      </Link>
    </div>
  );

  if (user) {
    return <Layout>{content}</Layout>;
  }

  return <div className="min-h-screen bg-background">{content}</div>;
}
