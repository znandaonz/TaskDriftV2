import hmac
import os
import time
import uuid

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

import models
import schemas
from database import get_db
from routers import lists, tags, tasks
from services.progress import task_to_out

app = FastAPI(title="Drift Tasks API", version="2.0.0")

raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:3000,https://znandaonz.github.io",
)
allow_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

_rate_hits: dict[tuple[str, str], list[float]] = {}


@app.middleware("http")
async def hardening_middleware(request: Request, call_next):
    if request.url.path not in ("/health", "/health/ready"):
        api_token = os.getenv("APP_API_TOKEN") or ""
        if api_token:
            supplied = request.headers.get("authorization", "")
            if supplied.lower().startswith("bearer "):
                supplied = supplied[7:]
            supplied = request.headers.get("x-api-key", supplied)
            if not hmac.compare_digest(supplied, api_token):
                return JSONResponse(status_code=401, content={"detail": "Unauthorized"})

        rate_limit = int(os.getenv("RATE_LIMIT_PER_MINUTE", "0") or 0)
        if rate_limit > 0:
            client = request.client.host if request.client else "unknown"
            bucket = (client, request.url.path)
            now = time.time()
            hits = [ts for ts in _rate_hits.get(bucket, []) if now - ts < 60]
            if len(hits) >= rate_limit:
                _rate_hits[bucket] = hits
                return JSONResponse(status_code=429, content={"detail": "Too many requests"})
            hits.append(now)
            _rate_hits[bucket] = hits[-200:]

        max_body = int(os.getenv("MAX_BODY_BYTES", str(1024 * 1024)) or 1024 * 1024)
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                too_large = int(content_length) > max_body
            except ValueError:
                too_large = False
            if too_large:
                return JSONResponse(status_code=413, content={"detail": "Request body too large"})

    request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


app.include_router(tasks.router)
app.include_router(lists.router)
app.include_router(tags.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/health/ready")
def health_ready(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


@app.get("/export")
def export_data(db: Session = Depends(get_db)):
    tasks = db.query(models.Task).order_by(models.Task.position, models.Task.id).all()
    list_rows = db.query(models.TaskList).order_by(models.TaskList.position, models.TaskList.id).all()
    tag_rows = db.query(models.Tag).order_by(models.Tag.name).all()
    return {
        "version": 1,
        "tasks": [task_to_out(task) for task in tasks],
        "lists": [schemas.TaskListOut.model_validate(row) for row in list_rows],
        "tags": [schemas.TagOut.model_validate(row) for row in tag_rows],
    }