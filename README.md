# Drift — Tasks

A calm, thoughtful task tracker with a React + Vite + Framer Motion frontend and a FastAPI + SQLAlchemy 2 + Alembic backend.

## Features

- **Subtasks & Checklists**: Expandable checklists with animated progress bars, inline editing, drag-and-drop + keyboard reordering, and optional completion prompts.
- **Recurring Tasks**: Daily, weekly, and monthly schedules with custom intervals, month-end/leap-year clamping, and automatic next-occurrence creation on completion.
- **Notes**: Auto-growing task notes with debounced autosave (800ms) and blur persistence.
- **Projects / Lists & Tags**: Color-coded lists with Inbox fallback on deletion, case-insensitive normalized tags with autocomplete, and live search across titles and notes.
- **Smart & Calendar Views**: Local-timezone **Today**, **Upcoming (7 days)**, **Overdue**, **All**, **Completed**, and an interactive **Calendar** month grid with drag-to-reschedule.

## Environment Variables

See `.env.example` for all supported variables:

| Variable       | Default                                                     | Description                                             |
|----------------|-------------------------------------------------------------|---------------------------------------------------------|
| `DATABASE_URL` | `sqlite:///./tasks.db`                                      | SQLAlchemy DB URL (`postgres://` auto-normalized)       |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:3000,...`           | Comma-separated allowed CORS origins                    |
| `VITE_API_URL` | Railway fallback (or `/api` in local AI Studio preview)     | Base URL for the frontend API client                    |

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
pytest
```

## Frontend (React + Vite)

```sh
npm install
npm run dev
```

In standalone Vite dev mode with the FastAPI backend running on port 8000, set `VITE_API_URL=http://localhost:8000`.

## API Reference

| Method | Path                          | Description                                                    |
|--------|-------------------------------|----------------------------------------------------------------|
| GET    | `/health`                     | Service health check                                           |
| GET    | `/tasks`                      | List tasks (`?list_id=&tag=&done=&q=`)                         |
| POST   | `/tasks`                      | Create a task                                                  |
| PUT    | `/tasks/{id}`                 | Update a task (spawns `next_occurrence` if recurring & done)   |
| DELETE | `/tasks/{id}`                 | Delete a task (cascades subtasks)                              |
| PUT    | `/tasks/reorder`              | Reorder tasks (validates complete unique ID set)               |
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

## Deployment (GitHub Pages, no backend)

By default the app runs **entirely in the browser**: tasks, lists, subtasks, tags and recurring
tasks are stored in `localStorage`, so GitHub Pages is all you need.

1. Repo Settings → Pages → Source: **GitHub Actions**.
2. Push to `main`; `.github/workflows/deploy.yml` builds and publishes.
3. `base` in `vite.config.ts` must match the repo name (`/taskdrift/`).
4. Site URL: `https://znandaonz.github.io/taskdrift/`

Data is per browser/device. Clearing site data clears your tasks.

### Using the FastAPI backend instead (optional)

The `main.py` + `routers/` + `alembic/` backend is kept for local use or any host that runs Python
(Render, Fly, etc.). To make the frontend use it, set `VITE_API_URL` (or `VITE_DATA_MODE=remote`) at build time.

```sh
pip install -r requirements.txt
alembic upgrade head
uvicorn main:app --reload      # http://localhost:8000
VITE_API_URL=http://localhost:8000 npm run build
```

> `server.ts` is only a mock Express server used for the AI Studio preview.
