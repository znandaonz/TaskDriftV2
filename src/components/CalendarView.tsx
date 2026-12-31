import { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { Task, TaskCreateInput, TaskList, TaskUpdateInput } from "../types";
import { parseDueDateLocal, toUtcNoonIsoFromDateInput } from "../utils/dates";
import { TaskComposer } from "./TaskComposer";
import { TaskItem } from "./TaskItem";

interface CalendarViewProps {
  tasks: Task[];
  lists: TaskList[];
  availableTags: string[];
  activeTagFilter: string | null;
  onFilterTag: (tag: string) => void;
  onCreateTask: (input: TaskCreateInput) => Promise<unknown>;
  onUpdateTask: (taskId: number, patch: TaskUpdateInput) => Promise<Task | null>;
  onDeleteTask: (taskId: number) => Promise<unknown>;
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

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({
  tasks,
  lists,
  availableTags,
  activeTagFilter,
  onFilterTag,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onAddSubtask,
  onUpdateSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onDragTaskStart,
  onDragTaskEnd,
}: CalendarViewProps) {
  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState<Date>(() => new Date());
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

  const tasksByDayKey = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) {
      const d = parseDueDateLocal(task.due_date);
      if (!d) continue;
      const key = format(d, "yyyy-MM-dd");
      const list = map.get(key) ?? [];
      list.push(task);
      map.set(key, list);
    }
    return map;
  }, [tasks]);

  const selectedKey = format(selectedDay, "yyyy-MM-dd");
  const selectedDayTasks = tasksByDayKey.get(selectedKey) ?? [];
  const selectedDayDueIso = toUtcNoonIsoFromDateInput(selectedKey);

  const handleDropOnDay = (dayKey: string) => {
    setDragOverKey(null);
    if (draggedTaskId === null) return;
    const dueIso = toUtcNoonIsoFromDateInput(dayKey);
    if (dueIso) {
      void onUpdateTask(draggedTaskId, { due_date: dueIso });
    }
    setDraggedTaskId(null);
  };

  return (
    <div className="space-y-5">
      {/* Month controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold text-[var(--text)]">
          {format(currentMonth, "MMMM yyyy")}
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
            aria-label="Previous month"
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] hover:bg-[var(--surface-subtle)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setCurrentMonth(startOfMonth(now));
              setSelectedDay(now);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)] whitespace-nowrap"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
            aria-label="Next month"
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] hover:bg-[var(--surface-subtle)]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Month grid */}
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--surface-subtle)]/60">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-2 text-center text-xs font-medium text-[var(--text-muted)]"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {calendarDays.map((day) => {
            const key = format(day, "yyyy-MM-dd");
            const dayTasks = tasksByDayKey.get(key) ?? [];
            const inMonth = isSameMonth(day, currentMonth);
            const isSelected = isSameDay(day, selectedDay);
            const today = isToday(day);
            const isDragTarget = dragOverKey === key;

            const openCount = dayTasks.filter((t) => !t.done).length;

            return (
              <div
                key={key}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverKey !== key) setDragOverKey(key);
                }}
                onDragLeave={() => {
                  if (dragOverKey === key) setDragOverKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnDay(key);
                }}
                className={`min-h-[78px] border-b border-r border-[var(--border)] p-1.5 transition-colors sm:min-h-[96px] ${
                  isDragTarget
                    ? "bg-[var(--accent-soft)] ring-2 ring-inset ring-[var(--accent)]"
                    : isSelected
                      ? "bg-[var(--accent-soft)]/50"
                      : inMonth
                        ? "bg-[var(--surface)]"
                        : "bg-[var(--bg)]/60"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    aria-label={`${format(day, "EEEE d MMMM yyyy")}, ${dayTasks.length} tasks`}
                    aria-pressed={isSelected}
                    className={`flex h-6 w-6 items-center justify-center rounded-md text-xs tabular-nums transition-colors ${
                      today
                        ? "bg-[var(--accent)] font-semibold text-[var(--accent-ink)]"
                        : isSelected
                          ? "bg-[var(--text)] font-semibold text-[var(--surface)]"
                          : inMonth
                            ? "font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                            : "text-[var(--text-muted)] opacity-60 hover:bg-[var(--surface-subtle)]"
                    }`}
                  >
                    {format(day, "d")}
                  </button>

                  {dayTasks.length > 0 && (
                    <span
                      className="text-[11px] font-medium tabular-nums text-[var(--text-muted)]"
                      title={`${openCount} open, ${dayTasks.length} total`}
                    >
                      {dayTasks.length}
                    </span>
                  )}
                </div>

                {/* Draggable task chips on desktop, subtle dot on tiny screens */}
                <div className="mt-1 hidden space-y-0.5 sm:block">
                  {dayTasks.slice(0, 2).map((task) => (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={() => setDraggedTaskId(task.id)}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverKey(null);
                      }}
                      onClick={() => setSelectedDay(day)}
                      title={`${task.title} (drag to another day to reschedule)`}
                      className={`cursor-grab truncate rounded px-1.5 py-0.5 text-[11px] leading-tight active:cursor-grabbing ${
                        task.done
                          ? "bg-[var(--surface-subtle)] text-[var(--text-muted)] line-through"
                          : "bg-[var(--accent-soft)] text-[var(--text)]"
                      }`}
                    >
                      {task.title}
                    </div>
                  ))}
                  {dayTasks.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      className="px-1 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      +{dayTasks.length - 2} more
                    </button>
                  )}
                </div>

                {dayTasks.length > 0 && (
                  <div className="mt-2 flex justify-center gap-0.5 sm:hidden" aria-hidden="true">
                    {dayTasks.slice(0, 3).map((t) => (
                      <span
                        key={t.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          t.done ? "bg-[var(--border-strong)]" : "bg-[var(--accent)]"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Day Panel */}
      <section aria-label={`Tasks for ${format(selectedDay, "EEEE d MMMM")}`} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold text-[var(--text)]">
              {format(selectedDay, "EEEE, d MMMM yyyy")}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Drag tasks onto any calendar day to reschedule, or add one directly below.
            </p>
          </div>
          <span className="text-xs font-medium tabular-nums text-[var(--text-muted)]">
            {selectedDayTasks.length} {selectedDayTasks.length === 1 ? "task" : "tasks"}
          </span>
        </div>

        <TaskComposer
          lists={lists}
          availableTags={availableTags}
          defaultListId={null}
          defaultDueDateIso={selectedDayDueIso}
          onCreate={onCreateTask}
        />

        {selectedDayTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/50 px-6 py-10 text-center">
            <CalendarDays className="h-7 w-7 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-[var(--text)]">Nothing scheduled for this day</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Add a task above or drag an existing one onto {format(selectedDay, "d MMM")}.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {selectedDayTasks.map((task) => (
              <div
                key={task.id}
                draggable
                onDragStart={() => setDraggedTaskId(task.id)}
                onDragEnd={() => {
                  setDraggedTaskId(null);
                  setDragOverKey(null);
                }}
              >
                <TaskItem
                  task={task}
                  lists={lists}
                  availableTags={availableTags}
                  activeTagFilter={activeTagFilter}
                  onFilterTag={onFilterTag}
                  onUpdate={onUpdateTask}
                  onDelete={onDeleteTask}
                  onAddSubtask={onAddSubtask}
                  onUpdateSubtask={onUpdateSubtask}
                  onDeleteSubtask={onDeleteSubtask}
                  onReorderSubtasks={onReorderSubtasks}
                  onDragTaskStart={onDragTaskStart}
                  onDragTaskEnd={onDragTaskEnd}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
