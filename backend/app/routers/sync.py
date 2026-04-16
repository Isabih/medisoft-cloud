from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.monitoring_utils import utcnow

router = APIRouter(prefix="/sync", tags=["sync"])


@router.get("/status")
def sync_status(db: Session = Depends(get_db)):
    total = db.execute(text("SELECT COUNT(*) FROM health_centers")).scalar() or 0
    latest = db.execute(text("SELECT MAX(last_seen) FROM health_centers")).scalar()
    healthy = db.execute(text("SELECT COUNT(*) FROM health_centers WHERE status='online'")).scalar() or 0
    degraded = db.execute(text("SELECT COUNT(*) FROM health_centers WHERE status='partial'")).scalar() or 0
    offline = db.execute(text("SELECT COUNT(*) FROM health_centers WHERE status='offline'")).scalar() or 0
    return {
        "last_refresh": latest.isoformat() if hasattr(latest, 'isoformat') and latest else utcnow().isoformat(),
        "websocket_connected": True,
        "guardian_running": True,
        "watchdog_active_centers": total,
        "total_channels": total,
        "healthy_channels": healthy,
        "degraded_channels": degraded,
        "offline_channels": offline,
    }
