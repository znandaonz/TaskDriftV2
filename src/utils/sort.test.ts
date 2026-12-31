import { describe, expect, it } from "vitest";
import type { PriorityType, Task } from "../types";
import { sortTasks } from "./sort";

function makeTask(
  id: number,
  position: number,
  due_date: string | null,
  priority: PriorityType = "none",
): Task {
  return {
    id,
    title: `Task ${id}`,
    done: false,
    created_at: "2026-01-01T12:00:00Z",
    due_date,
    tags: [],
    position,
    notes: null,
    list_id: null,
    recurrence: "none",
    recurrence_interval: 1,
    priority,
    subtasks: [],
    subtask_total: 0,
    subtask_done: 0,
  };
}

describe("sortTasks", () => {
  const t1 = makeTask(1, 0, "2026-01-05T12:00:00Z", "low");
  const t2 = makeTask(2, 1, null, "high");
  const t3 = makeTask(3, 2, "2026-01-02T12:00:00Z", "medium");
  const t4 = makeTask(4, 3, null, "none");
  const tasks = [t1, t2, t3, t4];

  it("keeps manual order", () => {
    expect(sortTasks(tasks, "manual").map((t) => t.id)).toEqual([1, 2, 3, 4]);
  });

  it("sorts by due date with undated tasks last", () => {
    expect(sortTasks(tasks, "due_date").map((t) => t.id)).toEqual([3, 1, 2, 4]);
  });

  it("sorts by priority with undated tasks last within ties", () => {
    expect(sortTasks(tasks, "priority").map((t) => t.id)).toEqual([2, 3, 1, 4]);
  });

  it("does not mutate the input", () => {
    const copy = [...tasks];
    sortTasks(tasks, "priority");
    expect(tasks).toEqual(copy);
  });
});
