import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers import lists, tags, tasks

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

app.include_router(tasks.router)
app.include_router(lists.router)
app.include_router(tags.router)


@app.get("/health")
def health():
    return {"status": "ok"}
