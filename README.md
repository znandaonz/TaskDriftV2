# Drift — Tasks

A calm, thoughtful task tracker with a React + Vite + Framer Motion frontend and a FastAPI + SQLAlchemy 2 + Alembic backend.

Live demo: [https://znandaonz.github.io/TaskDriftV2/](https://znandaonz.github.io/TaskDriftV2/)

## Features

- **Subtasks & Checklists**: Expandable checklists with animated progress bars, inline editing, drag-and-drop + keyboard reordering, and optional completion prompts.
- **Recurring Tasks**: Daily, weekly, and monthly schedules with custom intervals, stable anchor-based month-end handling (Jan 31 → Feb 28 → Mar 31), series IDs, and automatic next-occurrence creation on completion.
- **Undo & Restore**: Deleting a task is undoable with a true snapshot restore (original IDs/order/subtasks) and no duplicate recurrence. Completion is idempotent via `Idempotency-Key`.
- **Notes**: Auto-growing task notes with debounced autosave, explicit saving/saved/failed state, retry, and flush on blur/collapse/unmount.
- **Projects / Lists & Tags**: Color-coded lists (validated hex colors) with Inbox fallback on deletion, case-insensitive normalized tags with autocomplete, and live search across titles and notes.
- **Priorities & Sorting**: Set `high`, `medium`, `low`, or `none` (default) when creating or editing a task, with a labelled marker on the task. Sort tasks by manual order, due date, or priority (tasks with no due date go last); manual drag/keyboard reordering is off while sorted.
- **Move to List by Dragging**: On desktop, drag a task onto a sidebar list or Inbox to move it (dropping on the same list does nothing). On mobile or when the sidebar is closed, use the task's list dropdown.
- **Smart & Calendar Views**: Local-timezone **Today**, **Upcoming (7 days)**, **Overdue**, **All**, **Completed**, and an interactive **Calendar** month grid with drag-to-reschedule on desktop.
- **Remote Hardening**: Optional API token, readiness check, request body limit, optional rate limit, pagination, and JSON export.

## Environment Variables

See `.env.example` for all supported variables:

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./tasks.db` | SQLAlchemy DB URL (`postgres://` auto-normalized) |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:3000,https://znandaonz.github.io` | Comma-separated allowed CORS origins |
| `VITE_API_URL` | empty | Base URL for the frontend API client (remote mode) |
| `VITE_API_TOKEN` | empty | Bearer token sent by the frontend when `APP_API_TOKEN` is set (self-hosted only) |
| `APP_API_TOKEN` | empty | When set, all non-health API routes require `Authorization: Bearer` or `X-API-Key` |
| `RATE_LIMIT_PER_MINUTE` | `0` (disabled) | In-memory per-route rate limit for the backend |
| `MAX_BODY_BYTES` | `1048576` | Maximum request body size |

## Backend (FastAPI + Alembic)

```sh
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Run database migrations (including legacy comma-separated tag migration)
alembic upgrade head

# Start API server
uvicorn main:app --reload
```

### Generating & Running Migrations

```sh
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

### Running Tests

```sh
npm install
npm run lint
npm test                 # Vitest: localApi recurrence/restore/priority contracts, sorting, drag-to-list and UI storage safety
pytest                   # API tests (including priorities) + Alembic migration/upgrade/downgrade tests
```

`pytest` includes `tests/test_migrations.py`, which verifies fresh upgrades/downgrades, the legacy comma-tag migration path, and the task priority column default.

## Frontend (React + Vite)

```sh
npm install
npm run dev          # Vite dev server on http://localhost:5173 (localStorage mode)
```

In standalone Vite dev mode with the FastAPI backend running on port 8000, set `VITE_API_URL=http://localhost:8000`. For a token-protected backend, also set `VITE_API_TOKEN`; this is only appropriate for self-hosted/single-user deployments, not a public static site.

## API Reference

| Method | Path                          | Description                                                    |
|--------|-------------------------------|----------------------------------------------------------------|
| GET    | `/health`                     | Process health check                                           |
| GET    | `/health/ready`               | Readiness check including database connectivity                |
| GET    | `/tasks`                      | List tasks (`?list_id=&tag=&done=&q=&limit=&offset=`)          |
| POST   | `/tasks`                      | Create a task (recurring tasks get a series ID/anchor)         |
| PUT    | `/tasks/{id}`                 | Update a task; recurring completion creates `next_occurrence`  |
| POST   | `/tasks/restore`              | True restore of a deleted task snapshot (no recurrence expansion) |
| DELETE | `/tasks/{id}`                 | Delete a task (cascades subtasks)                              |
| PUT    | `/tasks/reorder`              | Reorder tasks (partial IDs allowed; unselected keep relative order) |
| GET    | `/export`                     | JSON export of tasks, lists, and tags                          |
| POST   | `/tasks/{id}/subtasks`        | Create a subtask                                               |
| PUT    | `/subtasks/{id}`              | Update a subtask                                               |
| DELETE | `/subtasks/{id}`              | Delete a subtask                                               |
| PUT    | `/tasks/{id}/subtasks/reorder`| Reorder subtasks for a task                                    |
| GET    | `/lists`                      | List all project lists with open task counts                   |
| POST   | `/lists`                      | Create a list                                                  |
| PUT    | `/lists/{id}`                 | Rename or recolor a list                                       |
| DELETE | `/lists/{id}`                 | Delete a list (moves tasks to Inbox `list_id=NULL`)            |
| PUT    | `/lists/reorder`              | Reorder lists                                                  |
| GET    | `/tags`                       | List all active tags with task counts                          |

`PUT /tasks/{id}` accepts an optional `Idempotency-Key` header; replaying the same key and payload returns the original response instead of creating another recurring occurrence. `GET /tasks` defaults to 500 rows per page and accepts `limit` (1–500) and `offset`; the frontend follows pages automatically when using the backend.

`PUT /tasks/reorder` accepts a partial ID list. The selected tasks are reordered among themselves and inserted at the slot of the first selected task; unselected tasks keep their relative order. Empty lists, duplicates, and unknown IDs return `400`.

`/export` is a JSON backup of tasks, lists, and tags. Pair it with database backups for a complete recovery strategy.

## Deployment (GitHub Pages, no backend)

By default the app runs **entirely in the browser**: tasks, lists, subtasks, tags and recurring
tasks are stored in `localStorage`, so GitHub Pages is all you need.

1. Repo Settings → Pages → Source: **GitHub Actions**.
2. Push to `main`; `.github/workflows/deploy.yml` builds and publishes.
3. `base` in `vite.config.ts` must match the repo name (`/TaskDriftV2/`).
4. Site URL: `https://znandaonz.github.io/TaskDriftV2/`

Data is per browser/device. Clearing site data clears your tasks. For durable copies, use the remote `/export` endpoint or database backups; local-only mode has no automatic cloud backup.

### Using the FastAPI backend instead (optional)

The `main.py` + `routers/` + `alembic/` backend is kept for local use or any host that runs Python
(Render, Fly, etc.). To make the frontend use it, set `VITE_API_URL` (or `VITE_DATA_MODE=remote`) at build time.
If `APP_API_TOKEN` is set on the backend, set `VITE_API_TOKEN` too (self-hosted/single-user only).

```sh
pip install -r requirements.txt
alembic upgrade head
uvicorn main:app --reload      # http://localhost:8000
VITE_API_URL=http://localhost:8000 npm run build
```

For local development, run `npm run dev` for the Vite app and `npm run dev:api` for the API; the frontend defaults to localStorage mode and only calls the API when `VITE_API_URL`/remote mode is configured.
