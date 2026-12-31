import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type {
  Subtask,
  TagItem,
  Task,
  TaskCreateInput,
  TaskList,
  TaskSnapshot,
  TaskUpdateInput,
  ToastItem,
} from "../types";
import { formatDueBadge } from "../utils/dates";

function deriveTagsFromTasks(tasks: Task[]): TagItem[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    for (const tag of t.tags) {
      const k = tag.toLowerCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, task_count], i) => ({ id: i + 1, name, task_count }));
}

function recalcListCounts(lists: TaskList[], tasks: Task[]): TaskList[] {
  const counts = new Map<number, number>();
  for (const t of tasks) {
    if (!t.done && t.list_id !== null) {
      counts.set(t.list_id, (counts.get(t.list_id) ?? 0) + 1);
    }
  }
  return lists.map((l) => ({ ...l, task_count: counts.get(l.id) ?? 0 }));
}

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const completionKeysRef = useRef(new Map<number, string>());
  const loadRequestRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">, durationMs = 4500) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      return id;
    },
    [],
  );

  const loadAll = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setError(null);
    try {
      const [fetchedTasks, fetchedLists] = await Promise.all([
        api.getTasks(),
        api.getLists(),
      ]);
      if (requestId !== loadRequestRef.current) return;
      setTasks(fetchedTasks);
      setLists(recalcListCounts(fetchedLists, fetchedTasks));
    } catch (err) {
      if (requestId !== loadRequestRef.current) return;
      const message = err instanceof Error ? err.message : "Could not load tasks";
      setError(message);
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const tags = useMemo(() => deriveTagsFromTasks(tasks), [tasks]);

  const createTask = useCallback(
    async (input: TaskCreateInput): Promise<Task | null> => {
      const trimmed = input.title.trim();
      if (!trimmed) {
        pushToast({ message: "Task title cannot be empty.", tone: "error" });
        return null;
      }

      const tempId = -Date.now();
      const optimistic: Task = {
        id: tempId,
        title: trimmed,
        done: false,
        created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        due_date: input.due_date ?? null,
        tags: [...new Set((input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].sort(),
        position: tasksRef.current.reduce((m, t) => Math.min(m, t.position), 0) - 1,
        notes: input.notes ?? null,
        list_id: input.list_id ?? null,
        recurrence: input.recurrence ?? "none",
        recurrence_interval: input.recurrence_interval ?? 1,
        priority: input.priority ?? "none",
        subtasks: [],
        subtask_total: 0,
        subtask_done: 0,
      };

      const snapshot = tasksRef.current;
      const nextList = [optimistic, ...snapshot];
      setTasks(nextList);
      setLists((prev) => recalcListCounts(prev, nextList));

      try {
        const created = await api.createTask({ ...input, title: trimmed });
        setTasks((prev) => {
          const replaced = prev.map((t) => (t.id === tempId ? created : t));
          setLists((l) => recalcListCounts(l, replaced));
          return replaced;
        });
        return created;
      } catch (err) {
        setTasks(snapshot);
        setLists((prev) => recalcListCounts(prev, snapshot));
        pushToast({
          message: err instanceof Error ? err.message : "Failed to create task",
          tone: "error",
        });
        return null;
      }
    },
    [pushToast],
  );

  const updateTask = useCallback(
    async (taskId: number, patch: TaskUpdateInput): Promise<Task | null> => {
      const snapshot = tasksRef.current;
      const target = snapshot.find((t) => t.id === taskId);
      if (!target) return null;

      if (patch.title !== undefined && !patch.title.trim()) {
        pushToast({ message: "Task title cannot be empty.", tone: "error" });
        return null;
      }

      const wantsDone = patch.done === true;
      const completingRecurring =
        wantsDone && !target.done && target.recurrence !== "none";
      let completionKey: string | undefined;
      if (completingRecurring) {
        completionKey = completionKeysRef.current.get(taskId);
        if (!completionKey) {
          completionKey =
            globalThis.crypto?.randomUUID?.() ??
            `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          completionKeysRef.current.set(taskId, completionKey);
        }
      } else if (patch.done === false && target.done && target.recurrence !== "none") {
        completionKeysRef.current.delete(taskId);
      }

      const optimisticTask: Task = {
        ...target,
        title: patch.title !== undefined ? patch.title.trim() : target.title,
        done: patch.done !== undefined ? patch.done : target.done,
        due_date: patch.clear_due_date
          ? null
          : patch.due_date !== undefined
            ? patch.due_date
            : target.due_date,
        tags:
          patch.tags !== undefined
            ? [...new Set(patch.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].sort()
            : target.tags,
        notes: patch.notes !== undefined ? (patch.notes || null) : target.notes,
        list_id: patch.clear_list_id
          ? null
          : patch.list_id !== undefined
            ? patch.list_id
            : target.list_id,
        recurrence: patch.recurrence !== undefined ? patch.recurrence : target.recurrence,
        recurrence_interval:
          patch.recurrence_interval !== undefined
            ? patch.recurrence_interval
            : target.recurrence_interval,
        priority: patch.priority !== undefined ? patch.priority : target.priority,
      };

      const optimisticTasks = snapshot.map((t) => (t.id === taskId ? optimisticTask : t));
      setTasks(optimisticTasks);
      setLists((prev) => recalcListCounts(prev, optimisticTasks));

      try {
        const updated = await api.updateTask(taskId, patch, completionKey);
        const nextOcc = updated.next_occurrence ?? null;
        const cleanUpdated: Task = { ...updated, next_occurrence: null };

        setTasks((prev) => {
          const mapped = prev.map((t) => (t.id === taskId ? cleanUpdated : t));
          const finalTasks = nextOcc ? [nextOcc, ...mapped] : mapped;
          setLists((l) => recalcListCounts(l, finalTasks));
          return finalTasks;
        });

        if (nextOcc) {
          const formattedDate = nextOcc.due_date ? formatDueBadge(nextOcc.due_date) : "today";
          pushToast({
            message: `Next one scheduled for ${formattedDate}`,
            tone: "success",
          });
        }
        if (completionKey) completionKeysRef.current.delete(taskId);
        return cleanUpdated;
      } catch (err) {
        setTasks(snapshot);
        setLists((prev) => recalcListCounts(prev, snapshot));
        pushToast({
          message: err instanceof Error ? err.message : "Failed to update task",
          tone: "error",
        });
        return null;
      }
    },
    [pushToast],
  );

  const deleteTask = useCallback(
    async (taskId: number) => {
      const snapshot = tasksRef.current;
      const target = snapshot.find((t) => t.id === taskId);
      if (!target) return;

      const originalIndex = snapshot.findIndex((t) => t.id === taskId);
      const remaining = snapshot.filter((t) => t.id !== taskId);
      setTasks(remaining);
      setLists((prev) => recalcListCounts(prev, remaining));

      const snapshotForRestore: TaskSnapshot = {
        id: target.id,
        title: target.title,
        done: target.done,
        created_at: target.created_at,
        due_date: target.due_date,
        tags: target.tags,
        position: target.position,
        notes: target.notes,
        list_id: target.list_id,
        recurrence: target.recurrence,
        recurrence_interval: target.recurrence_interval,
        series_id: target.series_id,
        recurrence_anchor: target.recurrence_anchor,
        recurrence_index: target.recurrence_index ?? 0,
        priority: target.priority,
        subtasks: target.subtasks,
        subtask_total: target.subtask_total,
        subtask_done: target.subtask_done,
      };

      try {
        await api.deleteTask(taskId);
        pushToast({
          message: `Deleted "${target.title}"`,
          tone: "neutral",
          actionLabel: "Undo",
          onAction: () => {
            void (async () => {
              try {
                const restored = await api.restoreTask(snapshotForRestore);
                setTasks((prev) => {
                  const next = [...prev];
                  next.splice(Math.min(originalIndex, next.length), 0, restored);
                  setLists((l) => recalcListCounts(l, next));
                  return next;
                });
              } catch {
                pushToast({ message: "Could not restore task", tone: "error" });
              }
            })();
          },
        });
      } catch (err) {
        setTasks(snapshot);
        setLists((prev) => recalcListCounts(prev, snapshot));
        pushToast({
          message: err instanceof Error ? err.message : "Failed to delete task",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  /**
   * Reorders tasks while sending the COMPLETE set of all task IDs to the backend.
   * When reordering inside a filtered view, visible IDs are spliced into the slots
   * they originally occupied in the full list.
   */
  const reorderVisibleTasks = useCallback(
    async (reorderedVisibleIds: number[]) => {
      const snapshot = tasksRef.current;
      const visibleSet = new Set(reorderedVisibleIds);
      let cursor = 0;
      const fullOrderedTasks = snapshot.map((t) => {
        if (!visibleSet.has(t.id)) return t;
        const replacementId = reorderedVisibleIds[cursor++];
        return snapshot.find((item) => item.id === replacementId) ?? t;
      });
      const updatedPositions = fullOrderedTasks.map((t, index) => ({ ...t, position: index }));
      const fullOrder = updatedPositions.map((t) => t.id);

      setTasks(updatedPositions);

      try {
        const serverTasks = await api.reorderTasks(fullOrder);
        setTasks(serverTasks);
      } catch (err) {
        setTasks(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to reorder tasks",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const addSubtask = useCallback(
    async (taskId: number, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const snapshot = tasksRef.current;
      const tempSubId = -Date.now();

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const nextSubs = [
            ...t.subtasks,
            {
              id: tempSubId,
              task_id: taskId,
              title: clean,
              done: false,
              position: t.subtasks.length,
            },
          ];
          return {
            ...t,
            subtasks: nextSubs,
            subtask_total: nextSubs.length,
            subtask_done: nextSubs.filter((s) => s.done).length,
          };
        }),
      );

      try {
        const created = await api.createSubtask(taskId, clean);
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== taskId) return t;
            const nextSubs = t.subtasks.map((s) => (s.id === tempSubId ? created : s));
            return {
              ...t,
              subtasks: nextSubs,
              subtask_total: nextSubs.length,
              subtask_done: nextSubs.filter((s) => s.done).length,
            };
          }),
        );
      } catch (err) {
        setTasks(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to add subtask",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const updateSubtask = useCallback(
    async (taskId: number, subtaskId: number, patch: { title?: string; done?: boolean }) => {
      if (patch.title !== undefined && !patch.title.trim()) {
        pushToast({ message: "Subtask title cannot be empty.", tone: "error" });
        return;
      }
      const snapshot = tasksRef.current;

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const nextSubs = t.subtasks.map((s) =>
            s.id === subtaskId
              ? {
                  ...s,
                  title: patch.title !== undefined ? patch.title.trim() : s.title,
                  done: patch.done !== undefined ? patch.done : s.done,
                }
              : s,
          );
          return {
            ...t,
            subtasks: nextSubs,
            subtask_total: nextSubs.length,
            subtask_done: nextSubs.filter((s) => s.done).length,
          };
        }),
      );

      try {
        const updated = await api.updateSubtask(subtaskId, patch);
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== taskId) return t;
            const nextSubs = t.subtasks.map((s) => (s.id === subtaskId ? updated : s));
            return {
              ...t,
              subtasks: nextSubs,
              subtask_total: nextSubs.length,
              subtask_done: nextSubs.filter((s) => s.done).length,
            };
          }),
        );
      } catch (err) {
        setTasks(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to update subtask",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const deleteSubtask = useCallback(
    async (taskId: number, subtaskId: number) => {
      const snapshot = tasksRef.current;

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const nextSubs = t.subtasks.filter((s) => s.id !== subtaskId);
          return {
            ...t,
            subtasks: nextSubs,
            subtask_total: nextSubs.length,
            subtask_done: nextSubs.filter((s) => s.done).length,
          };
        }),
      );

      try {
        await api.deleteSubtask(subtaskId);
      } catch (err) {
        setTasks(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to delete subtask",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const reorderSubtasks = useCallback(
    async (taskId: number, orderedSubIds: number[]) => {
      const snapshot = tasksRef.current;

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const byId = new Map(t.subtasks.map((s) => [s.id, s]));
          const nextSubs = orderedSubIds
            .map((id, idx) => {
              const found = byId.get(id);
              return found ? { ...found, position: idx } : null;
            })
            .filter((s): s is Subtask => s !== null);
          return { ...t, subtasks: nextSubs };
        }),
      );

      try {
        const serverSubs = await api.reorderSubtasks(taskId, orderedSubIds);
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, subtasks: serverSubs } : t)),
        );
      } catch (err) {
        setTasks(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to reorder subtasks",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const createList = useCallback(
    async (name: string, color: string): Promise<TaskList | null> => {
      const clean = name.trim();
      if (!clean) {
        pushToast({ message: "List name cannot be empty.", tone: "error" });
        return null;
      }
      try {
        const created = await api.createList({ name: clean, color });
        setLists((prev) => [...prev, created]);
        return created;
      } catch (err) {
        pushToast({
          message: err instanceof Error ? err.message : "Failed to create list",
          tone: "error",
        });
        return null;
      }
    },
    [pushToast],
  );

  const updateList = useCallback(
    async (listId: number, patch: { name?: string; color?: string }) => {
      const snapshot = listsRef.current;
      setLists((prev) =>
        prev.map((l) =>
          l.id === listId
            ? {
                ...l,
                name: patch.name !== undefined ? patch.name.trim() : l.name,
                color: patch.color !== undefined ? patch.color : l.color,
              }
            : l,
        ),
      );
      try {
        const updated = await api.updateList(listId, patch);
        setLists((prev) => prev.map((l) => (l.id === listId ? updated : l)));
      } catch (err) {
        setLists(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to update list",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const deleteList = useCallback(
    async (listId: number) => {
      const listsSnapshot = listsRef.current;
      const tasksSnapshot = tasksRef.current;
      const targetList = listsSnapshot.find((l) => l.id === listId);

      setLists((prev) => prev.filter((l) => l.id !== listId));
      setTasks((prev) => prev.map((t) => (t.list_id === listId ? { ...t, list_id: null } : t)));

      try {
        await api.deleteList(listId);
        pushToast({
          message: targetList
            ? `Deleted "${targetList.name}" · tasks moved to Inbox`
            : "List deleted · tasks moved to Inbox",
          tone: "neutral",
        });
      } catch (err) {
        setLists(listsSnapshot);
        setTasks(tasksSnapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to delete list",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  const reorderLists = useCallback(
    async (orderedIds: number[]) => {
      const snapshot = listsRef.current;
      const byId = new Map(snapshot.map((l) => [l.id, l]));
      const reordered = orderedIds
        .map((id, idx) => {
          const item = byId.get(id);
          return item ? { ...item, position: idx } : null;
        })
        .filter((l): l is TaskList => l !== null);
      setLists(reordered);

      try {
        const serverLists = await api.reorderLists(orderedIds);
        setLists(serverLists);
      } catch (err) {
        setLists(snapshot);
        pushToast({
          message: err instanceof Error ? err.message : "Failed to reorder lists",
          tone: "error",
        });
      }
    },
    [pushToast],
  );

  return {
    tasks,
    lists,
    tags,
    loading,
    error,
    toasts,
    dismissToast,
    pushToast,
    reload: loadAll,
    createTask,
    updateTask,
    deleteTask,
    reorderVisibleTasks,
    addSubtask,
    updateSubtask,
    deleteSubtask,
    reorderSubtasks,
    createList,
    updateList,
    deleteList,
    reorderLists,
  };
}
