import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, Reorder, useDragControls, useReducedMotion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  ChevronDown,
  FileText,
  Flag,
  FolderInput,
  GripVertical,
  Hash,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { PriorityType, Subtask, Task, TaskList, TaskUpdateInput } from "../types";
import {
  formatDueBadge,
  isTaskOverdue,
  toDateInputValue,
  toUtcNoonIsoFromDateInput,
} from "../utils/dates";
import { RecurrencePopover } from "./RecurrencePopover";
import { TagInputAutocomplete } from "./TagInputAutocomplete";

interface TaskItemProps {
  task: Task;
  lists: TaskList[];
  availableTags: string[];
  activeTagFilter: string | null;
  reorderable?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onFilterTag: (tag: string) => void;
  onUpdate: (taskId: number, patch: TaskUpdateInput) => Promise<Task | null>;
  onDelete: (taskId: number) => Promise<unknown>;
  onAddSubtask: (taskId: number, title: string) => Promise<unknown>;
  onUpdateSubtask: (
    taskId: number,
    subtaskId: number,
    patch: { title?: string; done?: boolean },
  ) => Promise<unknown>;
  onDeleteSubtask: (taskId: number, subtaskId: number) => Promise<unknown>;
  onReorderSubtasks: (taskId: number, order: number[]) => Promise<unknown>;
  onDragTaskStart?: (task: Task) => void;
  onDragTaskEnd?: () => void;
}

const PRIORITY_LABELS: Record<PriorityType, string> = {
  none: "",
  high: "High",
  medium: "Medium",
  low: "Low",
};

interface SubtaskRowProps {
  subtask: Subtask;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onToggle: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}

function SubtaskRow({
  subtask,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onToggle,
  onRename,
  onDelete,
}: SubtaskRowProps) {
  const dragControls = useDragControls();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(subtask.title);

  useEffect(() => {
    setDraft(subtask.title);
  }, [subtask.title]);

  const commitEdit = () => {
    const clean = draft.trim();
    setEditing(false);
    if (clean && clean !== subtask.title) {
      onRename(clean);
    } else {
      setDraft(subtask.title);
    }
  };

  return (
    <Reorder.Item
      value={subtask}
      dragListener={false}
      dragControls={dragControls}
      className="group/sub flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-[var(--surface-subtle)]"
    >
      <button
        type="button"
        onPointerDown={(e) => dragControls.start(e)}
        aria-label={`Reorder subtask ${subtask.title}`}
        className="cursor-grab touch-none rounded p-0.5 text-[var(--text-muted)] opacity-50 hover:opacity-100 active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onToggle}
        role="checkbox"
        aria-checked={subtask.done}
        aria-label={`Mark subtask ${subtask.title} ${subtask.done ? "incomplete" : "complete"}`}
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
          subtask.done
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
            : "border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]"
        }`}
      >
        {subtask.done && <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />}
      </button>

      {editing ? (
        <input
          type="text"
          value={draft}
          autoFocus
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitEdit();
            } else if (e.key === "Escape") {
              setDraft(subtask.title);
              setEditing(false);
            }
          }}
          aria-label="Edit subtask title"
          className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-1.5 py-0.5 text-xs text-[var(--text)] focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={`min-w-0 flex-1 text-left text-xs ${
            subtask.done
              ? "text-[var(--text-muted)] line-through"
              : "text-[var(--text)]"
          }`}
        >
          <span className="break-words">{subtask.title}</span>
        </button>
      )}

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/sub:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          disabled={!canMoveUp}
          onClick={onMoveUp}
          aria-label="Move subtask up"
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] disabled:opacity-30"
        >
          <ArrowUp className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={!canMoveDown}
          onClick={onMoveDown}
          aria-label="Move subtask down"
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] disabled:opacity-30"
        >
          <ArrowDown className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete subtask ${subtask.title}`}
          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    </Reorder.Item>
  );
}

export function TaskItem({
  task,
  lists,
  availableTags,
  activeTagFilter,
  reorderable = false,
  canMoveUp = false,
  canMoveDown = false,
  onMoveUp,
  onMoveDown,
  onFilterTag,
  onUpdate,
  onDelete,
  onAddSubtask,
  onUpdateSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onDragTaskStart,
  onDragTaskEnd,
}: TaskItemProps) {
  const prefersReduced = useReducedMotion();
  const dragControls = useDragControls();

  const [expanded, setExpanded] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [notesDraft, setNotesDraft] = useState(task.notes ?? "");
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [recurrenceOpen, setRecurrenceOpen] = useState(false);
  const [dismissedDoneOffer, setDismissedDoneOffer] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState(0);

  const notesTextareaRef = useRef<HTMLTextAreaElement>(null);
  const noteDebounceRef = useRef<number | null>(null);
  const noteRetryTimerRef = useRef<number | null>(null);
  const noteIdleTimerRef = useRef<number | null>(null);
  const notesDraftRef = useRef(notesDraft);
  notesDraftRef.current = notesDraft;
  const lastPersistedNoteRef = useRef<string | null>(task.notes ?? null);
  const pendingNoteRef = useRef<string | null>(null);
  const inFlightNoteRef = useRef(false);
  const mountedRef = useRef(true);
  const lastLocalNoteWriteRef = useRef(0);
  const flushNotesRef = useRef<(value: string) => Promise<boolean>>(() => Promise.resolve(true));

  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  useEffect(() => {
    const incoming = task.notes ?? "";
    if (inFlightNoteRef.current || pendingNoteRef.current !== null) return;
    if (Date.now() - lastLocalNoteWriteRef.current < 1500) return;
    if (incoming !== (lastPersistedNoteRef.current ?? "")) {
      lastPersistedNoteRef.current = incoming || null;
      setNotesDraft(incoming);
    }
  }, [task.notes]);

  useEffect(() => {
    if (task.subtask_done < task.subtask_total) {
      setDismissedDoneOffer(false);
    }
  }, [task.subtask_done, task.subtask_total]);

  useEffect(() => {
    const el = notesTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(68, el.scrollHeight)}px`;
  }, [notesDraft, expanded]);

  const clearNoteTimers = () => {
    if (noteDebounceRef.current) {
      window.clearTimeout(noteDebounceRef.current);
      noteDebounceRef.current = null;
    }
    if (noteRetryTimerRef.current) {
      window.clearTimeout(noteRetryTimerRef.current);
      noteRetryTimerRef.current = null;
    }
    if (noteIdleTimerRef.current) {
      window.clearTimeout(noteIdleTimerRef.current);
      noteIdleTimerRef.current = null;
    }
  };

  const normalizeNote = (value: string): string | null => {
    const trimmed = value.slice(0, 5000);
    return trimmed.length > 0 ? trimmed : null;
  };

  const scheduleNoteRetry = () => {
    if (noteRetryTimerRef.current) window.clearTimeout(noteRetryTimerRef.current);
    noteRetryTimerRef.current = window.setTimeout(() => {
      noteRetryTimerRef.current = null;
      if (!mountedRef.current) return;
      void flushNotesRef.current(notesDraftRef.current);
    }, 3000);
  };

  const runNoteRequest = async (payload: string | null): Promise<boolean> => {
    inFlightNoteRef.current = true;
    setNoteStatus("saving");
    try {
      const result = await onUpdate(task.id, { notes: payload });
      if (result) {
        lastPersistedNoteRef.current = result.notes ?? null;
        lastLocalNoteWriteRef.current = Date.now();
        if (pendingNoteRef.current === payload) pendingNoteRef.current = null;

        if (pendingNoteRef.current !== null) {
          setNoteStatus("saving");
          window.setTimeout(() => {
            if (pendingNoteRef.current !== null) {
              void flushNotesRef.current(notesDraftRef.current);
            }
          }, 0);
          return true;
        }

        setNoteStatus("saved");
        if (noteIdleTimerRef.current) window.clearTimeout(noteIdleTimerRef.current);
        noteIdleTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setNoteStatus("idle");
        }, 1800);
        return true;
      }

      if (pendingNoteRef.current === null || pendingNoteRef.current === payload) {
        pendingNoteRef.current = payload;
      }
      setNoteStatus("error");
      scheduleNoteRetry();
      return false;
    } catch {
      if (pendingNoteRef.current === null || pendingNoteRef.current === payload) {
        pendingNoteRef.current = payload;
      }
      setNoteStatus("error");
      scheduleNoteRetry();
      return false;
    } finally {
      inFlightNoteRef.current = false;
    }
  };

  const flushNotes = async (value: string): Promise<boolean> => {
    const payload = normalizeNote(value);
    if (
      payload === lastPersistedNoteRef.current &&
      !inFlightNoteRef.current &&
      pendingNoteRef.current === payload
    ) {
      return true;
    }
    if (pendingNoteRef.current !== payload) {
      pendingNoteRef.current = payload;
    }
    if (inFlightNoteRef.current) return true;
    return runNoteRequest(payload);
  };

  useEffect(() => {
    flushNotesRef.current = flushNotes;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearNoteTimers();
      if (!inFlightNoteRef.current) {
        const value = notesDraftRef.current;
        if ((value || null) !== lastPersistedNoteRef.current) {
          void flushNotesRef.current(value);
        }
      }
    };
  }, []);

  const toggleExpanded = () => {
    if (expanded) void flushNotes(notesDraftRef.current);
    setExpanded((value) => !value);
  };

  const handleNotesChange = (val: string) => {
    setNotesDraft(val);
    if (noteDebounceRef.current) {
      window.clearTimeout(noteDebounceRef.current);
    }
    noteDebounceRef.current = window.setTimeout(() => {
      noteDebounceRef.current = null;
      void flushNotes(notesDraftRef.current);
    }, 800);
  };

  const commitTitle = () => {
    const clean = titleDraft.trim();
    setEditingTitle(false);
    if (clean && clean !== task.title) {
      void onUpdate(task.id, { title: clean });
    } else {
      setTitleDraft(task.title);
    }
  };

  const handleAddSubtask = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const clean = newSubtaskTitle.trim();
      if (!clean) return;
      setNewSubtaskTitle("");
      await onAddSubtask(task.id, clean);
    } else if (e.key === "Escape") {
      setNewSubtaskTitle("");
      (e.currentTarget as HTMLInputElement).blur();
    }
  };

  const taskList = lists.find((l) => l.id === task.list_id) ?? null;
  const overdue = isTaskOverdue(task.due_date, task.done);
  const dueText = formatDueBadge(task.due_date);
  const progressPct =
    task.subtask_total > 0 ? Math.round((task.subtask_done / task.subtask_total) * 100) : 0;
  const allSubtasksDone =
    task.subtask_total > 0 && task.subtask_done === task.subtask_total && !task.done && !dismissedDoneOffer;

  const moveSubtask = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= task.subtasks.length) return;
    const copy = [...task.subtasks];
    const [item] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, item);
    void onReorderSubtasks(
      task.id,
      copy.map((s) => s.id),
    );
  };

  const cardInner = (
    <div className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)]">
      {/* Swipe-to-delete backdrop */}
      {swipeOffset < -8 && (
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 flex items-center justify-end bg-[var(--danger)] px-5 text-xs font-semibold text-white"
          style={{ width: Math.max(64, Math.abs(swipeOffset)) }}
        >
          <Trash2 className="h-4 w-4" />
        </div>
      )}

      <motion.div
        style={{ x: swipeOffset }}
        onPan={(_e, info) => {
          if (prefersReduced) return;
          if (Math.abs(info.offset.x) > Math.abs(info.offset.y) * 1.4 && info.offset.x < 0) {
            setSwipeOffset(Math.max(-130, info.offset.x));
          }
        }}
        onPanEnd={(_e, info) => {
          if (swipeOffset < -88 || (info.velocity.x < -450 && info.offset.x < -45)) {
            setSwipeOffset(0);
            void onDelete(task.id);
          } else {
            setSwipeOffset(0);
          }
        }}
        className="relative bg-[var(--surface)] touch-pan-y"
      >
        <div className="group px-3.5 py-3">
          <div className="flex items-start gap-2.5">
            {reorderable && (
              <button
                type="button"
                onPointerDown={(e) => dragControls.start(e)}
                aria-label={`Drag to reorder ${task.title}`}
                className="mt-0.5 hidden cursor-grab touch-none rounded p-0.5 text-[var(--text-muted)] opacity-45 hover:opacity-100 active:cursor-grabbing sm:inline-flex"
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              role="checkbox"
              aria-checked={task.done}
              aria-label={`Mark "${task.title}" ${task.done ? "incomplete" : "complete"}`}
              onClick={() => void onUpdate(task.id, { done: !task.done })}
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                task.done
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
                  : "border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]"
              }`}
            >
              {task.done && <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                {editingTitle ? (
                  <input
                    type="text"
                    value={titleDraft}
                    autoFocus
                    maxLength={200}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={commitTitle}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitTitle();
                      } else if (e.key === "Escape") {
                        setTitleDraft(task.title);
                        setEditingTitle(false);
                      }
                    }}
                    aria-label="Edit task title"
                    className="w-full rounded border border-[var(--accent)] bg-[var(--bg)] px-2 py-0.5 text-sm font-medium text-[var(--text)] focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingTitle(true)}
                    className={`min-w-0 flex-1 text-left text-sm font-medium leading-snug ${
                      task.done
                        ? "text-[var(--text-muted)] line-through"
                        : "text-[var(--text)]"
                    }`}
                  >
                    <span className="break-words">{task.title}</span>
                  </button>
                )}

                <div className="flex shrink-0 items-center gap-0.5">
                  {reorderable && (
                    <div className="hidden items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 sm:flex">
                      <button
                        type="button"
                        disabled={!canMoveUp}
                        onClick={onMoveUp}
                        aria-label={`Move ${task.title} up`}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!canMoveDown}
                        onClick={onMoveDown}
                        aria-label={`Move ${task.title} down`}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={toggleExpanded}
                    aria-expanded={expanded}
                    aria-label={expanded ? `Collapse details for ${task.title}` : `Expand details for ${task.title}`}
                    className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform duration-150 ${
                        expanded ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    draggable
                    onPointerDown={(e) => e.stopPropagation()}
                    onDragStart={(e) => {
                      e.dataTransfer?.setData("application/x-drift-task", String(task.id));
                      e.dataTransfer?.setData("text/plain", String(task.id));
                      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
                      onDragTaskStart?.(task);
                    }}
                    onDragEnd={() => onDragTaskEnd?.()}
                    aria-label={`Drag "${task.title}" to a list`}
                    title="Drag to a list in the sidebar"
                    className="hidden cursor-grab rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] active:cursor-grabbing lg:inline-flex"
                  >
                    <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void onDelete(task.id)}
                    aria-label={`Delete ${task.title}`}
                    className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Meta row */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
                <label className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-[var(--surface-subtle)]">
                  <Calendar
                    className={`h-3 w-3 shrink-0 ${overdue ? "text-[var(--danger)]" : ""}`}
                    aria-hidden="true"
                  />
                  {dueText ? (
                    <span className={overdue ? "font-medium text-[var(--danger)]" : "text-[var(--text)]"}>
                      {overdue ? `Overdue · ${dueText}` : dueText}
                    </span>
                  ) : (
                    <span>Set date</span>
                  )}
                  <input
                    type="date"
                    value={toDateInputValue(task.due_date)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        void onUpdate(task.id, { clear_due_date: true });
                      } else {
                        void onUpdate(task.id, { due_date: toUtcNoonIsoFromDateInput(val) });
                      }
                    }}
                    aria-label={`Due date for ${task.title}`}
                    className="sr-only"
                  />
                </label>

                {task.due_date && (
                  <button
                    type="button"
                    onClick={() => void onUpdate(task.id, { clear_due_date: true })}
                    aria-label={`Clear due date for ${task.title}`}
                    className="rounded px-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}

                <RecurrencePopover
                  recurrence={task.recurrence}
                  interval={task.recurrence_interval}
                  open={recurrenceOpen}
                  onToggle={() => setRecurrenceOpen((o) => !o)}
                  onClose={() => setRecurrenceOpen(false)}
                  onChange={(rec, iv) => {
                    void onUpdate(task.id, {
                      recurrence: rec,
                      recurrence_interval: iv,
                    });
                  }}
                />

                {task.subtask_total > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 tabular-nums text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    aria-label={`${task.subtask_done} of ${task.subtask_total} subtasks done`}
                  >
                    <span>
                      {task.subtask_done}/{task.subtask_total}
                    </span>
                  </button>
                )}

                {task.notes && task.notes.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    aria-label="View task notes"
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                  >
                    <FileText className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}

                {task.priority !== "none" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      task.priority === "high"
                        ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                        : task.priority === "medium"
                          ? "bg-[var(--warning)]/15 text-[var(--warning)]"
                          : "bg-[var(--surface-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>{PRIORITY_LABELS[task.priority]} priority</span>
                  </span>
                )}

                {taskList && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: taskList.color }}
                      aria-hidden="true"
                    />
                    <span>{taskList.name}</span>
                  </span>
                )}

                {task.tags.map((tag) => {
                  const isFiltered = activeTagFilter === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onFilterTag(tag)}
                      aria-pressed={isFiltered}
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs transition-colors whitespace-nowrap ${
                        isFiltered
                          ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                          : "bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <Hash className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>{tag}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Thin animated subtask progress bar */}
        {task.subtask_total > 0 && (
          <div className="h-0.5 w-full bg-[var(--surface-subtle)]" aria-hidden="true">
            <motion.div
              className="h-full bg-[var(--accent)] origin-left"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={prefersReduced ? { duration: 0 } : { duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        )}

        {/* Expandable Subtasks + Notes + Details */}
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              key="expanded-panel"
              initial={prefersReduced ? { opacity: 1 } : { height: 0, opacity: 0 }}
              animate={prefersReduced ? { opacity: 1 } : { height: "auto", opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden border-t border-[var(--border)] bg-[var(--bg)]/45"
            >
              <div className="space-y-4 px-4 py-3.5 sm:pl-11">
                {/* Subtasks */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      Checklist{task.subtask_total > 0 ? ` · ${task.subtask_done}/${task.subtask_total}` : ""}
                    </span>
                  </div>

                  {task.subtasks.length > 0 && (
                    <Reorder.Group
                      axis="y"
                      values={task.subtasks}
                      onReorder={(nextOrder) => {
                        void onReorderSubtasks(
                          task.id,
                          nextOrder.map((s) => s.id),
                        );
                      }}
                      className="space-y-0.5"
                    >
                      {task.subtasks.map((sub, idx) => (
                        <SubtaskRow
                          key={sub.id}
                          subtask={sub}
                          canMoveUp={idx > 0}
                          canMoveDown={idx < task.subtasks.length - 1}
                          onMoveUp={() => moveSubtask(idx, -1)}
                          onMoveDown={() => moveSubtask(idx, 1)}
                          onToggle={() =>
                            void onUpdateSubtask(task.id, sub.id, { done: !sub.done })
                          }
                          onRename={(nextTitle) =>
                            void onUpdateSubtask(task.id, sub.id, { title: nextTitle })
                          }
                          onDelete={() => void onDeleteSubtask(task.id, sub.id)}
                        />
                      ))}
                    </Reorder.Group>
                  )}

                  <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5">
                    <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <input
                      type="text"
                      value={newSubtaskTitle}
                      maxLength={200}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      onKeyDown={(e) => void handleAddSubtask(e)}
                      placeholder="Add a subtask and press Enter..."
                      aria-label={`Add subtask to ${task.title}`}
                      className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                  </div>

                  {allSubtasksDone && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] px-3 py-2 text-xs">
                      <span className="font-medium text-[var(--text)]">
                        All subtasks complete. Mark this task done?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void onUpdate(task.id, { done: true })}
                          className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
                        >
                          Mark done
                        </button>
                        <button
                          type="button"
                          onClick={() => setDismissedDoneOffer(true)}
                          className="rounded-md px-2 py-1 text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] whitespace-nowrap"
                        >
                          Keep open
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Notes */}
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor={`notes-${task.id}`}
                      className="text-xs font-medium text-[var(--text-muted)]"
                    >
                      Notes
                    </label>
{noteStatus !== "idle" && (
                        <span className="text-xs text-[var(--text-muted)]">
                          {noteStatus === "saving" ? (
                            "Saving..."
                          ) : noteStatus === "error" ? (
                            <button
                              type="button"
                              onClick={() => void flushNotes(notesDraftRef.current)}
                              className="font-medium text-[var(--danger)] hover:underline"
                            >
                              Save failed — retry
                            </button>
                          ) : (
                            "Saved"
                          )}
                        </span>
                      )}
                  </div>
                  <textarea
                    id={`notes-${task.id}`}
                    ref={notesTextareaRef}
                    value={notesDraft}
                    maxLength={5000}
                    onChange={(e) => handleNotesChange(e.target.value)}
                    onBlur={() => void flushNotes(notesDraftRef.current)}
                    placeholder="Add context, links, or details..."
                    rows={2}
                    className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs leading-relaxed text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                {/* List + Tags */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor={`list-select-${task.id}`}
                      className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                    >
                      List
                    </label>
                    <select
                      id={`list-select-${task.id}`}
                      value={task.list_id ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          void onUpdate(task.id, { clear_list_id: true });
                        } else {
                          void onUpdate(task.id, { list_id: Number(val) });
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="">Inbox</option>
                      {lists.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`priority-select-${task.id}`}
                      className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                    >
                      Priority
                    </label>
                    <select
                      id={`priority-select-${task.id}`}
                      value={task.priority}
                      onChange={(e) =>
                        void onUpdate(task.id, { priority: e.target.value as PriorityType })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="none">None</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>

                  <div>
                    <span className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                      Tags
                    </span>
                    <TagInputAutocomplete
                      tags={task.tags}
                      availableTags={availableTags}
                      onChange={(nextTags) => void onUpdate(task.id, { tags: nextTags })}
                      compact
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );

  if (reorderable) {
    return (
      <Reorder.Item
        value={task}
        dragListener={false}
        dragControls={dragControls}
        layout={prefersReduced ? undefined : true}
        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      >
        {cardInner}
      </Reorder.Item>
    );
  }

  return (
    <motion.div
      layout={!prefersReduced}
      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
    >
      {cardInner}
    </motion.div>
  );
}
