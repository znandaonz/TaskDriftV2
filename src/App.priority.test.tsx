// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const legacyTasks = [
  {
    id: 1,
    title: "Urgent task",
    done: false,
    created_at: "2026-01-01T12:00:00Z",
    due_date: "2026-01-10T12:00:00Z",
    tags: [],
    position: 0,
    notes: null,
    list_id: null,
    recurrence: "none",
    recurrence_interval: 1,
    subtasks: [],
  },
  {
    id: 2,
    title: "Plain task",
    done: false,
    created_at: "2026-01-01T12:00:00Z",
    due_date: "2026-01-02T12:00:00Z",
    tags: [],
    position: 1,
    notes: null,
    list_id: null,
    recurrence: "none",
    recurrence_interval: 1,
    subtasks: [],
  },
];

describe("App priority and sorting UI", () => {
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

  it("shows labelled priority marker and disables drag reordering when sorted", async () => {
    storage.set(
      "drift:data:v1",
      JSON.stringify({
        version: 2,
        state: {
          nextTaskId: 3,
          nextSubtaskId: 1,
          nextListId: 1,
          lists: [],
          tasks: [{ ...legacyTasks[0], priority: "high" }, { ...legacyTasks[1], priority: "none" }],
        },
      }),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<App />);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const allButton = Array.from(document.querySelectorAll<HTMLButtonElement>("nav button")).find((b) =>
        b.textContent?.startsWith("All"),
      )!;
      await act(async () => {
        allButton.click();
      });

      expect(container.textContent).toContain("High priority");
      expect(document.querySelector('[aria-label^="Drag to reorder"]')).not.toBeNull();

      const sortSelect = container.querySelector('select[aria-label="Sort tasks"]') as HTMLSelectElement;
      await act(async () => {
        sortSelect.value = "due_date";
        sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(document.querySelector('[aria-label^="Drag to reorder"]')).toBeNull();
      expect(container.textContent!.indexOf("Plain task")).toBeLessThan(
        container.textContent!.indexOf("Urgent task"),
      );

      await act(async () => {
        sortSelect.value = "priority";
        sortSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.textContent!.indexOf("Urgent task")).toBeLessThan(
        container.textContent!.indexOf("Plain task"),
      );
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
