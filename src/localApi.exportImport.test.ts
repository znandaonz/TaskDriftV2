import { afterEach, describe, expect, it, vi } from "vitest";

async function freshApi() {
  const store = new Map<string, string>();
  vi.stubGlobal(
    "window",
    {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, String(value)),
        removeItem: (key: string) => store.delete(key),
        clear: () => store.clear(),
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        get length() {
          return store.size;
        },
      },
    } as unknown as Window,
  );
  vi.resetModules();
  const { localApi } = await import("./localApi");
  return { api: localApi, store };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("localApi JSON export/import", () => {
  it("round trips an export and replaces current data after confirmation", async () => {
    const { api } = await freshApi();
    const list = await api.createList({ name: "Work", color: "#2563eb" });
    const task = await api.createTask({
      title: "Round trip",
      due_date: "2026-04-10T12:00:00Z",
      tags: ["alpha"],
      notes: "Keep this note",
      list_id: list.id,
      recurrence: "weekly",
    });
    await api.createSubtask(task.id, "Check this");

    const exported = api.exportData();
    const parsed = api.parseExportJson(exported);
    expect(parsed.summary.taskCount).toBeGreaterThan(0);
    expect(parsed.summary.listCount).toBeGreaterThan(0);

    await api.createTask({ title: "Should disappear" });
    api.applyImportedStore(parsed.store);

    const tasks = await api.getTasks();
    expect(tasks.some((task) => task.title === "Should disappear")).toBe(false);
    expect(tasks).toHaveLength(parsed.summary.taskCount);

    const restored = tasks.find((task) => task.title === "Round trip");
    expect(restored).toBeDefined();
    expect(restored?.notes).toBe("Keep this note");
    expect(restored?.tags).toContain("alpha");
    expect(restored?.subtasks.map((subtask) => subtask.title)).toEqual(["Check this"]);

    const lists = await api.getLists();
    expect(lists.some((item) => item.id === list.id && item.name === "Work")).toBe(true);
  });

  it("rejects invalid JSON and non-export files", async () => {
    const { api } = await freshApi();

    expect(() => api.parseExportJson("{ not json")).toThrow("That file is not valid JSON.");
    expect(() => api.parseExportJson(JSON.stringify({ hello: "world" }))).toThrow(
      /valid Drift Tasks export/,
    );
  });

  it("rejects workspaces with invalid task data", async () => {
    const { api } = await freshApi();
    const invalid = {
      app: "drift-tasks",
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      state: {
        nextTaskId: 2,
        nextSubtaskId: 1,
        nextListId: 1,
        lists: [],
        tasks: [
          {
            id: 1,
            title: "   ",
            done: false,
            created_at: "2026-01-01T00:00:00.000Z",
            due_date: null,
            tags: [],
            position: 0,
            notes: null,
            list_id: null,
            recurrence: "none",
            recurrence_interval: 1,
            subtasks: [],
          },
        ],
      },
    };

    expect(() => api.parseExportJson(JSON.stringify(invalid))).toThrow(/valid Drift Tasks export/);
  });
});