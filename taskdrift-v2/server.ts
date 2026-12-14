import express from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer } from "vite";

type RecurrenceType = "none" | "daily" | "weekly" | "monthly";

interface SubtaskRecord {
  id: number;
  task_id: number;
  title: string;
  done: boolean;
  position: number;
}

interface TaskRecord {
  id: number;
  title: string;
  done: boolean;
  created_at: string;
  due_date: string | null;
  tags: string[];
  position: number;
  notes: string | null;
  list_id: number | null;
  recurrence: RecurrenceType;
  recurrence_interval: number;
}

interface ListRecord {
  id: number;
  name: string;
  color: string;
  position: number;
}

interface StoreData {
  nextTaskId: number;
  nextSubtaskId: number;
  nextListId: number;
  lists: ListRecord[];
  tasks: TaskRecord[];
  subtasks: SubtaskRecord[];
}

const DATA_FILE = path.resolve(process.cwd(), ".drift-data.json");
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcIsoNoonForLocalDate(offsetDays: number): string {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, 12, 0, 0),
  );
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function createSeedData(): StoreData {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    nextTaskId: 7,
    nextSubtaskId: 8,
    nextListId: 4,
    lists: [
      { id: 1, name: "Product Launch", color: "#0d9488", position: 0 },
      { id: 2, name: "Personal", color: "#2563eb", position: 1 },
      { id: 3, name: "Reading & Notes", color: "#d97706", position: 2 },
    ],
    tasks: [
      {
        id: 1,
        title: "Finalize Q4 release checklist",
        done: false,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(0),
        tags: ["release", "work"],
        position: 0,
        notes: "Verify Alembic migrations run cleanly against staging Postgres before tagging v2.0.",
        list_id: 1,
        recurrence: "none",
        recurrence_interval: 1,
      },
      {
        id: 2,
        title: "Weekly inbox & calendar review",
        done: false,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(0),
        tags: ["planning", "routine"],
        position: 1,
        notes: "Clear stale items, confirm next week's recurring deadlines, and reprioritize Inbox.",
        list_id: 2,
        recurrence: "weekly",
        recurrence_interval: 1,
      },
      {
        id: 3,
        title: "Renew domain & SSL monitoring",
        done: false,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(-1),
        tags: ["ops", "urgent"],
        position: 2,
        notes: null,
        list_id: 1,
        recurrence: "monthly",
        recurrence_interval: 1,
      },
      {
        id: 4,
        title: "Draft onboarding copy for mobile drawer",
        done: false,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(2),
        tags: ["design", "work"],
        position: 3,
        notes: "Keep copy concise and test layout down to 360px viewport width.",
        list_id: 1,
        recurrence: "none",
        recurrence_interval: 1,
      },
      {
        id: 5,
        title: "Pick up espresso beans on the way home",
        done: false,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(1),
        tags: ["errands"],
        position: 4,
        notes: null,
        list_id: null,
        recurrence: "none",
        recurrence_interval: 1,
      },
      {
        id: 6,
        title: "Read Designing Data-Intensive Applications Ch. 7",
        done: true,
        created_at: nowIso,
        due_date: toUtcIsoNoonForLocalDate(-2),
        tags: ["reading"],
        position: 5,
        notes: "Focus on serializability and snapshot isolation edge cases.",
        list_id: 3,
        recurrence: "none",
        recurrence_interval: 1,
      },
    ],
    subtasks: [
      { id: 1, task_id: 1, title: "Run Alembic upgrade head on staging", done: true, position: 0 },
      { id: 2, task_id: 1, title: "Verify UTC timestamps end with Z", done: true, position: 1 },
      { id: 3, task_id: 1, title: "Publish changelog notes", done: false, position: 2 },
      { id: 4, task_id: 2, title: "Triage Inbox tasks", done: false, position: 0 },
      { id: 5, task_id: 2, title: "Schedule top 3 priorities for next week", done: false, position: 1 },
      { id: 6, task_id: 4, title: "Check light & dark mode contrast", done: true, position: 0 },
      { id: 7, task_id: 4, title: "Test keyboard navigation", done: false, position: 1 },
    ],
  };
}

function loadStore(): StoreData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as StoreData;
      return parsed;
    }
  } catch {
    // Fall back to fresh seed if corrupted
  }
  const seed = createSeedData();
  saveStore(seed);
  return seed;
}

function saveStore(data: StoreData): void {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

function parseUtcDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (DATE_ONLY_RE.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid due_date format");
  }
  return parsed.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function normalizeTags(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const clean = String(item).trim().toLowerCase().slice(0, 50);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

function advanceDueDate(
  originalDue: string | null,
  recurrence: RecurrenceType,
  interval: number,
): string | null {
  if (recurrence === "none") return null;
  const step = Math.max(1, Math.floor(interval || 1));
  const anchor = originalDue
    ? new Date(originalDue)
    : (() => {
        const now = new Date();
        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));
      })();

  if (recurrence === "daily") {
    const next = new Date(anchor.getTime() + step * 86400_000);
    return next.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  if (recurrence === "weekly") {
    const next = new Date(anchor.getTime() + step * 7 * 86400_000);
    return next.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  if (recurrence === "monthly") {
    const totalMonths = anchor.getUTCMonth() + step;
    const targetYear = anchor.getUTCFullYear() + Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const targetDay = Math.min(anchor.getUTCDate(), daysInTargetMonth);
    const next = new Date(
      Date.UTC(
        targetYear,
        targetMonth,
        targetDay,
        anchor.getUTCHours(),
        anchor.getUTCMinutes(),
        anchor.getUTCSeconds(),
      ),
    );
    return next.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  return null;
}

interface FormattedTask extends TaskRecord {
  subtasks: SubtaskRecord[];
  subtask_total: number;
  subtask_done: number;
  next_occurrence: FormattedTask | null;
}

function formatTask(
  store: StoreData,
  task: TaskRecord,
  nextOcc?: TaskRecord | null,
): FormattedTask {
  const subs = store.subtasks
    .filter((s) => s.task_id === task.id)
    .sort((a, b) => a.position - b.position || a.id - b.id);
  const doneCount = subs.filter((s) => s.done).length;
  return {
    ...task,
    tags: [...task.tags].sort(),
    subtasks: subs,
    subtask_total: subs.length,
    subtask_done: doneCount,
    next_occurrence: nextOcc ? formatTask(store, nextOcc, null) : null,
  };
}

function hasExactIds(submitted: unknown, existingIds: number[]): boolean {
  if (!Array.isArray(submitted)) return false;
  if (submitted.length !== existingIds.length) return false;
  const subSet = new Set(submitted);
  if (subSet.size !== existingIds.length) return false;
  return existingIds.every((id) => subSet.has(id));
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const api = express.Router();

  api.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  api.get("/tasks", (req, res) => {
    const store = loadStore();
    let tasks = [...store.tasks];

    const listIdParam = typeof req.query.list_id === "string" ? req.query.list_id.trim() : "";
    if (listIdParam !== "") {
      const lower = listIdParam.toLowerCase();
      if (lower === "inbox" || lower === "null" || lower === "none" || lower === "0") {
        tasks = tasks.filter((t) => t.list_id === null);
      } else {
        const parsed = Number(lower);
        if (!Number.isInteger(parsed)) {
          return res.status(400).json({ detail: "Invalid list_id filter" });
        }
        tasks = tasks.filter((t) => t.list_id === parsed);
      }
    }

    const tagParam = typeof req.query.tag === "string" ? req.query.tag.trim().toLowerCase() : "";
    if (tagParam !== "") {
      tasks = tasks.filter((t) => t.tags.some((tg) => tg.toLowerCase() === tagParam));
    }

    if (typeof req.query.done === "string" && req.query.done !== "") {
      const wantDone = req.query.done.toLowerCase() === "true";
      tasks = tasks.filter((t) => t.done === wantDone);
    }

    const qParam = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    if (qParam !== "") {
      tasks = tasks.filter(
        (t) =>
          t.title.toLowerCase().includes(qParam) ||
          (t.notes ? t.notes.toLowerCase().includes(qParam) : false),
      );
    }

    tasks.sort((a, b) => a.position - b.position || a.id - b.id);
    return res.json(tasks.map((t) => formatTask(store, t)));
  });

  api.post("/tasks", (req, res) => {
    const store = loadStore();
    const body = req.body ?? {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 200) {
      return res.status(422).json({ detail: "Title must be between 1 and 200 non-whitespace characters" });
    }

    const listId = body.list_id !== undefined && body.list_id !== null ? Number(body.list_id) : null;
    if (listId !== null && !store.lists.some((l) => l.id === listId)) {
      return res.status(404).json({ detail: "List not found" });
    }

    let dueDate: string | null = null;
    try {
      dueDate = parseUtcDate(body.due_date);
    } catch {
      return res.status(422).json({ detail: "Invalid due_date" });
    }

    const recurrence: RecurrenceType = ["none", "daily", "weekly", "monthly"].includes(body.recurrence)
      ? body.recurrence
      : "none";
    const interval = Math.max(1, Math.min(365, Number(body.recurrence_interval) || 1));
    const notes = typeof body.notes === "string" ? body.notes.slice(0, 5000) : null;

    const minPos = store.tasks.reduce((min, t) => Math.min(min, t.position), 0);
    const newTask: TaskRecord = {
      id: store.nextTaskId++,
      title,
      done: false,
      created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      due_date: dueDate,
      tags: normalizeTags(body.tags),
      position: store.tasks.length === 0 ? 0 : minPos - 1,
      notes: notes && notes.length > 0 ? notes : null,
      list_id: listId,
      recurrence,
      recurrence_interval: interval,
    };
    store.tasks.push(newTask);
    saveStore(store);
    return res.status(201).json(formatTask(store, newTask));
  });

  api.put("/tasks/reorder", (req, res) => {
    const store = loadStore();
    const order = req.body?.order;
    const existingIds = store.tasks.map((t) => t.id);
    if (!hasExactIds(order, existingIds)) {
      return res.status(400).json({
        detail: "order must contain a complete, unique set of all existing task IDs",
      });
    }
    const byId = new Map(store.tasks.map((t) => [t.id, t]));
    (order as number[]).forEach((id, idx) => {
      const t = byId.get(id);
      if (t) t.position = idx;
    });
    saveStore(store);
    const sorted = [...store.tasks].sort((a, b) => a.position - b.position || a.id - b.id);
    return res.json(sorted.map((t) => formatTask(store, t)));
  });

  api.put("/tasks/:id", (req, res) => {
    const store = loadStore();
    const id = Number(req.params.id);
    const task = store.tasks.find((t) => t.id === id);
    if (!task) return res.status(404).json({ detail: "Task not found" });

    const body = req.body ?? {};
    const wasDone = task.done;

    if (body.title !== undefined) {
      const stripped = typeof body.title === "string" ? body.title.trim() : "";
      if (!stripped || stripped.length > 200) {
        return res.status(422).json({ detail: "Title cannot be empty or whitespace" });
      }
      task.title = stripped;
    }

    if (typeof body.done === "boolean") {
      task.done = body.done;
    }

    if (body.clear_due_date === true) {
      task.due_date = null;
    } else if (body.due_date !== undefined && body.due_date !== null) {
      try {
        task.due_date = parseUtcDate(body.due_date);
      } catch {
        return res.status(422).json({ detail: "Invalid due_date" });
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, "notes")) {
      task.notes =
        typeof body.notes === "string" && body.notes.length > 0 ? body.notes.slice(0, 5000) : null;
    }

    if (body.clear_list_id === true || (Object.prototype.hasOwnProperty.call(body, "list_id") && body.list_id === null)) {
      task.list_id = null;
    } else if (body.list_id !== undefined && body.list_id !== null) {
      const lid = Number(body.list_id);
      if (!store.lists.some((l) => l.id === lid)) {
        return res.status(404).json({ detail: "List not found" });
      }
      task.list_id = lid;
    }

    if (body.recurrence !== undefined && ["none", "daily", "weekly", "monthly"].includes(body.recurrence)) {
      task.recurrence = body.recurrence;
    }
    if (body.recurrence_interval !== undefined) {
      task.recurrence_interval = Math.max(1, Math.min(365, Number(body.recurrence_interval) || 1));
    }

    if (body.tags !== undefined && body.tags !== null) {
      task.tags = normalizeTags(body.tags);
    }

    let nextOcc: TaskRecord | null = null;
    if (!wasDone && task.done && task.recurrence !== "none") {
      const nextDue = advanceDueDate(task.due_date, task.recurrence, task.recurrence_interval);
      const minPos = store.tasks.reduce((min, t) => Math.min(min, t.position), 0);
      nextOcc = {
        id: store.nextTaskId++,
        title: task.title,
        done: false,
        created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        due_date: nextDue,
        tags: [...task.tags],
        position: minPos - 1,
        notes: task.notes,
        list_id: task.list_id,
        recurrence: task.recurrence,
        recurrence_interval: task.recurrence_interval,
      };
      store.tasks.push(nextOcc);

      const originalSubs = store.subtasks
        .filter((s) => s.task_id === task.id)
        .sort((a, b) => a.position - b.position);
      for (const s of originalSubs) {
        store.subtasks.push({
          id: store.nextSubtaskId++,
          task_id: nextOcc.id,
          title: s.title,
          done: false,
          position: s.position,
        });
      }
    }

    saveStore(store);
    return res.json(formatTask(store, task, nextOcc));
  });

  api.delete("/tasks/:id", (req, res) => {
    const store = loadStore();
    const id = Number(req.params.id);
    const idx = store.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return res.status(404).json({ detail: "Task not found" });
    store.tasks.splice(idx, 1);
    store.subtasks = store.subtasks.filter((s) => s.task_id !== id);
    saveStore(store);
    return res.status(204).send();
  });

  api.post("/tasks/:id/subtasks", (req, res) => {
    const store = loadStore();
    const taskId = Number(req.params.id);
    const task = store.tasks.find((t) => t.id === taskId);
    if (!task) return res.status(404).json({ detail: "Task not found" });

    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title || title.length > 200) {
      return res.status(422).json({ detail: "Subtask title cannot be empty or whitespace" });
    }

    const existingSubs = store.subtasks.filter((s) => s.task_id === taskId);
    const maxPos = existingSubs.reduce((m, s) => Math.max(m, s.position), -1);
    const sub: SubtaskRecord = {
      id: store.nextSubtaskId++,
      task_id: taskId,
      title,
      done: false,
      position: maxPos + 1,
    };
    store.subtasks.push(sub);
    saveStore(store);
    return res.status(201).json(sub);
  });

  api.put("/subtasks/:id", (req, res) => {
    const store = loadStore();
    const subId = Number(req.params.id);
    const sub = store.subtasks.find((s) => s.id === subId);
    if (!sub) return res.status(404).json({ detail: "Subtask not found" });

    if (req.body?.title !== undefined) {
      const stripped = typeof req.body.title === "string" ? req.body.title.trim() : "";
      if (!stripped || stripped.length > 200) {
        return res.status(422).json({ detail: "Subtask title cannot be empty or whitespace" });
      }
      sub.title = stripped;
    }
    if (typeof req.body?.done === "boolean") {
      sub.done = req.body.done;
    }
    saveStore(store);
    return res.json(sub);
  });

  api.delete("/subtasks/:id", (req, res) => {
    const store = loadStore();
    const subId = Number(req.params.id);
    const idx = store.subtasks.findIndex((s) => s.id === subId);
    if (idx === -1) return res.status(404).json({ detail: "Subtask not found" });
    store.subtasks.splice(idx, 1);
    saveStore(store);
    return res.status(204).send();
  });

  api.put("/tasks/:id/subtasks/reorder", (req, res) => {
    const store = loadStore();
    const taskId = Number(req.params.id);
    const task = store.tasks.find((t) => t.id === taskId);
    if (!task) return res.status(404).json({ detail: "Task not found" });

    const subs = store.subtasks.filter((s) => s.task_id === taskId);
    const existingIds = subs.map((s) => s.id);
    const order = req.body?.order;
    if (!hasExactIds(order, existingIds)) {
      return res.status(400).json({
        detail: "order must contain a complete, unique set of all subtask IDs for this task",
      });
    }
    const byId = new Map(subs.map((s) => [s.id, s]));
    (order as number[]).forEach((id, idx) => {
      const s = byId.get(id);
      if (s) s.position = idx;
    });
    saveStore(store);
    return res.json(
      store.subtasks
        .filter((s) => s.task_id === taskId)
        .sort((a, b) => a.position - b.position || a.id - b.id),
    );
  });

  api.get("/lists", (_req, res) => {
    const store = loadStore();
    const sorted = [...store.lists].sort((a, b) => a.position - b.position || a.id - b.id);
    const counts = new Map<number, number>();
    for (const t of store.tasks) {
      if (!t.done && t.list_id !== null) {
        counts.set(t.list_id, (counts.get(t.list_id) ?? 0) + 1);
      }
    }
    return res.json(sorted.map((l) => ({ ...l, task_count: counts.get(l.id) ?? 0 })));
  });

  api.post("/lists", (req, res) => {
    const store = loadStore();
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 100) {
      return res.status(422).json({ detail: "List name cannot be empty or whitespace" });
    }
    const color = typeof req.body?.color === "string" && req.body.color.trim() ? req.body.color.trim().slice(0, 20) : "#0d9488";
    const maxPos = store.lists.reduce((m, l) => Math.max(m, l.position), -1);
    const item: ListRecord = {
      id: store.nextListId++,
      name,
      color,
      position: maxPos + 1,
    };
    store.lists.push(item);
    saveStore(store);
    return res.status(201).json({ ...item, task_count: 0 });
  });

  api.put("/lists/reorder", (req, res) => {
    const store = loadStore();
    const existingIds = store.lists.map((l) => l.id);
    const order = req.body?.order;
    if (!hasExactIds(order, existingIds)) {
      return res.status(400).json({
        detail: "order must contain a complete, unique set of all existing list IDs",
      });
    }
    const byId = new Map(store.lists.map((l) => [l.id, l]));
    (order as number[]).forEach((id, idx) => {
      const l = byId.get(id);
      if (l) l.position = idx;
    });
    saveStore(store);
    const sorted = [...store.lists].sort((a, b) => a.position - b.position || a.id - b.id);
    return res.json(
      sorted.map((l) => ({
        ...l,
        task_count: store.tasks.filter((t) => !t.done && t.list_id === l.id).length,
      })),
    );
  });

  api.put("/lists/:id", (req, res) => {
    const store = loadStore();
    const id = Number(req.params.id);
    const item = store.lists.find((l) => l.id === id);
    if (!item) return res.status(404).json({ detail: "List not found" });

    if (req.body?.name !== undefined) {
      const stripped = typeof req.body.name === "string" ? req.body.name.trim() : "";
      if (!stripped || stripped.length > 100) {
        return res.status(422).json({ detail: "List name cannot be empty or whitespace" });
      }
      item.name = stripped;
    }
    if (typeof req.body?.color === "string" && req.body.color.trim()) {
      item.color = req.body.color.trim().slice(0, 20);
    }
    saveStore(store);
    return res.json({
      ...item,
      task_count: store.tasks.filter((t) => !t.done && t.list_id === item.id).length,
    });
  });

  api.delete("/lists/:id", (req, res) => {
    const store = loadStore();
    const id = Number(req.params.id);
    const idx = store.lists.findIndex((l) => l.id === id);
    if (idx === -1) return res.status(404).json({ detail: "List not found" });
    store.lists.splice(idx, 1);
    for (const t of store.tasks) {
      if (t.list_id === id) {
        t.list_id = null;
      }
    }
    saveStore(store);
    return res.status(204).send();
  });

  api.get("/tags", (_req, res) => {
    const store = loadStore();
    const counts = new Map<string, number>();
    for (const t of store.tasks) {
      for (const tg of t.tags) {
        const key = tg.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const tags = Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, task_count], i) => ({ id: i + 1, name, task_count }));
    return res.json(tags);
  });

  app.use("/api", api);

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Drift Tasks server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
