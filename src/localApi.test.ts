import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { localApi } from "./localApi";

function snapshot(task: Awaited<ReturnType<typeof localApi.getTasks>>[number]) {
  return {
    id: task.id,
    title: task.title,
    done: task.done,
    created_at: task.created_at,
    due_date: task.due_date,
    tags: task.tags,
    position: task.position,
    notes: task.notes,
    list_id: task.list_id,
    recurrence: task.recurrence,
    recurrence_interval: task.recurrence_interval,
    series_id: task.series_id,
    recurrence_anchor: task.recurrence_anchor,
    recurrence_index: task.recurrence_index ?? 0,
    priority: task.priority,
    subtasks: task.subtasks,
    subtask_total: task.subtask_total,
    subtask_done: task.subtask_done,
  };
}

describe("localApi recurrence and restore", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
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
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("advances monthly recurrences from the original anchor", async () => {
    const first = await localApi.createTask({
      title: "Monthly report",
      due_date: "2026-01-31T12:00:00Z",
      recurrence: "monthly",
    });
    expect(first.series_id).toBeTruthy();
    expect(first.recurrence_index).toBe(0);
    expect(first.recurrence_anchor).toBe("2026-01-31T12:00:00Z");

    const firstDone = await localApi.updateTask(first.id, { done: true });
    expect(firstDone.next_occurrence?.due_date).toBe("2026-02-28T12:00:00Z");
    expect(firstDone.next_occurrence?.recurrence_index).toBe(1);

    const secondDone = await localApi.updateTask(firstDone.next_occurrence!.id, { done: true });
    expect(secondDone.next_occurrence?.due_date).toBe("2026-03-31T12:00:00Z");
    expect(secondDone.next_occurrence?.recurrence_index).toBe(2);

    const rescheduleSource = await localApi.createTask({
      title: "Reschedule me",
      due_date: "2026-02-28T12:00:00Z",
      recurrence: "monthly",
    });
    const rescheduleFirst = await localApi.updateTask(rescheduleSource.id, { done: true });
    const rescheduled = await localApi.updateTask(rescheduleFirst.next_occurrence!.id, {
      due_date: "2026-03-15T12:00:00Z",
    });
    expect(rescheduled.recurrence_anchor).toBe("2026-03-15T12:00:00Z");
    expect(rescheduled.recurrence_index).toBe(0);
    const rescheduledDone = await localApi.updateTask(rescheduled.id, { done: true });
    expect(rescheduledDone.next_occurrence?.due_date).toBe("2026-04-15T12:00:00Z");
  });

  it("rejects invalid list colors", async () => {
    await expect(localApi.createList({ name: "Bad", color: "red" })).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
    });
  });

  it("restores a deleted recurring task without creating a duplicate occurrence", async () => {
    const created = await localApi.createTask({
      title: "Restore me",
      due_date: "2026-04-10T12:00:00Z",
      recurrence: "weekly",
      tags: ["restore"],
    });
    await localApi.createSubtask(created.id, "Check one");

    const completed = await localApi.updateTask(created.id, { done: true });
    expect(completed.next_occurrence).toBeTruthy();
    const nextId = completed.next_occurrence!.id;

    await localApi.deleteTask(created.id);
    const restored = await localApi.restoreTask(snapshot(completed));
    expect(restored.id).toBe(completed.id);
    expect(restored.done).toBe(true);
    expect(restored.series_id).toBe(completed.series_id);
    expect(restored.recurrence_index).toBe(completed.recurrence_index);

    const again = await localApi.restoreTask(snapshot(completed));
    expect(again.id).toBe(restored.id);

    const open = (await localApi.getTasks()).filter(
      (task) => task.title === "Restore me" && !task.done,
    );
    expect(open).toHaveLength(1);
    expect(open[0].id).toBe(nextId);
  });

  it("rejects restoring a reused ID with different data", async () => {
    const task = await localApi.createTask({ title: "Original" });
    const conflict = { ...snapshot(task), title: "Changed" };
    await expect(localApi.restoreTask(conflict)).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
    });
  });

  it("anchors no-due-date recurring tasks at completion, not creation", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T15:00:00Z"));
    const created = await localApi.createTask({ title: "Daily habit", recurrence: "daily" });
    expect(created.due_date).toBeNull();
    expect(created.recurrence_anchor).toBeNull();

    vi.setSystemTime(new Date("2026-01-08T15:00:00Z"));
    const completed = await localApi.updateTask(created.id, { done: true });
    expect(completed.next_occurrence?.due_date).toBe("2026-01-09T12:00:00Z");
  });

  it("does not rebase a recurring series on a same-date due_date update", async () => {
    const created = await localApi.createTask({
      title: "Daily",
      due_date: "2026-01-01T12:00:00Z",
      recurrence: "daily",
    });
    const firstDone = await localApi.updateTask(created.id, { done: true });
    const nxt = firstDone.next_occurrence!;

    const same = await localApi.updateTask(nxt.id, { due_date: nxt.due_date });
    expect(same.recurrence_anchor).toBe("2026-01-01T12:00:00Z");
    expect(same.recurrence_index).toBe(1);
  });

  it("does not rebase a series when rescheduling a non-head occurrence", async () => {
    const created = await localApi.createTask({
      title: "Daily",
      due_date: "2026-01-01T12:00:00Z",
      recurrence: "daily",
    });
    const firstDone = await localApi.updateTask(created.id, { done: true });
    const firstNext = firstDone.next_occurrence!;
    const secondDone = await localApi.updateTask(firstNext.id, { done: true });
    const secondNext = secondDone.next_occurrence!;

    await localApi.updateTask(firstNext.id, { done: false });
    const rescheduled = await localApi.updateTask(firstNext.id, {
      due_date: "2026-01-04T12:00:00Z",
    });
    expect(rescheduled.recurrence_anchor).toBe("2026-01-01T12:00:00Z");
    expect(rescheduled.recurrence_index).toBe(1);

    const tasks = await localApi.getTasks();
    const later = tasks.find((t) => t.id === secondNext.id)!;
    expect(later.due_date).toBe("2026-01-03T12:00:00Z");
  });

  it("updates stale anchors when recomputing future series occurrences", async () => {
    const created = await localApi.createTask({
      title: "Daily",
      due_date: "2026-01-01T12:00:00Z",
      recurrence: "daily",
    });
    const firstNext = (await localApi.updateTask(created.id, { done: true })).next_occurrence!;
    const secondNext = (await localApi.updateTask(firstNext.id, { done: true })).next_occurrence!;
    await localApi.updateTask(firstNext.id, { done: false });

    const rescheduled = await localApi.updateTask(secondNext.id, {
      due_date: "2026-01-10T12:00:00Z",
    });
    expect(rescheduled.recurrence_anchor).toBe("2026-01-10T12:00:00Z");

    const completedRebased = await localApi.updateTask(firstNext.id, { done: true });
    expect(completedRebased.next_occurrence?.due_date).toBe("2026-01-12T12:00:00Z");
  });
});
