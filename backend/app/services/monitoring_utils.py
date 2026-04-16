from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Optional


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def parse_time(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        return datetime.fromisoformat(str(value).replace('Z', '+00:00')).replace(tzinfo=None)
    except Exception:
        return None


def normalize_replication_value(v: Any) -> str:
    s = str(v or 'UNKNOWN').upper()
    if s in {'YES', 'ON', 'RUNNING'}:
        return 'ON'
    if s in {'NO', 'OFF', 'STOPPED'}:
        return 'OFF'
    return 'UNKNOWN'


def replication_label(mode: Any, io_running: Any, sql_running: Any) -> str:
    mode = str(mode or '').lower()
    io = normalize_replication_value(io_running)
    sql = normalize_replication_value(sql_running)
    if mode in {'none', 'source'} and io == 'UNKNOWN' and sql == 'UNKNOWN':
        return 'n/a'
    if io == 'UNKNOWN' and sql == 'UNKNOWN':
        return 'n/a'
    if sql == 'OFF' or io == 'OFF':
        return 'stopped'
    if sql == 'ON' and io == 'ON':
        return 'running'
    return 'n/a'


def compute_health_mark(status: Any, internet_status: Any, mysql_status: Any, io_running: Any, sql_running: Any, cpu: Any, ram: Any, disk: Any):
    score = 100
    if str(status or 'offline').lower() != 'online':
        score -= 30
    if str(internet_status or 'offline').lower() != 'online':
        score -= 15
    if str(mysql_status or 'offline').lower() != 'online':
        score -= 20
    io = normalize_replication_value(io_running)
    sql = normalize_replication_value(sql_running)
    if io == 'OFF':
        score -= 10
    if sql == 'OFF':
        score -= 15
    for val in [float(cpu or 0), float(ram or 0), float(disk or 0)]:
        if val >= 95:
            score -= 15
        elif val >= 90:
            score -= 10
        elif val >= 80:
            score -= 5
    score = max(0, min(100, int(round(score))))
    if score >= 90:
        return score, 'excellent'
    if score >= 75:
        return score, 'good'
    if score >= 55:
        return score, 'normal'
    if score >= 35:
        return score, 'bad'
    return score, 'risk'


def ai_suggestions_from_row(row: dict[str, Any]) -> list[str]:
    suggestions: list[str] = []
    if str(row.get('internet_status') or '').lower() != 'online':
        suggestions.append('Check router, ISP link, and local network cabling.')
    if str(row.get('mysql_status') or '').lower() != 'online':
        suggestions.append('Restart MySQL service and verify agent monitor credentials.')
    io = normalize_replication_value(row.get('io_running') or row.get('replica_io'))
    sql = normalize_replication_value(row.get('sql_running') or row.get('replica_sql'))
    if sql == 'OFF':
        suggestions.append('Run replication repair or restart SQL applier for this channel.')
    if io == 'OFF':
        suggestions.append('Check source host reachability and replication user/network.')
    if float(row.get('disk_usage') or 0) >= 90:
        suggestions.append('Free disk space immediately; low storage can break MySQL and backups.')
    if float(row.get('cpu_usage') or 0) >= 90:
        suggestions.append('Investigate high CPU load, long-running queries, or system contention.')
    if float(row.get('ram_usage') or 0) >= 90:
        suggestions.append('Investigate memory pressure and long-running processes or queries.')
    if not suggestions:
        suggestions.append('System looks healthy. Continue monitoring normal sync and backup cycles.')
    return suggestions[:5]
