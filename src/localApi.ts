/**
 * Browser-only data layer. Mirrors the FastAPI backend's behaviour (validation,
 * ordering, tag normalisation, recurrence, list deletion) but keeps everything
 * in localStorage, so the app runs on GitHub Pages with no server.
 */
import { ApiError } from "./errors";
import type {
  PriorityType,
  RecurrenceType,
  Subtask,
  TagItem,
  Task,
  TaskCreateInput,
  TaskList,
  TaskSnapshot,
  TaskUpdateInput,
} from "./types";

const STORAGE_KEY = "drift:data:v1";
const STORAGE_SCHEMA_VERSION = 2;
const STORAGE_BACKUP_PREFIX = "drift:data:v1:corrupt:";
export const STORAGE_WARNING_EVENT = "drift:storage-warning";
const RECURRENCES: RecurrenceType[] = ["none", "daily", "weekly", "monthly"];
const PRIORITIES: PriorityType[] = ["none", "high", "medium", "low"];
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

type StoredTask = Omit<Task, "subtask_total" | "subtask_done" | "next_occurrence">;

interface Store {
  nextTaskId: number;
  nextSubtaskId: number;
  nextListId: number;
  tasks: StoredTask[];
  lists: Omit<TaskList, "task_count">[];
}

interface StoredEnvelope {
  version: number;
  state: Store;
}

export interface ExportPayload {
  app: "drift-tasks";
  schemaVersion: number;
  exportedAt: string;
  state: Store;
}

export interface ImportSummary {
  taskCount: number;
  listCount: number;
  tagCount: number;
  exportedAt: string | null;
}

export interface ParsedExport {
  store: Store;
  summary: ImportSummary;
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

export function advanceDueDate(
  original: string | null,
  recurrence: RecurrenceType,
  interval = 1,
  index = 1,
): string | null {
  return occurrenceDueDate(original, recurrence, interval, index);
}

export function occurrenceDueDate(
  anchor: string | null,
  recurrence: RecurrenceType,
  interval: number,
  index: number,
  now: string = utcNoon(0),
): string | null {
  if (recurrence === "none") return null;
  const step = Math.max(1, Math.floor(interval || 1));
  const offset = Math.max(0, Math.floor(index || 0)) * step;
  const base = anchor ? new Date(anchor) : new Date(now);

  if (recurrence === "daily") {
    return isoNoStillMs(new Date(base.getTime() + offset * 86400000));
  }
  if (recurrence === "weekly") {
    return isoNoStillMs(new Date(base.getTime() + offset * 7 * 86400000));
  }

  const totalMonths = base.getUTCMonth() + offset;
  const year = base.getUTCFullYear() + Math.floor(totalMonths / 12);
  const month = totalMonths % 12;
  const maxDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoNoStillMs(
    new Date(
      Date.UTC(
        year,
        month,
        Math.min(base.getUTCDate(), maxDay),
        base.getUTCHours(),
        base.getUTCMinutes(),
        base.getUTCSeconds(),
      ),
    ),
  );
}

function newSeriesId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `series-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function cleanColor(value: string | null | undefined): string {
  const color = value ?? "#0d9488";
  if (!HEX_COLOR_RE.test(color)) {
    throw new ApiError("Color must be a 6-digit hex color such as #0d9488", 422);
  }
  return color;
}

function cleanRecurrence(value: RecurrenceType | undefined): RecurrenceType {
  if (value === undefined) return "none";
  if (!RECURRENCES.includes(value)) throw new ApiError("Invalid recurrence", 422);
  return value;
}

function cleanPriority(value: PriorityType | undefined): PriorityType {
  if (value === undefined) return "none";
  if (!PRIORITIES.includes(value)) throw new ApiError("Invalid priority", 422);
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
    priority: "none" as PriorityType,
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
        recurrence_anchor: utcNoon(2),
        series_id: "seed-series-4",
        recurrence_index: 0,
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
        recurrence_anchor: utcNoon(0),
        series_id: "seed-series-6",
        recurrence_index: 0,
      },
    ],
  };
}

let memoryFallback: Store | null = null;
let memoryOnly = false;
let storageBlockedNotified = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidStoredDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function normalizeStoredTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new ApiError("Saved data contains invalid tags", 422);
  }
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new ApiError("Saved data contains invalid tags", 422);
    }
    const key = item.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      tags.push(key.slice(0, 50));
    }
  }
  return tags;
}

function normalizeSubtask(raw: unknown, taskId: number) {
  if (!isRecord(raw)) {
    throw new ApiError("Saved data contains an invalid subtask", 422);
  }
  const id = raw.id;
  if (!Number.isInteger(id) || (id as number) <= 0) {
    throw new ApiError("Saved data contains an invalid subtask ID", 422);
  }
  if (raw.task_id !== taskId) {
    throw new ApiError("Saved data contains a subtask with an invalid parent task", 422);
  }
  if (typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 200) {
    throw new ApiError("Saved data contains an invalid subtask title", 422);
  }
  if (typeof raw.done !== "boolean") {
    throw new ApiError("Saved data contains an invalid subtask completion state", 422);
  }
  const position = Number.isInteger(raw.position) ? (raw.position as number) : 0;
  return {
    id: id as number,
    task_id: taskId,
    title: raw.title.trim(),
    done: raw.done,
    position,
  };
}

function normalizeTask(raw: unknown): StoredTask {
  if (!isRecord(raw)) {
    throw new ApiError("Saved data contains an invalid task", 422);
  }
  const id = raw.id;
  if (!Number.isInteger(id) || (id as number) <= 0) {
    throw new ApiError("Saved data contains an invalid task ID", 422);
  }
  if (typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 200) {
    throw new ApiError("Saved data contains an invalid task title", 422);
  }
  if (typeof raw.done !== "boolean") {
    throw new ApiError("Saved data contains an invalid task completion state", 422);
  }
  if (!isValidStoredDate(raw.created_at)) {
    throw new ApiError("Saved data contains an invalid task creation date", 422);
  }
  const dueDate = raw.due_date ?? null;
  if (dueDate !== null && !isValidStoredDate(dueDate)) {
    throw new ApiError("Saved data contains an invalid due date", 422);
  }
  const notes = raw.notes ?? null;
  if (notes !== null && typeof notes !== "string") {
    throw new ApiError("Saved data contains invalid notes", 422);
  }
  if (notes !== null && notes.length > 5000) {
    throw new ApiError("Saved data contains notes that are too long", 422);
  }
  const listId = raw.list_id ?? null;
  if (listId !== null && (!Number.isInteger(listId) || (listId as number) <= 0)) {
    throw new ApiError("Saved data contains an invalid list reference", 422);
  }
  const tags = normalizeStoredTags(raw.tags);
  if (!Array.isArray(raw.subtasks)) {
    throw new ApiError("Saved data contains an invalid subtask list", 422);
  }
  const subtasks = raw.subtasks.map((subtask) => normalizeSubtask(subtask, id as number));
  const position = Number.isInteger(raw.position) ? (raw.position as number) : 0;
  const recurrence = RECURRENCES.includes(raw.recurrence as RecurrenceType)
    ? (raw.recurrence as RecurrenceType)
    : null;
  if (recurrence === null) {
    throw new ApiError("Saved data contains an invalid recurrence value", 422);
  }
  const interval =
    Number.isInteger(raw.recurrence_interval) &&
    (raw.recurrence_interval as number) >= 1 &&
    (raw.recurrence_interval as number) <= 365
      ? (raw.recurrence_interval as number)
      : 1;
  const seriesId =
    raw.series_id === null || raw.series_id === undefined
      ? null
      : typeof raw.series_id === "string" && raw.series_id
        ? raw.series_id
        : null;
  const anchor =
    raw.recurrence_anchor === null || raw.recurrence_anchor === undefined
      ? null
      : isValidStoredDate(raw.recurrence_anchor)
        ? (raw.recurrence_anchor as string)
        : null;
  if (raw.recurrence_anchor !== null && raw.recurrence_anchor !== undefined && anchor === null) {
    throw new ApiError("Saved data contains an invalid recurrence anchor", 422);
  }
  const index =
    Number.isInteger(raw.recurrence_index) && (raw.recurrence_index as number) >= 0
      ? (raw.recurrence_index as number)
      : 0;
  const priority = PRIORITIES.includes(raw.priority as PriorityType)
    ? (raw.priority as PriorityType)
    : "none";

  let normalizedSeriesId = seriesId;
  let normalizedAnchor = anchor;
  let normalizedIndex = index;
  if (recurrence === "none") {
    normalizedSeriesId = null;
    normalizedAnchor = null;
    normalizedIndex = 0;
  } else {
    if (!normalizedSeriesId) normalizedSeriesId = newSeriesId();
    if (!normalizedAnchor && dueDate) normalizedAnchor = dueDate;
  }

  return {
    id: id as number,
    title: raw.title.trim(),
    done: raw.done,
    created_at: raw.created_at as string,
    due_date: dueDate,
    tags,
    position,
    notes,
    list_id: listId as number | null,
    recurrence,
    recurrence_interval: interval,
    series_id: normalizedSeriesId,
    recurrence_anchor: normalizedAnchor,
    recurrence_index: normalizedIndex,
    priority,
    subtasks,
  };
}

function normalizeList(raw: unknown): Omit<TaskList, "task_count"> {
  if (!isRecord(raw)) {
    throw new ApiError("Saved data contains an invalid list", 422);
  }
  const id = raw.id;
  if (!Number.isInteger(id) || (id as number) <= 0) {
    throw new ApiError("Saved data contains an invalid list ID", 422);
  }
  if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 100) {
    throw new ApiError("Saved data contains an invalid list name", 422);
  }
  if (typeof raw.color !== "string" || !raw.color) {
    throw new ApiError("Saved data contains an invalid list color", 422);
  }
  return {
    id: id as number,
    name: raw.name.trim(),
    color: raw.color,
    position: Number.isInteger(raw.position) ? (raw.position as number) : 0,
  };
}

function normalizeStore(value: unknown): Store {
  if (!isRecord(value) || !Array.isArray(value.tasks) || !Array.isArray(value.lists)) {
    throw new ApiError("Saved data is not a valid Drift Tasks workspace", 422);
  }
  const tasks = value.tasks.map(normalizeTask);
  const lists = value.lists.map(normalizeList);

  const taskIds = new Set<number>();
  for (const task of tasks) {
    if (taskIds.has(task.id)) throw new ApiError("Saved data contains duplicate task IDs", 422);
    taskIds.add(task.id);
  }
  const listIds = new Set<number>();
  for (const list of lists) {
    if (listIds.has(list.id)) throw new ApiError("Saved data contains duplicate list IDs", 422);
    listIds.add(list.id);
  }
  const subtaskIds = new Set<number>();
  for (const task of tasks) {
    for (const subtask of task.subtasks) {
      if (subtaskIds.has(subtask.id)) {
        throw new ApiError("Saved data contains duplicate subtask IDs", 422);
      }
      subtaskIds.add(subtask.id);
      if (!taskIds.has(subtask.task_id)) {
        throw new ApiError("Saved data contains a subtask with an invalid parent task", 422);
      }
    }
    if (task.list_id !== null && !listIds.has(task.list_id)) {
      throw new ApiError("Saved data contains a task with an invalid list", 422);
    }
  }

  const positiveCounter = (value: unknown): number =>
    Number.isInteger(value) && (value as number) > 0 ? (value as number) : 0;
  const maxId = (items: { id: number }[]) =>
    items.reduce((max, item) => Math.max(max, item.id), 0);

  return {
    nextTaskId: Math.max(1, positiveCounter(value.nextTaskId), maxId(tasks) + 1),
    nextSubtaskId: Math.max(1, positiveCounter(value.nextSubtaskId), maxId(tasks.flatMap((t) => t.subtasks)) + 1),
    nextListId: Math.max(1, positiveCounter(value.nextListId), maxId(lists) + 1),
    tasks,
    lists,
  };
}

function migrateStoredValue(value: unknown): Store {
  if (!isRecord(value)) {
    throw new ApiError("Saved data is not a valid Drift Tasks workspace", 422);
  }
  if (value.app === "drift-tasks" && "state" in value) {
    return normalizeStore(value.state);
  }
  const version =
    typeof value.version === "number"
      ? value.version
      : typeof value.schemaVersion === "number"
        ? value.schemaVersion
        : undefined;
  if (version !== undefined && version > STORAGE_SCHEMA_VERSION) {
    throw new ApiError("Saved data is from a newer app version", 422);
  }
  if ("state" in value) {
    return normalizeStore(value.state);
  }
  if (Array.isArray(value.tasks) && Array.isArray(value.lists)) {
    // Legacy pre-envelope localStorage shape.
    return normalizeStore(value);
  }
  throw new ApiError("Saved data is not a valid Drift Tasks workspace", 422);
}

function isCurrentEnvelope(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.app === "drift-tasks") {
    return value.schemaVersion === STORAGE_SCHEMA_VERSION && "state" in value;
  }
  return value.version === STORAGE_SCHEMA_VERSION && "state" in value;
}

function backupRawData(raw: string): string | null {
  const key = `${STORAGE_BACKUP_PREFIX}${new Date().toISOString()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  try {
    window.localStorage.setItem(key, raw);
    return key;
  } catch {
    return null;
  }
}

function persistEnvelope(store: Store, notifyOnError: boolean): boolean {
  memoryFallback = store;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: STORAGE_SCHEMA_VERSION, state: store }),
    );
    memoryOnly = false;
    return true;
  } catch {
    memoryOnly = true;
    if (notifyOnError) {
      notifyStorageWarning(
        "Could not save changes to localStorage. Your latest changes are only in memory for this session.",
        { code: "write-failed" },
      );
    }
    return false;
  }
}

function recoverFromCorruptData(raw: string, reason: string): Store {
  const backupKey = backupRawData(raw);
  const fresh = seed();
  const saved = persistEnvelope(fresh, false);
  const parts = [reason];
  parts.push(backupKey ? `A backup was saved to ${backupKey}.` : "A backup could not be saved.");
  parts.push(
    saved
      ? "A fresh workspace was loaded."
      : "The browser would not save the fresh workspace, so changes stay in memory.",
  );
  memoryFallback = fresh;
  notifyStorageWarning(parts.join(" "), { code: "corrupt-data", backupKey });
  return fresh;
}

function notifyStorageWarning(message: string, detail: Record<string, unknown> = {}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STORAGE_WARNING_EVENT, { detail: { message, ...detail } }));
}

function load(): Store {
  if (memoryOnly && memoryFallback) {
    if (persistEnvelope(memoryFallback, false)) return memoryFallback;
    return memoryFallback;
  }

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
    storageBlockedNotified = false;
  } catch {
    if (!memoryFallback) memoryFallback = seed();
    if (!storageBlockedNotified) {
      storageBlockedNotified = true;
      notifyStorageWarning(
        "Browser storage is unavailable (private mode or blocked). You can still edit tasks, but changes will not persist.",
        { code: "storage-blocked" },
      );
    }
    return memoryFallback;
  }

  if (raw === null) {
    const fresh = seed();
    persistEnvelope(fresh, true);
    return fresh;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return recoverFromCorruptData(raw, "Saved data was not valid JSON.");
  }

  try {
    const store = migrateStoredValue(parsed);
    if (!isCurrentEnvelope(parsed)) persistEnvelope(store, false);
    return store;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Saved data could not be read.";
    return recoverFromCorruptData(raw, reason);
  }
}

function save(store: Store): void {
  persistEnvelope(store, true);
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

export function exportDataJson(): string {
  const store = load();
  const payload: ExportPayload = {
    app: "drift-tasks",
    schemaVersion: STORAGE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    state: store,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseExportJson(json: string): ParsedExport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ApiError("That file is not valid JSON.", 422);
  }

  let store: Store;
  try {
    store = migrateStoredValue(parsed);
  } catch {
    throw new ApiError("That file is not a valid Drift Tasks export.", 422);
  }

  const exportedAt =
    isRecord(parsed) && typeof parsed.exportedAt === "string" ? parsed.exportedAt : null;
  const tagCount = new Set<string>();
  for (const task of store.tasks) for (const tag of task.tags) tagCount.add(tag);

  return {
    store,
    summary: {
      taskCount: store.tasks.length,
      listCount: store.lists.length,
      tagCount: tagCount.size,
      exportedAt,
    },
  };
}

export function applyImportedStore(store: Store): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: STORAGE_SCHEMA_VERSION, state: store }),
    );
    memoryFallback = store;
  } catch {
    notifyStorageWarning(
      "The import could not be saved to localStorage, so your existing data was kept.",
      { code: "import-failed" },
    );
    throw new ApiError("Could not save imported data", 500);
  }
}

/* ---------- shaping ---------- */

function toTask(task: StoredTask, next?: StoredTask | null): Task {
  const subtasks = [...task.subtasks].sort((a, b) => a.position - b.position || a.id - b.id);
  return {
    ...task,
    recurrence_anchor: task.recurrence_anchor ?? null,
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
  exportDataJson: (): string => exportDataJson(),
  exportData: (): string => exportDataJson(),
  parseExportJson: (json: string): ParsedExport => parseExportJson(json),
  applyImportedStore: (store: Store): void => applyImportedStore(store),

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
        priority: cleanPriority(payload.priority),
        subtasks: [],
      };
      if (task.recurrence !== "none") {
        task.series_id = newSeriesId();
        if (task.due_date) {
          task.recurrence_anchor = task.due_date;
        }
        task.recurrence_index = 0;
      }
      store.tasks.push(task);
      return toTask(task);
    });
  },

  updateTask(taskId: number, patch: TaskUpdateInput): Promise<Task> {
    return withStore((store) => {
      const task = findTask(store, taskId);
      const wasDone = task.done;
      const oldDueDate = task.due_date;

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
      if (patch.priority !== undefined) task.priority = cleanPriority(patch.priority);
      if (patch.tags !== undefined) task.tags = normalizeTags(patch.tags);

      const dueChanged = patch.due_date != null && task.due_date !== oldDueDate;
      const hasOpenSuccessor =
        dueChanged &&
        task.recurrence !== "none" &&
        store.tasks.some(
          (row) =>
            row.id !== task.id &&
            row.series_id === task.series_id &&
            (row.recurrence_index ?? 0) > (task.recurrence_index ?? 0) &&
            !row.done,
        );

      let next: StoredTask | null = null;
      if (task.recurrence !== "none") {
        if (!task.series_id) {
          task.series_id = newSeriesId();
          task.recurrence_index = 0;
        }
        if (task.recurrence_anchor == null && task.due_date != null) {
          task.recurrence_anchor = task.due_date;
        }
        if (!task.done && dueChanged && !hasOpenSuccessor) {
          task.recurrence_anchor = task.due_date;
          task.recurrence_index = 0;
        }

        if (!wasDone && task.done) {
          if (task.recurrence_anchor == null) {
            task.recurrence_anchor = utcNoon(0);
            task.recurrence_index = 0;
          }
          const nextIndex = (task.recurrence_index ?? 0) + 1;
          next =
            store.tasks.find(
              (t) =>
                t.series_id === task.series_id &&
                (t.recurrence_index ?? 0) === nextIndex &&
                !t.done,
            ) ?? null;

          if (next === null) {
            const nextId = store.nextTaskId++;
            next = {
              id: nextId,
              title: task.title,
              done: false,
              created_at: isoNoStillMs(new Date()),
              due_date: occurrenceDueDate(
                task.recurrence_anchor,
                task.recurrence,
                task.recurrence_interval,
                nextIndex,
              ),
              tags: [...task.tags],
              position: minPositionMinusOne(store),
              notes: task.notes,
              list_id: task.list_id,
              recurrence: task.recurrence,
              recurrence_interval: task.recurrence_interval || 1,
              series_id: task.series_id,
              recurrence_anchor: task.recurrence_anchor,
              recurrence_index: nextIndex,
              priority: task.priority,
              subtasks: [],
            };
            const nextIdValue = next.id;
            next.subtasks = [...task.subtasks]
              .sort((a, b) => a.position - b.position)
              .map((s) => ({
                id: store.nextSubtaskId++,
                task_id: nextIdValue,
                title: s.title,
                done: false,
                position: s.position,
              }));
            store.tasks.push(next);
          }
        }

        const currentIndex = task.recurrence_index ?? 0;
        const anchor = task.recurrence_anchor ?? utcNoon(0);
        for (const row of store.tasks) {
          if (row.id === task.id || row.series_id !== task.series_id || row.done) continue;
          if ((row.recurrence_index ?? 0) <= currentIndex) continue;
          row.recurrence = task.recurrence;
          row.recurrence_interval = task.recurrence_interval || 1;
          row.recurrence_anchor = anchor;
          row.due_date = occurrenceDueDate(
            anchor,
            task.recurrence,
            task.recurrence_interval || 1,
            row.recurrence_index ?? 0,
          );
        }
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

  restoreTask(payload: TaskSnapshot): Promise<Task> {
    return withStore((store) => {
      const listId =
        payload.list_id != null && store.lists.some((l) => l.id === payload.list_id)
          ? payload.list_id
          : null;
      const existing = store.tasks.find((t) => t.id === payload.id);
      if (existing) {
        const same =
          existing.title === payload.title &&
          existing.done === payload.done &&
          existing.position === payload.position &&
          (existing.notes ?? null) === (payload.notes ?? null) &&
          existing.list_id === listId &&
          existing.recurrence === payload.recurrence &&
          existing.recurrence_interval === payload.recurrence_interval &&
          (existing.series_id ?? null) === (payload.series_id ?? null) &&
          (existing.recurrence_anchor ?? null) === (payload.recurrence_anchor ?? null) &&
          (existing.recurrence_index ?? 0) === payload.recurrence_index &&
          existing.priority === (payload.priority ?? "none") &&
          existing.tags.slice().sort().join("|") === payload.tags.slice().sort().join("|") &&
          (existing.due_date ?? null) === (payload.due_date ?? null);
        const existingSubs = [...existing.subtasks].sort((a, b) => a.id - b.id);
        const incomingSubs = [...payload.subtasks].sort((a, b) => a.id - b.id);
        const subsSame =
          existingSubs.length === incomingSubs.length &&
          existingSubs.every(
            (s, i) =>
              s.id === incomingSubs[i].id &&
              s.title === incomingSubs[i].title &&
              s.done === incomingSubs[i].done &&
              s.position === incomingSubs[i].position,
          );
        if (same && subsSame) return toTask(existing);
        throw new ApiError("Task ID already exists with different data", 409);
      }

      if (payload.subtasks.some((s) =>
        store.tasks.some((t) => t.subtasks.some((sub) => sub.id === s.id)),
      )) {
        throw new ApiError("Subtask ID already exists", 409);
      }

      const task: StoredTask = {
        id: payload.id,
        title: payload.title,
        done: payload.done,
        created_at: payload.created_at,
        due_date: payload.due_date,
        tags: [...new Set(payload.tags)],
        position: payload.position,
        notes: payload.notes,
        list_id: listId,
        recurrence: payload.recurrence,
        recurrence_interval: payload.recurrence_interval,
        series_id: payload.series_id ?? null,
        recurrence_anchor: payload.recurrence_anchor ?? null,
        recurrence_index: payload.recurrence_index ?? 0,
        priority: cleanPriority(payload.priority),
        subtasks: payload.subtasks.map((s) => ({ ...s })),
      };
      store.nextTaskId = Math.max(store.nextTaskId, payload.id + 1);
      store.nextSubtaskId = Math.max(
        store.nextSubtaskId,
        ...payload.subtasks.map((s) => s.id + 1),
      );
      store.tasks.push(task);
      return toTask(task);
    });
  },

  reorderTasks(order: number[]): Promise<Task[]> {
    return withStore((store) => {
      if (order.length === 0) {
        throw new ApiError("order must contain at least one task ID", 400);
      }
      if (new Set(order).size !== order.length) {
        throw new ApiError("order must contain unique task IDs", 400);
      }
      const existingIds = store.tasks.map((task) => task.id);
      const unknown = order.filter((id) => !existingIds.includes(id));
      if (unknown.length > 0) {
        throw new ApiError(`Unknown task IDs: ${unknown.join(", ")}`, 400);
      }

      const selected = new Set(order);
      const remaining = existingIds.filter((id) => !selected.has(id));
      const insertAt = existingIds.indexOf(order[0]);
      const orderedIds = [
        ...remaining.slice(0, insertAt),
        ...order,
        ...remaining.slice(insertAt),
      ];
      orderedIds.forEach((id, index) => {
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
      const color = cleanColor(payload.color);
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
      if (payload.color !== undefined && payload.color !== null) {
        list.color = cleanColor(payload.color);
      }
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
