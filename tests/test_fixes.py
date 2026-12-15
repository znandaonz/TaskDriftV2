from datetime import datetime, timezone

from services.recurrence import occurrence_due_date


def _snapshot(task):
    return {
        "id": task["id"],
        "title": task["title"],
        "done": task["done"],
        "created_at": task["created_at"],
        "due_date": task["due_date"],
        "tags": task["tags"],
        "position": task["position"],
        "notes": task["notes"],
        "list_id": task["list_id"],
        "recurrence": task["recurrence"],
        "recurrence_interval": task["recurrence_interval"],
        "series_id": task.get("series_id"),
        "recurrence_anchor": task.get("recurrence_anchor"),
        "recurrence_index": task.get("recurrence_index", 0),
        "subtasks": [
            {
                "id": sub["id"],
                "title": sub["title"],
                "done": sub["done"],
                "position": sub["position"],
            }
            for sub in task["subtasks"]
        ],
    }


def test_monthly_series_advances_from_stable_anchor():
    anchor = datetime(2026, 1, 31, 12, 0, tzinfo=timezone.utc)
    assert occurrence_due_date(anchor, "monthly", 1, 1).day == 28
    assert occurrence_due_date(anchor, "monthly", 1, 2).day == 31
    assert occurrence_due_date(anchor, "monthly", 1, 3).day == 30
    assert occurrence_due_date(anchor, "monthly", 1, 4).day == 31


def test_completing_recurring_task_creates_series_continuation(client):
    created = client.post(
        "/tasks",
        json={"title": "Monthly report", "due_date": "2026-01-31T12:00:00Z", "recurrence": "monthly"},
    ).json()
    assert created["series_id"]
    assert created["recurrence_index"] == 0
    assert created["recurrence_anchor"].startswith("2026-01-31")

    completed = client.put(f"/tasks/{created['id']}", json={"done": True}).json()
    nxt = completed["next_occurrence"]
    assert nxt is not None
    assert nxt["id"] != created["id"]
    assert nxt["series_id"] == created["series_id"]
    assert nxt["recurrence_index"] == 1
    assert nxt["recurrence_anchor"] == created["recurrence_anchor"]
    assert nxt["due_date"].startswith("2026-02-28")

    again = client.put(f"/tasks/{nxt['id']}", json={"done": True}).json()
    nxt2 = again["next_occurrence"]
    assert nxt2 is not None
    assert nxt2["recurrence_index"] == 2
    assert nxt2["due_date"].startswith("2026-03-31")


def test_completion_is_idempotent(client):
    created = client.post(
        "/tasks",
        json={"title": "Idempotent habit", "recurrence": "daily"},
    ).json()
    headers = {"Idempotency-Key": "complete-task-1"}
    first = client.put(f"/tasks/{created['id']}", json={"done": True}, headers=headers)
    second = client.put(f"/tasks/{created['id']}", json={"done": True}, headers=headers)

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    assert second.json()["next_occurrence"]["id"] == first.json()["next_occurrence"]["id"]

    conflict = client.put(
        f"/tasks/{created['id']}",
        json={"done": True, "title": "Changed"},
        headers=headers,
    )
    assert conflict.status_code == 422

    open_tasks = [t for t in client.get("/tasks").json() if t["title"] == "Idempotent habit" and not t["done"]]
    assert len(open_tasks) == 1


def test_undo_restore_keeps_single_next_occurrence(client):
    created = client.post(
        "/tasks",
        json={
            "title": "Restore me",
            "due_date": "2026-04-10T12:00:00Z",
            "recurrence": "weekly",
            "tags": ["restore"],
        },
    ).json()
    client.post(f"/tasks/{created['id']}/subtasks", json={"title": "Check one"})
    completed = client.put(f"/tasks/{created['id']}", json={"done": True}).json()
    nxt = completed["next_occurrence"]
    assert nxt is not None

    deleted = client.delete(f"/tasks/{created['id']}")
    assert deleted.status_code == 204

    restored = client.post("/tasks/restore", json=_snapshot(completed)).json()
    assert restored["id"] == completed["id"]
    assert restored["done"] is True
    assert restored["series_id"] == completed["series_id"]
    assert restored["recurrence_index"] == completed["recurrence_index"]

    restored_again = client.post("/tasks/restore", json=_snapshot(completed)).json()
    assert restored_again["id"] == restored["id"]

    open_occurrences = [
        t
        for t in client.get("/tasks")
        .json()
        if t["title"] == "Restore me" and not t["done"]
    ]
    assert len(open_occurrences) == 1
    assert open_occurrences[0]["id"] == nxt["id"]


def test_restore_conflict_when_id_exists_with_different_data(client):
    task = client.post("/tasks", json={"title": "Original"}).json()
    payload = _snapshot(task)
    payload["title"] = "Changed"
    response = client.post("/tasks/restore", json=payload)
    assert response.status_code == 409


def test_task_pagination_and_ready_health(client):
    for i in range(5):
        client.post("/tasks", json={"title": f"Task {i}"})

    page = client.get("/tasks?limit=2&offset=0").json()
    assert len(page) == 2
    page2 = client.get("/tasks?limit=2&offset=2").json()
    page3 = client.get("/tasks?limit=2&offset=4").json()
    assert len(page3) == 1
    assert {t["id"] for t in page + page2 + page3} == {
        t["id"] for t in client.get("/tasks").json()
    }
    assert client.get("/health/ready").json()["database"] == "ok"


def test_invalid_list_color_rejected(client):
    assert client.post("/lists", json={"name": "Bad", "color": "red"}).status_code == 422
    assert client.post("/lists", json={"name": "Good", "color": "#0d9488"}).status_code == 201


def test_rescheduling_open_occurrence_moves_series_anchor(client):
    created = client.post(
        "/tasks",
        json={
            "title": "Anchor me",
            "due_date": "2026-01-31T12:00:00Z",
            "recurrence": "monthly",
        },
    ).json()
    first_done = client.put(f"/tasks/{created['id']}", json={"done": True}).json()
    nxt = first_done["next_occurrence"]
    assert nxt["due_date"].startswith("2026-02-28")

    rescheduled = client.put(f"/tasks/{nxt['id']}", json={"due_date": "2026-03-15T12:00:00Z"}).json()
    assert rescheduled["recurrence_anchor"].startswith("2026-03-15")
    again = client.put(f"/tasks/{nxt['id']}", json={"done": True}).json()
    assert again["next_occurrence"]["due_date"].startswith("2026-04-15")


def test_api_token_is_optional_but_enforced_when_set(client, monkeypatch):
    assert client.get("/tasks").status_code == 200
    monkeypatch.setenv("APP_API_TOKEN", "secret-token")
    assert client.get("/tasks").status_code == 401
    assert client.get("/health").status_code == 200
    authorized = client.get("/tasks", headers={"Authorization": "Bearer secret-token"})
    assert authorized.status_code == 200
    assert client.get("/tasks", headers={"X-API-Key": "secret-token"}).status_code == 200


def test_export_returns_tasks_lists_and_tags(client):
    client.post("/lists", json={"name": "Work", "color": "#2563eb"})
    client.post("/tasks", json={"title": "Export me", "tags": ["export"]})
    payload = client.get("/export").json()
    assert payload["version"] == 1
    assert any(t["title"] == "Export me" for t in payload["tasks"])
    assert any(l["name"] == "Work" for l in payload["lists"])
    assert any(t["name"] == "export" for t in payload["tags"])