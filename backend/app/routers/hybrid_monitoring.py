import json
from datetime import datetime
from typing import Optional, List, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import SessionLocal
from app.core.hybrid_ai import analyze_hybrid
from app.models.hybrid_monitoring import SourceAgentReport, CloudReplicaReport, HybridDiagnosis
from app.services.monitoring_utils import normalize_replication_value, parse_time

router = APIRouter(prefix="/api/v1/hybrid", tags=["Hybrid Monitoring"])


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class SourceAgentReportIn(BaseModel):
    foss_id: str
    db_name: Optional[str] = None
    channel_name: Optional[str] = None
    hostname: Optional[str] = None
    health_center_name: Optional[str] = None
    mysql_status: str
    internet_status: str
    cloud_connection: str
    cpu_usage: float = 0
    ram_usage: float = 0
    disk_usage: float = 0
    source_config_ok: bool = False
    connected_replicas: int = 0
    replica_hosts: List[str] = []
    replication_mode: Optional[str] = None
    io_running: str = "UNKNOWN"
    sql_running: str = "UNKNOWN"
    seconds_behind: Optional[float] = None
    last_io_error: Optional[str] = ""
    last_sql_error: Optional[str] = ""
    local_row_count: Optional[int] = 0
    local_latest_time: Optional[str | datetime] = None
    backup_status: Optional[str] = None
    last_backup_time: Optional[str | datetime] = None
    backup_age_minutes: Optional[int] = None
    health_score: Optional[int] = None
    health_mark: Optional[str] = None
    mysql_error: Optional[str] = None
    database_size_mb: Optional[float] = None
    sent_at: Optional[datetime] = None


class CloudReplicaReportIn(BaseModel):
    foss_id: str
    center_id: Optional[str] = None
    center_name: Optional[str] = None
    db_name: Optional[str] = None
    channel_name: Optional[str] = None
    source_host: Optional[str] = None
    io_running: str
    sql_running: str
    seconds_behind: Optional[float] = None
    last_io_error: Optional[str] = ""
    last_sql_error: Optional[str] = ""
    classification: Optional[str] = None
    classification_message: Optional[str] = None
    severity: Optional[str] = None
    healed: Optional[bool] = False
    actions_attempted: Optional[list[Any]] = None
    anydesk_id: Optional[str] = None
    rustdesk_id: Optional[str] = None
    phone_number_1: Optional[str] = None
    phone_contact_1: Optional[str] = None
    phone_number_2: Optional[str] = None
    phone_contact_2: Optional[str] = None
    database_size_mb: Optional[float] = None
    cloud_row_count: Optional[int] = None
    cloud_latest_time: Optional[str | datetime] = None
    local_row_count: Optional[int] = None
    local_latest_time: Optional[str | datetime] = None
    compare_status: Optional[str] = None
    comparison_message: Optional[str] = None
    sync_freshness_minutes: Optional[int] = None
    ai_repair: Optional[dict[str, Any]] = None
    health_score: Optional[int] = None
    health_mark: Optional[str] = None
    checked_at: Optional[datetime] = None


def create_diagnosis(db: Session, foss_id: str):
    source = db.query(SourceAgentReport).filter(SourceAgentReport.foss_id == foss_id).order_by(SourceAgentReport.created_at.desc()).first()
    cloud = db.query(CloudReplicaReport).filter(CloudReplicaReport.foss_id == foss_id).order_by(CloudReplicaReport.created_at.desc()).first()
    result = analyze_hybrid(source, cloud)
    diagnosis = HybridDiagnosis(
        foss_id=foss_id,
        severity=result["severity"],
        diagnosis_code=result["diagnosis_code"],
        title=result["title"],
        summary=result["summary"],
        probable_cause=result["probable_cause"],
        recommended_actions_json=result["recommended_actions_json"],
        confidence=result["confidence"],
        source_report_id=source.id if source else None,
        cloud_report_id=cloud.id if cloud else None,
    )
    db.add(diagnosis)
    db.commit()
    db.refresh(diagnosis)
    return diagnosis


def _normalize_online(v: Optional[str]) -> str:
    s = str(v or 'unknown').strip().lower()
    if s in {'online','on','yes','true','1','running'}:
        return 'online'
    if s in {'offline','off','no','false','0','stopped'}:
        return 'offline'
    return 'unknown'


def _resolve_center(db: Session, foss_id: Optional[str], db_name: Optional[str], channel_name: Optional[str], health_center_name: Optional[str]):
    center = None
    if foss_id:
        center = db.execute(text("SELECT * FROM health_centers WHERE foss_id = :f LIMIT 1"), {'f': foss_id}).mappings().first()
    if not center and db_name:
        center = db.execute(text("SELECT * FROM health_centers WHERE LOWER(database_name)=LOWER(:d) LIMIT 1"), {'d': db_name}).mappings().first()
    if not center and channel_name:
        center = db.execute(text("SELECT * FROM health_centers WHERE LOWER(replication_channel)=LOWER(:c) LIMIT 1"), {'c': channel_name}).mappings().first()
    if not center and health_center_name:
        center = db.execute(text("SELECT * FROM health_centers WHERE LOWER(name)=LOWER(:n) LIMIT 1"), {'n': health_center_name}).mappings().first()
    return center


def _upsert_replication_status(db: Session, center_id: str, channel_name: Optional[str], source_host: Optional[str], io_running: str, sql_running: str, seconds_behind: Optional[float], last_io_error: str, last_sql_error: str, checked_at: datetime):
    existing = db.execute(text("SELECT id FROM replication_status WHERE center_id = :id ORDER BY checked_at DESC LIMIT 1"), {'id': center_id}).mappings().first()
    params = dict(channel_name=channel_name, source_host=source_host, io_running=normalize_replication_value(io_running), sql_running=normalize_replication_value(sql_running), seconds_behind=seconds_behind, last_io_error=last_io_error, last_sql_error=last_sql_error, checked_at=checked_at)
    if existing:
        params['id'] = existing['id']
        db.execute(text("UPDATE replication_status SET channel_name=:channel_name, source_host=:source_host, io_running=:io_running, sql_running=:sql_running, seconds_behind=:seconds_behind, last_io_error=:last_io_error, last_sql_error=:last_sql_error, checked_at=:checked_at WHERE id=:id"), params)
    else:
        params['id'] = __import__('uuid').uuid4().hex[:36]
        params['center_id'] = center_id
        db.execute(text("INSERT INTO replication_status (id, center_id, channel_name, source_host, io_running, sql_running, seconds_behind, last_io_error, last_sql_error, checked_at) VALUES (:id, :center_id, :channel_name, :source_host, :io_running, :sql_running, :seconds_behind, :last_io_error, :last_sql_error, :checked_at)"), params)


def _upsert_monitored_database(db: Session, center_id: str, database_name: Optional[str], rows_count: Optional[int] = None, data_size_mb: Optional[float] = None, backup_status: Optional[str] = None, last_sync: Optional[datetime] = None):
    if not database_name:
        return
    existing = db.execute(text("SELECT id FROM monitored_databases WHERE health_center_id=:c AND LOWER(database_name)=LOWER(:d) LIMIT 1"), {'c': center_id, 'd': database_name}).mappings().first()
    if existing:
        db.execute(text("UPDATE monitored_databases SET rows_count=COALESCE(:rows_count, rows_count), data_size_mb=COALESCE(:data_size_mb, data_size_mb), backup_status=COALESCE(:backup_status, backup_status), last_sync=COALESCE(:last_sync, last_sync), last_checked=NOW() WHERE id=:id"), {'id': existing['id'], 'rows_count': rows_count, 'data_size_mb': data_size_mb, 'backup_status': backup_status, 'last_sync': last_sync})
    else:
        db.execute(text("INSERT INTO monitored_databases (id, health_center_id, database_name, replica_status, rows_count, data_size_mb, last_checked, last_sync, backup_status, drift_detected) VALUES (:id,:c,:d,'ok',COALESCE(:rows_count,0),COALESCE(:data_size_mb,0),NOW(),:last_sync,:backup_status,0)"), {'id': __import__('uuid').uuid4().hex[:36], 'c': center_id, 'd': database_name, 'rows_count': rows_count, 'data_size_mb': data_size_mb, 'backup_status': backup_status, 'last_sync': last_sync})


@router.post("/source-report")
def receive_source_report(payload: SourceAgentReportIn, db: Session = Depends(get_db)):
    sent_at = payload.sent_at or datetime.utcnow()
    mysql_status = _normalize_online(payload.mysql_status)
    internet_status = _normalize_online(payload.internet_status)
    cloud_connection = _normalize_online(payload.cloud_connection)
    report = SourceAgentReport(
        foss_id=payload.foss_id,
        db_name=payload.db_name,
        channel_name=payload.channel_name,
        hostname=payload.hostname,
        mysql_status=mysql_status,
        internet_status=internet_status,
        cloud_connection=cloud_connection,
        cpu_usage=payload.cpu_usage,
        ram_usage=payload.ram_usage,
        disk_usage=payload.disk_usage,
        source_config_ok=payload.source_config_ok,
        connected_replicas=payload.connected_replicas,
        replica_hosts_json=json.dumps(payload.replica_hosts),
        io_running=normalize_replication_value(payload.io_running),
        sql_running=normalize_replication_value(payload.sql_running),
        seconds_behind=payload.seconds_behind,
        last_io_error=payload.last_io_error,
        last_sql_error=payload.last_sql_error,
        sent_at=sent_at,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    center = _resolve_center(db, payload.foss_id, payload.db_name, payload.channel_name, payload.health_center_name)
    if center:
        center_id = center['id']
        status = 'online' if mysql_status == 'online' and internet_status == 'online' else 'partial' if mysql_status == 'online' or internet_status == 'online' else 'offline'
        db.execute(text("UPDATE health_centers SET status=:status, internet_status=:internet_status, mysql_status=:mysql_status, cloud_connection=:cloud_connection, cpu_usage=:cpu_usage, ram_usage=:ram_usage, disk_usage=:disk_usage, risk_score=COALESCE(:health_score, risk_score), data_size_mb=COALESCE(:data_size_mb, data_size_mb), last_seen=:last_seen, last_data_timestamp=COALESCE(:local_latest_time, last_data_timestamp) WHERE id=:center_id"), {
            'status': status, 'internet_status': internet_status, 'mysql_status': mysql_status, 'cloud_connection': cloud_connection,
            'cpu_usage': payload.cpu_usage, 'ram_usage': payload.ram_usage, 'disk_usage': payload.disk_usage,
            'health_score': payload.health_score, 'data_size_mb': payload.database_size_mb,
            'last_seen': sent_at, 'local_latest_time': parse_time(payload.local_latest_time), 'center_id': center_id})
        _upsert_replication_status(db, center_id, payload.channel_name, payload.hostname, payload.io_running, payload.sql_running, payload.seconds_behind, payload.last_io_error or '', payload.last_sql_error or '', sent_at)
        _upsert_monitored_database(db, center_id, payload.db_name or center.get('database_name'), payload.local_row_count, payload.database_size_mb, payload.backup_status, parse_time(payload.local_latest_time))
        db.commit()
    diagnosis = create_diagnosis(db, payload.foss_id)
    return {"status": "ok", "source_report_id": report.id, "diagnosis_id": diagnosis.id, "diagnosis_code": diagnosis.diagnosis_code, "severity": diagnosis.severity}


@router.post("/cloud-report")
def receive_cloud_report(payload: CloudReplicaReportIn, db: Session = Depends(get_db)):
    checked_at = payload.checked_at or datetime.utcnow()
    report = CloudReplicaReport(
        foss_id=payload.foss_id,
        db_name=payload.db_name,
        channel_name=payload.channel_name,
        source_host=payload.source_host,
        io_running=normalize_replication_value(payload.io_running),
        sql_running=normalize_replication_value(payload.sql_running),
        seconds_behind=payload.seconds_behind,
        last_io_error=payload.last_io_error,
        last_sql_error=payload.last_sql_error,
        checked_at=checked_at,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    center = _resolve_center(db, payload.foss_id, payload.db_name, payload.channel_name, payload.center_name)
    if center:
        center_id = center['id']
        db.execute(text("UPDATE health_centers SET source_host=COALESCE(:source_host, source_host), risk_score=COALESCE(:risk_score, risk_score), data_size_mb=COALESCE(:data_size_mb, data_size_mb), last_seen=COALESCE(:checked_at, last_seen) WHERE id=:center_id"), {'source_host': payload.source_host, 'risk_score': payload.health_score, 'data_size_mb': payload.database_size_mb, 'checked_at': checked_at, 'center_id': center_id})
        _upsert_replication_status(db, center_id, payload.channel_name, payload.source_host, payload.io_running, payload.sql_running, payload.seconds_behind, payload.last_io_error or '', payload.last_sql_error or '', checked_at)
        _upsert_monitored_database(db, center_id, payload.db_name or center.get('database_name'), payload.cloud_row_count, payload.database_size_mb, None, parse_time(payload.cloud_latest_time))
        if payload.compare_status or payload.local_row_count is not None or payload.cloud_row_count is not None:
            db.execute(text("INSERT INTO local_status_reports (id, center_id, center_name, agent_status, internet_status, mysql_status, backend_status, cpu_usage, ram_usage, storage_usage, local_row_count, cloud_row_count, local_latest_time, cloud_latest_time, compare_status, comparison_message, sync_freshness_minutes, reported_at) VALUES (:id,:center_id,:center_name,'online',COALESCE(:internet_status,'unknown'),COALESCE(:mysql_status,'unknown'),'online',0,0,0,COALESCE(:local_row_count,0),COALESCE(:cloud_row_count,0),:local_latest_time,:cloud_latest_time,COALESCE(:compare_status,'unknown'),:comparison_message,:sync_freshness_minutes,:reported_at)"), {
                'id': __import__('uuid').uuid4().hex[:36], 'center_id': center_id, 'center_name': center.get('name'),
                'internet_status': center.get('internet_status'), 'mysql_status': center.get('mysql_status'),
                'local_row_count': payload.local_row_count, 'cloud_row_count': payload.cloud_row_count,
                'local_latest_time': parse_time(payload.local_latest_time), 'cloud_latest_time': parse_time(payload.cloud_latest_time),
                'compare_status': payload.compare_status, 'comparison_message': payload.comparison_message,
                'sync_freshness_minutes': payload.sync_freshness_minutes, 'reported_at': checked_at})
        db.commit()
    diagnosis = create_diagnosis(db, payload.foss_id)
    return {"status": "ok", "cloud_report_id": report.id, "diagnosis_id": diagnosis.id, "diagnosis_code": diagnosis.diagnosis_code, "severity": diagnosis.severity}


@router.get("/diagnosis/{foss_id}")
def get_latest_diagnosis(foss_id: str, db: Session = Depends(get_db)):
    diagnosis = db.query(HybridDiagnosis).filter(HybridDiagnosis.foss_id == foss_id).order_by(HybridDiagnosis.created_at.desc()).first()
    if not diagnosis:
        raise HTTPException(status_code=404, detail="No diagnosis found for this foss_id")
    return {"foss_id": diagnosis.foss_id, "severity": diagnosis.severity, "diagnosis_code": diagnosis.diagnosis_code, "title": diagnosis.title, "summary": diagnosis.summary, "probable_cause": diagnosis.probable_cause, "recommended_actions": json.loads(diagnosis.recommended_actions_json or "[]"), "confidence": diagnosis.confidence, "created_at": diagnosis.created_at}


@router.get("/centers/summary")
def get_hybrid_summary(db: Session = Depends(get_db)):
    latest = db.query(HybridDiagnosis).order_by(HybridDiagnosis.created_at.desc()).all()
    seen = set(); results = []
    for item in latest:
        if item.foss_id in seen:
            continue
        seen.add(item.foss_id)
        results.append({'foss_id': item.foss_id,'severity': item.severity,'diagnosis_code': item.diagnosis_code,'title': item.title,'summary': item.summary,'probable_cause': item.probable_cause,'recommended_actions': json.loads(item.recommended_actions_json or '[]'),'confidence': item.confidence,'created_at': item.created_at})
    return results
