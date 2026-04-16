import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader, StatusBadge, SummaryCard } from "@/components/DashboardWidgets";
import { fetchActiveAlerts, fetchCentersLive, fetchCloudStatus, fetchDashboardKPIs, fetchHealingSummary, fetchMonitoredDatabases } from "@/lib/api";
import type { Alert, CenterLive, CloudStatus, DashboardKPIs, MonitoredDatabase, ReportSnapshot } from "@/lib/types";
import { Activity, AlertTriangle, Building2, Cpu, Database, ExternalLink, HardDrive, LifeBuoy, RefreshCw, ShieldAlert, Wifi } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LIVE_QUERY_OPTIONS } from "@/lib/query";
import { formatAgo, healthMarkStyles } from "@/lib/monitoring-utils";

const resourceTone = (value: number) => value > 90 ? "text-destructive" : value > 80 ? "text-warning" : "text-success";
const statusTone = (value: string) => value === "ok" || value === "online" ? "text-success" : value === "failed" || value === "offline" ? "text-destructive" : "text-warning";

function ResourceStrip({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className={cn("font-semibold", resourceTone(value))}>{value}%</span>
      </div>
      <Progress value={value} className="h-2" />
    </div>
  );
}

function MiniStatus({ label, value, good = "online" }: { label: string; value: string; good?: string }) {
  const ok = value === good || (good === "ok" && value === "ok");
  return <span className={cn("inline-flex items-center gap-1 text-xs font-medium", ok ? "text-success" : value === "unknown" ? "text-muted-foreground" : "text-destructive")}>{label}: {value}</span>;
}

export default function DashboardPage() {
  const { data: centers = [] } = useQuery<CenterLive[]>({ queryKey: ["centers-live"], queryFn: async () => (await fetchCentersLive()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });
  const { data: kpis } = useQuery<DashboardKPIs>({ queryKey: ["dashboard-kpis"], queryFn: async () => (await fetchDashboardKPIs()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });
  const { data: cloud } = useQuery<CloudStatus>({ queryKey: ["cloud-status"], queryFn: async () => (await fetchCloudStatus()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });
  const { data: alerts = [] } = useQuery<Alert[]>({ queryKey: ["alerts-active"], queryFn: async () => (await fetchActiveAlerts()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });
  const { data: monitored = [] } = useQuery<MonitoredDatabase[]>({ queryKey: ["monitored-databases"], queryFn: async () => (await fetchMonitoredDatabases()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });
  const { data: healingSummary } = useQuery<ReportSnapshot>({ queryKey: ["healing-summary"], queryFn: async () => (await fetchHealingSummary()).data, ...LIVE_QUERY_OPTIONS, refetchInterval: 30000 });

  const topRisk = useMemo(() => [...centers].sort((a, b) => b.risk_score - a.risk_score).slice(0, 5), [centers]);
  const degraded = monitored.filter((db) => db.replica_status !== "ok" || db.drift_detected);
  const criticalAlerts = alerts.filter((alert) => alert.severity === "critical");

  return (
    <DashboardLayout>
      <PageHeader
        title="Global Operations Dashboard"
        subtitle="One live view for health-center status, replication health, support contacts, healing activity, and central server state."
      >
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link to="/reports">Operational Report</Link></Button>
          <Button asChild><Link to="/replication-control">Open Healing Center</Link></Button>
        </div>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <SummaryCard title="Health Centers" value={kpis?.total_centers ?? centers.length} icon={<Building2 className="h-5 w-5" />} trend={`${kpis?.online ?? 0} online • ${kpis?.partial ?? 0} partial • ${kpis?.offline ?? 0} offline`} />
        <SummaryCard title="Critical Alerts" value={kpis?.critical_alerts ?? criticalAlerts.length} icon={<AlertTriangle className="h-5 w-5" />} trend={`${kpis?.warning_alerts ?? 0} warnings still open`} className="border-destructive/30" />
        <SummaryCard title="Healing Runs Today" value={healingSummary?.auto_heal_runs_today ?? 0} icon={<ShieldAlert className="h-5 w-5" />} trend={`${healingSummary?.pending_repairs ?? 0} repairs still pending`} />
        <SummaryCard title="SMS Sent Today" value={healingSummary?.sms_sent_today ?? 0} icon={<Wifi className="h-5 w-5" />} trend="Intouch notification activity" />
        <SummaryCard title="Lagging Centers" value={kpis?.high_lag_centers ?? 0} icon={<Database className="h-5 w-5" />} trend={`${degraded.length} channels need attention`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.8fr,1fr]">
        <section className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Currently Reporting Health Centers ({centers.length})</h2>
              <p className="text-sm text-muted-foreground">Internet, MySQL, IO/SQL, heartbeat freshness, backup freshness, and health mark in one table.</p>
            </div>
            <Button asChild variant="outline" size="sm"><Link to="/health-centers">All centers</Link></Button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="pb-3 pr-4">Center</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3 pr-4">Internet / MySQL</th>
                  <th className="pb-3 pr-4">Replication</th>
                  <th className="pb-3 pr-4">Heartbeat</th>
                  <th className="pb-3 pr-4">Backup</th>
                  <th className="pb-3 pr-4">Health</th>
                  <th className="pb-3 pr-4">CPU</th>
                  <th className="pb-3 pr-4">RAM</th>
                  <th className="pb-3">Disk</th>
                </tr>
              </thead>
              <tbody>
                {centers.map((center) => (
                  <tr key={center.center_id} className="border-b/60 align-top">
                    <td className="py-3 pr-4">
                      <Link to={`/health-centers/${center.center_id}`} className="font-semibold text-primary hover:underline">{center.name}</Link>
                      <div className="text-xs text-muted-foreground">{center.district}, {center.province}</div>
                      <div className="text-xs text-muted-foreground">{center.database_name} • FOSA {center.foss_id}</div>
                    </td>
                    <td className="py-3 pr-4"><StatusBadge status={center.status} /></td>
                    <td className="py-3 pr-4 min-w-[170px] space-y-1">
                      <MiniStatus label="Internet" value={center.internet_status} />
                      <MiniStatus label="MySQL" value={center.mysql_status} />
                      <MiniStatus label="Cloud" value={center.cloud_connection} good="ok" />
                    </td>
                    <td className="py-3 pr-4 min-w-[180px] space-y-1">
                      <div className={cn("font-medium", center.replication_label === "Running" ? "text-success" : center.replication_label === "Stopped" ? "text-destructive" : "text-muted-foreground")}>{center.replication_label}</div>
                      <div className="text-xs text-muted-foreground">Mode {center.replication_mode ?? "unknown"}</div>
                      <div className="text-xs">IO {center.replica_io} • SQL {center.replica_sql}</div>
                      <div className="text-xs text-muted-foreground">Lag {center.seconds_behind == null ? "—" : `${center.seconds_behind}s`}</div>
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-muted-foreground">{formatAgo(center.last_seen)}</td>
                    <td className="py-3 pr-4 text-xs">
                      <span className={cn(center.backup_status === "success" ? "text-success" : center.backup_status === "failed" ? "text-destructive" : "text-muted-foreground")}>{center.backup_status ?? "—"}</span>
                    </td>
                    <td className="py-3 pr-4">
                      <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold capitalize", healthMarkStyles[center.health_mark ?? "normal"])}>{center.health_mark ?? "normal"}</span>
                    </td>
                    <td className="py-3 pr-4"><ResourceStrip label="" value={center.cpu_usage} /></td>
                    <td className="py-3 pr-4"><ResourceStrip label="" value={center.ram_usage} /></td>
                    <td className="py-3"><ResourceStrip label="" value={center.disk_usage} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-6">
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2"><Cpu className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Cloud Server Status</h2></div>
            {cloud && (
              <>
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{cloud.server_name}</div>
                    <div className="text-xs text-muted-foreground">Updated {formatAgo(cloud.last_updated)}</div>
                  </div>
                  <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", statusTone(cloud.server_status), cloud.server_status === "online" ? "bg-success/10" : cloud.server_status === "offline" ? "bg-destructive/10" : "bg-warning/10")}>{cloud.server_status}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">API</div><div className={cn("font-semibold capitalize", statusTone(cloud.api_status))}>{cloud.api_status}</div></div>
                  <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Database</div><div className={cn("font-semibold capitalize", statusTone(cloud.database_status))}>{cloud.database_status}</div></div>
                  <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Internet</div><div className={cn("font-semibold capitalize", statusTone(cloud.internet_status))}>{cloud.internet_status}</div></div>
                </div>
                <div className="mt-4 space-y-3">
                  <ResourceStrip label={`CPU (${cloud.cpu_cores} cores)`} value={cloud.cpu_usage} />
                  <ResourceStrip label={`RAM ${cloud.ram_used_gb}/${cloud.ram_total_gb} GB`} value={Math.round((cloud.ram_used_gb / cloud.ram_total_gb) * 100)} />
                  <ResourceStrip label={`Disk ${cloud.disk_used_gb}/${cloud.disk_total_gb} GB`} value={cloud.disk_percent} />
                </div>
              </>
            )}
          </section>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2"><LifeBuoy className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Immediate Action Queue</h2></div>
            <div className="space-y-3">
              {criticalAlerts.slice(0, 4).map((alert) => (
                <div key={alert.id} className="rounded-xl border border-destructive/20 bg-destructive/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">{alert.center_name}</div>
                      <div className="text-xs text-muted-foreground">{alert.message}</div>
                    </div>
                    <Button asChild size="sm" variant="outline"><Link to="/alerts">Open</Link></Button>
                  </div>
                </div>
              ))}
              {criticalAlerts.length === 0 && <p className="text-sm text-muted-foreground">No critical alerts right now.</p>}
            </div>
          </section>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr,1fr]">
        <section className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Highest Risk Centers</h2>
              <p className="text-sm text-muted-foreground">Support priority list with quick route into center details.</p>
            </div>
            <Button asChild variant="ghost" size="sm"><Link to="/monitoring">Live monitoring <ExternalLink className="ml-1 h-4 w-4" /></Link></Button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {topRisk.map((center) => (
              <Link key={center.center_id} to={`/health-centers/${center.center_id}`} className="rounded-xl border p-4 transition hover:border-primary/50 hover:bg-muted/30">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold">{center.name}</span>
                  <StatusBadge status={center.status} />
                </div>
                <div className="mb-2 flex flex-wrap gap-2">
                  <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold capitalize", healthMarkStyles[center.health_mark ?? "normal"])}>{center.health_mark ?? "normal"}</span>
                  <span className="text-xs text-muted-foreground">Risk {center.risk_score}%</span>
                </div>
                <div className="text-xs text-muted-foreground">Alerts {center.unresolved_alerts} • Backup {center.backup_status ?? "none"} • Replica {center.replication_label}</div>
                <div className="mt-3 grid gap-2">
                  <ResourceStrip label="CPU" value={center.cpu_usage} />
                  <ResourceStrip label="RAM" value={center.ram_usage} />
                  <ResourceStrip label="Disk" value={center.disk_usage} />
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2"><HardDrive className="h-4 w-4 text-primary" /><h2 className="text-lg font-semibold">Channels Requiring Repair</h2></div>
          <div className="space-y-3">
            {degraded.map((db) => (
              <div key={db.id} className="rounded-xl border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">{db.health_center_name}</div>
                    <div className="text-xs text-muted-foreground">{db.database_name}</div>
                  </div>
                  <span className={cn("rounded-full px-2 py-1 text-xs font-semibold", db.replica_status === "ok" ? "bg-success/10 text-success" : db.replica_status === "offline" ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning")}>{db.replica_status}</span>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">{db.drift_detected ? "Schema drift detected" : "Replication lag / restart required"} • Last checked {formatAgo(db.last_checked)}</div>
              </div>
            ))}
            {degraded.length === 0 && <p className="text-sm text-muted-foreground">All replica channels are healthy.</p>}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
