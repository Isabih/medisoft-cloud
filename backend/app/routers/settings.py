from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.core.database import get_db

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("")
def get_settings(db: Session = Depends(get_db)):
    row = db.execute(
        text("SELECT * FROM settings WHERE id = 1")
    ).mappings().first()

    if not row:
        db.execute(text("""
            INSERT INTO settings (
                id, day_close_time, auto_generate_reports, polling_interval,
                heartbeat_timeout_seconds, backup_check_time
            )
            VALUES (1, '00:00:00', TRUE, 30, 120, '07:00:00')
        """))
        db.commit()

        row = db.execute(
            text("SELECT * FROM settings WHERE id = 1")
        ).mappings().first()

    return dict(row)


@router.put("")
def update_settings(payload: dict, db: Session = Depends(get_db)):
    fields = []
    params = {}

    for key, value in payload.items():
        fields.append(f"{key} = :{key}")
        params[key] = value

    if fields:
        sql = f"UPDATE settings SET {', '.join(fields)} WHERE id = 1"
        db.execute(text(sql), params)
        db.commit()

    row = db.execute(text("SELECT * FROM settings WHERE id = 1")).mappings().first()
    return dict(row)