from datetime import datetime, timezone

from models import RecurrenceType
from services.recurrence import advance_due_date


def test_advance_daily_and_weekly():
    start = datetime(2026, 3, 10, 12, 0, 0, tzinfo=timezone.utc)
    assert advance_due_date(start, RecurrenceType.daily, 1) == datetime(
        2026, 3, 11, 12, 0, 0, tzinfo=timezone.utc
    )
    assert advance_due_date(start, RecurrenceType.daily, 3) == datetime(
        2026, 3, 13, 12, 0, 0, tzinfo=timezone.utc
    )
    assert advance_due_date(start, RecurrenceType.weekly, 2) == datetime(
        2026, 3, 24, 12, 0, 0, tzinfo=timezone.utc
    )


def test_advance_monthly_month_end_non_leap_year():
    jan_31 = datetime(2025, 1, 31, 12, 0, 0, tzinfo=timezone.utc)
    feb_28 = advance_due_date(jan_31, RecurrenceType.monthly, 1)
    assert feb_28 == datetime(2025, 2, 28, 12, 0, 0, tzinfo=timezone.utc)


def test_advance_monthly_month_end_leap_year():
    jan_31_leap = datetime(2024, 1, 31, 12, 0, 0, tzinfo=timezone.utc)
    feb_29 = advance_due_date(jan_31_leap, RecurrenceType.monthly, 1)
    assert feb_29 == datetime(2024, 2, 29, 12, 0, 0, tzinfo=timezone.utc)


def test_advance_monthly_year_rollover_and_30_day_month():
    mar_31 = datetime(2026, 3, 31, 12, 0, 0, tzinfo=timezone.utc)
    assert advance_due_date(mar_31, RecurrenceType.monthly, 1) == datetime(
        2026, 4, 30, 12, 0, 0, tzinfo=timezone.utc
    )

    nov_30 = datetime(2026, 11, 30, 12, 0, 0, tzinfo=timezone.utc)
    assert advance_due_date(nov_30, RecurrenceType.monthly, 2) == datetime(
        2027, 1, 30, 12, 0, 0, tzinfo=timezone.utc
    )


def test_advance_without_original_due_date_uses_today():
    fake_today = datetime(2026, 6, 15, 22, 30, 0, tzinfo=timezone.utc)
    next_due = advance_due_date(None, RecurrenceType.weekly, 1, today_utc=fake_today)
    assert next_due == datetime(2026, 6, 22, 12, 0, 0, tzinfo=timezone.utc)


def test_completing_recurring_task_creates_next_occurrence_once(client):
    list_res = client.post("/lists", json={"name": "Chores", "color": "#0d9488"})
    assert list_res.status_code == 201
    list_id = list_res.json()["id"]

    create_res = client.post(
        "/tasks",
        json={
            "title": "Pay rent",
            "due_date": "2024-01-31",
            "tags": ["finance", "home"],
            "notes": "Send via bank transfer",
            "list_id": list_id,
            "recurrence": "monthly",
            "recurrence_interval": 1,
        },
    )
    assert create_res.status_code == 201
    task = create_res.json()
    assert task["due_date"] == "2024-01-31T12:00:00Z"

    sub1 = client.post(f"/tasks/{task['id']}/subtasks", json={"title": "Check balance"}).json()
    client.put(f"/subtasks/{sub1['id']}", json={"done": True})

    complete_res = client.put(f"/tasks/{task['id']}", json={"done": True})
    assert complete_res.status_code == 200
    payload = complete_res.json()
    assert payload["done"] is True
    assert payload["next_occurrence"] is not None

    next_task = payload["next_occurrence"]
    assert next_task["title"] == "Pay rent"
    assert next_task["done"] is False
    assert next_task["due_date"] == "2024-02-29T12:00:00Z"
    assert next_task["list_id"] == list_id
    assert next_task["notes"] == "Send via bank transfer"
    assert sorted(next_task["tags"]) == ["finance", "home"]
    assert len(next_task["subtasks"]) == 1
    assert next_task["subtasks"][0]["title"] == "Check balance"
    assert next_task["subtasks"][0]["done"] is False

    # Un-completing must NOT create another occurrence.
    uncomplete_res = client.put(f"/tasks/{task['id']}", json={"done": False})
    assert uncomplete_res.status_code == 200
    assert uncomplete_res.json()["next_occurrence"] is None

    all_tasks = client.get("/tasks").json()
    assert len(all_tasks) == 2
