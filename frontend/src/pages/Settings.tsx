import { DashboardLayout } from "@/components/DashboardLayout";
import { PageHeader } from "@/components/DashboardWidgets";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Save, Shield, Activity, Sparkles } from "lucide-react";

import cyber1 from "@/assets/cyber1.png";
import cyber2 from "@/assets/cyber2.png";

const SettingsPage = () => {
  return (
    <DashboardLayout>
      <style>{`
        @keyframes floatSoft {
          0% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
          100% { transform: translateY(0px); }
        }

        @keyframes glowPulse {
          0% { opacity: 0.35; }
          50% { opacity: 0.6; }
          100% { opacity: 0.35; }
        }

        @keyframes slowZoom {
          0% { transform: scale(1); }
          100% { transform: scale(1.05); }
        }

        .animate-float-soft {
          animation: floatSoft 5s ease-in-out infinite;
        }

        .animate-glow-pulse {
          animation: glowPulse 4s ease-in-out infinite;
        }

        .animate-slow-zoom {
          animation: slowZoom 10s ease-in-out infinite alternate;
        }
      `}</style>

      <PageHeader title="Settings" subtitle="System configuration and preferences" />

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
        {/* LEFT CONTENT */}
        <div className="xl:col-span-7 2xl:col-span-6 space-y-6">
          <div className="bg-card rounded-xl border p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-semibold text-card-foreground">General</h3>
            <div className="grid gap-4">
              <div>
                <Label>System Name</Label>
                <Input defaultValue="Medisoft Data Sync Monitor" className="mt-1" />
              </div>
              <div>
                <Label>Polling Interval (seconds)</Label>
                <Input type="number" defaultValue={30} className="mt-1" />
              </div>
              <div>
                <Label>Default Sync Interval (minutes)</Label>
                <Input type="number" defaultValue={15} className="mt-1" />
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl border p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-semibold text-card-foreground">Day Closing</h3>
            <div className="grid gap-4">
              <div>
                <Label>Day Closing Time</Label>
                <p className="text-xs text-muted-foreground mb-1">
                  When the system marks the end of one day and starts a new reporting day
                </p>
                <Input type="time" defaultValue="00:00" className="mt-1 w-[160px]" />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label>Auto-generate Daily Report</Label>
                  <p className="text-xs text-muted-foreground">
                    Generate report automatically at day closing time
                  </p>
                </div>
                <Switch defaultChecked />
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl border p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-semibold text-card-foreground">Alert Thresholds</h3>
            <div className="grid gap-4">
              <div>
                <Label>No Sync Warning (minutes)</Label>
                <Input type="number" defaultValue={20} className="mt-1" />
              </div>
              <div>
                <Label>Data Drop Threshold (%)</Label>
                <Input type="number" defaultValue={50} className="mt-1" />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label>Email Notifications</Label>
                <Switch defaultChecked />
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl border p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-semibold text-card-foreground">API Configuration</h3>
            <div className="grid gap-4">
              <div>
                <Label>Backend URL</Label>
                <Input defaultValue="http://100.115.244.88" className="mt-1" />
              </div>

              <div>
                <Label>User Role</Label>
                <Select defaultValue="super_admin">
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="super_admin">Super Admin</SelectItem>
                    <SelectItem value="provincial_admin">Provincial Admin</SelectItem>
                    <SelectItem value="auditor">Read-only Auditor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <Button className="gradient-primary text-primary-foreground">
            <Save className="w-4 h-4 mr-2" />
            Save Settings
          </Button>
        </div>

        {/* RIGHT VISUAL PANEL */}
        <div className="xl:col-span-5 2xl:col-span-6">
          <div className="xl:sticky xl:top-6 space-y-6">
            {/* Top visual card */}
            <div className="group relative overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="relative h-[260px] overflow-hidden">
                <img
                  src={cyber1}
                  alt="Cyber security visual"
                  className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04] animate-slow-zoom"
                />

                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-900/10 to-transparent" />
                <div className="absolute inset-0 bg-cyan-400/10 animate-glow-pulse" />

                <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-900/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md animate-float-soft">
                  <Shield className="h-3.5 w-3.5" />
                  Security Layer
                </div>

                <div className="absolute bottom-4 left-4 right-4">
                  <h3 className="text-lg font-semibold text-white">
                    Secure infrastructure visibility
                  </h3>
                  <p className="mt-1 text-sm text-slate-200">
                    Monitor, configure, and protect your sync environment with confidence.
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom visual card */}
            <div className="group relative overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="relative h-[260px] overflow-hidden">
                <img
                  src={cyber2}
                  alt="Cyber monitoring visual"
                  className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04] animate-slow-zoom"
                />

                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-900/10 to-transparent" />
                <div className="absolute inset-0 bg-emerald-400/10 animate-glow-pulse" />

                <div
                  className="absolute right-4 top-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-900/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md animate-float-soft"
                  style={{ animationDelay: "1s" }}
                >
                  <Activity className="h-3.5 w-3.5" />
                  Live Monitoring
                </div>

                <div className="absolute bottom-4 left-4 right-4">
                  <h3 className="text-lg font-semibold text-white">
                    Smart operational control
                  </h3>
                  <p className="mt-1 text-sm text-slate-200">
                    Keep system settings aligned with alerts, reporting, and real-time health center operations.
                  </p>
                </div>
              </div>
            </div>

            {/* Small extra info card */}
            <div className="rounded-2xl border bg-card p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="font-semibold text-card-foreground">
                    Configuration Tip
                  </h4>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Review polling interval, day closing time, and alert thresholds together to keep reports and sync warnings consistent across all health centers.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default SettingsPage;