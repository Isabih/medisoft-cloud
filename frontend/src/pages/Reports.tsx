import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader } from "@/components/DashboardWidgets";
import { fetchDailyReports, fetchHealthCenters, fetchBackups } from "@/lib/api";
import { HealthCenter, DailyReport, BackupRecord, CenterDailyStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, FileText, ChevronDown, ChevronUp, CheckCircle, XCircle, HardDrive, Loader2 } from "lucide-react";
import React from "react";
import { exportReportsCSV, exportReportsExcel, exportReportsPDF } from "@/lib/export-utils";

const SyncStatusBadge = ({ status }: { status: "full" | "partial" | "none" }) => {
  const map = {
    full: { label: "Full Sync", cls: "bg-success/15 text-success border-success/30" },
    partial: { label: "Partial", cls: "bg-warning/15 text-warning border-warning/30" },
    none: { label: "No Data", cls: "bg-destructive/15 text-destructive border-destructive/30" },
  };
  const { label, cls } = map[status];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${cls}`}>{label}</span>;
};

const BackupStatusBadge = ({ status }: { status: "success" | "failed" }) => {
  if (status === "success") return <span className="inline-flex items-center gap-1 text-xs font-semibold text-success"><CheckCircle className="w-3 h-3" /> Success</span>;
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive"><XCircle className="w-3 h-3" /> Failed</span>;
};

const ReportsPage = () => {
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [centerFilter, setCenterFilter] = useState<string>("all");
  const [reportView, setReportView] = useState<"daily" | "by-center" | "backups">("daily");
  const [backupCenterFilter, setBackupCenterFilter] = useState<string>("all");

  const { data: dailyReports = [], isLoading: loadingReports } = useQuery<DailyReport[]>({
    queryKey: ["daily-reports"],
    queryFn: async () => (await fetchDailyReports()).data,
  });

  const { data: centers = [] } = useQuery<HealthCenter[]>({
    queryKey: ["health-centers"],
    queryFn: async () => (await fetchHealthCenters()).data,
  });

  const { data: allBackups = [] } = useQuery<BackupRecord[]>({
    queryKey: ["backups"],
    queryFn: async () => (await fetchBackups()).data,
  });

  const toggleExpand = (date: string) => {
    setExpandedDate(expandedDate === date ? null : date);
    setCenterFilter("all");
  };

  const filterDetails = (details?: CenterDailyStatus[]) => {
    if (!details) return [];
    if (centerFilter === "all") return details;
    return details.filter(d => d.sync_status === centerFilter);
  };

  const centerSummary = React.useMemo(() => {
    const map = new Map<string, { name: string; full: number; partial: number; none: number; totalRows: number; totalMb: number; days: number }>();
    dailyReports.forEach(r => {
      r.center_details?.forEach(cd => {
        const existing = map.get(cd.center_id) || { name: cd.center_name, full: 0, partial: 0, none: 0, totalRows: 0, totalMb: 0, days: 0 };
        existing.days++;
        if (cd.sync_status === "full") existing.full++;
        else if (cd.sync_status === "partial") existing.partial++;
        else existing.none++;
        existing.totalRows += cd.rows_synced;
        existing.totalMb += cd.data_volume_mb;
        map.set(cd.center_id, existing);
      });
    });
    return Array.from(map.entries()).map(([id, data]) => ({ id, ...data }));
  }, [dailyReports]);

  const backupsByDate = React.useMemo(() => {
    let filtered = allBackups;
    if (backupCenterFilter !== "all") {
      filtered = filtered.filter(b => b.center_id === backupCenterFilter);
    }
    const grouped = new Map<string, typeof filtered>();
    filtered.forEach(b => {
      const arr = grouped.get(b.date) || [];
      arr.push(b);
      grouped.set(b.date, arr);
    });
    return Array.from(grouped.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [allBackups, backupCenterFilter]);

  if (loadingReports) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <PageHeader title="Reports" subtitle="Daily auto-generated sync reports">
        <div className="flex gap-2">
          <Select value={reportView} onValueChange={(v) => setReportView(v as any)}>
            <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Daily Overview</SelectItem>
              <SelectItem value="by-center">By Health Center</SelectItem>
              <SelectItem value="backups">Nightly Backups</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={() => { exportReportsPDF(dailyReports); }}><Download className="w-4 h-4 mr-1" />PDF</Button>
          <Button variant="outline" size="sm" onClick={() => { exportReportsExcel(dailyReports); }}><Download className="w-4 h-4 mr-1" />Excel</Button>
        </div>
      </PageHeader>

      {reportView === "backups" ? (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <HardDrive className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Filter by center:</span>
            <Select value={backupCenterFilter} onValueChange={setBackupCenterFilter}>
              <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Health Centers</SelectItem>
                {centers.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-3 font-semibold text-muted-foreground">Date</th>
                    <th className="text-left p-3 font-semibold text-muted-foreground">HC Name</th>
                    <th className="text-left p-3 font-semibold text-muted-foreground">Time</th>
                    <th className="text-left p-3 font-semibold text-muted-foreground">File Name</th>
                    <th className="text-left p-3 font-semibold text-muted-foreground">Size</th>
                    <th className="text-left p-3 font-semibold text-muted-foreground">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {backupsByDate.map(([date, records]) => (
                    <React.Fragment key={date}>
                      <tr className="bg-muted/30">
                        <td colSpan={6} className="p-2 px-3 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                          {date} — {records.filter(r => r.status === "success").length}/{records.length} Successful
                        </td>
                      </tr>
                      {records.map(b => (
                        <tr key={b.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                          <td className="p-3 text-muted-foreground">{b.date}</td>
                          <td className="p-3 font-medium text-card-foreground">{b.center_name}</td>
                          <td className="p-3 text-muted-foreground">{b.time}</td>
                          <td className="p-3 font-mono text-xs text-muted-foreground">{b.file_name}</td>
                          <td className="p-3 text-muted-foreground">{b.file_size_mb > 0 ? `${b.file_size_mb} MB` : "—"}</td>
                          <td className="p-3"><BackupStatusBadge status={b.status} /></td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                  {backupsByDate.length === 0 && (
                    <tr><td colSpan={6} className="text-center p-8 text-muted-foreground">No backup records found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">* Dumps older than 7 days are automatically deleted from the server.</p>
        </div>
      ) : reportView === "by-center" ? (
        <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-3 font-semibold text-muted-foreground">Health Center</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Days Tracked</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Full Sync</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Partial</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">No Data</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Total Rows</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Total Data (MB)</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Sync Rate</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Backup</th>
                </tr>
              </thead>
              <tbody>
                {centerSummary.map(c => {
                  const rate = c.days > 0 ? ((c.full / c.days) * 100).toFixed(1) : "0";
                  const rateNum = parseFloat(rate);
                  const rateColor = rateNum >= 90 ? "text-success" : rateNum >= 60 ? "text-warning" : "text-destructive";
                  const hc = centers.find(h => h.id === c.id);
                  return (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="p-3 font-medium text-card-foreground">{c.name}</td>
                      <td className="p-3 text-muted-foreground">{c.days}</td>
                      <td className="p-3"><span className="text-success font-semibold">{c.full}</span></td>
                      <td className="p-3"><span className="text-warning font-semibold">{c.partial}</span></td>
                      <td className="p-3"><span className="text-destructive font-semibold">{c.none}</span></td>
                      <td className="p-3 text-muted-foreground">{c.totalRows.toLocaleString()}</td>
                      <td className="p-3 text-muted-foreground">{c.totalMb.toFixed(1)}</td>
                      <td className="p-3"><span className={`font-bold ${rateColor}`}>{rate}%</span></td>
                      <td className="p-3">
                        {hc?.last_backup ? <BackupStatusBadge status={hc.last_backup.status} /> : <span className="text-xs text-muted-foreground/50">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {centerSummary.length === 0 && (
                  <tr><td colSpan={9} className="text-center p-8 text-muted-foreground">No data available.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-3 font-semibold text-muted-foreground w-8"></th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Date</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Full Sync</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Partial</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">No Data</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Volume (GB)</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Rows Synced</th>
                  <th className="text-left p-3 font-semibold text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
                {dailyReports.map((r) => (
                  <React.Fragment key={r.date}>
                    <tr className="border-b last:border-0 hover:bg-muted/30 transition-colors cursor-pointer" onClick={() => toggleExpand(r.date)}>
                      <td className="p-3">
                        {expandedDate === r.date ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                      </td>
                      <td className="p-3 font-medium text-card-foreground">{r.date}</td>
                      <td className="p-3"><span className="text-success font-semibold">{r.full_sync_centers}</span></td>
                      <td className="p-3"><span className="text-warning font-semibold">{r.partial_centers}</span></td>
                      <td className="p-3"><span className="text-destructive font-semibold">{r.no_data_centers}</span></td>
                      <td className="p-3 text-muted-foreground">{r.total_data_volume_gb}</td>
                      <td className="p-3 text-muted-foreground">{r.total_rows_synced.toLocaleString()}</td>
                      <td className="p-3">
                        <Button variant="ghost" size="sm" onClick={(e) => e.stopPropagation()}><FileText className="w-3.5 h-3.5" /></Button>
                      </td>
                    </tr>
                    {expandedDate === r.date && (
                      <tr>
                        <td colSpan={8} className="p-0">
                          <div className="bg-muted/20 border-t px-6 py-4">
                            <div className="flex items-center justify-between mb-3">
                              <h4 className="text-sm font-semibold text-card-foreground">Health Center Sync Details — {r.date}</h4>
                              <div className="flex gap-1">
                                {(["all", "full", "partial", "none"] as const).map(f => (
                                  <Button
                                    key={f}
                                    variant={centerFilter === f ? "default" : "outline"}
                                    size="sm"
                                    className="text-xs h-7"
                                    onClick={() => setCenterFilter(f)}
                                  >
                                    {f === "all" ? "All" : f === "full" ? "Full Sync" : f === "partial" ? "Partial" : "No Data"}
                                  </Button>
                                ))}
                              </div>
                            </div>
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b">
                                  <th className="text-left p-2 font-semibold text-muted-foreground">Health Center</th>
                                  <th className="text-left p-2 font-semibold text-muted-foreground">Status</th>
                                  <th className="text-left p-2 font-semibold text-muted-foreground">Rows Synced</th>
                                  <th className="text-left p-2 font-semibold text-muted-foreground">Data (MB)</th>
                                  <th className="text-left p-2 font-semibold text-muted-foreground">Last Sync</th>
                                </tr>
                              </thead>
                              <tbody>
                                {filterDetails(r.center_details).map(cd => (
                                  <tr key={cd.center_id} className="border-b last:border-0">
                                    <td className="p-2 font-medium text-card-foreground">{cd.center_name}</td>
                                    <td className="p-2"><SyncStatusBadge status={cd.sync_status} /></td>
                                    <td className="p-2 text-muted-foreground">{cd.rows_synced.toLocaleString()}</td>
                                    <td className="p-2 text-muted-foreground">{cd.data_volume_mb}</td>
                                    <td className="p-2 text-muted-foreground">{cd.last_sync_time ? new Date(cd.last_sync_time).toLocaleTimeString() : "—"}</td>
                                  </tr>
                                ))}
                                {filterDetails(r.center_details).length === 0 && (
                                  <tr><td colSpan={5} className="text-center p-4 text-muted-foreground">No centers match this filter.</td></tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
                {dailyReports.length === 0 && (
                  <tr><td colSpan={8} className="text-center p-8 text-muted-foreground">No reports available.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default ReportsPage;
