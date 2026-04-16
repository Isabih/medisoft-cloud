import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.database import Base, engine
from app.routers.cloud import router as cloud_router
import app.routers.hybrid_monitoring as hybrid_monitoring

from app.models.user import User, UserRole
from app.models.health_center import HealthCenter, MonitoredDatabase
from app.models.replication import ReplicationStatus
from app.models.alert import Alert
from app.models.backup import Backup
from app.models.metrics import HeartbeatLog, DatabaseMetric
from app.models.settings import Setting
from app.models.hybrid_monitoring import SourceAgentReport, CloudReplicaReport, HybridDiagnosis
from app.models.guardian import ReplicationGuardianEvent, LocalStatusReport, ReplicaEmergencyState

import app.routers.auth as auth
import app.routers.dashboard as dashboard
import app.routers.alerts as alerts
import app.routers.health_centers as health_centers
import app.routers.monitored_databases as monitored_databases
import app.routers.backups as backups
import app.routers.reports as reports
import app.routers.settings as settings_router
import app.routers.sync as sync
import app.routers.websocket as websocket
import app.routers.databases as databases
import app.routers.replication_guardian as replication_guardian
import app.routers.local_status as local_status
import app.routers.replication_actions as replication_actions
import app.routers.notifications as notifications

logger = logging.getLogger(__name__)

app = FastAPI(title=settings.app_name)

app.add_middleware(
    CORSMiddleware,
    allow_origins=getattr(settings, "cors_list", []) or [o.strip() for o in str(settings.cors_origins).split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if settings.auto_create_tables:
    Base.metadata.create_all(bind=engine)
else:
    logger.info("AUTO_CREATE_TABLES disabled; expecting schema to be created via migrations.")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get(f"{settings.api_v1_prefix}/health")
def api_health():
    return {"status": "ok"}


app.include_router(auth.router, prefix=settings.api_v1_prefix)
app.include_router(dashboard.router, prefix=settings.api_v1_prefix)
app.include_router(alerts.router, prefix=settings.api_v1_prefix)
app.include_router(health_centers.router, prefix=settings.api_v1_prefix)
app.include_router(monitored_databases.router, prefix=settings.api_v1_prefix)
app.include_router(backups.router, prefix=settings.api_v1_prefix)
app.include_router(reports.router, prefix=settings.api_v1_prefix)
app.include_router(settings_router.router, prefix=settings.api_v1_prefix)
app.include_router(sync.router, prefix=settings.api_v1_prefix)
app.include_router(websocket.router)
app.include_router(databases.router, prefix=settings.api_v1_prefix)
app.include_router(replication_guardian.router, prefix=settings.api_v1_prefix)
app.include_router(local_status.router, prefix=settings.api_v1_prefix)
app.include_router(replication_actions.router, prefix=settings.api_v1_prefix)
app.include_router(notifications.router, prefix=settings.api_v1_prefix)
app.include_router(cloud_router, prefix=settings.api_v1_prefix)
app.include_router(hybrid_monitoring.router)
