/**
 * Browser-only data layer. Mirrors the FastAPI backend's behaviour (validation,
 * ordering, tag normalisation, recurrence, list deletion) but keeps everything
 * in localStorage, so the app runs on GitHub Pages with no server.
 */
import { ApiError } from "./errors";
import type { RecurrenceType, Subtask, TagItem, Task, TaskCreateInput, TaskList, TaskUpdateInput } from "./types";

const STORAGE_KEY = "drift:data:v1";
const RECURRENCES: RecurrenceType[] = ["none", "daily", "weekly", "monthly"];
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

type StoredTask = Omit<Task, "subtask_total" | "subtask_done" | "next_occurrence">;

interface Store {
  nextTaskId: number;
  nextSubtaskId: number;
  nextListId: number;
  tasks: StoredTask[];
  lists: Omit<TaskList, "task_count">[];
}

/* ---------- date helpers (all UTC, same rules as the backend) ---------- */

function isoNoStillMs(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function utcNoon(offsetDays = 0): string {
  const now = new Date();
  return isoNoStillMs(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, 12, 0, 0)),
  );
}

function parseUtc(value: string): string {
  const raw = value.trim();
  if (DATE_ONLY_RE.test(raw)) {
    const [y, m, d] = raw.split("-").map(Number);
    return isoNoStillMs(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new ApiError("Invalid date", 422);
  return isoNoStillMs(parsed);
}

export function advanceDueDate(original: string | null, recurrence: RecurrenceType, interval = 1): string | null {
  if (recurrence === "none") return null;
  const step = Math.max(1, Math.floor(interval || 1));
  const anchor = original ? new Date(original) : new Date(utcNoon(0));

  if (recurrence === "daily" || recurrence === "weekly") {
    const days = recurrence === "daily" ? step : step * 7;
    return isoNoStillMs(
      new Date(
        Date.UTC(
          anchor.getUTCFullYear(),
          anchor.getUTCMonth(),
          anchor.getUTCDate() + days,
          anchor.getUTCHours(),
          anchor.getUTCMinutes(),
          anchor.getUTCSeconds(),
        ),
      ),
    );
  }

  // monthly: clamp to the last day of the target month (Jan 31 -> Feb 28/29)
  const totalMonths = anchor.getUTCMonth() + step;
  const year = anchor.getUTCFullYear() + Math.floor(totalMonths / 12);
  const month = totalMonths % 12;
  const maxDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoNoStillMs(
    new Date(
      Date.UTC(
        year,
        month,
        Math.min(anchor.getUTCDate(), maxDay),
        anchor.getUTCHours(),
        anchor.getUTCMinutes(),
        anchor.getUTCSeconds(),
      ),
    ),
  );
}

/* ---------- validation helpers ---------- */

function cleanText(value: string, label: string, max: number): string {
  const text = value.trim();
  if (!text) throw new ApiError(`${label} cannot be empty or whitespace`, 422);
  if (text.length > max) throw new ApiError(`${label} must be at most ${max} characters`, 422);
  return text;
}

function cleanNotes(value: string | null | undefined): string | null {
  if (value == null) return null;
  if (value.length > 5000) throw new ApiError("Notes must be at most 5000 characters", 422);
  return value;
}

function cleanInterval(value: number | undefined): number {
  if (value === undefined) return 1;
  if (!Number.isInteger(value) || value < 1 || value > 365) {
    throw new ApiError("Repeat interval must be between 1 and 365", 422);
  }
  return value;
}

function cleanRecurrence(value: RecurrenceType | undefined): RecurrenceType {
  if (value === undefined) return "none";
  if (!RECURRENCES.includes(value)) throw new ApiError("Invalid recurrence", 422);
  return value;
}

function normalizeTags(tags: string[] | string | undefined | null): string[] {
  const items = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(",") : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = String(item).trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(key.slice(0, 50));
    }
  }
  return out;
}

/* ---------- storage ---------- */

function seed(): Store {
  const now = isoNoStillMs(new Date());
  const base = {
    created_at: now,
    notes: null as string | null,
    recurrence: "none" as RecurrenceType,
    recurrence_interval: 1,
    subtasks: [] as Subtask[],
  };
  return {
    nextTaskId: 7,
    nextSubtaskId: 4,
    nextListId: 3,
    lists: [
      { id: 1, name: "Work", color: "#0d9488", position: 0 },
      { id: 2, name: "School", color: "#6366f1", position: 1 },
    ],
    tasks: [
      {
        ...base,
        id: 1,
        title: "Welcome to Drift: try dragging, swiping or double-clicking me",
        done: false,
        due_date: null,
        tags: ["welcome"],
        position: 0,
        list_id: null,
        notes: "Everything you add is saved in this browser (localStorage). No account or server needed.",
      },
      {
        ...base,
        id: 2,
        title: "Plan this week",
        done: false,
        due_date: utcNoon(0),
        tags: ["planning"],
        position: 1,
        list_id: 1,
        subtasks: [
          { id: 1, task_id: 2, title: "Review calendar", done: true, position: 0 },
          { id: 2, task_id: 2, title: "Pick top 3 priorities", done: false, position: 1 },
          { id: 3, task_id: 2, title: "Block focus time", done: false, position: 2 },
        ],
      },
      {
        ...base,
        id: 3,
        title: "Submit assignment",
        done: false,
        due_date: utcNoon(1),
        tags: ["school"],
        position: 2,
        list_id: 2,
      },
      {
        ...base,
        id: 4,
        title: "Water the plants",
        done: false,
        due_date: utcNoon(2),
        tags: ["home"],
        position: 3,
        list_id: null,
        recurrence: "weekly",
      },
      {
        ...base,
        id: 5,
        title: "Review pull requests",
        done: false,
        due_date: utcNoon(-1),
        tags: ["code"],
        position: 4,
        list_id: 1,
      },
      {
        ...base,
        id: 6,
        title: "Read 20 pages",
        done: false,
        due_date: utcNoon(0),
        tags: ["habit"],
        position: 5,
        list_id: null,
        recurrence: "daily",
      },
    ],
  };
}

let memoryFallback: Store | null = null;

function load(): Store {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Store;
      if (parsed && Array.isArray(parsed.tasks) && Array.isArray(parsed.lists)) return parsed;
    }
    const fresh = seed();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    // Storage blocked (private mode, quota, corrupt JSON): keep working in memory.
    if (!memoryFallback) memoryFallback = seed();
    return memoryFallback;
  }
}

function save(store: Store): void {
  memoryFallback = store;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore: data stays in memory for this session
  }
}

/** Run a read/write against the store and persist. Always returns deep copies. */
function withStore<T>(fn: (store: Store) => T): Promise<T> {
  try {
    const store = load();
    const result = fn(store);
    save(store);
    return Promise.resolve(structuredClone(result));
  } catch (error) {
    return Promise.reject(error);
  }
}

/* ---------- shaping ---------- */

function toTask(task: StoredTask, next?: StoredTask | null): Task {
  const subtasks = [...task.subtasks].sort((a, b) => a.position - b.position || a.id - b.id);
  return {
    ...task,
    tags: [...new Set(task.tags)].sort(),
    subtasks,
    subtask_total: subtasks.length,
    subtask_done: subtasks.filter((s) => s.done).length,
    next_occurrence: next ? toTask(next) : null,
  };
}

function findTask(store: Store, id: number): StoredTask {
  const task = store.tasks.find((t) => t.id === id);
  if (!task) throw new ApiError("Task not found", 404);
  return task;
}

function findList(store: Store, id: number) {
  const list = store.lists.find((l) => l.id === id);
  if (!list) throw new ApiError("List not found", 404);
  return list;
}

function assertCompleteOrder(submitted: number[], existing: number[], label: string): void {
  const unique = new Set(submitted);
  if (unique.size !== submitted.length || unique.size !== existing.length || existing.some((id) => !unique.has(id))) {
    throw new ApiError(`order must contain a complete, unique set of all ${label} IDs`, 400);
  }
}

function minPositionMinusOne(store: Store): number {
  return store.tasks.length ? Math.min(...store.tasks.map((t) => t.position)) - 1 : 0;
}

function listsOut(store: Store): TaskList[] {
  return [...store.lists]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((l) => ({
      ...l,
      task_count: store.tasks.filter((t) => t.list_id === l.id && !t.done).length,
    }));
}

/* ---------- public API (same shape as the remote client) ---------- */

export const localApi = {
  getTasks(params?: { list_id?: string; tag?: string; done?: boolean; q?: string }): Promise<Task[]> {
    return withStore((store) => {
      let tasks = [...store.tasks];

      const listFilter = params?.list_id?.trim().toLowerCase();
      if (listFilter) {
        if (["inbox", "null", "none", "0"].includes(listFilter)) {
          tasks = tasks.filter((t) => t.list_id === null);
        } else {
          const id = Number(listFilter);
          if (!Number.isInteger(id)) throw new ApiError("Invalid list_id filter", 400);
          tasks = tasks.filter((t) => t.list_id === id);
        }
      }

      const tag = params?.tag?.trim().toLowerCase();
      if (tag) tasks = tasks.filter((t) => t.tags.some((x) => x.toLowerCase() === tag));

      if (params?.done !== undefined) tasks = tasks.filter((t) => t.done === params.done);

      const q = params?.q?.trim().toLowerCase();
      if (q) {
        tasks = tasks.filter(
          (t) => t.title.toLowerCase().includes(q) || (t.notes ?? "").toLowerCase().includes(q),
        );
      }

      tasks.sort((a, b) => a.position - b.position || a.id - b.id);
      return tasks.map((t) => toTask(t));
    });
  },

  createTask(payload: TaskCreateInput): Promise<Task> {
    return withStore((store) => {
      const title = cleanText(payload.title ?? "", "Title", 200);
      if (payload.list_id != null) findList(store, payload.list_id);

      const task: StoredTask = {
        id: store.nextTaskId++,
        title,
        done: false,
        created_at: isoNoStillMs(new Date()),
        due_date: payload.due_date ? parseUtc(payload.due_date) : null,
        tags: normalizeTags(payload.tags),
        position: minPositionMinusOne(store),
        notes: cleanNotes(payload.notes),
        list_id: payload.list_id ?? null,
        recurrence: cleanRecurrence(payload.recurrence),
        recurrence_interval: cleanInterval(payload.recurrence_interval),
        subtasks: [],
      };
      store.tasks.push(task);
      return toTask(task);
    });
  },

  updateTask(taskId: number, patch: TaskUpdateInput): Promise<Task> {
    return withStore((store) => {
      const task = findTask(store, taskId);
      const wasDone = task.done;

      if (patch.title !== undefined) task.title = cleanText(patch.title, "Title", 200);
      if (patch.done !== undefined) task.done = patch.done;

      if (patch.clear_due_date) task.due_date = null;
      else if (patch.due_date != null) task.due_date = parseUtc(patch.due_date);

      if (patch.notes !== undefined) task.notes = cleanNotes(patch.notes);

      if (patch.clear_list_id || patch.list_id === null) {
        task.list_id = null;
      } else if (patch.list_id !== undefined) {
        findList(store, patch.list_id);
        task.list_id = patch.list_id;
      }

      if (patch.recurrence !== undefined) task.recurrence = cleanRecurrence(patch.recurrence);
      if (patch.recurrence_interval !== undefined) {
        task.recurrence_interval = cleanInterval(patch.recurrence_interval);
      }
      if (patch.tags !== undefined) task.tags = normalizeTags(patch.tags);

      let next: StoredTask | null = null;
      if (!wasDone && task.done && task.recurrence !== "none") {
        next = {
          id: store.nextTaskId++,
          title: task.title,
          done: false,
          created_at: isoNoStillMs(new Date()),
          due_date: advanceDueDate(task.due_date, task.recurrence, task.recurrence_interval),
          tags: [...task.tags],
          position: minPositionMinusOne(store),
          notes: task.notes,
          list_id: task.list_id,
          recurrence: task.recurrence,
          recurrence_interval: task.recurrence_interval || 1,
          subtasks: [],
        };
        const nextId = next.id;
        next.subtasks = [...task.subtasks]
          .sort((a, b) => a.position - b.position)
          .map((s) => ({ id: store.nextSubtaskId++, task_id: nextId, title: s.title, done: false, position: s.position }));
        store.tasks.push(next);
      }

      return toTask(task, next);
    });
  },

  deleteTask(taskId: number): Promise<void> {
    return withStore((store) => {
      findTask(store, taskId);
      store.tasks = store.tasks.filter((t) => t.id !== taskId);
    });
  },

  reorderTasks(order: number[]): Promise<Task[]> {
    return withStore((store) => {
      assertCompleteOrder(order, store.tasks.map((t) => t.id), "existing task");
      order.forEach((id, index) => {
        findTask(store, id).position = index;
      });
      return [...store.tasks]
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((t) => toTask(t));
    });
  },

  createSubtask(taskId: number, title: string): Promise<Subtask> {
    return withStore((store) => {
      const task = findTask(store, taskId);
      const clean = cleanText(title, "Subtask title", 200);
      const maxPos = task.subtasks.length ? Math.max(...task.subtasks.map((s) => s.position)) : -1;
      const subtask: Subtask = {
        id: store.nextSubtaskId++,
        task_id: taskId,
        title: clean,
        done: false,
        position: maxPos + 1,
      };
      task.subtasks.push(subtask);
      return subtask;
    });
  },

  updateSubtask(subtaskId: number, payload: { title?: string; done?: boolean }): Promise<Subtask> {
    return withStore((store) => {
      for (const task of store.tasks) {
        const sub = task.subtasks.find((s) => s.id === subtaskId);
        if (sub) {
          if (payload.title !== undefined) sub.title = cleanText(payload.title, "Subtask title", 200);
          if (payload.done !== undefined) sub.done = payload.done;
          return sub;
        }
      }
      throw new ApiError("Subtask not found", 404);
    });
  },

  deleteSubtask(subtaskId: number): Promise<void> {
    return withStore((store) => {
      for (const task of store.tasks) {
        if (task.subtasks.some((s) => s.id === subtaskId)) {
          task.subtasks = task.subtasks.filter((s) => s.id !== subtaskId);
          return;
        }
      }
      throw new ApiError("Subtask not found", 404);
    });
  },

  reorderSubtasks(taskId: number, order: number[]): Promise<Subtask[]> {
    return withStore((store) => {
      const task = findTask(store, taskId);
      assertCompleteOrder(order, task.subtasks.map((s) => s.id), "subtask");
      order.forEach((id, index) => {
        const sub = task.subtasks.find((s) => s.id === id);
        if (sub) sub.position = index;
      });
      return [...task.subtasks].sort((a, b) => a.position - b.position || a.id - b.id);
    });
  },

  getLists(): Promise<TaskList[]> {
    return withStore((store) => listsOut(store));
  },

  createList(payload: { name: string; color: string }): Promise<TaskList> {
    return withStore((store) => {
      const name = cleanText(payload.name ?? "", "List name", 100);
      const color = (payload.color || "#0d9488").slice(0, 20);
      const maxPos = store.lists.length ? Math.max(...store.lists.map((l) => l.position)) : -1;
      const list = { id: store.nextListId++, name, color, position: maxPos + 1 };
      store.lists.push(list);
      return { ...list, task_count: 0 };
    });
  },

  updateList(listId: number, payload: { name?: string; color?: string }): Promise<TaskList> {
    return withStore((store) => {
      const list = findList(store, listId);
      if (payload.name !== undefined) list.name = cleanText(payload.name, "List name", 100);
      if (payload.color !== undefined) list.color = payload.color.slice(0, 20);
      return {
        ...list,
        task_count: store.tasks.filter((t) => t.list_id === listId && !t.done).length,
      };
    });
  },

  deleteList(listId: number): Promise<void> {
    return withStore((store) => {
      findList(store, listId);
      // Move tasks to Inbox so nothing is lost, same as the backend.
      store.tasks.forEach((t) => {
        if (t.list_id === listId) t.list_id = null;
      });
      store.lists = store.lists.filter((l) => l.id !== listId);
    });
  },

  reorderLists(order: number[]): Promise<TaskList[]> {
    return withStore((store) => {
      assertCompleteOrder(order, store.lists.map((l) => l.id), "existing list");
      order.forEach((id, index) => {
        findList(store, id).position = index;
      });
      return listsOut(store);
    });
  },

  getTags(): Promise<TagItem[]> {
    return withStore((store) => {
      const counts = new Map<string, number>();
      for (const task of store.tasks) {
        for (const tag of new Set(task.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
      return [...counts.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, task_count], index) => ({ id: index + 1, name, task_count }));
    });
  },
};
