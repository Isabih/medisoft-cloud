from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.monitoring_utils import compute_health_mark, replication_label, utcnow

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def _centers_live(db: Session):
    rows = db.execute(text("""
        SELECT
            hc.id AS center_id,
            hc.name,
            hc.province,
            hc.district,
            hc.database_name,
            hc.foss_id,
            hc.replication_channel,
            hc.anydesk_id,
            hc.rustdesk_id,
            hc.phone_number_1,
            hc.phone_contact_1,
            hc.phone_number_2,
            hc.phone_contact_2,
            COALESCE(hc.data_size_mb, 0) AS data_size_mb,
            hc.status,
            hc.internet_status,
            hc.mysql_status,
            hc.cloud_connection,
            hc.last_seen,
            COALESCE(hc.cpu_usage, 0) AS cpu_usage,
            COALESCE(hc.ram_usage, 0) AS ram_usage,
            COALESCE(hc.disk_usage, 0) AS disk_usage,
            COALESCE(hc.risk_score, 0) AS risk_score,
            COALESCE(md.drift_detected, 0) AS drift_detected,
            (
                SELECT COALESCE(rs.io_running, 'UNKNOWN')
                FROM replication_status rs
                WHERE rs.center_id = hc.id
                ORDER BY rs.checked_at DESC
                LIMIT 1
            ) AS replica_io,
            (
                SELECT COALESCE(rs.sql_running, 'UNKNOWN')
                FROM replication_status rs
                WHERE rs.center_id = hc.id
                ORDER BY rs.checked_at DESC
                LIMIT 1
            ) AS replica_sql,
            (
                SELECT rs.seconds_behind
                FROM replication_status rs
                WHERE rs.center_id = hc.id
                ORDER BY rs.checked_at DESC
                LIMIT 1
            ) AS seconds_behind,
            (
                SELECT DATE_FORMAT(b.created_at, '%Y-%m-%d %H:%i:%s')
                FROM backups b
                WHERE b.center_id = hc.id
                ORDER BY b.created_at DESC
                LIMIT 1
            ) AS last_backup,
            (
                SELECT b.status
                FROM backups b
                WHERE b.center_id = hc.id
                ORDER BY b.created_at DESC
                LIMIT 1
            ) AS backup_status,
            (
                SELECT COUNT(*)
                FROM alerts a
                WHERE a.center_id = hc.id AND a.resolved_at IS NULL
            ) AS unresolved_alerts,
            (SELECT l.compare_status FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS compare_status,
            (SELECT l.comparison_message FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS comparison_message,
            (SELECT l.local_row_count FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS local_row_count,
            (SELECT l.cloud_row_count FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS cloud_row_count,
            (SELECT l.local_latest_time FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS local_latest_time,
            (SELECT l.cloud_latest_time FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS cloud_latest_time,
            (SELECT l.sync_freshness_minutes FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS sync_freshness_minutes,
            (
                SELECT CASE
                    WHEN sar.source_config_ok = 1 AND COALESCE(sar.connected_replicas, 0) >= 0 THEN 'source'
                    WHEN sar.io_running IS NOT NULL OR sar.sql_running IS NOT NULL THEN 'replica'
                    ELSE 'unknown'
                END
                FROM source_agent_reports sar
                WHERE sar.foss_id = hc.foss_id
                ORDER BY COALESCE(sar.sent_at, sar.created_at) DESC
                LIMIT 1
            ) AS replication_mode
        FROM health_centers hc
        LEFT JOIN monitored_databases md
          ON md.health_center_id = hc.id
         AND md.database_name = hc.database_name
        ORDER BY hc.name
    """)).mappings().all()

    result = []
    for row in rows:
        item = dict(row)
        score, mark = compute_health_mark(
            item.get("status"), item.get("internet_status"), item.get("mysql_status"),
            item.get("replica_io"), item.get("replica_sql"), item.get("cpu_usage"),
            item.get("ram_usage"), item.get("disk_usage")
        )
        item["risk_score"] = score
        item["health_mark"] = mark
        item["replication_status_label"] = replication_label(
            item.get("replication_mode"), item.get("replica_io"), item.get("replica_sql")
        )
        result.append(item)
    return result


@router.get("/centers-live")
def centers_live(db: Session = Depends(get_db)):
    return _centers_live(db)


@router.get("/kpis")
def dashboard_kpis(db: Session = Depends(get_db)):
    rows = _centers_live(db)
    return {
        "total_centers": len(rows),
        "online": sum(1 for r in rows if str(r.get("status")) == "online"),
        "partial": sum(1 for r in rows if str(r.get("status")) == "partial"),
        "offline": sum(1 for r in rows if str(r.get("status")) == "offline"),
        "critical_alerts": db.execute(text("SELECT COUNT(*) FROM alerts WHERE severity='critical' AND resolved_at IS NULL")).scalar() or 0,
        "warning_alerts": db.execute(text("SELECT COUNT(*) FROM alerts WHERE severity='warning' AND resolved_at IS NULL")).scalar() or 0,
        "missing_backups": sum(1 for r in rows if (r.get("backup_status") or "") != "success"),
        "high_lag_centers": sum(1 for r in rows if (r.get("seconds_behind") or 0) > 300),
        "high_ram_centers": sum(1 for r in rows if float(r.get("ram_usage") or 0) > 90),
        "high_disk_centers": sum(1 for r in rows if float(r.get("disk_usage") or 0) > 90),
    }


@router.get("/summary")
def dashboard_summary(db: Session = Depends(get_db)):
    rows = _centers_live(db)
    return {
        "generated_at": utcnow().isoformat(),
        "total_centers": len(rows),
        "online_centers": sum(1 for r in rows if str(r.get("status")) == "online"),
        "offline_centers": sum(1 for r in rows if str(r.get("status")) == "offline"),
        "critical_alerts": db.execute(text("SELECT COUNT(*) FROM alerts WHERE severity='critical' AND resolved_at IS NULL")).scalar() or 0,
        "auto_heal_runs_today": db.execute(text("SELECT COUNT(*) FROM replication_guardian_events WHERE DATE(created_at)=CURRENT_DATE AND event_type IN ('heal','manual_repair')")).scalar() or 0,
        "sms_sent_today": 0,
        "pending_repairs": sum(1 for r in rows if r.get("health_mark") in {"bad", "risk"}),
    }


@router.get("/sync-activity")
def sync_activity(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT
            l.center_id,
            hc.name AS center_name,
            l.reported_at AS timestamp,
            CASE WHEN hc.status='online' THEN 'success' WHEN hc.status='partial' THEN 'partial' ELSE 'failed' END AS status,
            COALESCE(l.local_row_count, 0) AS rows_synced,
            ROUND(COALESCE(hc.data_size_mb, 0), 2) AS data_size_mb
        FROM local_status_reports l
        JOIN health_centers hc ON hc.id = l.center_id
        ORDER BY l.reported_at DESC
        LIMIT 300
    """)).mappings().all()
    return [dict(r) for r in rows]


@router.get("/alerts")
def dashboard_alerts(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT a.id, a.center_id, a.center_name, NULL AS channel_name, a.type, a.message, a.severity,
               a.created_at AS timestamp, a.resolved_at
        FROM alerts a
        ORDER BY a.created_at DESC
        LIMIT 100
    """)).mappings().all()
    return [dict(r) for r in rows]


@router.get("/unregistered-dbs")
def unregistered_dbs(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT schema_name
        FROM information_schema.schemata s
        WHERE schema_name NOT IN ('mysql','information_schema','performance_schema','sys','central_monitoring')
          AND NOT EXISTS (
            SELECT 1 FROM health_centers hc WHERE LOWER(hc.database_name) = LOWER(s.schema_name)
          )
        ORDER BY schema_name
        LIMIT 50
    """)).mappings().all()
    return [{
        "schema_name": r["schema_name"],
        "health_center_name": None,
        "province": None,
        "district": None,
        "foss_id": None,
        "replication_channel": None,
        "source_host": None,
        "source_port": 3306,
        "io_thread": "UNKNOWN",
        "sql_thread": "UNKNOWN",
        "match_score": 0,
        "match_type": "unknown",
        "match_reason": "Not yet registered in cloud monitoring."
    } for r in rows]
