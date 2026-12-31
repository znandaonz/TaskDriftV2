import type { PriorityType, SortMode, Task } from "../types";

const PRIORITY_ORDER: Record<PriorityType, number> = {
  high: 0,
  medium: 1,
  low: 2,
  none: 3,
};

export function sortTasks(tasks: Task[], mode: SortMode): Task[] {
  if (mode === "manual") return tasks;

  const byPosition = (a: Task, b: Task) => a.position - b.position || a.id - b.id;
  const byDueDate = (a: Task, b: Task) => {
    if (!a.due_date && !b.due_date) return 0;
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date.localeCompare(b.due_date) || byPosition(a, b);
  };

  if (mode === "due_date") return [...tasks].sort(byDueDate);
  return [...tasks].sort(
    (a, b) =>
      PRIORITY_ORDER[a.priority ?? "none"] - PRIORITY_ORDER[b.priority ?? "none"] ||
      byDueDate(a, b) ||
      byPosition(a, b),
  );
}
