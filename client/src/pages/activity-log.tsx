import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ACTIVITY_LABELS, type ActivityLog } from "@shared/schema";
import { ClipboardList, Eye, Loader2, RotateCcw, Search } from "lucide-react";

function formatDateTime(value: string | Date) {
  const date = new Date(value);
  if (isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function ActivityLogPage() {
  const [usernameSearch, setUsernameSearch] = useState("");
  const [activityFilter, setActivityFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);

  const queryParams = new URLSearchParams();
  if (usernameSearch.trim()) queryParams.set("username", usernameSearch.trim());
  if (activityFilter && activityFilter !== "ALL") {
    queryParams.set("activity", activityFilter);
  }
  if (dateFilter) queryParams.set("date", dateFilter);

  const queryString = queryParams.toString();
  const endpoint = queryString
    ? `/api/activity-logs?${queryString}`
    : "/api/activity-logs";

  const { data: logs = [], isLoading } = useQuery<ActivityLog[]>({
    queryKey: ["/api/activity-logs", usernameSearch, activityFilter, dateFilter],
    queryFn: async () => {
      const res = await fetch(endpoint, { credentials: "include" });
      if (!res.ok) {
        const text = (await res.text()) || res.statusText;
        throw new Error(`${res.status}: ${text}`);
      }
      return res.json();
    },
  });

  const hasFilters =
    usernameSearch.trim() !== "" ||
    activityFilter !== "ALL" ||
    dateFilter !== "";

  const handleResetFilters = () => {
    setUsernameSearch("");
    setActivityFilter("ALL");
    setDateFilter("");
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <ClipboardList className="h-7 w-7 text-primary" />
            Aktivitas Log
          </h1>
          <p className="text-muted-foreground mt-1">
            Riwayat aktivitas pengguna yang tercatat secara otomatis oleh sistem
            inventory ATK.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Riwayat Aktivitas Pengguna</CardTitle>
            <CardDescription>
              Catatan aktivitas bersifat permanen (read-only) dan tidak dapat
              diubah atau dihapus melalui aplikasi.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Filter Controls */}
            <div className="flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Cari berdasarkan username..."
                  value={usernameSearch}
                  onChange={(e) => setUsernameSearch(e.target.value)}
                  className="pl-9"
                />
              </div>

              <Select value={activityFilter} onValueChange={setActivityFilter}>
                <SelectTrigger className="w-full md:w-[220px]">
                  <SelectValue placeholder="Filter jenis aktivitas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Aktivitas</SelectItem>
                  {Object.entries(ACTIVITY_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="w-full md:w-[180px]"
              />

              {hasFilters && (
                <Button variant="outline" onClick={handleResetFilters}>
                  <RotateCcw className="h-4 w-4 mr-2" />
                  Reset
                </Button>
              )}
            </div>

            {/* Activity Table */}
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-[165px]">Waktu</TableHead>
                      <TableHead>Pengguna</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Aktivitas</TableHead>
                      <TableHead className="min-w-[240px]">Detail</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="text-center py-8 text-muted-foreground"
                        >
                          Belum ada catatan aktivitas yang sesuai dengan filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      logs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="whitespace-nowrap text-sm">
                            {formatDateTime(log.createdAt)}
                          </TableCell>
                          <TableCell className="font-medium">
                            {log.username}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{log.role}</Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {ACTIVITY_LABELS[log.activity] ?? log.activity}
                          </TableCell>
                          <TableCell className="max-w-[280px] truncate">
                            {log.description}
                          </TableCell>
                          <TableCell>
                            {log.status === "SUCCESS" ? (
                              <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                                Berhasil
                              </Badge>
                            ) : (
                              <Badge variant="destructive">Gagal</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedLog(log)}
                            >
                              <Eye className="h-4 w-4 mr-1" />
                              Detail
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Detail Dialog */}
        <Dialog
          open={Boolean(selectedLog)}
          onOpenChange={(open) => !open && setSelectedLog(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Detail Aktivitas</DialogTitle>
              <DialogDescription>
                Informasi lengkap catatan aktivitas pengguna #{selectedLog?.id}
              </DialogDescription>
            </DialogHeader>
            {selectedLog && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-3 gap-2 border-b pb-2">
                  <span className="text-muted-foreground">Waktu</span>
                  <span className="col-span-2 font-medium">
                    {formatDateTime(selectedLog.createdAt)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b pb-2">
                  <span className="text-muted-foreground">Pengguna</span>
                  <span className="col-span-2 font-medium">
                    {selectedLog.username}
                    {selectedLog.userId ? ` (ID: ${selectedLog.userId})` : ""}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b pb-2">
                  <span className="text-muted-foreground">Role</span>
                  <span className="col-span-2">
                    <Badge variant="outline">{selectedLog.role}</Badge>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b pb-2">
                  <span className="text-muted-foreground">Aktivitas</span>
                  <span className="col-span-2 font-medium">
                    {ACTIVITY_LABELS[selectedLog.activity] ??
                      selectedLog.activity}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b pb-2">
                  <span className="text-muted-foreground">Status</span>
                  <span className="col-span-2">
                    {selectedLog.status === "SUCCESS" ? (
                      <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                        Berhasil
                      </Badge>
                    ) : (
                      <Badge variant="destructive">Gagal</Badge>
                    )}
                  </span>
                </div>
                <div className="space-y-1">
                  <span className="text-muted-foreground block">
                    Keterangan Detail
                  </span>
                  <p className="rounded-md bg-muted p-3 text-sm leading-relaxed">
                    {selectedLog.description}
                  </p>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
