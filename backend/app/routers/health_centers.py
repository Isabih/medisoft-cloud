import re
import uuid
import pymysql
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.config import settings
from app.services.monitoring_utils import compute_health_mark, replication_label, ai_suggestions_from_row

router = APIRouter(prefix='/health-centers', tags=['health-centers'])


class ValidateDbRequest(BaseModel):
    database_name: str


class RegisterHealthCenterRequest(BaseModel):
    name: str
    province: str
    district: str
    database_name: str
    foss_id: str
    replication_channel: str | None = None
    source_host: str | None = None
    source_port: int | None = 3306
    expected_sync_interval: int | None = 15
    anydesk_id: str | None = None
    rustdesk_id: str | None = None
    phone_number_1: str | None = None
    phone_contact_1: str | None = None
    phone_number_2: str | None = None
    phone_contact_2: str | None = None
    selected_database_schema: str | None = None
    selected_database_details: dict | None = None


def normalize_name(value: str) -> str:
    value = (value or '').strip().lower()
    for pattern in [r'_new\d*$', r'_\d+$', r'_cit$', r'_sake_\d+$']:
        value = re.sub(pattern, '', value)
    return value.strip('_').strip()


def channel_match_score(database_name: str, channel_name: str) -> int:
    db_raw = (database_name or '').strip().lower()
    ch_raw = (channel_name or '').strip().lower()
    db_norm = normalize_name(db_raw)
    ch_norm = normalize_name(ch_raw)
    if db_raw == ch_raw:
        return 100
    if db_norm == ch_norm:
        return 90
    if db_raw.startswith(ch_raw + '_'):
        return 80
    if db_norm.startswith(ch_norm):
        return 70
    if ch_norm and ch_norm in db_norm:
        return 60
    return 0


def build_match_info(database_name: str, health_center_name: str, channel_name: str):
    score = channel_match_score(database_name, channel_name)
    db_norm = normalize_name(database_name or '')
    hc_norm = normalize_name(health_center_name or '')
    if score >= 100:
        return {'match_score': 100, 'match_type': 'exact', 'match_reason': 'Database name matches replication channel exactly.'}
    if score >= 90:
        return {'match_score': 90, 'match_type': 'strong', 'match_reason': 'Database and channel match strongly with small naming differences.'}
    if score >= 80:
        return {'match_score': 80, 'match_type': 'possible', 'match_reason': 'Database and channel are related, but not exact. Review carefully before registration.'}
    if hc_norm and (db_norm == hc_norm or hc_norm in db_norm or db_norm in hc_norm):
        return {'match_score': 90, 'match_type': 'strong_name', 'match_reason': 'Health center name looks very close to the database name.'}
    return {'match_score': score, 'match_type': 'weak', 'match_reason': 'Mapping is weak. Database, channel, or health center naming does not match clearly.'}


def fetch_replication_config(db: Session, database_name: str, health_center_name: str = ''):
    rows = db.execute(text("""
        SELECT c.CHANNEL_NAME AS replication_channel, c.HOST AS source_host, c.PORT AS source_port,
               cs.SERVICE_STATE AS io_thread, ap.SERVICE_STATE AS sql_thread
        FROM performance_schema.replication_connection_configuration c
        LEFT JOIN performance_schema.replication_connection_status cs USING (CHANNEL_NAME)
        LEFT JOIN performance_schema.replication_applier_status ap USING (CHANNEL_NAME)
    """)).mappings().all()
    best = None
    best_score = 0
    for row in rows:
        score = channel_match_score(database_name, row.get('replication_channel') or '')
        if score > best_score:
            best = row
            best_score = score
    if not best:
        return {'replication_channel': '', 'source_host': '', 'source_port': 3306, 'io_thread': 'UNKNOWN', 'sql_thread': 'UNKNOWN', 'match_score': 0, 'match_type': 'weak', 'match_reason': 'No replication channel was matched to this database.', 'wrong_mapping': True, 'wrong_mapping_reason': 'No matching replication channel was found.', 'replication_warning': '⚠️ replication broken'}
    io = str(best.get('io_thread') or 'UNKNOWN').upper()
    sql = str(best.get('sql_thread') or 'UNKNOWN').upper()
    io = 'ON' if io in {'YES','ON','RUNNING'} else 'OFF' if io in {'NO','OFF','STOPPED'} else 'UNKNOWN'
    sql = 'ON' if sql in {'YES','ON','RUNNING'} else 'OFF' if sql in {'NO','OFF','STOPPED'} else 'UNKNOWN'
    match = build_match_info(database_name, health_center_name, best.get('replication_channel') or '')
    wrong_mapping = match['match_score'] < 80
    return {
        'replication_channel': best.get('replication_channel') or '',
        'source_host': best.get('source_host') or '',
        'source_port': best.get('source_port') or 3306,
        'io_thread': io,
        'sql_thread': sql,
        **match,
        'wrong_mapping': wrong_mapping,
        'wrong_mapping_reason': 'Wrong mapping suspected: database name does not match replication channel strongly enough.' if wrong_mapping else '',
        'replication_warning': '' if io == 'ON' and sql == 'ON' else '⚠️ replication broken',
    }


def _detail_bundle(db: Session, center_id: str):
    row = db.execute(text('SELECT * FROM health_centers WHERE id = :id'), {'id': center_id}).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail='Health center not found')
    center = dict(row)
    replication = db.execute(text("""
        SELECT channel_name, io_running, sql_running, seconds_behind,
               last_io_error, last_sql_error, checked_at
        FROM replication_status
        WHERE center_id = :id
        ORDER BY checked_at DESC
        LIMIT 1
    """), {'id': center_id}).mappings().first()
    comparison = db.execute(text("""
        SELECT compare_status AS status, local_latest_time, cloud_latest_time,
               local_row_count, cloud_row_count, comparison_message AS message,
               sync_freshness_minutes
        FROM local_status_reports
        WHERE center_id = :id
        ORDER BY reported_at DESC
        LIMIT 1
    """), {'id': center_id}).mappings().first()
    rep = dict(replication) if replication else {
        'channel_name': center.get('replication_channel'),
        'io_running': 'UNKNOWN',
        'sql_running': 'UNKNOWN',
        'seconds_behind': None,
        'last_io_error': '',
        'last_sql_error': '',
        'checked_at': center.get('last_seen'),
    }
    score, mark = compute_health_mark(center.get('status'), center.get('internet_status'), center.get('mysql_status'), rep.get('io_running'), rep.get('sql_running'), center.get('cpu_usage'), center.get('ram_usage'), center.get('disk_usage'))
    center['risk_score'] = score
    center['health_mark'] = mark
    center['registered_date'] = center.get('created_at')
    center['last_sync'] = center.get('last_seen')
    center['last_failed_sync'] = None
    center['orders_today'] = db.execute(text('SELECT COUNT(*) FROM local_status_reports WHERE center_id = :id AND DATE(reported_at)=CURRENT_DATE'), {'id': center_id}).scalar() or 0
    center['replication'] = rep
    center['resources'] = {
        'cpu_usage': center.get('cpu_usage') or 0,
        'ram_usage': center.get('ram_usage') or 0,
        'disk_usage': center.get('disk_usage') or 0,
    }
    center['comparison'] = dict(comparison) if comparison else {
        'status': 'unknown',
        'local_latest_time': None,
        'cloud_latest_time': center.get('last_data_timestamp'),
        'local_row_count': 0,
        'cloud_row_count': 0,
        'message': 'No local status reports yet',
        'sync_freshness_minutes': None,
    }
    center['ai_repair'] = {
        'can_repair': str(rep.get('io_running','')).upper() == 'OFF' or str(rep.get('sql_running','')).upper() == 'OFF' or str(center.get('mysql_status','')).lower() != 'online' or str(center.get('internet_status','')).lower() != 'online',
        'probable_cause': rep.get('last_sql_error') or rep.get('last_io_error') or center.get('comparison',{}).get('message') or 'System needs attention',
        'recommended_actions': ai_suggestions_from_row({
            'status': center.get('status'),
            'internet_status': center.get('internet_status'),
            'mysql_status': center.get('mysql_status'),
            'io_running': rep.get('io_running'),
            'sql_running': rep.get('sql_running'),
            'cpu_usage': center.get('cpu_usage'),
            'ram_usage': center.get('ram_usage'),
            'disk_usage': center.get('disk_usage'),
        })
    }
    center['notes'] = ' | '.join(ai_suggestions_from_row({
        'status': center.get('status'),
        'internet_status': center.get('internet_status'),
        'mysql_status': center.get('mysql_status'),
        'io_running': rep.get('io_running'),
        'sql_running': rep.get('sql_running'),
        'cpu_usage': center.get('cpu_usage'),
        'ram_usage': center.get('ram_usage'),
        'disk_usage': center.get('disk_usage'),
    }))
    return center


@router.get('')
def list_health_centers(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT hc.*,
               (SELECT md.rows_count FROM monitored_databases md WHERE md.health_center_id = hc.id AND LOWER(md.database_name)=LOWER(hc.database_name) ORDER BY md.last_checked DESC LIMIT 1) AS rows_count,
               (SELECT md.data_size_mb FROM monitored_databases md WHERE md.health_center_id = hc.id AND LOWER(md.database_name)=LOWER(hc.database_name) ORDER BY md.last_checked DESC LIMIT 1) AS md_data_size_mb,
               (SELECT COUNT(*) FROM local_status_reports l WHERE l.center_id = hc.id AND DATE(l.reported_at)=CURRENT_DATE) AS orders_today,
               (SELECT rs.io_running FROM replication_status rs WHERE rs.center_id = hc.id ORDER BY rs.checked_at DESC LIMIT 1) AS latest_io,
               (SELECT rs.sql_running FROM replication_status rs WHERE rs.center_id = hc.id ORDER BY rs.checked_at DESC LIMIT 1) AS latest_sql,
               (SELECT rs.seconds_behind FROM replication_status rs WHERE rs.center_id = hc.id ORDER BY rs.checked_at DESC LIMIT 1) AS latest_lag,
               (SELECT l.compare_status FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS compare_status,
               (SELECT l.comparison_message FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS comparison_message,
               (SELECT l.local_row_count FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS local_row_count,
               (SELECT l.cloud_row_count FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS cloud_row_count,
               (SELECT l.local_latest_time FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS local_latest_time,
               (SELECT l.cloud_latest_time FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS cloud_latest_time,
               (SELECT l.sync_freshness_minutes FROM local_status_reports l WHERE l.center_id = hc.id ORDER BY l.reported_at DESC LIMIT 1) AS sync_freshness_minutes,
               (SELECT b.id FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_id,
               (SELECT b.date FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_date,
               (SELECT b.time FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_time,
               (SELECT b.file_name FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_file_name,
               (SELECT b.file_size_mb FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_file_size_mb,
               (SELECT b.duration_seconds FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_duration_seconds,
               (SELECT b.status FROM backups b WHERE b.center_id = hc.id ORDER BY b.created_at DESC LIMIT 1) AS backup_status
        FROM health_centers hc
        ORDER BY hc.name
    """)).mappings().all()
    out = []
    for row in rows:
        center = dict(row)
        io = center.pop('latest_io', None) or 'UNKNOWN'
        sql = center.pop('latest_sql', None) or 'UNKNOWN'
        center['registered_date'] = center.get('created_at')
        center['last_sync'] = center.get('last_seen')
        center['last_failed_sync'] = None
        center['replication'] = {
            'channel_name': center.get('replication_channel'),
            'io_running': io,
            'sql_running': sql,
            'seconds_behind': center.pop('latest_lag', None),
            'last_io_error': '',
            'last_sql_error': '',
            'checked_at': center.get('last_seen'),
        }
        center['comparison'] = {
            'status': center.pop('compare_status', None) or 'unknown',
            'message': center.pop('comparison_message', None) or 'No comparison available',
            'local_row_count': center.pop('local_row_count', None),
            'cloud_row_count': center.pop('cloud_row_count', None),
            'local_latest_time': center.pop('local_latest_time', None),
            'cloud_latest_time': center.pop('cloud_latest_time', None),
            'sync_freshness_minutes': center.pop('sync_freshness_minutes', None),
        }
        center['rows_count'] = center.pop('rows_count', None)
        center['data_size_mb'] = float(center.pop('md_data_size_mb', center.get('data_size_mb') or 0) or 0)
        score, mark = compute_health_mark(center.get('status'), center.get('internet_status'), center.get('mysql_status'), io, sql, center.get('cpu_usage'), center.get('ram_usage'), center.get('disk_usage'))
        center['risk_score'] = score
        center['health_mark'] = mark
        if center.get('backup_id'):
            center['last_backup'] = {
                'id': center.pop('backup_id'), 'center_id': center['id'], 'center_name': center['name'],
                'date': center.pop('backup_date'), 'time': center.pop('backup_time'),
                'file_name': center.pop('backup_file_name'), 'file_size_mb': float(center.pop('backup_file_size_mb') or 0),
                'duration_seconds': center.pop('backup_duration_seconds'), 'status': center.pop('backup_status') or 'failed'
            }
        else:
            center['last_backup'] = None
            for k in ['backup_id','backup_date','backup_time','backup_file_name','backup_file_size_mb','backup_duration_seconds','backup_status']:
                center.pop(k, None)
        out.append(center)
    return out


@router.get('/{center_id}')
def get_health_center(center_id: str, db: Session = Depends(get_db)):
    return _detail_bundle(db, center_id)


@router.get('/{center_id}/replication-history')
def replication_history(center_id: str, db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT id, center_id, center_name, channel_name, event_type, status, message, action_taken, created_at
        FROM replication_guardian_events
        WHERE center_id = :center_id
        ORDER BY created_at DESC
        LIMIT 100
    """), {'center_id': center_id}).mappings().all()
    out = []
    for row in rows:
        out.append({
            'id': row['id'],
            'center_id': row['center_id'],
            'center_name': row['center_name'] or '',
            'channel_name': row['channel_name'] or '',
            'trigger': 'manual' if row['event_type'] == 'manual_repair' else 'auto',
            'action': 'auto_heal' if row['event_type'] in {'heal', 'manual_repair'} else 'restart',
            'status': 'success' if str(row['status']).lower() in {'success', 'started', 'observed'} else 'failed',
            'summary': row['message'] or row['action_taken'] or 'Replication event',
            'created_at': row['created_at'],
            'finished_at': row['created_at'],
            'steps': [{
                'id': f"{row['id']}-1",
                'title': row['event_type'] or 'repair',
                'status': 'success' if str(row['status']).lower() in {'success', 'started', 'observed'} else 'failed',
                'detail': row['action_taken'] or row['message'] or '',
                'timestamp': row['created_at'],
            }],
        })
    return out


@router.get('/{center_id}/backup-history')
def backup_history(center_id: str, db: Session = Depends(get_db)):
    return [dict(r) for r in db.execute(text('SELECT * FROM backups WHERE center_id = :center_id ORDER BY created_at DESC LIMIT 100'), {'center_id': center_id}).mappings().all()]


@router.get('/{center_id}/metrics-history')
def metrics_history(center_id: str, db: Session = Depends(get_db)):
    rows = db.execute(text('SELECT * FROM database_metrics WHERE center_id = :center_id ORDER BY date DESC LIMIT 100'), {'center_id': center_id}).mappings().all()
    return {'center_id': center_id, 'history': [dict(r) for r in rows]}


@router.get('/{center_id}/timeline')
def timeline(center_id: str, db: Session = Depends(get_db)):
    rows = db.execute(text('SELECT id, type, message, severity, created_at AS timestamp FROM alerts WHERE center_id = :center_id ORDER BY created_at DESC LIMIT 100'), {'center_id': center_id}).mappings().all()
    return [dict(r) for r in rows]


@router.post('/validate-db')
def validate_db(payload: ValidateDbRequest, db: Session = Depends(get_db)):
    database_name = payload.database_name.strip()
    if not database_name:
        raise HTTPException(status_code=400, detail='database_name is required')
    exists = db.execute(text('SELECT COUNT(*) FROM information_schema.schemata WHERE LOWER(schema_name)=LOWER(:name)'), {'name': database_name}).scalar()
    if not exists:
        return {'exists': False, 'already_registered': False, 'prefill': None}
    already_registered = db.execute(text('SELECT COUNT(*) FROM health_centers WHERE LOWER(database_name)=LOWER(:name)'), {'name': database_name}).scalar()
    prefill = {'province': '', 'district': '', 'name': '', 'foss_id': '', 'phone_contact_1': '', 'phone_contact_2': '', 'replication_channel': '', 'source_host': '', 'source_port': 3306, 'io_thread': 'UNKNOWN', 'sql_thread': 'UNKNOWN', 'match_score': 0, 'match_type': 'weak', 'match_reason': '', 'wrong_mapping': False, 'wrong_mapping_reason': '', 'replication_warning': ''}
    try:
        conn = pymysql.connect(host=settings.mysql_source_host, user=settings.mysql_source_user, password=settings.mysql_source_password, database=database_name, cursorclass=pymysql.cursors.DictCursor)
        with conn.cursor() as cur:
            cur.execute('SELECT province, district, hc, fosaid, titulaire, comptable FROM address ORDER BY address_id ASC LIMIT 1')
            row = cur.fetchone() or {}
        conn.close()
        prefill.update({'province': row.get('province') or '', 'district': row.get('district') or '', 'name': row.get('hc') or '', 'foss_id': str(row.get('fosaid')) if row.get('fosaid') is not None else '', 'phone_contact_1': row.get('titulaire') or '', 'phone_contact_2': row.get('comptable') or ''})
    except Exception as exc:
        prefill['warning'] = f'Could not read address table: {exc}'
    prefill.update(fetch_replication_config(db, database_name, prefill.get('name') or ''))
    return {'exists': True, 'already_registered': bool(already_registered), 'prefill': prefill, **{k: prefill.get(k) for k in ['match_score','match_type','match_reason','wrong_mapping','wrong_mapping_reason','io_thread','sql_thread','replication_warning']}}


@router.post('')
def register_health_center(payload: RegisterHealthCenterRequest, db: Session = Depends(get_db)):
    selected_schema = (payload.selected_database_schema or payload.database_name or '').strip()
    submitted_database = (payload.database_name or '').strip()
    if not submitted_database:
        raise HTTPException(status_code=400, detail='database_name is required')
    if selected_schema and selected_schema.lower() != submitted_database.lower():
        raise HTTPException(status_code=400, detail='Selected database mapping is inconsistent. Please re-select the database.')
    replication = fetch_replication_config(db, submitted_database, payload.name or '')
    if replication.get('wrong_mapping'):
        raise HTTPException(status_code=400, detail=replication.get('wrong_mapping_reason') or 'Wrong mapping detected. Registration blocked.')
    center_id = str(uuid.uuid4())
    db.execute(text("""
        INSERT INTO health_centers (
            id, name, province, district, database_name, foss_id,
            replication_channel, source_host, source_port,
            expected_sync_interval, anydesk_id, rustdesk_id,
            phone_number_1, phone_contact_1, phone_number_2, phone_contact_2,
            status, internet_status, mysql_status, cloud_connection
        ) VALUES (
            :id,:name,:province,:district,:database_name,:foss_id,
            :replication_channel,:source_host,:source_port,
            :expected_sync_interval,:anydesk_id,:rustdesk_id,
            :phone_number_1,:phone_contact_1,:phone_number_2,:phone_contact_2,
            'offline','offline','offline','failed'
        )
    """), {
        'id': center_id,
        'name': payload.name,
        'province': payload.province,
        'district': payload.district,
        'database_name': submitted_database,
        'foss_id': payload.foss_id,
        'replication_channel': replication.get('replication_channel') or payload.replication_channel,
        'source_host': replication.get('source_host') or payload.source_host,
        'source_port': replication.get('source_port') or payload.source_port,
        'expected_sync_interval': payload.expected_sync_interval,
        'anydesk_id': payload.anydesk_id,
        'rustdesk_id': payload.rustdesk_id,
        'phone_number_1': payload.phone_number_1,
        'phone_contact_1': payload.phone_contact_1,
        'phone_number_2': payload.phone_number_2,
        'phone_contact_2': payload.phone_contact_2,
    })
    db.execute(text("INSERT INTO monitored_databases (id, health_center_id, database_name, replica_status, rows_count, data_size_mb, drift_detected) VALUES (:id,:health_center_id,:database_name,'ok',0,0,0)"), {'id': str(uuid.uuid4()), 'health_center_id': center_id, 'database_name': submitted_database})
    db.commit()
    return {'success': True, 'id': center_id, 'message': 'Health center registered successfully'}
