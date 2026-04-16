from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.core.database import get_db

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get("/active")
def active_alerts(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT
            a.id,
            a.center_id,
            a.center_name,
            a.type,
            a.message,
            a.severity,
            a.created_at AS timestamp,
            a.resolved_at,
            hc.replication_channel AS channel_name
        FROM alerts a
        LEFT JOIN health_centers hc ON hc.id = a.center_id
        ORDER BY a.resolved_at IS NULL DESC, a.created_at DESC
    """)).mappings().all()

    return [dict(r) for r in rows]


@router.get("")
def alerts_by_center(center_id: str | None = None, db: Session = Depends(get_db)):
    if center_id:
        rows = db.execute(
            text("""
                SELECT
                    a.id,
                    a.center_id,
                    a.center_name,
                    a.type,
                    a.message,
                    a.severity,
                    a.created_at AS timestamp,
                    a.resolved_at,
                    hc.replication_channel AS channel_name
                FROM alerts a
                LEFT JOIN health_centers hc ON hc.id = a.center_id
                WHERE a.center_id = :center_id
                ORDER BY a.created_at DESC
            """),
            {"center_id": center_id}
        ).mappings().all()
    else:
        rows = db.execute(text("""
            SELECT
                a.id,
                a.center_id,
                a.center_name,
                a.type,
                a.message,
                a.severity,
                a.created_at AS timestamp,
                a.resolved_at,
                hc.replication_channel AS channel_name
            FROM alerts a
            LEFT JOIN health_centers hc ON hc.id = a.center_id
            ORDER BY a.created_at DESC
        """)).mappings().all()

    return [dict(r) for r in rows]


@router.post("/{alert_id}/resolve")
def resolve_alert(alert_id: str, db: Session = Depends(get_db)):
    row = db.execute(
        text("SELECT id FROM alerts WHERE id = :id LIMIT 1"),
        {"id": alert_id}
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="Alert not found")

    db.execute(
        text("UPDATE alerts SET resolved_at = NOW() WHERE id = :id"),
        {"id": alert_id}
    )
    db.commit()
    return {"success": True, "message": "Alert resolved", "id": alert_id}
