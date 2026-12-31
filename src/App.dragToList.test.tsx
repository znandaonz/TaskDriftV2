// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STORAGE_KEY = "drift:data:v1";

interface StoreData {
  nextTaskId: number;
  nextSubtaskId: number;
  nextListId: number;
  lists: { id: number; name: string; color: string; position: number }[];
  tasks: Record<string, unknown>[];
}

function makeTask(id: number, title: string, listId: number | null, position: number, due: string) {
  return {
    id,
    title,
    done: false,
    created_at: "2026-01-01T12:00:00Z",
    due_date: due,
    tags: [],
    position,
    notes: null,
    list_id: listId,
    recurrence: "none",
    recurrence_interval: 1,
    priority: "high",
    subtasks: [],
  };
}

function initialStore(): StoreData {
  return {
    nextTaskId: 3,
    nextSubtaskId: 1,
    nextListId: 3,
    lists: [
      { id: 1, name: "Work", color: "#0d9488", position: 0 },
      { id: 2, name: "School", color: "#6366f1", position: 1 },
    ],
    tasks: [
      makeTask(1, "Task A", 1, 0, "2026-01-05T12:00:00Z"),
      makeTask(2, "Task B", null, 1, "2026-01-02T12:00:00Z"),
    ],
  };
}

function readStore(): StoreData {
  return (JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as { state: StoreData }).state;
}

function makeDragEvent(type: string, types = ["application/x-drift-task"]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = {
    types,
    setData: vi.fn(),
    effectAllowed: "none",
    dropEffect: "none",
  };
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  return { event, dataTransfer };
}

describe("App drag task onto sidebar list", () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, String(value)),
        removeItem: (key: string) => storage.delete(key),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function renderApp() {
    storage.set(STORAGE_KEY, JSON.stringify({ version: 2, state: initialStore() }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<App />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const allButton = Array.from(document.querySelectorAll<HTMLButtonElement>("nav button")).find(
      (b) => b.textContent?.startsWith("All"),
    )!;
    await act(async () => {
      allButton.click();
    });
    return {
      container,
      cleanup: async () => {
        await act(async () => {
          root.unmount();
        });
        container.remove();
      },
    };
  }

  function getHandle(title: string): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`[aria-label='Drag "${title}" to a list']`)!;
  }

  function getListRow(name: string): HTMLElement {
    return document.querySelector<HTMLElement>(`[aria-label="Reorder list ${name}"]`)!.parentElement!;
  }

  function getInboxButton(): HTMLButtonElement {
    return Array.from(document.querySelectorAll<HTMLButtonElement>("aside button")).find((b) =>
      b.textContent?.startsWith("Inbox"),
    )!;
  }

  it("highlights drop targets, updates list_id, and ignores same-list drops", async () => {
    const { cleanup } = await renderApp();
    try {
      const handle = getHandle("Task A");
      expect(handle.getAttribute("draggable")).toBe("true");

      const pointerSpy = vi.fn();
      document.addEventListener("pointerdown", pointerSpy);
      await act(async () => {
        handle.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      expect(pointerSpy).not.toHaveBeenCalled();
      document.removeEventListener("pointerdown", pointerSpy);

      await act(async () => {
        handle.dispatchEvent(makeDragEvent("dragstart").event);
      });
      expect(getListRow("School").className).toContain("ring-1");
      expect(getInboxButton().className).toContain("ring-1");

      await act(async () => {
        getListRow("School").dispatchEvent(makeDragEvent("dragover").event);
      });
      expect(getListRow("School").className).toContain("ring-2");

      await act(async () => {
        getListRow("School").dispatchEvent(makeDragEvent("drop").event);
      });
      expect(readStore().tasks[0].list_id).toBe(2);
      expect(readStore().tasks[0].position).toBe(0);

      const beforeSameDrop = window.localStorage.getItem(STORAGE_KEY);
      await act(async () => {
        getHandle("Task A").dispatchEvent(makeDragEvent("dragstart").event);
      });
      await act(async () => {
        getListRow("School").dispatchEvent(makeDragEvent("drop").event);
      });
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(beforeSameDrop);

      await act(async () => {
        getHandle("Task A").dispatchEvent(makeDragEvent("dragstart").event);
      });
      await act(async () => {
        getInboxButton().dispatchEvent(makeDragEvent("drop").event);
      });
      expect(readStore().tasks[0].list_id).toBeNull();
    } finally {
      await cleanup();
    }
  });

  it("works while sorted by priority without changing manual order", async () => {
    const { container, cleanup } = await renderApp();
    try {
      const sortSelect = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Sort tasks"]',
      )!;
      await act(async () => {
        sortSelect.value = "priority";
        sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });

      expect(document.querySelector('[aria-label^="Drag to reorder"]')).toBeNull();
      const handle = getHandle("Task A");
      expect(handle).not.toBeNull();

      await act(async () => {
        handle.dispatchEvent(makeDragEvent("dragstart").event);
      });
      await act(async () => {
        getListRow("Work").dispatchEvent(makeDragEvent("drop").event);
      });
      const tasks = readStore().tasks;
      expect(tasks[0].list_id).toBe(1);
      expect(tasks.map((t) => t.position)).toEqual([0, 1]);
    } finally {
      await cleanup();
    }
  });

  it("keeps manual reorder grips and ignores non-task drags", async () => {
    const { cleanup } = await renderApp();
    try {
      expect(document.querySelector('[aria-label^="Drag to reorder"]')).not.toBeNull();
      const before = window.localStorage.getItem(STORAGE_KEY);
      await act(async () => {
        getListRow("School").dispatchEvent(makeDragEvent("dragover", ["text/plain"]).event);
        getListRow("School").dispatchEvent(makeDragEvent("drop", ["text/plain"]).event);
      });
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(before);
    } finally {
      await cleanup();
    }
  });
});
