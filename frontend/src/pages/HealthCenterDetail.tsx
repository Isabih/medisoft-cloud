import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader, StatusBadge } from "@/components/DashboardWidgets";
import { fetchAlertsByCenter, fetchBackupHistory, fetchCenterTimeline, fetchHealthCenter, fetchHealingRuns, fetchMetricsHistory, fetchReplicationHistory, triggerGuardianFullRepair, triggerReplicationAutoHeal, triggerReplicationRestart } from "@/lib/api";
import type { Alert, BackupRecord, HealthCenter, HealingRun, TimelineEvent } from "@/lib/types";
import { AlertTriangle, Bot, Clock3, Database, ExternalLink, LifeBuoy, Phone, RefreshCw, ShieldAlert, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { buildAiSuggestions, formatAgo, healthMarkStyles } from "@/lib/monitoring-utils";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const itemClass = "rounded-xl border bg-card p-4 shadow-sm";

function metricRows(center?: HealthCenter, metrics?: any, replicationHistory?: any[]) {
  if (Array.isArray(metrics?.history) && metrics.history.length) {
    return metrics.history.slice(-12).map((item: any, idx: number) => ({
      time: item.time || item.timestamp || item.date || `${idx}`,
      cpu: Number(item.cpu_usage ?? center?.cpu_usage ?? 0),
      ram: Number(item.ram_usage ?? center?.ram_usage ?? 0),
      disk: Number(item.disk_usage ?? center?.disk_usage ?? 0),
      lag: Number(item.seconds_behind ?? item.lag ?? center?.replication?.seconds_behind ?? 0),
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
}

export default function HealthCenterDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const { data: center } = useQuery<HealthCenter>({ queryKey: ["health-center", id], queryFn: async () => (await fetchHealthCenter(id)).data, enabled: !!id });
  const { data: alerts = [] } = useQuery<Alert[]>({ queryKey: ["alerts-center", id], queryFn: async () => (await fetchAlertsByCenter(id)).data, enabled: !!id });
  const { data: backups = [] } = useQuery<BackupRecord[]>({ queryKey: ["backups", id], queryFn: async () => (await fetchBackupHistory(id)).data, enabled: !!id });
  const { data: timeline = [] } = useQuery<TimelineEvent[]>({ queryKey: ["timeline", id], queryFn: async () => (await fetchCenterTimeline(id)).data, enabled: !!id });
  const { data: runs = [] } = useQuery<HealingRun[]>({ queryKey: ["healing-runs", id], queryFn: async () => (await fetchHealingRuns({ center_id: id })).data, enabled: !!id });
  const { data: metrics } = useQuery<any>({ queryKey: ["metrics-history", id], queryFn: async () => (await fetchMetricsHistory(id)).data, enabled: !!id });
  const { data: replicationHistory = [] } = useQuery<any[]>({ queryKey: ["replication-history", id], queryFn: async () => (await fetchReplicationHistory(id)).data, enabled: !!id });

  const actionMutation = useMutation({
    mutationFn: async (action: "restart" | "heal" | "repair") => {
      if (!center?.replication_channel) throw new Error("No replication channel configured");
      if (action === "restart") return triggerReplicationRestart(center.replication_channel);
      if (action === "heal") return triggerReplicationAutoHeal(center.replication_channel);
      return triggerGuardianFullRepair(center.replication_channel);
    },
    onSuccess: () => {
      toast.success("Repair action sent to backend/guardian endpoint.");
      queryClient.invalidateQueries({ queryKey: ["healing-runs"] });
    },
    onError: () => toast.error("Failed to trigger repair action."),
  });

  const latestRun = useMemo(() => runs[0], [runs]);
  const chartData = metricRows(center, metrics, replicationHistory);
  const suggestions = center?.ai_suggestions || buildAiSuggestions(center || {});
  if (!center) return <DashboardLayout><div className="rounded-2xl border bg-card p-8">Loading center details…</div></DashboardLayout>;

  return (
    <DashboardLayout>
      <PageHeader title={center.name} subtitle={`${center.district}, ${center.province} • Database ${center.database_name} • FOSA ${center.foss_id}`}>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => actionMutation.mutate("restart")} disabled={actionMutation.isPending}><RefreshCw className="mr-2 h-4 w-4" />Restart</Button>
          <Button variant="outline" onClick={() => actionMutation.mutate("heal")} disabled={actionMutation.isPending}><Bot className="mr-2 h-4 w-4" />Auto Heal</Button>
          <Button onClick={() => actionMutation.mutate("repair")} disabled={actionMutation.isPending}><ShieldAlert className="mr-2 h-4 w-4" />Repair</Button>
        </div>
      </PageHeader>

      <div className="grid gap-6 xl:grid-cols-[1.35fr,1fr]">
        <div className="space-y-6">
          <section className={itemClass}>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">Center Status</h2>
                <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold capitalize", healthMarkStyles[center.health_mark ?? "normal"])}>{center.health_mark ?? "normal"}</span>
              </div>
              <StatusBadge status={center.status} />
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl bg-muted/30 p-4"><div className="text-xs text-muted-foreground">Internet</div><div className={center.internet_status === "online" ? "text-success font-semibold" : "text-destructive font-semibold"}>{center.internet_status}</div></div>
              <div className="rounded-xl bg-muted/30 p-4"><div className="text-xs text-muted-foreground">MySQL</div><div className={center.mysql_status === "online" ? "text-success font-semibold" : "text-destructive font-semibold"}>{center.mysql_status}</div></div>
              <div className="rounded-xl bg-muted/30 p-4"><div className="text-xs text-muted-foreground">Cloud Connection</div><div className={center.cloud_connection === "ok" ? "text-success font-semibold" : "text-destructive font-semibold"}>{center.cloud_connection}</div></div>
              <div className="rounded-xl bg-muted/30 p-4"><div className="text-xs text-muted-foreground">Last Seen</div><div className="font-semibold">{formatAgo(center.last_seen)}</div></div>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Replication Channel</div><div className="font-semibold">{center.replication_channel || "—"}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Expected Sync Interval</div><div className="font-semibold">{center.expected_sync_interval} min</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Sync Freshness</div><div className="font-semibold">{center.comparison?.sync_freshness_minutes == null ? "—" : `${center.comparison.sync_freshness_minutes} min`}</div></div>
            </div>
          </section>

          <section className={itemClass}>
            <div className="mb-4 flex items-center gap-2"><Database className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Replication Detail</h2></div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Mode</div><div className="text-lg font-semibold capitalize">{center.replication?.replication_mode || center.replication_mode || "unknown"}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">IO Thread</div><div className="text-lg font-semibold">{center.replication?.io_running || "Unknown"}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">SQL Thread</div><div className="text-lg font-semibold">{center.replication?.sql_running || "Unknown"}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Seconds Behind</div><div className="text-lg font-semibold">{center.replication?.seconds_behind == null ? "—" : `${center.replication.seconds_behind}s`}</div></div>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div><div className="mb-1 flex justify-between text-xs"><span>CPU</span><span>{center.cpu_usage ?? 0}%</span></div><Progress value={center.cpu_usage ?? 0} className="h-2" /></div>
              <div><div className="mb-1 flex justify-between text-xs"><span>RAM</span><span>{center.ram_usage ?? 0}%</span></div><Progress value={center.ram_usage ?? 0} className="h-2" /></div>
              <div><div className="mb-1 flex justify-between text-xs"><span>Disk</span><span>{center.disk_usage ?? 0}%</span></div><Progress value={center.disk_usage ?? 0} className="h-2" /></div>
            </div>
            <div className="mt-4 h-[260px] rounded-xl border p-3">
              <div className="mb-3 flex items-center justify-between"><div className="font-semibold">Health / Sync Trend</div><div className="text-xs text-muted-foreground">Recent reporting periods</div></div>
              <ResponsiveContainer width="100%" height="88%">
                <LineChart data={chartData}>
                  <XAxis dataKey="time" />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Line type="monotone" dataKey="cpu" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="ram" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="disk" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 grid gap-4">
              <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Last IO Error</div><div className="mt-1 text-sm">{center.replication?.last_io_error || "No IO error"}</div></div>
              <div className="rounded-xl border border-warning/20 bg-warning/5 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Last SQL Error</div><div className="mt-1 text-sm">{center.replication?.last_sql_error || "No SQL error"}</div></div>
            </div>
          </section>

          <section className={itemClass}>
            <div className="mb-4 flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Alerts & Timeline</h2></div>
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="space-y-3">
                {alerts.length === 0 && <p className="text-sm text-muted-foreground">No active alerts for this center.</p>}
                {alerts.map((alert) => (
                  <div key={alert.id} className="rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-2"><span className="font-semibold">{alert.type.replaceAll("_", " ")}</span><span className="text-xs uppercase text-muted-foreground">{alert.severity}</span></div>
                    <p className="mt-1 text-sm text-muted-foreground">{alert.message}</p>
                    {alert.recommended_action && <p className="mt-2 text-xs font-medium text-primary">Recommended: {alert.recommended_action}</p>}
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                {timeline.map((event) => (
                  <div key={event.id} className="rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-2"><span className="font-semibold">{event.type}</span><span className="text-xs text-muted-foreground">{new Date(event.timestamp).toLocaleString()}</span></div>
                    <p className="mt-1 text-sm text-muted-foreground">{event.message}</p>
                    {event.actor && <p className="mt-2 text-xs text-muted-foreground">Actor: {event.actor}</p>}
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className={itemClass}>
            <div className="mb-4 flex items-center gap-2"><Phone className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Support Directory</h2></div>
            <div className="space-y-3 text-sm">
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">AnyDesk</div><div className="font-semibold">{center.anydesk_id || "—"}</div></div>
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">RustDesk</div><div className="font-semibold">{center.rustdesk_id || "—"}</div></div>
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Primary Contact</div><div className="font-semibold">{center.phone_contact_1 || "—"}</div><div>{center.phone_number_1 || "—"}</div></div>
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Secondary Contact</div><div className="font-semibold">{center.phone_contact_2 || "—"}</div><div>{center.phone_number_2 || "—"}</div></div>
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Latest Local Time</div><div className="font-semibold">{center.comparison?.local_latest_time ? new Date(center.comparison.local_latest_time).toLocaleString() : "—"}</div></div>
              <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Cloud Latest Time</div><div className="font-semibold">{center.comparison?.cloud_latest_time ? new Date(center.comparison.cloud_latest_time).toLocaleString() : "—"}</div></div>
            </div>
          </section>

          <section className={itemClass}>
            <div className="mb-4 flex items-center gap-2"><Clock3 className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Backups</h2></div>
            <div className="space-y-3">
              {backups.slice(0, 4).map((backup) => (
                <div key={backup.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold">{backup.date} {backup.time}</span><span className={backup.status === "success" ? "text-success" : "text-destructive"}>{backup.status}</span></div>
                  <div className="text-muted-foreground">{backup.file_name}</div>
                  <div className="text-xs text-muted-foreground">{backup.file_size_mb} MB • {backup.duration_seconds}s</div>
                </div>
              ))}
              {backups.length === 0 && <p className="text-sm text-muted-foreground">No backup reports yet.</p>}
            </div>
          </section>

          <section className={itemClass}>
            <div className="mb-4 flex items-center gap-2"><LifeBuoy className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">AI Repair Suggestions</h2></div>
            <div className="space-y-3">
              {suggestions.map((item, idx) => (
                <div key={idx} className="rounded-xl border p-3 text-sm">{item}</div>
              ))}
              {latestRun && (
                <div className="rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold">Latest Healing Activity</span><span className="text-xs uppercase text-muted-foreground">{latestRun.status}</span></div>
                  <p className="mt-1 text-sm text-muted-foreground">{latestRun.summary}</p>
                  <Button asChild variant="outline" className="mt-3 w-full"><Link to="/replication-control">Open Healing Center <ExternalLink className="ml-2 h-4 w-4" /></Link></Button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
