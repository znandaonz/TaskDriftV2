def test_subtask_progress_and_cascade_delete(client):
    task = client.post("/tasks", json={"title": "Ship release"}).json()
    assert task["subtask_total"] == 0
    assert task["subtask_done"] == 0

    s1 = client.post(f"/tasks/{task['id']}/subtasks", json={"title": "Run tests"}).json()
    s2 = client.post(f"/tasks/{task['id']}/subtasks", json={"title": "Tag release"}).json()

    client.put(f"/subtasks/{s1['id']}", json={"done": True})

    fetched = client.get("/tasks").json()[0]
    assert fetched["subtask_total"] == 2
    assert fetched["subtask_done"] == 1
    assert [s["id"] for s in fetched["subtasks"]] == [s1["id"], s2["id"]]

    # Reorder subtasks validly
    reordered = client.put(
        f"/tasks/{task['id']}/subtasks/reorder",
        json={"order": [s2["id"], s1["id"]]},
    )
    assert reordered.status_code == 200
    assert [s["id"] for s in reordered.json()] == [s2["id"], s1["id"]]

    # Deleting parent task cascades subtasks cleanly
    del_res = client.delete(f"/tasks/{task['id']}")
    assert del_res.status_code == 204
    assert client.put(f"/subtasks/{s1['id']}", json={"done": False}).status_code == 404


def test_list_deletion_moves_tasks_to_inbox(client):
    proj = client.post("/lists", json={"name": "Work", "color": "#2563eb"}).json()
    task = client.post("/tasks", json={"title": "Prepare deck", "list_id": proj["id"]}).json()
    assert task["list_id"] == proj["id"]

    del_res = client.delete(f"/lists/{proj['id']}")
    assert del_res.status_code == 204

    tasks = client.get("/tasks").json()
    assert len(tasks) == 1
    assert tasks[0]["list_id"] is None

    inbox_tasks = client.get("/tasks?list_id=inbox").json()
    assert len(inbox_tasks) == 1
    assert inbox_tasks[0]["id"] == task["id"]


def test_tag_filtering_and_search(client):
    client.post(
        "/tasks",
        json={
            "title": "Buy coffee beans",
            "tags": ["Errands", "Kitchen"],
            "notes": "Whole bean espresso roast",
        },
    )
    client.post(
        "/tasks",
        json={
            "title": "Quarterly review",
            "tags": "work, focus",
            "notes": "Prepare metrics",
        },
    )

    errands = client.get("/tasks?tag=errands").json()
    assert len(errands) == 1
    assert errands[0]["title"] == "Buy coffee beans"

    notes_match = client.get("/tasks?q=espresso").json()
    assert len(notes_match) == 1
    assert notes_match[0]["title"] == "Buy coffee beans"

    tags = client.get("/tags").json()
    assert [t["name"] for t in tags] == ["errands", "focus", "kitchen", "work"]


def test_reorder_accepts_partial_task_ids_and_rejects_duplicates_or_unknown(client):
    t1 = client.post("/tasks", json={"title": "First"}).json()
    t2 = client.post("/tasks", json={"title": "Second"}).json()
    t3 = client.post("/tasks", json={"title": "Third"}).json()
    s1 = client.post(f"/tasks/{t1['id']}/subtasks", json={"title": "Sub 1"}).json()
    s2 = client.post(f"/tasks/{t1['id']}/subtasks", json={"title": "Sub 2"}).json()
    l1 = client.post("/lists", json={"name": "List A"}).json()
    l2 = client.post("/lists", json={"name": "List B"}).json()

    # Establish a known full order before testing partial reorder.
    established = client.put(
        "/tasks/reorder",
        json={"order": [t1["id"], t2["id"], t3["id"]]},
    )
    assert established.status_code == 200
    assert [task["id"] for task in established.json()] == [t1["id"], t2["id"], t3["id"]]

    # Partial reorder: unselected tasks keep their relative order.
    partial = client.put("/tasks/reorder", json={"order": [t3["id"], t1["id"]]})
    assert partial.status_code == 200
    assert [task["id"] for task in partial.json()] == [t2["id"], t3["id"], t1["id"]]

    # Duplicate ID
    assert client.put("/tasks/reorder", json={"order": [t1["id"], t1["id"]]}).status_code == 400
    # Extra unknown ID
    assert (
        client.put("/tasks/reorder", json={"order": [t1["id"], t2["id"], 9999]}).status_code
        == 400
    )
    # Empty order
    assert client.put("/tasks/reorder", json={"order": []}).status_code == 400

    # Full reorder still works
    full = client.put(
        "/tasks/reorder",
        json={"order": [t2["id"], t1["id"], t3["id"]]},
    )
    assert full.status_code == 200
    assert [task["id"] for task in full.json()] == [t2["id"], t1["id"], t3["id"]]

    # Subtask reorder validation
    assert (
        client.put(f"/tasks/{t1['id']}/subtasks/reorder", json={"order": [s1["id"]]}).status_code
        == 400
    )
    assert (
        client.put(
            f"/tasks/{t1['id']}/subtasks/reorder", json={"order": [s1["id"], s1["id"]]}
        ).status_code
        == 400
    )
    assert (
        client.put(
            f"/tasks/{t1['id']}/subtasks/reorder", json={"order": [s2["id"], s1["id"]]}
        ).status_code
        == 200
    )

    # List reorder validation
    assert client.put("/lists/reorder", json={"order": [l1["id"]]}).status_code == 400
    assert (
        client.put("/lists/reorder", json={"order": [l2["id"], l1["id"]]}).status_code == 200
    )


def test_whitespace_title_rejected_and_utc_z_due_dates(client):
    assert client.post("/tasks", json={"title": "   \t\n "}).status_code == 422
    created = client.post(
        "/tasks",
        json={"title": "  Valid title  ", "due_date": "2026-12-20"},
    )
    assert created.status_code == 201
    data = created.json()
    assert data["title"] == "Valid title"
    assert data["due_date"] == "2026-12-20T12:00:00Z"
    assert data["created_at"].endswith("Z")

    assert client.put(f"/tasks/{data['id']}", json={"title": "   "}).status_code == 422
