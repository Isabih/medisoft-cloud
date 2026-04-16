import axios from "axios";
import type {
  Alert,
  AppSettings,
  BackupRecord,
  CenterLive,
  CloudStatus,
  DailyReport,
  DashboardKPIs,
  DriftReport,
  HealthCenter,
  HealingRun,
  MonitoringOverview,
  MonitoredDatabase,
  RegisterHealthCenterPayload,
  ReplicationStatus,
  ReportSnapshot,
  TimelineEvent,
  UnregisteredDatabase,
} from "@/lib/types";
import {
  buildAiSuggestions,
  computeHealthMark,
  deriveCenterStatus,
  normalizeBinaryStatus,
  normalizeIoSql,
  replicationLabel,
} from "@/lib/monitoring-utils";

const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api/v1";

const getApiBaseUrl = () =>
  localStorage.getItem("api_base_url") || DEFAULT_API_BASE_URL;

const api = axios.create({
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl();

  const token = localStorage.getItem("auth_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem("auth_token");
      localStorage.removeItem("auth_user");
      window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

const normalizeBackupStatus = (value: unknown): CenterLive["backup_status"] => {
  const text = String(value ?? "").toLowerCase();
  if (["success", "ok", "healthy", "completed"].includes(text)) return "success";
  if (["failed", "error", "missing"].includes(text)) return "failed";
  if (!text || text === "null" || text === "undefined") return null;
  return "unknown";
};

const toReplication = (row: any): ReplicationStatus => ({
  channel_name:
    row?.replication?.channel_name ??
    row?.replication_channel ??
    row?.channel_name ??
    null,
  source_host:
    row?.replication?.source_host ??
    row?.source_host ??
    null,
  replication_mode:
    row?.replication?.replication_mode ??
    row?.replication_mode ??
    null,
  io_running: normalizeIoSql(
    row?.replication?.io_running ??
      row?.replication_io_running ??
      row?.replica_io ??
      row?.io_running
  ),
  sql_running: normalizeIoSql(
    row?.replication?.sql_running ??
      row?.replication_sql_running ??
      row?.replica_sql ??
      row?.sql_running
  ),
  seconds_behind:
    row?.replication?.seconds_behind ??
    row?.replication_lag_seconds ??
    row?.seconds_behind ??
    null,
  last_io_error:
    row?.replication?.last_io_error ??
    row?.last_io_error ??
    "",
  last_sql_error:
    row?.replication?.last_sql_error ??
    row?.last_sql_error ??
    "",
  checked_at:
    row?.replication?.checked_at ??
    row?.last_seen ??
    row?.last_refresh ??
    new Date().toISOString(),
  guardian_status:
    row?.replication?.guardian_status ??
    row?.guardian_status ??
    null,
  emergency: Boolean(row?.replication?.emergency ?? row?.emergency),
});

const normalizeCenterLive = (row: any): CenterLive => {
  const replication = toReplication(row);

  const internet_status = normalizeBinaryStatus(
    row.internet_status
  ) as CenterLive["internet_status"];

  const mysql_status = normalizeBinaryStatus(
    row.mysql_status
  ) as CenterLive["mysql_status"];

  const cloud_connection = normalizeBinaryStatus(
    row.cloud_connection,
    "ok",
    "failed"
  ) as CenterLive["cloud_connection"];

  const status =
    (row.status as CenterLive["status"]) ||
    deriveCenterStatus(internet_status, mysql_status, cloud_connection);

  const risk_score = Number(row.risk_score ?? 0);
  const cpu_usage = Number(row.cpu_usage ?? row.resources?.cpu_usage ?? 0);
  const ram_usage = Number(row.ram_usage ?? row.resources?.ram_usage ?? 0);
  const disk_usage = Number(row.disk_usage ?? row.resources?.disk_usage ?? 0);

  const health_mark =
    row.health_mark ??
    computeHealthMark({
      status,
      internet: internet_status,
      mysql: mysql_status,
      io: replication.io_running,
      sql: replication.sql_running,
      cpu: cpu_usage,
      ram: ram_usage,
      disk: disk_usage,
      risk: risk_score,
    });

  return {
    center_id: String(row.center_id ?? row.id ?? ""),
    name: row.name ?? row.center_name ?? "Unknown center",
    province: row.province ?? "—",
    district: row.district ?? "—",
    database_name: row.database_name ?? row.db_name ?? "—",
    foss_id: String(row.foss_id ?? "—"),
    replication_channel:
      row.replication_channel ?? replication.channel_name ?? null,
    status,
    internet_status,
    mysql_status,
    cloud_connection,
    last_seen:
      row.last_seen ??
      row.last_report_at ??
      row.reported_at ??
      new Date().toISOString(),
    last_report_at:
      row.last_report_at ??
      row.reported_at ??
      row.last_seen ??
      null,
    replica_io: replication.io_running,
    replica_sql: replication.sql_running,
    io_running: replication.io_running,
    sql_running: replication.sql_running,
    replication_mode:
      replication.replication_mode ??
      row.replication_mode ??
      null,
    replication_label: replicationLabel(
      replication.replication_mode,
      replication.io_running,
      replication.sql_running
    ),
    seconds_behind: replication.seconds_behind,
    last_backup: row.last_backup ?? null,
    backup_status: normalizeBackupStatus(
      row.backup_status ?? row.backup?.status ?? row.last_backup?.status
    ),
    cpu_usage,
    ram_usage,
    disk_usage,
    drift_detected: Boolean(row.drift_detected),
    risk_score,
    unresolved_alerts: Number(row.unresolved_alerts ?? 0),
    health_mark,
    health_score: Number(row.health_score ?? 0),
  };
};

const normalizeHealthCenter = (row: any): HealthCenter => {
  const live = normalizeCenterLive(row);
  const replication = toReplication(row);

  return {
    id: String(row.id ?? row.center_id ?? live.center_id),
    name: row.name ?? live.name,
    province: row.province ?? live.province,
    district: row.district ?? live.district,
    database_name: row.database_name ?? live.database_name,
    foss_id: String(row.foss_id ?? live.foss_id),
    replication_channel:
      row.replication_channel ?? live.replication_channel ?? null,
    registered_date:
      row.registered_date ??
      row.created_at ??
      new Date().toISOString(),
    expected_sync_interval: Number(row.expected_sync_interval ?? 15),
    last_seen: live.last_seen,
    last_sync: row.last_sync ?? row.last_seen ?? live.last_seen,
    last_failed_sync: row.last_failed_sync ?? null,
    status: live.status,
    internet_status: live.internet_status,
    mysql_status: live.mysql_status,
    cloud_connection: live.cloud_connection,
    data_size_mb: Number(row.data_size_mb ?? 0),
    risk_score: live.risk_score,
    health_mark: live.health_mark,
    success_rate: Number(row.success_rate ?? 0),
    avg_rows_per_sync: Number(row.avg_rows_per_sync ?? 0),
    avg_data_size_mb: Number(row.avg_data_size_mb ?? 0),
    has_real_foss_id: Boolean(row.has_real_foss_id ?? row.foss_id),
    orders_today: Number(row.orders_today ?? 0),
    last_backup: row.last_backup ?? null,
    replication,
    cpu_usage: live.cpu_usage,
    ram_usage: live.ram_usage,
    disk_usage: live.disk_usage,
    notes: row.notes ?? "",
    replication_mode: replication.replication_mode ?? live.replication_mode,
    replication_label: replicationLabel(
      replication.replication_mode,
      replication.io_running,
      replication.sql_running
    ),
    resources: row.resources ?? {
      cpu_usage: live.cpu_usage,
      ram_usage: live.ram_usage,
      disk_usage: live.disk_usage,
    },
    comparison: row.comparison ?? undefined,
    anydesk_id: row.anydesk_id ?? "",
    rustdesk_id: row.rustdesk_id ?? "",
    phone_number_1: row.phone_number_1 ?? "",
    phone_contact_1: row.phone_contact_1 ?? "",
    phone_number_2: row.phone_number_2 ?? "",
    phone_contact_2: row.phone_contact_2 ?? "",
    email: row.email ?? "",
    technician_name: row.technician_name ?? "",
    ai_suggestions:
      row.ai_suggestions ?? buildAiSuggestions({ ...live, replication }),
  };
};

const mapCenterLiveList = (rows: any[]) =>
  (Array.isArray(rows) ? rows : []).map(normalizeCenterLive);

const mapHealthCenterList = (rows: any[]) =>
  (Array.isArray(rows) ? rows : []).map(normalizeHealthCenter);

export const loginUser = async (username: string, password: string) => {
  const res = await api.post("/auth/login", { username, password });
  return res;
};

export const forgotPassword = (identifier: string) =>
  api.post("/auth/forgot-password", { identifier });

export const fetchHealthCenters = async () => {
  const res = await api.get<any[]>("/health-centers");
  return { data: mapHealthCenterList(res.data) };
};

export const fetchHealthCenter = async (id: string) => {
  const res = await api.get<any>(`/health-centers/${id}`);
  return { data: normalizeHealthCenter(res.data) };
};

export const registerHealthCenter = (data: RegisterHealthCenterPayload) =>
  api.post("/health-centers", data);

export const validateDatabase = (dbName: string) =>
  api.post("/health-centers/validate-db", { database_name: dbName });

export const fetchReplicationHistory = (centerId: string) =>
  api.get(`/health-centers/${centerId}/replication-history`);

export const fetchBackupHistory = (centerId: string) =>
  api.get(`/health-centers/${centerId}/backup-history`);

export const fetchMetricsHistory = (centerId: string) =>
  api.get(`/health-centers/${centerId}/metrics-history`);

export const fetchCenterTimeline = (centerId: string) =>
  api.get<TimelineEvent[]>(`/health-centers/${centerId}/timeline`);

export const fetchMonitoredDatabases = () =>
  api.get<MonitoredDatabase[]>("/monitored-databases");

export const fetchMonitoredDatabase = (id: string) =>
  api.get<MonitoredDatabase>(`/monitored-databases/${id}`);

export const fetchAvailableDatabases = () =>
  api.get<UnregisteredDatabase[]>("/databases/available");

export const fetchDriftReports = () =>
  api.get<DriftReport[]>("/drift/reports");

export const fetchDriftReport = (centerId: string) =>
  api.get<DriftReport>(`/drift/reports/${centerId}`);

export const fetchCentersLive = async () => {
  const res = await api.get<any[]>("/dashboard/centers-live");
  return { data: mapCenterLiveList(res.data) };
};

export const fetchDashboardKPIs = () =>
  api.get<DashboardKPIs>("/dashboard/kpis");

export const fetchDashboardSummary = () =>
  api.get<ReportSnapshot>("/dashboard/summary");

export const fetchSyncActivity = () =>
  api.get("/dashboard/sync-activity");

export const fetchDashboardAlerts = () =>
  api.get<Alert[]>("/dashboard/alerts");

export const fetchUnregisteredDbs = () =>
  api.get<UnregisteredDatabase[]>("/dashboard/unregistered-dbs");

export const fetchActiveAlerts = () =>
  api.get<Alert[]>("/alerts/active");

export const fetchAlertsByCenter = (centerId: string) =>
  api.get<Alert[]>("/alerts", { params: { center_id: centerId } });

export const resolveAlert = (alertId: string) =>
  api.post(`/alerts/${alertId}/resolve`);

export const sendHeartbeat = (data: unknown) =>
  api.post("/heartbeat", data);

export const sendReplicationReport = (data: unknown) =>
  api.post("/replication/report", data);

export const sendDatabaseMetrics = (data: unknown) =>
  api.post("/metrics/database", data);

export const sendBackupReport = (data: unknown) =>
  api.post("/backup/report", data);

export const fetchBackups = (params?: {
  center_id?: string;
  from?: string;
  to?: string;
}) => api.get<BackupRecord[]>("/backups", { params });

export const fetchBackupsByCenter = (centerId: string) =>
  api.get<BackupRecord[]>(`/backups/center/${centerId}`);

export const fetchDailyReports = (params?: { from?: string; to?: string }) =>
  api.get<DailyReport[]>("/reports/daily", { params });

export const fetchCenterReport = (
  centerId: string,
  params?: { from?: string; to?: string }
) => api.get<DailyReport>(`/reports/center/${centerId}`, { params });

export const downloadReport = (date: string, format: "pdf" | "excel") =>
  api.get(`/reports/download/${date}`, {
    params: { format },
    responseType: "blob",
  });

export const fetchCloudStatus = () =>
  api.get<CloudStatus>("/cloud/status");

export const fetchSettings = () =>
  api.get<AppSettings>("/settings");

export const updateSettings = (data: AppSettings) =>
  api.put("/settings", data);

export const fetchSyncStatus = () =>
  api.get<MonitoringOverview>("/sync/status");

export const healthCheck = () =>
  api.get("/health");

export const fetchHealingRuns = (params?: { center_id?: string }) =>
  api.get<HealingRun[]>("/replication/healing-runs", { params });

export const fetchHealingSummary = () =>
  api.get<ReportSnapshot>("/replication/healing-summary");

export const triggerReplicationRepair = (channelName: string) =>
  api.post(`/replication/repair/${encodeURIComponent(channelName)}`);

export const triggerReplicationRestart = (channelName: string) =>
  api.post(`/replication/restart/${encodeURIComponent(channelName)}`);

export const triggerReplicationAutoHeal = (channelName: string) =>
  api.post(`/replication/auto-heal/${encodeURIComponent(channelName)}`);

export const triggerGuardianFullRepair = (channelName: string) =>
  api.post(`/replication/full-repair/${encodeURIComponent(channelName)}`);

export const sendTestSms = (payload: {
  username: string;
  password: string;
  to: string;
  text: string;
}) => api.post("/notifications/sms/test", payload);

export const sendTestEmail = (payload: {
  to: string;
  subject: string;
  body: string;
}) => api.post("/notifications/email/test", payload);

export default api;