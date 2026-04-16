import { useQuery } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader } from "@/components/DashboardWidgets";
import { fetchHealingRuns } from "@/lib/api";
import type { HealingRun } from "@/lib/types";

export default function ReplicationRepairPage() {
  const { data: runs = [] } = useQuery<HealingRun[]>({ queryKey: ["healing-runs"], queryFn: async () => (await fetchHealingRuns()).data, refetchInterval: 30000 });

  return (
    <DashboardLayout>
      <PageHeader title="Repair Log" subtitle="Step-by-step healing log for debugging backend integration and guardian workflows." />
      <div className="space-y-4">
        {runs.map((run) => (
          <div key={run.id} className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{run.center_name}</h2>
                <p className="text-sm text-muted-foreground">{run.channel_name} • {run.action.replaceAll("_", " ")} • {run.trigger}</p>
              </div>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold uppercase tracking-wide">{run.status}</span>
            </div>
            <div className="space-y-3">
              {run.steps.map((step) => (
                <div key={step.id} className="rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold">{step.title}</span><span className="text-xs uppercase text-muted-foreground">{step.status}</span></div>
                  <p className="mt-1 text-sm text-muted-foreground">{step.detail}</p>
                  <div className="mt-2 text-xs text-muted-foreground">{new Date(step.timestamp).toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </DashboardLayout>
  );
}
