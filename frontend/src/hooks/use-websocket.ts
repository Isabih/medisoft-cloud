import { useEffect, useRef, useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

export interface WebSocketEvent {
  type:
    | "center_update"
    | "alert_created"
    | "heartbeat"
    | "replication"
    | "backup"
    | "alert"
    | "metrics"
    | "status_change";
  center_id?: string;
  payload?: any;
  data?: any;
  timestamp: string;
}

interface UseWebSocketOptions {
  fallbackPolling?: boolean;
  pollingInterval?: number;
}

const DEFAULT_API_BASE_URL = "http://100.115.244.88/api/v1";

export function useWebSocket(options: UseWebSocketOptions = {}) {
  const { fallbackPolling = true, pollingInterval = 30000 } = options;
  const queryClient = useQueryClient();
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [connected, setConnected] = useState(false);
  const [usingPolling, setUsingPolling] = useState(false);
  const attemptRef = useRef(0);
  const maxReconnectAttempts = 10;

  const getApiBaseUrl = useCallback(() => {
    return localStorage.getItem("api_base_url") || DEFAULT_API_BASE_URL;
  }, []);

  const getWsUrl = useCallback(() => {
    const baseUrl = getApiBaseUrl();
    const wsBase = baseUrl
      .replace(/^https:\/\//, "wss://")
      .replace(/^http:\/\//, "ws://")
      .replace(/\/api\/v1$/, "");

    return `${wsBase}/ws/monitor`;
  }, [getApiBaseUrl]);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["centers-live"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-kpis"] });
    queryClient.invalidateQueries({ queryKey: ["alerts-active"] });
    queryClient.invalidateQueries({ queryKey: ["health-centers"] });
    queryClient.invalidateQueries({ queryKey: ["monitored-databases"] });
  }, [queryClient]);

  const handleMessage = useCallback(
    (event: MessageEvent) => {
      try {
        const wsEvent: WebSocketEvent = JSON.parse(event.data);

        switch (wsEvent.type) {
          case "center_update":
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard-kpis"] });
            queryClient.invalidateQueries({ queryKey: ["monitored-databases"] });

            if (wsEvent.center_id) {
              queryClient.invalidateQueries({
                queryKey: ["health-center", wsEvent.center_id],
              });
            }
            break;

          case "alert_created":
            queryClient.invalidateQueries({ queryKey: ["alerts-active"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard-kpis"] });
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            break;

          case "heartbeat":
          case "status_change":
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard-kpis"] });
            queryClient.invalidateQueries({ queryKey: ["health-centers"] });

            if (wsEvent.center_id) {
              queryClient.invalidateQueries({
                queryKey: ["health-center", wsEvent.center_id],
              });
            }
            break;

          case "replication":
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            queryClient.invalidateQueries({ queryKey: ["monitored-databases"] });
            break;

          case "backup":
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard-kpis"] });

            if (wsEvent.center_id) {
              queryClient.invalidateQueries({
                queryKey: ["backups", wsEvent.center_id],
              });
            }
            break;

          case "metrics":
            queryClient.invalidateQueries({ queryKey: ["centers-live"] });
            queryClient.invalidateQueries({ queryKey: ["monitored-databases"] });
            break;

          default:
            invalidateAll();
        }
      } catch {
        console.warn("[WS] Received non-JSON message");
      }
    },
    [queryClient, invalidateAll]
  );

  const connect = useCallback(() => {
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const url = getWsUrl();
      const token = localStorage.getItem("auth_token");
      const ws = new WebSocket(token ? `${url}?token=${token}` : url);

      ws.onopen = () => {
        setConnected(true);
        setUsingPolling(false);
        attemptRef.current = 0;
        console.log("[WS] Connected to monitoring WebSocket");
      };

      ws.onmessage = handleMessage;

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;

        if (attemptRef.current < maxReconnectAttempts) {
          const delay = Math.min(1000 * Math.pow(2, attemptRef.current), 30000);
          attemptRef.current += 1;
          reconnectTimer.current = setTimeout(() => {
            connect();
          }, delay);
        } else if (fallbackPolling) {
          console.log("[WS] Max reconnect attempts reached, falling back to polling");
          setUsingPolling(true);
        }
      };

      ws.onerror = () => {
        ws.close();
      };

      wsRef.current = ws;
    } catch (error) {
      console.error("[WS] Failed to create WebSocket:", error);
      setConnected(false);

      if (fallbackPolling) {
        setUsingPolling(true);
      }
    }
  }, [getWsUrl, handleMessage, fallbackPolling]);

  useEffect(() => {
    if (!usingPolling) return;

    const id = setInterval(() => {
      invalidateAll();
    }, pollingInterval);

    return () => clearInterval(id);
  }, [usingPolling, pollingInterval, invalidateAll]);

  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
      }

      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  return {
    connected,
    usingPolling,
    reconnect: () => {
      attemptRef.current = 0;
      setUsingPolling(false);

      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
      }

      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      connect();
    },
  };
}