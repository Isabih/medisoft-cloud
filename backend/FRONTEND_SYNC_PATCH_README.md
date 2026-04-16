# Medisoft backend patch

This patch aligns the backend with the upgraded frontend.

Included updates:
- alerts now return `channel_name`
- replication router adds `/auto-heal/{channel_name}`
- health centers list returns `data_size_mb`, `rows_count`, and `last_backup`
- health center detail returns `rows_count`, `data_size_mb`, and `last_backup`

Replace these files in your backend:
- app/routers/alerts.py
- app/routers/replication_actions.py
- app/routers/health_centers.py

Then restart FastAPI and test:

```bash
curl http://127.0.0.1:8000/api/v1/alerts/active
curl http://127.0.0.1:8000/api/v1/health-centers
curl -X POST http://127.0.0.1:8000/api/v1/replication/auto-heal/rukara
```
