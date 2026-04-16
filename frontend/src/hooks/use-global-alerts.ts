import { useQuery } from "@tanstack/react-query";
import { fetchActiveAlerts } from "@/lib/api";
import { Alert } from "@/lib/types";

export function useGlobalAlerts() {
  const { data = [], isLoading } = useQuery<Alert[]>({
    queryKey: ["alerts-active"],
    queryFn: async () => (await fetchActiveAlerts()).data,
    refetchInterval: 10000,
  });

  const criticalAlerts = data.filter((a) => a.severity === "critical" && !a.resolved_at);
  const warningAlerts = data.filter((a) => a.severity === "warning" && !a.resolved_at);

  return {
    alerts: data,
    criticalAlerts,
    warningAlerts,
    hasEmergency: criticalAlerts.length > 0,
    isLoading,
  };
}
