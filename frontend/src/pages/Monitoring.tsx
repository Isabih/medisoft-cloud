import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader, StatusBadge } from "@/components/DashboardWidgets";
import {
  fetchCentersLive,
  fetchHealthCenter,
  fetchMetricsHistory,
  fetchReplicationHistory,
  triggerGuardianFullRepair,
  triggerReplicationAutoHeal,
  triggerReplicationRestart,
} from "@/lib/api";
import type { CenterLive, HealthCenter } from "@/lib/types";
import { Activity, AlertTriangle, Bot, Database, RefreshCw, Search, ShieldAlert, Wifi } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildAiSuggestions, formatAgo, healthMarkStyles } from "@/lib/monitoring-utils";
import { toast } from "sonner";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const card = "rounded-2xl border bg-card p-5 shadow-sm";

const statusText = (center: CenterLive) => ({
  replica: center.replication_label ?? "Unknown",
  heartbeat: formatAgo(center.last_seen),
});

const buildChartRows = (center?: HealthCenter, metrics?: any, replicationHistory?: any[]) => {
  const rows = Array.isArray(metrics?.history) ? metrics.history : [];
  if (rows.length) {
    return rows.slice(-12).map((item: any, idx: number) => ({
      time: item.time || item.timestamp || item.date || `${idx}`,
      cpu: Number(item.cpu_usage ?? item.cpu ?? center?.cpu_usage ?? 0),
      ram: Number(item.ram_usage ?? item.ram ?? center?.ram_usage ?? 0),
      disk: Number(item.disk_usage ?? item.disk ?? center?.disk_usage ?? 0),
      lag: Number(item.seconds_behind ?? item.lag ?? 0),
    }));
  }
  if (Array.isArray(replicationHistory) && replicationHistory.length) {
    return replicationHistory.slice(0, 12).reverse().map((item: any, idx: number) => ({
      time: item.checked_at ? new Date(item.checked_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : `${idx}`,
      cpu: Number(center?.cpu_usage ?? 0),
      ram: Number(center?.ram_usage ?? 0),
      disk: Number(center?.disk_usage ?? 0),
      lag: Number(item.seconds_behind ?? 0),
    }));
  }
  return Array.from({ length: 6 }).map((_, idx) => ({
    time: `${idx + 1}h`,
    cpu: Number(center?.cpu_usage ?? 0),
    ram: Number(center?.ram_usage ?? 0),
    disk: Number(center?.disk_usage ?? 0),
    lag: Number(center?.replication?.seconds_behind ?? 0),
  }));
};

export default function MonitoringPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const { data: centers = [] } = useQuery<CenterLive[]>({
    queryKey: ["centers-live"],
    queryFn: async () => (await fetchCentersLive()).data,
    refetchInterval: 30000,
  });

  const [selectedId, setSelectedId] = useState<string>("");
  useEffect(() => {
    if (!selectedId && centers[0]?.center_id) setSelectedId(centers[0].center_id);
  }, [centers, selectedId]);

  const filtered = useMemo(() => centers.filter((center) => {
    const q = search.trim().toLowerCase();
    return !q || [center.name, center.database_name, center.foss_id, center.province, center.district].join(" ").toLowerCase().includes(q);
  }), [centers, search]);

  const selectedLive = filtered.find((c) => c.center_id === selectedId) || centers.find((c) => c.center_id === selectedId) || filtered[0];
  const { data: center } = useQuery<HealthCenter>({ queryKey: ["health-center", selectedLive?.center_id], queryFn: async () => (await fetchHealthCenter(selectedLive!.center_id)).data, enabled: !!selectedLive?.center_id, refetchInterval: 30000 });
  const { data: metrics } = useQuery<any>({ queryKey: ["metrics-history", selectedLive?.center_id], queryFn: async () => (await fetchMetricsHistory(selectedLive!.center_id)).data, enabled: !!selectedLive?.center_id, refetchInterval: 60000 });
  const { data: replicationHistory = [] } = useQuery<any[]>({ queryKey: ["replication-history", selectedLive?.center_id], queryFn: async () => (await fetchReplicationHistory(selectedLive!.center_id)).data, enabled: !!selectedLive?.center_id, refetchInterval: 60000 });

  const selected = center || (selectedLive ? ({ ...selectedLive, id: selectedLive.center_id, replication: { io_running: selectedLive.replica_io, sql_running: selectedLive.replica_sql, seconds_behind: selectedLive.seconds_behind, last_io_error: "", last_sql_error: "", checked_at: selectedLive.last_seen } } as unknown as HealthCenter) : undefined);
  const chartRows = buildChartRows(selected, metrics, replicationHistory);
  const aiSuggestions = buildAiSuggestions(selected || {});

  const actionMutation = useMutation({
    mutationFn: async (action: "restart" | "heal" | "repair") => {
      const channel = selected?.replication_channel || selected?.replication?.channel_name;
      if (!channel) throw new Error("No replication channel configured");
      if (action === "restart") return triggerReplicationRestart(channel);
      if (action === "heal") return triggerReplicationAutoHeal(channel);
      return triggerGuardianFullRepair(channel);
    },
    onSuccess: () => {
      toast.success("Repair action sent.");
      queryClient.invalidateQueries({ queryKey: ["centers-live"] });
      queryClient.invalidateQueries({ queryKey: ["health-center", selected?.id] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to trigger repair action."),
  });

  const totalServers = centers.length;
  const onlineServers = centers.filter((center) => center.status === "online").length;
  const partialServers = centers.filter((center) => center.status === "partial").length;
  const offlineServers = centers.filter((center) => center.status === "offline").length;

  return (
    <DashboardLayout>
      <PageHeader title="Local Server Monitoring" subtitle="Real-time health center server monitoring with deep per-center drill-down, repair actions, and AI suggestions." />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className={card}><div className="mb-2 flex items-center gap-2"><Database className="h-4 w-4 text-primary" /><span className="font-semibold">Total Servers</span></div><div className="text-3xl font-bold">{totalServers}</div></div>
        <div className={card}><div className="mb-2 flex items-center gap-2"><Wifi className="h-4 w-4 text-success" /><span className="font-semibold">Online</span></div><div className="text-3xl font-bold text-success">{onlineServers}</div></div>
        <div className={card}><div className="mb-2 flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" /><span className="font-semibold">Partial</span></div><div className="text-3xl font-bold text-warning">{partialServers}</div></div>
        <div className={card}><div className="mb-2 flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-destructive" /><span className="font-semibold">Offline / Drift</span></div><div className="text-3xl font-bold text-destructive">{offlineServers}</div></div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[420px,1fr]">
        <section className={card}>
          <div className="mb-4 flex items-center gap-2"><Database className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Select Local Server</h2></div>
          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search center, database, FOSA ID, province, district" className="w-full rounded-xl border bg-background px-10 py-3 text-sm outline-none ring-primary/30 transition focus:ring-2" />
          </div>
          <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
            {filtered.map((item) => {
              const active = item.center_id === selectedLive?.center_id;
              const status = statusText(item);
              return (
                <button key={item.center_id} type="button" onClick={() => setSelectedId(item.center_id)} className={cn("w-full rounded-2xl border px-4 py-3 text-left transition", active ? "border-primary bg-primary/5" : "hover:bg-muted/40") }>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold">{item.name}</div>
                      <div className="font-mono text-sm text-muted-foreground">{item.database_name}</div>
                      <div className="text-xs text-muted-foreground">FOSS ID: {item.foss_id}</div>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{status.heartbeat}</span>
                    <span>{status.replica}</span>
                    <span className={cn("capitalize", item.health_mark && healthMarkStyles[item.health_mark])}>{item.health_mark}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className={card}>
          {!selected ? (
            <div className="flex h-full min-h-[540px] items-center justify-center text-muted-foreground">Select a local server from the left to view live monitoring details</div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <h2 className="text-2xl font-bold">{selected.name}</h2>
                    <StatusBadge status={selected.status} />
                    <span className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold capitalize", healthMarkStyles[selected.health_mark ?? "normal"])}>{selected.health_mark ?? "normal"}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{selected.district}, {selected.province} • {selected.database_name} • FOSA {selected.foss_id}</p>
                  <p className="mt-1 text-sm text-muted-foreground">Last updated {formatAgo(selected.last_seen)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => actionMutation.mutate("restart")} disabled={actionMutation.isPending}><RefreshCw className="mr-2 h-4 w-4" />Restart</Button>
                  <Button variant="outline" onClick={() => actionMutation.mutate("heal")} disabled={actionMutation.isPending}><Bot className="mr-2 h-4 w-4" />Auto Heal</Button>
                  <Button onClick={() => actionMutation.mutate("repair")} disabled={actionMutation.isPending}><ShieldAlert className="mr-2 h-4 w-4" />Repair</Button>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Internet</div><div className={cn("mt-1 text-lg font-semibold capitalize", selected.internet_status === "online" ? "text-success" : selected.internet_status === "unknown" ? "text-muted-foreground" : "text-destructive")}>{selected.internet_status}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">MySQL</div><div className={cn("mt-1 text-lg font-semibold capitalize", selected.mysql_status === "online" ? "text-success" : selected.mysql_status === "unknown" ? "text-muted-foreground" : "text-destructive")}>{selected.mysql_status}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Replication</div><div className={cn("mt-1 text-lg font-semibold", selected.replication_label === "Running" ? "text-success" : selected.replication_label === "Stopped" ? "text-destructive" : "text-muted-foreground")}>{selected.replication_label}</div><div className="text-xs text-muted-foreground">Mode {selected.replication_mode ?? selected.replication?.replication_mode ?? "unknown"}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">IO / SQL</div><div className="mt-1 text-lg font-semibold">{selected.replication?.io_running ?? "UNKNOWN"} / {selected.replication?.sql_running ?? "UNKNOWN"}</div><div className="text-xs text-muted-foreground">Lag {selected.replication?.seconds_behind == null ? "—" : `${selected.replication.seconds_behind}s`}</div></div>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border p-4"><div className="mb-2 flex justify-between text-sm"><span>CPU</span><span>{selected.cpu_usage ?? 0}%</span></div><Progress value={selected.cpu_usage ?? 0} className="h-2" /></div>
                <div className="rounded-xl border p-4"><div className="mb-2 flex justify-between text-sm"><span>RAM</span><span>{selected.ram_usage ?? 0}%</span></div><Progress value={selected.ram_usage ?? 0} className="h-2" /></div>
                <div className="rounded-xl border p-4"><div className="mb-2 flex justify-between text-sm"><span>Disk</span><span>{selected.disk_usage ?? 0}%</span></div><Progress value={selected.disk_usage ?? 0} className="h-2" /></div>
              </div>

              <div className="grid gap-6 xl:grid-cols-[1.2fr,1fr]">
                <div className="rounded-2xl border p-4">
                  <div className="mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-primary" /><h3 className="font-semibold">Hourly Health / Sync Trend</h3></div>
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartRows}>
                        <XAxis dataKey="time" hide={false} />
                        <YAxis hide={false} domain={[0, 100]} />
                        <Tooltip />
                        <Line type="monotone" dataKey="cpu" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="ram" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="disk" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">Use this trend to compare how the site behaved during recent reporting periods.</div>
                </div>

                <div className="rounded-2xl border p-4">
                  <div className="mb-3 flex items-center gap-2"><Bot className="h-4 w-4 text-primary" /><h3 className="font-semibold">AI Repair Suggestions</h3></div>
                  <div className="space-y-3">
                    {aiSuggestions.map((item, idx) => (
                      <div key={idx} className="rounded-xl border bg-muted/30 p-3 text-sm">{item}</div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Last Updated</div><div className="mt-1 font-semibold">{selected.last_seen ? new Date(selected.last_seen).toLocaleString() : "—"}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Latest Local Time</div><div className="mt-1 font-semibold">{selected.comparison?.local_latest_time ? new Date(selected.comparison.local_latest_time).toLocaleString() : "—"}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Sync Freshness</div><div className="mt-1 font-semibold">{selected.comparison?.sync_freshness_minutes == null ? "—" : `${selected.comparison.sync_freshness_minutes} min`}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">AnyDesk</div><div className="mt-1 font-semibold">{selected.anydesk_id || "—"}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">RustDesk</div><div className="mt-1 font-semibold">{selected.rustdesk_id || "—"}</div></div>
                <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Contacts</div><div className="mt-1 text-sm">{selected.phone_contact_1 || "Primary"}: {selected.phone_number_1 || "—"}</div><div className="text-sm">{selected.phone_contact_2 || "Secondary"}: {selected.phone_number_2 || "—"}</div></div>
              </div>

              <div className="rounded-2xl border p-4">
                <div className="mb-3 font-semibold">Last Replication Errors</div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3"><div className="text-xs text-muted-foreground">IO Error</div><div className="mt-1 text-sm">{selected.replication?.last_io_error || "No IO error"}</div></div>
                  <div className="rounded-xl border border-warning/20 bg-warning/5 p-3"><div className="text-xs text-muted-foreground">SQL Error</div><div className="mt-1 text-sm">{selected.replication?.last_sql_error || "No SQL error"}</div></div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
