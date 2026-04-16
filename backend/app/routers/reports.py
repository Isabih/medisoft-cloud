from fastapi import APIRouter

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("/daily")
def daily_reports():
    return []


@router.get("/center/{center_id}")
def center_report(center_id: str):
    return {
        "center_id": center_id,
        "rows": []
    }


@router.get("/download/{date}")
def download_report(date: str, format: str):
    return {
        "date": date,
        "format": format,
        "message": "Not implemented yet"
    }