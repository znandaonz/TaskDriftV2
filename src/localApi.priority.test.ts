import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localApi } from "./localApi";
import type { TaskSnapshot } from "./types";

const STORAGE_KEY = "drift:data:v1";

const legacyTask = {
  id: 1,
  title: "Legacy",
  done: false,
  created_at: "2026-01-01T12:00:00Z",
  due_date: null,
  tags: [],
  position: 0,
  notes: null,
  list_id: null,
  recurrence: "none",
  recurrence_interval: 1,
  subtasks: [],
};

describe("localApi priority", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, String(value)),
        removeItem: (key: string) => store.delete(key),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to none and supports create, update and validation", async () => {
    expect((await localApi.createTask({ title: "Plain" })).priority).toBe("none");
    const created = await localApi.createTask({ title: "Urgent", priority: "high" });
    expect(created.priority).toBe("high");
    expect((await localApi.updateTask(created.id, { priority: "low" })).priority).toBe("low");
    await expect(
      localApi.createTask({ title: "Bad", priority: "urgent" as never }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("keeps priority on recurring next occurrences", async () => {
    const created = await localApi.createTask({
      title: "Weekly",
      due_date: "2026-01-01T12:00:00Z",
      recurrence: "weekly",
      priority: "medium",
    });
    const completed = await localApi.updateTask(created.id, { done: true });
    expect(completed.next_occurrence?.priority).toBe("medium");
  });

  it("loads legacy localStorage data with priority none", async () => {
    store.set(
      STORAGE_KEY,
      JSON.stringify({
        version: 2,
        state: {
          nextTaskId: 2,
          nextSubtaskId: 1,
          nextListId: 1,
          lists: [],
          tasks: [legacyTask],
        },
      }),
    );
    const tasks = await localApi.getTasks();
    expect(tasks[0].priority).toBe("none");
    const exported = JSON.parse(localApi.exportDataJson());
    expect(exported.state.tasks[0].priority).toBe("none");
  });

  it("imports old backups with priority none", async () => {
    const backup = {
      app: "drift-tasks",
      schemaVersion: 2,
      exportedAt: "2026-01-01T12:00:00Z",
      state: {
        nextTaskId: 2,
        nextSubtaskId: 1,
        nextListId: 1,
        lists: [],
        tasks: [legacyTask],
      },
    };
    const parsed = localApi.parseExportJson(JSON.stringify(backup));
    expect(parsed.store.tasks[0].priority).toBe("none");
    localApi.applyImportedStore(parsed.store);
    expect((await localApi.getTasks())[0].priority).toBe("none");
  });

  it("restores a legacy snapshot without priority", async () => {
    const task = await localApi.createTask({ title: "Legacy" });
    await localApi.deleteTask(task.id);
    const { priority: _omitted, ...legacySnapshot } = task;
    const restored = await localApi.restoreTask(legacySnapshot as TaskSnapshot);
    expect(restored.priority).toBe("none");
  });
});
