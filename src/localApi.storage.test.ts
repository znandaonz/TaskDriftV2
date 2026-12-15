import { afterEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "drift:data:v1";
const WARNING_EVENT = "drift:storage-warning";

interface StorageStub {
  store: Map<string, string>;
  warnings: Array<{ message: string; code?: string }>;
  failWrites: boolean;
}

async function freshLocalApi(initial?: Record<string, string>): Promise<{
  api: typeof import("./localApi")["localApi"];
  storage: StorageStub;
}> {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const warnings: Array<{ message: string; code?: string }> = [];
  let failWrites = false;
  const listeners = new Set<(event: Event) => void>();

  const localStorageStub = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw new DOMException("Quota exceeded", "QuotaExceededError");
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };

  vi.stubGlobal(
    "window",
    {
      localStorage: localStorageStub,
      addEventListener: (type: string, callback: EventListener) => {
        if (type === WARNING_EVENT) listeners.add(callback);
      },
      removeEventListener: (type: string, callback: EventListener) => {
        if (type === WARNING_EVENT) listeners.delete(callback);
      },
      dispatchEvent: (event: Event) => {
        if (event.type === WARNING_EVENT) {
          const detail = (event as CustomEvent).detail;
          if (detail?.message) warnings.push(detail);
        }
        return true;
      },
    } as unknown as Window,
  );

  vi.resetModules();
  const { localApi } = await import("./localApi");

  return {
    api: localApi,
    storage: {
      store,
      warnings,
      get failWrites() {
        return failWrites;
      },
      set failWrites(value: boolean) {
        failWrites = value;
      },
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("localApi storage safety", () => {
  it("warns visibly when a write fails and keeps the latest state in memory", async () => {
    const { api, storage } = await freshLocalApi();
    await api.createTask({ title: "Before failure" });

    storage.failWrites = true;
    await expect(api.createTask({ title: "After failure" })).resolves.toBeTruthy();

    expect(storage.warnings.some((w) => /could not save/i.test(w.message))).toBe(true);
    expect((await api.getTasks()).some((t) => t.title === "After failure")).toBe(true);
  });

  it("backs up corrupt JSON and loads a fresh workspace instead of silently reseeding", async () => {
    const corrupt = "{ this is not json";
    const { api, storage } = await freshLocalApi({ [STORAGE_KEY]: corrupt });

    const tasks = await api.getTasks();
    expect(tasks.length).toBeGreaterThan(0);

    const backups = [...storage.store.keys()].filter((key) =>
      key.startsWith("drift:data:v1:corrupt:"),
    );
    expect(backups).toHaveLength(1);
    expect(storage.store.get(backups[0])).toBe(corrupt);
    expect(
      storage.warnings.some(
        (w) => /backup|not valid JSON/i.test(w.message) && /fresh workspace/i.test(w.message),
      ),
    ).toBe(true);

    const persisted = JSON.parse(storage.store.get(STORAGE_KEY)!) as { version: number; state: unknown };
    expect(persisted.version).toBe(2);
  });

  it("migrates a legacy unversioned store and writes a versioned envelope", async () => {
    const legacy = {
      nextTaskId: 2,
      nextSubtaskId: 1,
      nextListId: 2,
      lists: [{ id: 1, name: "Legacy list", color: "#2563eb", position: 0 }],
      tasks: [
        {
          id: 1,
          title: "Legacy task",
          done: false,
          created_at: "2026-01-01T00:00:00.000Z",
          due_date: null,
          tags: ["Old", "old"],
          position: 0,
          notes: null,
          list_id: 1,
          recurrence: "daily",
          recurrence_interval: 1,
          subtasks: [],
        },
      ],
    };

    const { api, storage } = await freshLocalApi({ [STORAGE_KEY]: JSON.stringify(legacy) });
    const tasks = await api.getTasks();

    expect(tasks).toHaveLength(1);
    expect(tasks[0].title).toBe("Legacy task");
    expect(tasks[0].tags).toEqual(["old"]);
    expect(tasks[0].series_id).toBeTruthy();
    expect(tasks[0].recurrence_index).toBe(0);

    const persisted = JSON.parse(storage.store.get(STORAGE_KEY)!) as { version: number; state: unknown };
    expect(persisted.version).toBe(2);
    expect(persisted.state).toBeDefined();
  });

  it("backs up valid JSON that is not a workspace", async () => {
    const { api, storage } = await freshLocalApi({ [STORAGE_KEY]: JSON.stringify({ hello: "world" }) });
    await expect(api.getTasks()).resolves.toBeTruthy();

    const backups = [...storage.store.keys()].filter((key) =>
      key.startsWith("drift:data:v1:corrupt:"),
    );
    expect(backups).toHaveLength(1);
    expect(storage.warnings.some((w) => /backup/i.test(w.message))).toBe(true);
  });
});