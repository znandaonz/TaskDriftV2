import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, Reorder } from "framer-motion";
import { format, isSameDay } from "date-fns";
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Inbox,
  Layers,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { CalendarView } from "./components/CalendarView";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Sidebar } from "./components/Sidebar";
import { SkeletonList } from "./components/SkeletonList";
import { SettingsDialog } from "./components/SettingsDialog";
import { TaskComposer } from "./components/TaskComposer";
import { TaskItem } from "./components/TaskItem";
import { ToastStack } from "./components/ToastStack";
import { STORAGE_MODE } from "./api";
import { STORAGE_WARNING_EVENT } from "./localApi";
import { useTasks } from "./hooks/useTasks";
import type { SortMode, Task, TaskList, ViewSelection } from "./types";
import { sortTasks } from "./utils/sort";
import {
  formatUpcomingDayHeader,
  getUpcoming7Days,
  isTaskDueToday,
  isTaskDueTodayOrOverdue,
  isTaskOverdue,
  isTaskUpcoming7Days,
  parseDueDateLocal,
  toUtcNoonIsoFromDateInput,
} from "./utils/dates";

function getInitialDarkMode(): boolean {
  if (typeof window === "undefined") return false;
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem("drift-theme");
  } catch {
    saved = null;
  }
  if (saved === "dark") return true;
  if (saved === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

function matchesSearchAndTag(task: Task, query: string, activeTag: string | null): boolean {
  if (activeTag && !task.tags.some((t) => t.toLowerCase() === activeTag.toLowerCase())) {
    return false;
  }
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    task.title.toLowerCase().includes(q) ||
    (task.notes ? task.notes.toLowerCase().includes(q) : false)
  );
}

interface EmptyStateProps {
  title: string;
  subtitle: string;
}

function EmptyState({ title, subtitle }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/50 px-6 py-12 text-center">
      <Sparkles className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
      <p className="mt-2.5 font-display text-base font-medium text-[var(--text)]">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">{subtitle}</p>
    </div>
  );
}

export default function App() {
  const {
    tasks,
    lists,
    tags,
    loading,
    error,
    toasts,
    dismissToast,
    pushToast,
    reload,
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
  } = useTasks();

  const [darkMode, setDarkMode] = useState<boolean>(getInitialDarkMode);
  const [selection, setSelection] = useState<ViewSelection>({ kind: "smart", id: "today" });
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("manual");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [listToDelete, setListToDelete] = useState<TaskList | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);

  useEffect(() => {
    const handleStorageWarning = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) setStorageWarning(detail.message);
    };
    window.addEventListener(STORAGE_WARNING_EVENT, handleStorageWarning);
    return () => window.removeEventListener(STORAGE_WARNING_EVENT, handleStorageWarning);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      window.localStorage.setItem("drift-theme", darkMode ? "dark" : "light");
    } catch {
      return;
    }
  }, [darkMode]);

  const availableTagNames = useMemo(() => tags.map((t) => t.name), [tags]);

  const smartCounts = useMemo(() => {
    let today = 0;
    let upcoming = 0;
    let overdue = 0;
    let all = 0;
    let completed = 0;
    let inbox = 0;

    for (const t of tasks) {
      if (t.done) {
        completed += 1;
      } else {
        all += 1;
        if (t.list_id === null) inbox += 1;
        if (isTaskOverdue(t.due_date, t.done)) overdue += 1;
        if (isTaskDueTodayOrOverdue(t.due_date, t.done)) today += 1;
        if (isTaskUpcoming7Days(t.due_date, t.done)) upcoming += 1;
      }
    }
    return { today, upcoming, overdue, all, completed, inbox };
  }, [tasks]);

  const filteredTasks = useMemo(
    () => sortTasks(tasks.filter((t) => matchesSearchAndTag(t, searchQuery, activeTag)), sortMode),
    [tasks, searchQuery, activeTag, sortMode],
  );

  const selectedListObj = useMemo(() => {
    if (selection.kind !== "list") return null;
    return lists.find((l) => l.id === selection.listId) ?? null;
  }, [selection, lists]);

  // If the currently viewed list gets deleted, return cleanly to Inbox.
  useEffect(() => {
    if (selection.kind === "list" && !loading && !selectedListObj) {
      setSelection({ kind: "inbox" });
    }
  }, [selection, selectedListObj, loading]);

  const viewHeader = useMemo(() => {
    if (selection.kind === "inbox") {
      return { title: "Inbox", subtitle: "Unassigned tasks ready to triage", dotColor: null };
    }
    if (selection.kind === "list") {
      return {
        title: selectedListObj?.name ?? "List",
        subtitle: "Project tasks",
        dotColor: selectedListObj?.color ?? null,
      };
    }
    switch (selection.id) {
      case "today":
        return {
          title: "Today",
          subtitle: format(new Date(), "EEEE, d MMMM"),
          dotColor: null,
        };
      case "upcoming":
        return {
          title: "Upcoming",
          subtitle: "Next 7 days",
          dotColor: null,
        };
      case "overdue":
        return {
          title: "Overdue",
          subtitle: "Tasks past their due date",
          dotColor: null,
        };
      case "calendar":
        return {
          title: "Calendar",
          subtitle: "Monthly schedule & drag-to-reschedule",
          dotColor: null,
        };
      case "completed":
        return {
          title: "Completed",
          subtitle: "Finished tasks",
          dotColor: null,
        };
      case "all":
      default:
        return {
          title: "All Tasks",
          subtitle: "Everything across lists",
          dotColor: null,
        };
    }
  }, [selection, selectedListObj]);

  const [todayDateIso, setTodayDateIso] = useState(() =>
    toUtcNoonIsoFromDateInput(format(new Date(), "yyyy-MM-dd")),
  );

  useEffect(() => {
    const syncToday = () => {
      const next = toUtcNoonIsoFromDateInput(format(new Date(), "yyyy-MM-dd"));
      setTodayDateIso((current) => (current === next ? current : next));
    };

    syncToday();
    window.addEventListener("focus", syncToday);
    window.addEventListener("pageshow", syncToday);
    document.addEventListener("visibilitychange", syncToday);

    let midnightTimer: number | undefined;
    const scheduleMidnight = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
      midnightTimer = window.setTimeout(() => {
        syncToday();
        scheduleMidnight();
      }, Math.max(0, nextMidnight.getTime() - now.getTime()));
    };
    scheduleMidnight();

    // Fallback for throttled background timers/clock changes.
    const interval = window.setInterval(syncToday, 60_000);

    return () => {
      window.removeEventListener("focus", syncToday);
      window.removeEventListener("pageshow", syncToday);
      document.removeEventListener("visibilitychange", syncToday);
      if (midnightTimer !== undefined) window.clearTimeout(midnightTimer);
      window.clearInterval(interval);
    };
  }, []);

  const defaultComposerListId = selection.kind === "list" ? selection.listId : null;
  const defaultComposerDueDate =
    selection.kind === "smart" && selection.id === "today" ? todayDateIso : null;

  const handleDropTaskOnList = (targetListId: number | null) => {
    const task = draggingTask;
    setDraggingTask(null);
    if (!task || task.list_id === targetListId) return;
    if (targetListId !== null && !lists.some((l) => l.id === targetListId)) return;
    void updateTask(
      task.id,
      targetListId === null ? { clear_list_id: true } : { list_id: targetListId },
    );
  };

  const moveTaskInList = (subset: Task[], index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= subset.length) return;
    const copy = [...subset];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);
    void reorderVisibleTasks(copy.map((t) => t.id));
  };

  const renderTaskList = (subset: Task[], allowReorder: boolean) => {
    const canReorder = allowReorder && sortMode === "manual";
    if (canReorder) {
      return (
        <Reorder.Group
          axis="y"
          values={subset}
          onReorder={(reordered) => void reorderVisibleTasks(reordered.map((t) => t.id))}
          className="space-y-2"
        >
          <AnimatePresence initial={false}>
            {subset.map((task, idx) => (
              <TaskItem
                key={task.id}
                task={task}
                lists={lists}
                availableTags={availableTagNames}
                activeTagFilter={activeTag}
                reorderable={canReorder}
                canMoveUp={canReorder && idx > 0}
                canMoveDown={canReorder && idx < subset.length - 1}
                onMoveUp={() => moveTaskInList(subset, idx, -1)}
                onMoveDown={() => moveTaskInList(subset, idx, 1)}
                onFilterTag={(tag) => setActiveTag((prev) => (prev === tag ? null : tag))}
                onUpdate={updateTask}
                onDelete={deleteTask}
                onAddSubtask={addSubtask}
                onUpdateSubtask={updateSubtask}
                onDeleteSubtask={deleteSubtask}
                onReorderSubtasks={reorderSubtasks}
                onDragTaskStart={setDraggingTask}
                onDragTaskEnd={() => setDraggingTask(null)}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      );
    }

    return (
      <div className="space-y-2">
        <AnimatePresence initial={false}>
          {subset.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              lists={lists}
              availableTags={availableTagNames}
              activeTagFilter={activeTag}
              onFilterTag={(tag) => setActiveTag((prev) => (prev === tag ? null : tag))}
              onUpdate={updateTask}
              onDelete={deleteTask}
              onAddSubtask={addSubtask}
              onUpdateSubtask={updateSubtask}
              onDeleteSubtask={deleteSubtask}
              onReorderSubtasks={reorderSubtasks}
              onDragTaskStart={setDraggingTask}
              onDragTaskEnd={() => setDraggingTask(null)}
            />
          ))}
        </AnimatePresence>
      </div>
    );
  };

  const renderMainContent = () => {
    if (loading) {
      return <SkeletonList />;
    }

    if (error) {
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center"
        >
          <AlertCircle className="h-8 w-8 text-[var(--danger)]" aria-hidden="true" />
          <p className="mt-3 font-display text-base font-semibold text-[var(--text)]">
            Unable to load your tasks
          </p>
          <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">{error}</p>
          <button
            type="button"
            onClick={() => void reload()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      );
    }

    if (selection.kind === "smart" && selection.id === "calendar") {
      return (
        <CalendarView
          tasks={filteredTasks}
          lists={lists}
          availableTags={availableTagNames}
          activeTagFilter={activeTag}
          onFilterTag={(tag) => setActiveTag((prev) => (prev === tag ? null : tag))}
          onCreateTask={createTask}
          onUpdateTask={updateTask}
          onDeleteTask={deleteTask}
          onAddSubtask={addSubtask}
          onUpdateSubtask={updateSubtask}
          onDeleteSubtask={deleteSubtask}
          onReorderSubtasks={reorderSubtasks}
          onDragTaskStart={setDraggingTask}
          onDragTaskEnd={() => setDraggingTask(null)}
        />
      );
    }

    const composer =
      selection.kind === "smart" && selection.id === "completed" ? null : (
        <TaskComposer
          lists={lists}
          availableTags={availableTagNames}
          defaultListId={defaultComposerListId}
          defaultDueDateIso={defaultComposerDueDate}
          onCreate={createTask}
        />
      );

    if (selection.kind === "smart" && selection.id === "today") {
      const overdueTasks = filteredTasks.filter((t) => isTaskOverdue(t.due_date, t.done));
      const dueTodayTasks = filteredTasks.filter((t) => !t.done && isTaskDueToday(t.due_date));

      return (
        <div className="space-y-5">
          {composer}
          {overdueTasks.length === 0 && dueTodayTasks.length === 0 ? (
            <EmptyState
              title="All clear for today"
              subtitle={
                searchQuery || activeTag
                  ? "No tasks due today match your current search or tag filter."
                  : "Nothing overdue or due today. Add a task above or check Upcoming."
              }
            />
          ) : (
            <>
              {overdueTasks.length > 0 && (
                <section aria-label="Overdue tasks" className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[var(--danger)]">
                      Overdue · {overdueTasks.length}
                    </h2>
                  </div>
                  {renderTaskList(overdueTasks, false)}
                </section>
              )}
              {dueTodayTasks.length > 0 && (
                <section aria-label="Due today" className="space-y-2.5">
                  <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                    Due today · {dueTodayTasks.length}
                  </h2>
                  {renderTaskList(dueTodayTasks, true)}
                </section>
              )}
            </>
          )}
        </div>
      );
    }

    if (selection.kind === "smart" && selection.id === "upcoming") {
      const days = getUpcoming7Days();
      const grouped = days.map((day) => ({
        day,
        key: format(day, "yyyy-MM-dd"),
        label: formatUpcomingDayHeader(day),
        items: filteredTasks.filter((t) => {
          if (t.done || !t.due_date) return false;
          const d = parseDueDateLocal(t.due_date);
          return d ? isSameDay(d, day) : false;
        }),
      }));
      const totalUpcoming = grouped.reduce((acc, g) => acc + g.items.length, 0);

      return (
        <div className="space-y-5">
          {composer}
          {totalUpcoming === 0 ? (
            <EmptyState
              title="A calm week ahead"
              subtitle="No tasks scheduled over the next 7 days. Set a due date on any task to plan ahead."
            />
          ) : (
            <div className="space-y-6">
              {grouped
                .filter((g) => g.items.length > 0)
                .map((group) => (
                  <section key={group.key} className="space-y-2">
                    <h2 className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
                      <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{group.label}</span>
                      <span className="tabular-nums opacity-75">· {group.items.length}</span>
                    </h2>
                    {renderTaskList(group.items, false)}
                  </section>
                ))}
            </div>
          )}
        </div>
      );
    }

    if (selection.kind === "smart" && selection.id === "overdue") {
      const overdueTasks = filteredTasks.filter((t) => isTaskOverdue(t.due_date, t.done));
      return (
        <div className="space-y-5">
          {composer}
          {overdueTasks.length === 0 ? (
            <EmptyState
              title="No overdue tasks"
              subtitle="You are completely caught up on past deadlines."
            />
          ) : (
            renderTaskList(overdueTasks, false)
          )}
        </div>
      );
    }

    if (selection.kind === "smart" && selection.id === "completed") {
      const doneTasks = filteredTasks.filter((t) => t.done);
      return (
        <div className="space-y-4">
          {doneTasks.length === 0 ? (
            <EmptyState
              title="No completed tasks yet"
              subtitle="Tasks you check off will show up here for reference."
            />
          ) : (
            renderTaskList(doneTasks, false)
          )}
        </div>
      );
    }

    // Inbox, User List, or All Tasks
    const scopedTasks =
      selection.kind === "inbox"
        ? filteredTasks.filter((t) => t.list_id === null)
        : selection.kind === "list"
          ? filteredTasks.filter((t) => t.list_id === selection.listId)
          : filteredTasks;

    const openTasks = scopedTasks.filter((t) => !t.done);
    const doneTasks = scopedTasks.filter((t) => t.done);

    const emptyCopy =
      selection.kind === "inbox"
        ? {
            title: "Inbox is empty",
            subtitle: "Capture quick tasks here before organizing them into project lists.",
          }
        : selection.kind === "list"
          ? {
              title: `${selectedListObj?.name ?? "This list"} has no tasks`,
              subtitle: "Add a task above and it will automatically belong to this list.",
            }
          : {
              title: "No matching tasks",
              subtitle:
                searchQuery || activeTag
                  ? "Try clearing your search or tag filter."
                  : "Create your first task above to get started.",
            };

    return (
      <div className="space-y-5">
        {composer}
        {openTasks.length === 0 && doneTasks.length === 0 ? (
          <EmptyState title={emptyCopy.title} subtitle={emptyCopy.subtitle} />
        ) : (
          <>
            {openTasks.length > 0 && (
              <section aria-label="Active tasks" className="space-y-2">
                {renderTaskList(openTasks, true)}
              </section>
            )}
            {doneTasks.length > 0 && (
              <section aria-label="Completed tasks" className="space-y-2 pt-3">
                <h2 className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Completed · {doneTasks.length}</span>
                </h2>
                {renderTaskList(doneTasks, false)}
              </section>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <Sidebar
          openMobile={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          selection={selection}
          onSelectView={setSelection}
          activeTag={activeTag}
          onSelectTag={setActiveTag}
          smartCounts={smartCounts}
          lists={lists}
          tags={tags}
          onCreateList={createList}
          onUpdateList={updateList}
          onRequestDeleteList={setListToDelete}
          onReorderLists={reorderLists}
          draggingTask={draggingTask}
          onDropTaskOnList={handleDropTaskOnList}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top toolbar */}
          <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur">
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Open navigation menu"
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] hover:bg-[var(--surface-subtle)] lg:hidden"
                >
                  <Menu className="h-4 w-4" aria-hidden="true" />
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {viewHeader.dotColor && (
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: viewHeader.dotColor }}
                        aria-hidden="true"
                      />
                    )}
                    {selection.kind === "inbox" && (
                      <Inbox className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    )}
                    {selection.kind === "smart" && selection.id === "all" && (
                      <Layers className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    )}
                    <h1 className="font-display truncate text-xl font-semibold tracking-tight text-[var(--text)] sm:text-2xl">
                      {viewHeader.title}
                    </h1>
                  </div>
                  <p className="truncate text-xs text-[var(--text-muted)]">{viewHeader.subtitle}</p>
                </div>
              </div>

              <div className="flex w-full items-center gap-2 sm:w-auto">
                <div className="relative min-w-0 flex-1 sm:w-56">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setSearchQuery("");
                    }}
                    placeholder="Search title or notes..."
                    aria-label="Search tasks by title or notes"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1.5 pl-8 pr-7 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <label className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text-muted)]">
                  <span className="sr-only">Sort tasks</span>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    aria-label="Sort tasks"
                    className="bg-transparent text-xs font-medium text-[var(--text)] focus:outline-none"
                  >
                    <option value="manual">Manual</option>
                    <option value="due_date">Due date</option>
                    <option value="priority">Priority</option>
                  </select>
                </label>

                {STORAGE_MODE === "local" && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Open settings"
                    className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                >
                  {darkMode ? (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </header>

          {storageWarning && (
            <div
              role="alert"
              className="border-b border-[var(--warning)]/40 bg-[var(--warning)]/10 px-4 py-2 sm:px-6"
            >
              <div className="mx-auto flex max-w-4xl items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
                <p className="flex-1 text-xs leading-relaxed text-[var(--text)]">{storageWarning}</p>
                <button
                  type="button"
                  onClick={() => setStorageWarning(null)}
                  className="rounded px-1.5 py-0.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Main workspace */}
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 sm:py-6">
            {activeTag && (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] px-3 py-2 text-xs">
                <span className="text-[var(--text)]">
                  Filtered by tag <span className="font-semibold">#{activeTag}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  Clear filter
                </button>
              </div>
            )}

            {renderMainContent()}

            {STORAGE_MODE === "local" && (
              <p className="mt-8 text-center text-[11px] text-[var(--text-muted)]">
                Your tasks are saved in this browser only.
              </p>
            )}
          </main>
        </div>

        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          localMode={STORAGE_MODE === "local"}
          onImported={(summary) => {
            void reload();
            pushToast({
              message: `Imported ${summary.taskCount} tasks from ${summary.listCount} lists.`,
              tone: "success",
            });
          }}
        />

        <ConfirmDialog
          open={listToDelete !== null}
          title={listToDelete ? `Delete "${listToDelete.name}"?` : "Delete list?"}
          description="Deleting this list will move all of its tasks to your Inbox so nothing is lost."
          confirmLabel="Delete list"
          onCancel={() => setListToDelete(null)}
          onConfirm={() => {
            if (listToDelete) {
              void deleteList(listToDelete.id);
              setListToDelete(null);
            }
          }}
        />

        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    </MotionConfig>
  );
}
