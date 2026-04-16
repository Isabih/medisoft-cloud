import type { CenterLive, HealthCenter, ReplicationStatus } from "@/lib/types";

export type HealthMark = "excellent" | "good" | "normal" | "bad" | "risk";

export const normalizeBinaryStatus = (value: unknown, onlineLabel = "online", offlineLabel = "offline") => {
  if (typeof value === "boolean") return value ? onlineLabel : offlineLabel;
  const text = String(value ?? "").trim().toLowerCase();
  if (["on", "yes", "true", "online", "running", "ok", "healthy", "connected", "success"].includes(text)) return onlineLabel;
  if (["off", "no", "false", "offline", "stopped", "failed", "error", "disconnected"].includes(text)) return offlineLabel;
  return "unknown";
};

export const normalizeIoSql = (value: unknown): "ON" | "OFF" | "UNKNOWN" => {
  const text = String(value ?? "").trim().toLowerCase();
  if (["on", "yes", "true", "running"].includes(text)) return "ON";
  if (["off", "no", "false", "stopped"].includes(text)) return "OFF";
  return "UNKNOWN";
};

export const formatAgo = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const diffMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMinutes < 1) return "just now";
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  if (diffMinutes < 1440) return `${Math.floor(diffMinutes / 60)}h ago`;
  return `${Math.floor(diffMinutes / 1440)}d ago`;
};

export const replicationLabel = (mode?: string | null, io?: unknown, sql?: unknown) => {
  const ioStatus = normalizeIoSql(io);
  const sqlStatus = normalizeIoSql(sql);
  const modeText = String(mode ?? "").toLowerCase();

  if (modeText === "none") return "N/A";
  if (ioStatus === "ON" && sqlStatus === "ON") return "Running";
  if (ioStatus === "UNKNOWN" && sqlStatus === "UNKNOWN") return modeText === "source" ? "Source" : "Unknown";
  if (ioStatus === "OFF" || sqlStatus === "OFF") return "Stopped";
  return "Partial";
};

export const deriveCenterStatus = (internet: unknown, mysql: unknown, cloud: unknown) => {
  const internetStatus = normalizeBinaryStatus(internet);
  const mysqlStatus = normalizeBinaryStatus(mysql);
  const cloudStatus = normalizeBinaryStatus(cloud, "ok", "failed");

  if (internetStatus === "online" && mysqlStatus === "online" && cloudStatus === "ok") return "online" as const;
  if (mysqlStatus === "offline" || cloudStatus === "failed") return "offline" as const;
  return "partial" as const;
};

export const computeHealthMark = (params: {
  status?: string | null;
  internet?: unknown;
  mysql?: unknown;
  io?: unknown;
  sql?: unknown;
  cpu?: number | null;
  ram?: number | null;
  disk?: number | null;
  risk?: number | null;
}) => {
  const status = params.status || deriveCenterStatus(params.internet, params.mysql, "ok");
  const internet = normalizeBinaryStatus(params.internet);
  const mysql = normalizeBinaryStatus(params.mysql);
  const io = normalizeIoSql(params.io);
  const sql = normalizeIoSql(params.sql);
  const cpu = Number(params.cpu ?? 0);
  const ram = Number(params.ram ?? 0);
  const disk = Number(params.disk ?? 0);
  const risk = Number(params.risk ?? 0);

  let penalty = 0;
  if (status === "offline") penalty += 45;
  else if (status === "partial") penalty += 20;

  if (internet !== "online") penalty += 15;
  if (mysql !== "online") penalty += 25;
  if (io === "OFF") penalty += 10;
  if (sql === "OFF") penalty += 15;
  if (cpu > 90) penalty += 12; else if (cpu > 80) penalty += 7;
  if (ram > 90) penalty += 12; else if (ram > 80) penalty += 7;
  if (disk > 95) penalty += 18; else if (disk > 90) penalty += 10; else if (disk > 80) penalty += 4;
  penalty += Math.round(risk * 0.3);

  if (penalty <= 10) return "excellent" as HealthMark;
  if (penalty <= 22) return "good" as HealthMark;
  if (penalty <= 40) return "normal" as HealthMark;
  if (penalty <= 65) return "bad" as HealthMark;
  return "risk" as HealthMark;
};

export const healthMarkStyles: Record<HealthMark, string> = {
  excellent: "bg-emerald-100 text-emerald-700 border-emerald-200",
  good: "bg-green-100 text-green-700 border-green-200",
  normal: "bg-cyan-100 text-cyan-700 border-cyan-200",
  bad: "bg-amber-100 text-amber-700 border-amber-200",
  risk: "bg-red-100 text-red-700 border-red-200",
};

export const buildAiSuggestions = (center: Partial<CenterLive & HealthCenter> & { replication?: Partial<ReplicationStatus> }) => {
  const suggestions: string[] = [];
  if (normalizeBinaryStatus(center.internet_status) !== "online") suggestions.push("Check router, WAN uplink, and DNS reachability from the local server.");
  if (normalizeBinaryStatus(center.mysql_status) !== "online") suggestions.push("Restart MySQL locally, verify the monitor account, and confirm the expected database is reachable.");
  const io = normalizeIoSql(center.replication?.io_running ?? center.replica_io ?? (center as any).io_running);
  const sql = normalizeIoSql(center.replication?.sql_running ?? center.replica_sql ?? (center as any).sql_running);
  if (io === "OFF" || sql === "OFF") suggestions.push("Run the repair flow for this channel, then inspect the latest IO/SQL error message before restarting replication.");
  const lag = Number(center.replication?.seconds_behind ?? center.seconds_behind ?? 0);
  if (lag > 300) suggestions.push("Replication lag is high. Check network latency, source load, and any long-running transactions.");
  if (Number(center.disk_usage ?? 0) > 90) suggestions.push("Disk usage is critically high. Free space or rotate logs before replication stops.");
  if (Number(center.ram_usage ?? 0) > 85) suggestions.push("RAM pressure is high. Review MySQL buffers and local process usage.");
  if (!suggestions.length) suggestions.push("System looks stable. Keep monitoring heartbeat freshness, replication state, and backup freshness.");
  return suggestions;
};
