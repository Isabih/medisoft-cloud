import { AlertTriangle, Siren } from "lucide-react";
import { useNavigate } from "react-router-dom";

export function GlobalEmergencyOverlay({ count }: { count: number }) {
  const navigate = useNavigate();

  if (count <= 0) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[100] animate-pulse border-b border-red-500/40 bg-red-600/90 text-white shadow-lg backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="rounded-full bg-white/15 p-2">
            <Siren className="h-5 w-5" />
          </div>
          <div>
            <p className="font-semibold">Critical system emergency</p>
            <p className="text-sm text-red-100">
              {count} critical alert{count > 1 ? "s" : ""} active right now.
            </p>
          </div>
        </div>

        <button
          onClick={() => navigate("/alerts")}
          className="inline-flex items-center gap-2 rounded-lg bg-white/15 px-4 py-2 text-sm font-medium hover:bg-white/20"
        >
          <AlertTriangle className="h-4 w-4" />
          Open Alerts
        </button>
      </div>
    </div>
  );
}
