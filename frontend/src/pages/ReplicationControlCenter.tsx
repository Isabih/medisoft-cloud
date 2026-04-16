import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader, StatusBadge } from "@/components/DashboardWidgets";
import { fetchCentersLive, fetchHealingRuns, fetchHealingSummary, triggerGuardianFullRepair, triggerReplicationAutoHeal, triggerReplicationRestart } from "@/lib/api";
import type { CenterLive, HealingRun, ReportSnapshot } from "@/lib/types";
import { Bot, RefreshCw, ShieldAlert, Siren, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export default function ReplicationControlCenter() {
  const queryClient = useQueryClient();
  const { data: centers = [] } = useQuery<CenterLive[]>({ queryKey: ["centers-live"], queryFn: async () => (await fetchCentersLive()).data, refetchInterval: 30000 });
  const { data: runs = [] } = useQuery<HealingRun[]>({ queryKey: ["healing-runs"], queryFn: async () => (await fetchHealingRuns()).data, refetchInterval: 30000 });
  const { data: summary } = useQuery<ReportSnapshot>({ queryKey: ["healing-summary"], queryFn: async () => (await fetchHealingSummary()).data, refetchInterval: 30000 });

  const queue = useMemo(() => centers.filter((center) => center.status !== "online" || center.replica_io !== "Yes" || center.replica_sql !== "Yes" || (center.seconds_behind || 0) > 300), [centers]);
  const actionMutation = useMutation({
    mutationFn: async ({ action, channel }: { action: "restart" | "heal" | "repair"; channel: string }) => {
      if (action === "restart") return triggerReplicationRestart(channel);
      if (action === "heal") return triggerReplicationAutoHeal(channel);
      return triggerGuardianFullRepair(channel);
    },
    onSuccess: () => {
      toast.success("Healing action sent.");
      queryClient.invalidateQueries({ queryKey: ["healing-runs"] });
    },
    onError: () => toast.error("Failed to send healing action."),
  });

  return (
    <DashboardLayout>
      <PageHeader title="Healing Center" subtitle="One-click repair, healing queue, guardian report, and live action feed for every replication problem.">
        <div className="flex gap-2">
          <Button variant="outline"><RefreshCw className="mr-2 h-4 w-4" />Refresh Queue</Button>
          <Button><Siren className="mr-2 h-4 w-4" />Critical Response Mode</Button>
        </div>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border bg-card p-4 shadow-sm"><div className="mb-2 flex items-center gap-2"><Wrench className="h-4 w-4 text-primary" /><span className="font-semibold">Repair Queue</span></div><div className="text-3xl font-bold">{queue.length}</div></div>
        <div className="rounded-2xl border bg-card p-4 shadow-sm"><div className="mb-2 flex items-center gap-2"><Bot className="h-4 w-4 text-primary" /><span className="font-semibold">Auto-Heal Runs</span></div><div className="text-3xl font-bold">{summary?.auto_heal_runs_today ?? 0}</div></div>
        <div className="rounded-2xl border bg-card p-4 shadow-sm"><div className="mb-2 flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-primary" /><span className="font-semibold">Pending Repairs</span></div><div className="text-3xl font-bold">{summary?.pending_repairs ?? 0}</div></div>
        <div className="rounded-2xl border bg-card p-4 shadow-sm"><div className="mb-2 flex items-center gap-2"><Siren className="h-4 w-4 text-primary" /><span className="font-semibold">SMS Sent</span></div><div className="text-3xl font-bold">{summary?.sms_sent_today ?? 0}</div></div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.25fr,1fr]">
        <section className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="mb-4"><h2 className="text-lg font-semibold">Repair Queue</h2><p className="text-sm text-muted-foreground">Use restart for lightweight issues, auto-heal for guided repair, and full repair for reseed-level recovery.</p></div>
          <div className="space-y-4">
            {queue.map((center) => (
              <div key={center.center_id} className="rounded-xl border p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex items-center gap-2"><h3 className="font-semibold">{center.name}</h3><StatusBadge status={center.status} /></div>
                    <p className="text-sm text-muted-foreground">{center.database_name} • IO {center.replica_io} / SQL {center.replica_sql}</p>
                    <p className="text-xs text-muted-foreground">Lag {center.seconds_behind == null ? "—" : `${center.seconds_behind}s`} • Last seen {new Date(center.last_seen).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => actionMutation.mutate({ action: "restart", channel: center.replication_channel || center.database_name })}>Restart</Button>
                    <Button variant="outline" size="sm" onClick={() => actionMutation.mutate({ action: "heal", channel: center.replication_channel || center.database_name })}>Auto Heal</Button>
                    <Button size="sm" onClick={() => actionMutation.mutate({ action: "repair", channel: center.replication_channel || center.database_name })}>Full Repair</Button>
                  </div>
                </div>
              </div>
            ))}
            {queue.length === 0 && <div className="rounded-xl border p-6 text-center text-muted-foreground">No channels currently need repair.</div>}
          </div>
        </section>

        <section className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="mb-4"><h2 className="text-lg font-semibold">Healing Activity Report</h2><p className="text-sm text-muted-foreground">Live feedback from guardian, watchdog, and manual repair operations.</p></div>
          <div className="space-y-3">
            {runs.map((run) => (
              <div key={run.id} className="rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2"><span className="font-semibold">{run.center_name}</span><span className="text-xs uppercase text-muted-foreground">{run.status}</span></div>
                <p className="mt-1 text-sm text-muted-foreground">{run.summary}</p>
                <div className="mt-2 text-xs text-muted-foreground">{run.action.replaceAll("_", " ")} • Trigger {run.trigger} • {new Date(run.created_at).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
