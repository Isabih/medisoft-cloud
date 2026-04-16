import type { AppSettings } from "@/lib/types";

const SETTINGS_KEY = "medisoft_app_settings";

export const defaultAppSettings: AppSettings = {
  system_name: "Medisoft Cloud Operations Center",
  api_base_url: localStorage.getItem("api_base_url") || "http://127.0.0.1:8000/api/v1",
  websocket_base_url: localStorage.getItem("ws_base_url") || "ws://127.0.0.1:8000",
  use_demo_data: true,
  auto_heal_enabled: true,
  day_close_time: "00:00",
  theme_mode: "system",
  notifications: {
    email_enabled: true,
    email_recipients: "it@dynasoft.rw, support@dynasoft.rw",
    whatsapp_enabled: false,
    whatsapp_webhook: "",
    sms: {
      enabled: true,
      base_url: "https://www.intouchsms.co.rw/api/sendsms/.json",
      username: "",
      password: "",
      sender_name: "Dynasoft",
      recipients: "+2507XXXXXXXX,+2507YYYYYYYY",
    },
  },
  thresholds: {
    polling_interval_seconds: 30,
    heartbeat_timeout_seconds: 120,
    high_lag_seconds: 300,
    cpu_warning_percent: 85,
    ram_warning_percent: 85,
    disk_warning_percent: 90,
  },
};

export function getAppSettings(): AppSettings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (!stored) return defaultAppSettings;
    return {
      ...defaultAppSettings,
      ...JSON.parse(stored),
      notifications: {
        ...defaultAppSettings.notifications,
        ...JSON.parse(stored).notifications,
        sms: {
          ...defaultAppSettings.notifications.sms,
          ...JSON.parse(stored).notifications?.sms,
        },
      },
      thresholds: {
        ...defaultAppSettings.thresholds,
        ...JSON.parse(stored).thresholds,
      },
    };
  } catch {
    return defaultAppSettings;
  }
}

export function saveAppSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  localStorage.setItem("api_base_url", settings.api_base_url);
  localStorage.setItem("ws_base_url", settings.websocket_base_url);
  localStorage.setItem("use_demo_data", String(settings.use_demo_data));
}
