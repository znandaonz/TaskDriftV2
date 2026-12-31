import re
from datetime import datetime, timezone
from typing import Annotated, Optional, Union

from pydantic import BaseModel, BeforeValidator, Field, PlainSerializer, field_validator

from models import PriorityType, RecurrenceType

DATE_ONLY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _parse_utc_datetime(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        if DATE_ONLY_RE.match(raw):
            year, month, day = map(int, raw.split("-"))
            # Noon UTC avoids date-line / timezone day shifts across UTC-11..UTC+11.
            return datetime(year, month, day, 12, 0, 0, tzinfo=timezone.utc)
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    return value


def _serialize_utc_datetime(value: Optional[datetime]) -> Optional[str]:
    if value is None:
        return None
    dt = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


UTCDateTime = Annotated[
    datetime,
    BeforeValidator(_parse_utc_datetime),
    PlainSerializer(_serialize_utc_datetime, return_type=str),
]


def _validate_non_empty_text(value: str, field_name: str = "Title") -> str:
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_name} cannot be empty or whitespace")
    return stripped


COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _validate_color(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    if not COLOR_RE.match(value):
        raise ValueError("Color must be a 6-digit hex color such as #0d9488")
    return value


def _normalize_tags(value: Union[list[str], str, None]) -> list[str]:
    if value is None:
        return []
    raw_items = value.split(",") if isinstance(value, str) else value
    seen: set[str] = set()
    cleaned: list[str] = []
    for item in raw_items:
        tag = str(item).strip()
        if not tag:
            continue
        key = tag.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(key[:50])
    return cleaned


class SubtaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: str) -> str:
        return _validate_non_empty_text(v, "Subtask title")


class SubtaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    done: Optional[bool] = None

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_non_empty_text(v, "Subtask title")


class SubtaskOut(BaseModel):
    id: int
    task_id: int
    title: str
    done: bool
    position: int

    class Config:
        from_attributes = True


class TaskListCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    color: str = Field(default="#0d9488", max_length=20)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, v: str) -> str:
        return _validate_non_empty_text(v, "List name")

    @field_validator("color")
    @classmethod
    def color_valid(cls, v: str) -> str:
        return _validate_color(v)


class TaskListUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    color: Optional[str] = Field(default=None, max_length=20)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_non_empty_text(v, "List name")

    @field_validator("color")
    @classmethod
    def color_valid(cls, v: Optional[str]) -> Optional[str]:
        return _validate_color(v)


class TaskListOut(BaseModel):
    id: int
    name: str
    color: str
    position: int
    task_count: int = 0

    class Config:
        from_attributes = True


class TagOut(BaseModel):
    id: int
    name: str
    task_count: int = 0

    class Config:
        from_attributes = True


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_date: Optional[UTCDateTime] = None
    tags: Union[list[str], str] = Field(default_factory=list)
    notes: Optional[str] = Field(default=None, max_length=5000)
    list_id: Optional[int] = None
    recurrence: RecurrenceType = RecurrenceType.none
    recurrence_interval: int = Field(default=1, ge=1, le=365)
    priority: PriorityType = PriorityType.none

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: str) -> str:
        return _validate_non_empty_text(v, "Title")

    @field_validator("tags", mode="before")
    @classmethod
    def normalize_tags(cls, v: Union[list[str], str, None]) -> list[str]:
        return _normalize_tags(v)


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    done: Optional[bool] = None
    due_date: Optional[UTCDateTime] = None
    tags: Optional[Union[list[str], str]] = None
    notes: Optional[str] = Field(default=None, max_length=5000)
    list_id: Optional[int] = None
    recurrence: Optional[RecurrenceType] = None
    recurrence_interval: Optional[int] = Field(default=None, ge=1, le=365)
    priority: Optional[PriorityType] = None
    clear_due_date: bool = False
    clear_list_id: bool = False

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_non_empty_text(v, "Title")

    @field_validator("tags", mode="before")
    @classmethod
    def normalize_tags(cls, v: Optional[Union[list[str], str]]) -> Optional[list[str]]:
        if v is None:
            return None
        return _normalize_tags(v)


class SubtaskRestore(BaseModel):
    id: int
    title: str
    done: bool
    position: int


class TaskRestore(BaseModel):
    id: int
    title: str
    done: bool
    created_at: UTCDateTime
    due_date: Optional[UTCDateTime] = None
    tags: list[str] = Field(default_factory=list)
    position: int
    notes: Optional[str] = None
    list_id: Optional[int] = None
    recurrence: RecurrenceType = RecurrenceType.none
    recurrence_interval: int = Field(default=1, ge=1, le=365)
    series_id: Optional[str] = None
    recurrence_anchor: Optional[UTCDateTime] = None
    recurrence_index: int = Field(default=0, ge=0)
    priority: PriorityType = PriorityType.none
    subtasks: list[SubtaskRestore] = Field(default_factory=list)


class ReorderRequest(BaseModel):
    order: list[int]


class TaskOut(BaseModel):
    id: int
    title: str
    done: bool
    created_at: UTCDateTime
    due_date: Optional[UTCDateTime] = None
    tags: list[str] = Field(default_factory=list)
    position: int
    notes: Optional[str] = None
    list_id: Optional[int] = None
    recurrence: RecurrenceType = RecurrenceType.none
    recurrence_interval: int = 1
    series_id: Optional[str] = None
    recurrence_anchor: Optional[UTCDateTime] = None
    recurrence_index: int = 0
    priority: PriorityType = PriorityType.none
    subtasks: list[SubtaskOut] = Field(default_factory=list)
    subtask_total: int = 0
    subtask_done: int = 0
    next_occurrence: Optional["TaskOut"] = None

    class Config:
        from_attributes = True


TaskOut.model_rebuild()
