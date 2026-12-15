import hashlib
import json
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

import models


def request_fingerprint(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def get_idempotent_response(
    db: Session,
    key: str,
    endpoint: str,
    fingerprint: str,
) -> Optional[dict[str, Any]]:
    row = db.query(models.IdempotencyKey).filter(models.IdempotencyKey.key == key).first()
    if row is None:
        return None
    if row.endpoint != endpoint or row.request_hash != fingerprint:
        raise HTTPException(status_code=422, detail="Idempotency key reused with a different request")
    return {"status_code": row.response_status, "body": json.loads(row.response_body)}


def store_idempotent_response(
    db: Session,
    key: str,
    endpoint: str,
    fingerprint: str,
    status_code: int,
    body: dict[str, Any],
) -> None:
    db.add(
        models.IdempotencyKey(
            key=key,
            endpoint=endpoint,
            request_hash=fingerprint,
            response_status=status_code,
            response_body=json.dumps(body, default=str, separators=(",", ":")),
        )
    )