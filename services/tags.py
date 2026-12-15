from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import models


def sync_task_tags(db: Session, task: models.Task, tag_names: list[str]) -> None:
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in tag_names:
        clean = raw.strip().lower()
        if clean and clean not in seen:
            seen.add(clean)
            normalized.append(clean[:50])

    if not normalized:
        task.tags_rel = []
        return

    existing_tags = (
        db.query(models.Tag)
        .filter(func.lower(models.Tag.name).in_(normalized))
        .all()
    )
    existing_by_lower = {tag.name.lower(): tag for tag in existing_tags}

    resolved_tags: list[models.Tag] = []
    for name in normalized:
        tag = existing_by_lower.get(name)
        if tag is None:
            tag = models.Tag(name=name)
            try:
                with db.begin_nested():
                    db.add(tag)
                    db.flush()
            except IntegrityError:
                pass
            tag = (
                db.query(models.Tag)
                .filter(func.lower(models.Tag.name) == name)
                .one()
            )
            existing_by_lower[name] = tag
        resolved_tags.append(tag)

    task.tags_rel = resolved_tags
