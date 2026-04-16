from typing import Any
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ---------------- CORE ----------------
    app_name: str = "Medisoft Monitoring Backend"
    api_v1_prefix: str = "/api/v1"

    secret_key: str
    database_url: str

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000

    # ---------------- IMPORTANT FIX ----------------
    # store as RAW STRING to avoid JSON parsing issues
    cors_origins: str = ""

    auto_create_tables: bool = True

    # ---------------- MYSQL ----------------
    mysql_source_host: str = "127.0.0.1"
    mysql_source_user: str = "root"
    mysql_source_password: str = ""

    # ---------------- CONFIG ----------------
    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=False,
        extra="ignore",
    )

    # ---------------- SAFE PARSER ----------------
    @property
    def cors_list(self) -> list[str]:
        """
        Converts CSV string → list safely
        Example:
        "a,b,c" → ["a", "b", "c"]
        """
        if not self.cors_origins:
            return []

        return [
            item.strip()
            for item in self.cors_origins.split(",")
            if item.strip()
        ]


# GLOBAL SETTINGS INSTANCE
settings = Settings()