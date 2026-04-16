import type { Alert, CloudStatus, HealthCenter } from "@/lib/types";

const STORAGE_KEY = "replication_action_log_v1";

export type ActionType = "auto_heal" | "restart" | "repair" | "resolve";
export type ActionStatus = "success" | "failed" | "pending";

export interface ReplicationActionLogEntry {
  id: string;
  channelName?: string | null;
  centerId?: string | null;
  centerName?: string | null;
  databaseName?: string | null;
  action: ActionType;
  status: ActionStatus;
  message: string;
  createdAt: string;
}

export interface ReplicationRecommendation {
  centerId: string;
  centerName: string;
  databaseName: string;
  channelName?: string | null;
  severity: "critical" | "warning" | "info";
  issue: string;
  suggestedAction: ActionType | "inspect";
  details: string;
}

export interface HealingSnapshotReport {
  generatedAt: string;
  totalCenters: number;
  criticalCenters: number;
  warningCenters: number;
  activeAlerts: number;
  criticalAlerts: number;
  cloudStatus?: string;
  recommendations: ReplicationRecommendation[];
  recentActions: ReplicationActionLogEntry[];
}

export function getReplicationActionLog(): ReplicationActionLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addReplicationActionLog(entry: Omit<ReplicationActionLogEntry, "id" | "createdAt">) {
  if (typeof window === "undefined") return;
  const next: ReplicationActionLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  const current = getReplicationActionLog();
  const updated = [next, ...current].slice(0, 250);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
}

export function clearReplicationActionLog() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
}

export function buildRecommendations(centers: HealthCenter[], alerts: Alert[]): ReplicationRecommendation[] {
  const activeAlertsByCenter = new Map<string, Alert[]>();
  for (const alert of alerts.filter((a) => !a.resolved_at)) {
    const list = activeAlertsByCenter.get(alert.center_id) ?? [];
    list.push(alert);
    activeAlertsByCenter.set(alert.center_id, list);
  }

  const recommendations: ReplicationRecommendation[] = [];

  centers.forEach((center) => {
    const rep = center.replication;
    const centerAlerts = activeAlertsByCenter.get(center.id) ?? [];
    const criticalAlert = centerAlerts.find((a) => a.severity === "critical");
    const lag = rep?.seconds_behind ?? null;
    const channelName = center.replication_channel || rep?.channel_name || center.database_name;

    if (center.internet_status === "offline" || center.status === "offline") {
      recommendations.push({
        centerId: center.id,
        centerName: center.name,
        databaseName: center.database_name,
        channelName,
        severity: "critical",
        issue: "Source unreachable",
        suggestedAction: "inspect",
        details: "Local server appears offline or internet is unavailable. Guardian can retry later, but the site likely needs network or power recovery.",
      });
      return;
    }

    if (rep && (rep.io_running !== "Yes" || rep.sql_running !== "Yes")) {
      const errorMessage = rep.last_sql_error || rep.last_io_error || criticalAlert?.message || "Replication threads are not both healthy.";
      recommendations.push({
        centerId: center.id,
        centerName: center.name,
        databaseName: center.database_name,
        channelName,
        severity: criticalAlert ? "critical" : "warning",
        issue: "Replication stopped or partial",
        suggestedAction: rep.sql_running !== "Yes" ? "auto_heal" : "restart",
        details: errorMessage,
      });
      return;
    }

    if (typeof lag === "number" && lag > 300) {
      recommendations.push({
        centerId: center.id,
        centerName: center.name,
        databaseName: center.database_name,
        channelName,
        severity: lag > 1800 ? "critical" : "warning",
        issue: "High replication lag",
        suggestedAction: "restart",
        details: `Replica is behind by ${lag} seconds.`,
      });
      return;
    }

    if (center.drift_detected) {
      recommendations.push({
        centerId: center.id,
        centerName: center.name,
        databaseName: center.database_name,
        channelName,
        severity: "critical",
        issue: "Schema drift detected",
        suggestedAction: "auto_heal",
        details: "The center is reporting schema/data drift. A reseed or auto-heal workflow is recommended.",
      });
      return;
    }

    if (criticalAlert) {
      recommendations.push({
        centerId: center.id,
        centerName: center.name,
        databaseName: center.database_name,
        channelName,
        severity: "critical",
        issue: criticalAlert.type,
        suggestedAction: criticalAlert.channel_name ? "auto_heal" : "inspect",
        details: criticalAlert.message,
      });
    }
  });

  return recommendations.sort((a, b) => {
    const sevRank = { critical: 0, warning: 1, info: 2 };
    return sevRank[a.severity] - sevRank[b.severity] || a.centerName.localeCompare(b.centerName);
  });
}

export function buildHealingSnapshot(
  centers: HealthCenter[],
  alerts: Alert[],
  cloudStatus?: CloudStatus | null,
): HealingSnapshotReport {
  const recommendations = buildRecommendations(centers, alerts);
  const recentActions = getReplicationActionLog().slice(0, 20);
  return {
    generatedAt: new Date().toISOString(),
    totalCenters: centers.length,
    criticalCenters: recommendations.filter((r) => r.severity === "critical").length,
    warningCenters: recommendations.filter((r) => r.severity === "warning").length,
    activeAlerts: alerts.filter((a) => !a.resolved_at).length,
    criticalAlerts: alerts.filter((a) => !a.resolved_at && a.severity === "critical").length,
    cloudStatus: cloudStatus?.server_status,
    recommendations,
    recentActions,
  };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportHealingSnapshot(report: HealingSnapshotReport) {
  downloadBlob(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8;" }),
    `replication-healing-report-${report.generatedAt.slice(0, 10)}.json`,
  );
}
