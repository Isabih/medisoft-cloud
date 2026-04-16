from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.replication_guardian_service import repair_channel

router = APIRouter(prefix='/replication', tags=['replication'])


def _healing_runs_from_events(db: Session, center_id: str | None = None):
    sql = """
        SELECT e.id, e.center_id, COALESCE(e.center_name, hc.name) AS center_name,
               e.channel_name, e.event_type, e.status, e.message, e.action_taken, e.created_at
        FROM replication_guardian_events e
        LEFT JOIN health_centers hc ON hc.id = e.center_id
        WHERE 1=1
    """
    params = {}
    if center_id:
        sql += " AND e.center_id = :center_id"
        params['center_id'] = center_id
    sql += " ORDER BY e.created_at DESC LIMIT 100"
    rows = db.execute(text(sql), params).mappings().all()
    out = []
    for r in rows:
        action = 'auto_heal' if r['event_type'] == 'heal' else 'restart' if r['event_type'] == 'restart' else 'full_reseed' if r['event_type'] == 'full_repair' else 'auto_heal'
        trigger = 'manual' if r['event_type'] == 'manual_repair' else 'auto'
        status = 'success' if str(r['status']).lower() in {'success', 'started', 'observed'} else 'failed'
        out.append({
            'id': r['id'],
            'center_id': r['center_id'] or '',
            'center_name': r['center_name'] or (r['channel_name'] or ''),
            'channel_name': r['channel_name'] or '',
            'trigger': trigger,
            'action': action,
            'status': status,
            'summary': r['message'] or r['action_taken'] or 'Replication action recorded',
            'created_at': r['created_at'],
            'finished_at': r['created_at'],
            'steps': [{
                'id': f"{r['id']}-1",
                'title': r['event_type'] or 'repair',
                'status': 'success' if status == 'success' else 'failed',
                'detail': r['action_taken'] or r['message'] or '',
                'timestamp': r['created_at'],
            }],
        })
    return out


@router.get('/healing-runs')
def healing_runs(center_id: str | None = None, db: Session = Depends(get_db)):
    return _healing_runs_from_events(db, center_id)


@router.get('/healing-summary')
def healing_summary(db: Session = Depends(get_db)):
    total_centers = db.execute(text('SELECT COUNT(*) FROM health_centers')).scalar() or 0
    online_centers = db.execute(text("SELECT COUNT(*) FROM health_centers WHERE status='online'")).scalar() or 0
    offline_centers = db.execute(text("SELECT COUNT(*) FROM health_centers WHERE status='offline'")).scalar() or 0
    critical_alerts = db.execute(text("SELECT COUNT(*) FROM alerts WHERE severity='critical' AND resolved_at IS NULL")).scalar() or 0
    auto_heal_runs_today = db.execute(text("SELECT COUNT(*) FROM replication_guardian_events WHERE DATE(created_at)=CURRENT_DATE AND event_type IN ('heal','manual_repair')")).scalar() or 0
    return {
        'generated_at': __import__('datetime').datetime.utcnow().isoformat() + 'Z',
        'total_centers': total_centers,
        'online_centers': online_centers,
        'offline_centers': offline_centers,
        'critical_alerts': critical_alerts,
        'auto_heal_runs_today': auto_heal_runs_today,
        'sms_sent_today': 0,
        'pending_repairs': db.execute(text("SELECT COUNT(*) FROM replica_emergency_states WHERE is_active = 1")).scalar() or 0,
    }


@router.post('/repair/{channel_name}')
def repair_replication(channel_name: str, db: Session = Depends(get_db)):
    try:
        result = repair_channel(db, channel_name)
        if not result.get('success'):
            raise HTTPException(status_code=400, detail=result)
        return result
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post('/restart/{channel_name}')
def restart_replication(channel_name: str, db: Session = Depends(get_db)):
    try:
        db.execute(text('STOP REPLICA FOR CHANNEL :channel_name'), {'channel_name': channel_name})
        db.execute(text('START REPLICA FOR CHANNEL :channel_name'), {'channel_name': channel_name})
        db.commit()
        return {'success': True, 'message': 'Replica restarted', 'channel_name': channel_name}
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))


@router.post('/auto-heal/{channel_name}')
def auto_heal_replication(channel_name: str, db: Session = Depends(get_db)):
    try:
        result = repair_channel(db, channel_name)
        return {
            'success': bool(result.get('success')),
            'mode': 'repair',
            'channel_name': channel_name,
            'message': result.get('message', 'Auto-heal completed' if result.get('success') else 'Auto-heal failed'),
            'details': result,
        }
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post('/full-repair/{channel_name}')
def full_repair(channel_name: str, db: Session = Depends(get_db)):
    try:
        result = repair_channel(db, channel_name)
        if not result.get('success'):
            raise HTTPException(status_code=400, detail=result)
        try:
            db.execute(text('STOP REPLICA FOR CHANNEL :channel_name'), {'channel_name': channel_name})
            db.execute(text('START REPLICA FOR CHANNEL :channel_name'), {'channel_name': channel_name})
            db.commit()
        except Exception:
            db.rollback()
        return {'success': True, 'channel_name': channel_name, 'triggered': True, 'message': result.get('message', 'Full repair triggered')}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
