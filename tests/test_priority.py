def test_task_priority_create_update_and_validation(client):
    default = client.post("/tasks", json={"title": "Default"}).json()
    assert default["priority"] == "none"

    created = client.post("/tasks", json={"title": "Urgent", "priority": "high"}).json()
    assert created["priority"] == "high"

    updated = client.put(f"/tasks/{created['id']}", json={"priority": "low"}).json()
    assert updated["priority"] == "low"

    assert client.post("/tasks", json={"title": "Bad", "priority": "urgent"}).status_code == 422


def test_recurring_next_occurrence_keeps_priority(client):
    created = client.post(
        "/tasks",
        json={"title": "Weekly report", "due_date": "2026-01-01T12:00:00Z", "recurrence": "weekly", "priority": "high"},
    ).json()
    completed = client.put(f"/tasks/{created['id']}", json={"done": True}).json()
    assert completed["next_occurrence"]["priority"] == "high"


def test_restore_legacy_snapshot_without_priority_defaults_to_none(client):
    task = client.post("/tasks", json={"title": "Legacy"}).json()
    client.delete(f"/tasks/{task['id']}")
    legacy_snapshot = {k: v for k, v in task.items() if k != "priority"}
    restored = client.post("/tasks/restore", json=legacy_snapshot)
    assert restored.status_code == 200
    assert restored.json()["priority"] == "none"
