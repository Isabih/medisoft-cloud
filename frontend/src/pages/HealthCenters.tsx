import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader, StatusBadge } from "@/components/DashboardWidgets";
import { fetchHealthCenters } from "@/lib/api";
import type { HealthCenter } from "@/lib/types";
import { ExternalLink, Search, ShieldAlert, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatAgo, healthMarkStyles, replicationLabel } from "@/lib/monitoring-utils";

export default function HealthCentersPage() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "online" | "partial" | "offline">("all");
  const { data: centers = [] } = useQuery<HealthCenter[]>({ queryKey: ["health-centers"], queryFn: async () => (await fetchHealthCenters()).data });

  const filtered = useMemo(() => centers.filter((center) => {
    const q = query.trim().toLowerCase();
    const matches = !q || [center.name, center.database_name, center.foss_id, center.district, center.province, center.anydesk_id, center.rustdesk_id, center.phone_number_1, center.phone_number_2].join(" ").toLowerCase().includes(q);
    const matchesFilter = filter === "all" || center.status === filter;
    return matches && matchesFilter;
  }), [centers, query, filter]);

  return (
    <DashboardLayout>
      <PageHeader title="Health Centers" subtitle="Monitor all registered health centers with connectivity, replication, resource usage, and remote-access information.">
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link to="/health-centers/register">Register</Link></Button>
          <Button asChild><Link to="/replication-control">Repair Queue</Link></Button>
        </div>
      </PageHeader>

      <div className="mb-5 grid gap-3 rounded-2xl border bg-card p-4 shadow-sm md:grid-cols-[1fr,auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, database, FOSA ID, province, district..." className="pl-10" />
        </div>
        <div className="flex flex-wrap gap-2">
          {(["all", "online", "partial", "offline"] as const).map((value) => (
            <Button key={value} variant={filter === value ? "default" : "outline"} onClick={() => setFilter(value)} className="capitalize">{value}</Button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">HC Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Internet</th>
                <th className="px-4 py-3">MySQL</th>
                <th className="px-4 py-3">Replica</th>
                <th className="px-4 py-3">IO / SQL</th>
                <th className="px-4 py-3">Last Activity</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">CPU</th>
                <th className="px-4 py-3">RAM</th>
                <th className="px-4 py-3">Disk</th>
                <th className="px-4 py-3">FOSS ID</th>
                <th className="px-4 py-3">AnyDesk</th>
                <th className="px-4 py-3">RustDesk</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((center) => {
                const replicaLabel = center.replication_label ?? replicationLabel(center.replication_mode, center.replication?.io_running, center.replication?.sql_running);
                return (
                  <tr key={center.id} className="border-b/60">
                    <td className="px-4 py-4">
                      <div className="font-semibold">{center.name}</div>
                      <div className="text-xs text-muted-foreground">{center.database_name}</div>
                    </td>
                    <td className="px-4 py-4"><StatusBadge status={center.status} /></td>
                    <td className={cn("px-4 py-4 font-medium capitalize", center.internet_status === "online" ? "text-success" : center.internet_status === "unknown" ? "text-muted-foreground" : "text-destructive")}>{center.internet_status}</td>
                    <td className={cn("px-4 py-4 font-medium capitalize", center.mysql_status === "online" ? "text-success" : center.mysql_status === "unknown" ? "text-muted-foreground" : "text-destructive")}>{center.mysql_status}</td>
                    <td className={cn("px-4 py-4 font-medium", replicaLabel === "Running" ? "text-success" : replicaLabel === "Stopped" ? "text-destructive" : "text-muted-foreground")}>{replicaLabel}</td>
                    <td className="px-4 py-4 text-xs font-medium">{center.replication?.io_running ?? "UNKNOWN"} / {center.replication?.sql_running ?? "UNKNOWN"}</td>
                    <td className="px-4 py-4 text-muted-foreground">{formatAgo(center.last_seen)}</td>
                    <td className="px-4 py-4"><span className={cn("inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold capitalize", healthMarkStyles[center.health_mark ?? "normal"])}>{center.health_mark ?? "normal"}</span></td>
                    <td className="px-4 py-4 text-success">{center.cpu_usage ?? 0}%</td>
                    <td className="px-4 py-4 text-success">{center.ram_usage ?? 0}%</td>
                    <td className="px-4 py-4 text-success">{center.disk_usage ?? 0}%</td>
                    <td className="px-4 py-4">{center.foss_id}</td>
                    <td className="px-4 py-4">{center.anydesk_id || "—"}</td>
                    <td className="px-4 py-4">{center.rustdesk_id || "—"}</td>
                    <td className="px-4 py-4">
                      <div className="flex gap-2">
                        <Button asChild size="icon" variant="ghost"><Link to={`/health-centers/${center.id}`}><ExternalLink className="h-4 w-4" /></Link></Button>
                        <Button asChild size="icon" variant="ghost"><Link to="/monitoring"><Wifi className="h-4 w-4" /></Link></Button>
                        <Button asChild size="icon" variant="ghost"><Link to="/replication-control"><ShieldAlert className="h-4 w-4" /></Link></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}
