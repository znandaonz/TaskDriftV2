import { useState } from "react";
import { AnimatePresence, motion, Reorder, useDragControls, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  GripVertical,
  Hash,
  Inbox,
  Layers,
  Pencil,
  Plus,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { TagItem, Task, TaskList, ViewSelection } from "../types";

const TASK_DRAG_TYPE = "application/x-drift-task";

export const LIST_COLOR_SWATCHES = [
  "#0d9488",
  "#2563eb",
  "#7c3aed",
  "#d97706",
  "#dc2626",
  "#db2777",
];

interface SmartCounts {
  today: number;
  upcoming: number;
  overdue: number;
  all: number;
  completed: number;
  inbox: number;
}

interface SidebarProps {
  openMobile: boolean;
  onCloseMobile: () => void;
  selection: ViewSelection;
  onSelectView: (view: ViewSelection) => void;
  activeTag: string | null;
  onSelectTag: (tag: string | null) => void;
  smartCounts: SmartCounts;
  lists: TaskList[];
  tags: TagItem[];
  onCreateList: (name: string, color: string) => Promise<unknown>;
  onUpdateList: (listId: number, patch: { name?: string; color?: string }) => Promise<unknown>;
  onRequestDeleteList: (list: TaskList) => void;
  onReorderLists: (order: number[]) => Promise<unknown>;
  draggingTask: Task | null;
  onDropTaskOnList: (listId: number | null) => void;
}

interface ListRowProps {
  list: TaskList;
  selected: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragActive: boolean;
  dragOver: boolean;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onSelect: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

function SidebarListRow({
  list,
  selected,
  canMoveUp,
  canMoveDown,
  dragActive,
  dragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  onSelect,
  onRename,
  onDelete,
  onMoveUp,
  onMoveDown,
}: ListRowProps) {
  const dragControls = useDragControls();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(list.name);

  const commit = () => {
    const clean = draft.trim();
    setEditing(false);
    if (clean && clean !== list.name) {
      onRename(clean);
    } else {
      setDraft(list.name);
    }
  };

  return (
    <Reorder.Item
      value={list}
      dragListener={false}
      dragControls={dragControls}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`group flex items-center gap-1 rounded-lg transition-colors ${
        dragOver
          ? "bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]"
          : dragActive
            ? "ring-1 ring-[var(--accent)]/50"
            : ""
      }`}
    >
      <button
        type="button"
        onPointerDown={(e) => dragControls.start(e)}
        aria-label={`Reorder list ${list.name}`}
        className="cursor-grab touch-none rounded p-1 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-75 hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {editing ? (
        <input
          type="text"
          value={draft}
          autoFocus
          maxLength={100}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              setDraft(list.name);
              setEditing(false);
            }
          }}
          aria-label="Rename list"
          className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-2 py-1 text-xs font-medium text-[var(--text)] focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={onSelect}
          aria-current={selected ? "page" : undefined}
          className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
            selected
              ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
              : "text-[var(--text)] hover:bg-[var(--surface-subtle)]"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: list.color }}
              aria-hidden="true"
            />
            <span className="truncate">{list.name}</span>
          </span>
          <span className="shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
            {list.task_count}
          </span>
        </button>
      )}

      {!editing && (
        <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={onMoveUp}
            aria-label={`Move ${list.name} up`}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-30"
          >
            <ArrowUp className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canMoveDown}
            onClick={onMoveDown}
            aria-label={`Move ${list.name} down`}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-30"
          >
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(list.name);
              setEditing(true);
            }}
            aria-label={`Rename ${list.name}`}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${list.name}`}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </Reorder.Item>
  );
}

export function Sidebar({
  openMobile,
  onCloseMobile,
  selection,
  onSelectView,
  activeTag,
  onSelectTag,
  smartCounts,
  lists,
  tags,
  onCreateList,
  onUpdateList,
  onRequestDeleteList,
  onReorderLists,
  draggingTask,
  onDropTaskOnList,
}: SidebarProps) {
  const prefersReduced = useReducedMotion();
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState(LIST_COLOR_SWATCHES[0]);

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newListName.trim();
    if (!clean) return;
    await onCreateList(clean, newListColor);
    setNewListName("");
    setCreatingList(false);
  };

  const moveList = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= lists.length) return;
    const copy = [...lists];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    void onReorderLists(copy.map((l) => l.id));
  };

  const dragActive = draggingTask !== null;
  const dropHandlers = (key: string, listId: number | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragActive || !Array.from(e.dataTransfer.types ?? []).includes(TASK_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dragOverTarget !== key) setDragOverTarget(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      if (dragOverTarget === key) setDragOverTarget(null);
    },
    onDrop: (e: React.DragEvent) => {
      if (!dragActive || !Array.from(e.dataTransfer.types ?? []).includes(TASK_DRAG_TYPE)) return;
      e.preventDefault();
      setDragOverTarget(null);
      onDropTaskOnList(listId);
    },
  });

  const smartItems = [
    { id: "today" as const, label: "Today", icon: Sun, count: smartCounts.today },
    { id: "upcoming" as const, label: "Upcoming", icon: CalendarRange, count: smartCounts.upcoming },
    { id: "overdue" as const, label: "Overdue", icon: AlertTriangle, count: smartCounts.overdue },
    { id: "calendar" as const, label: "Calendar", icon: CalendarDays, count: null },
    { id: "all" as const, label: "All", icon: Layers, count: smartCounts.all },
    { id: "completed" as const, label: "Completed", icon: CheckCircle2, count: smartCounts.completed },
  ];

  const sidebarBody = (
    <div className="flex h-full flex-col overflow-y-auto px-3 py-4">
      <div className="mb-5 flex items-center justify-between px-2">
        <span className="font-display text-xl font-semibold tracking-tight text-[var(--text)]">
          Drift
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Smart views */}
      <nav aria-label="Smart views" className="space-y-0.5">
        {smartItems.map((item) => {
          const Icon = item.icon;
          const isSelected = selection.kind === "smart" && selection.id === item.id;
          const isOverdueAlert = item.id === "overdue" && (item.count ?? 0) > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView({ kind: "smart", id: item.id });
                onCloseMobile();
              }}
              aria-current={isSelected ? "page" : undefined}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                isSelected
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-subtle)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isOverdueAlert && !isSelected ? "text-[var(--danger)]" : ""
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </span>
              {item.count !== null && (
                <span
                  className={`text-xs tabular-nums ${
                    isOverdueAlert && !isSelected
                      ? "font-semibold text-[var(--danger)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Lists */}
      <div className="mt-6">
        <div className="mb-1.5 flex items-center justify-between px-2.5">
          <span className="text-xs font-medium text-[var(--text-muted)]">Lists</span>
          <button
            type="button"
            onClick={() => setCreatingList((v) => !v)}
            aria-label="Create new list"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          {...dropHandlers("inbox", null)}
          onClick={() => {
            onSelectView({ kind: "inbox" });
            onCloseMobile();
          }}
          aria-current={selection.kind === "inbox" ? "page" : undefined}
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
            dragOverTarget === "inbox" && dragActive
              ? "bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]"
              : selection.kind === "inbox"
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : dragActive
                  ? "ring-1 ring-[var(--accent)]/50"
                  : "text-[var(--text)] hover:bg-[var(--surface-subtle)]"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Inbox className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Inbox</span>
          </span>
          <span className="text-xs tabular-nums text-[var(--text-muted)]">{smartCounts.inbox}</span>
        </button>

        {lists.length > 0 && (
          <Reorder.Group
            axis="y"
            values={lists}
            onReorder={(next) => void onReorderLists(next.map((l) => l.id))}
            className="mt-0.5 space-y-0.5"
          >
            {lists.map((list, idx) => (
              <SidebarListRow
                key={list.id}
                list={list}
                selected={selection.kind === "list" && selection.listId === list.id}
                canMoveUp={idx > 0}
                canMoveDown={idx < lists.length - 1}
                dragActive={dragActive}
                dragOver={dragOverTarget === `list:${list.id}` && dragActive}
                {...dropHandlers(`list:${list.id}`, list.id)}
                onSelect={() => {
                  onSelectView({ kind: "list", listId: list.id });
                  onCloseMobile();
                }}
                onRename={(name) => void onUpdateList(list.id, { name })}
                onDelete={() => onRequestDeleteList(list)}
                onMoveUp={() => moveList(idx, -1)}
                onMoveDown={() => moveList(idx, 1)}
              />
            ))}
          </Reorder.Group>
        )}

        {creatingList && (
          <form
            onSubmit={(e) => void handleCreateList(e)}
            className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5"
          >
            <input
              type="text"
              value={newListName}
              autoFocus
              maxLength={100}
              onChange={(e) => setNewListName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setCreatingList(false);
                  setNewListName("");
                }
              }}
              placeholder="List name..."
              aria-label="New list name"
              className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="List color">
                {LIST_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewListColor(swatch)}
                    aria-label={`Color ${swatch}`}
                    aria-checked={newListColor === swatch}
                    role="radio"
                    className={`h-4 w-4 rounded-full transition-transform ${
                      newListColor === swatch ? "scale-110 ring-2 ring-[var(--text)] ring-offset-1 ring-offset-[var(--surface)]" : ""
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCreatingList(false)}
                  className="rounded px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-subtle)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                >
                  Create
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Tags */}
      <div className="mt-6">
        <div className="mb-1.5 flex items-center justify-between px-2.5">
          <span className="text-xs font-medium text-[var(--text-muted)]">Tags</span>
          {activeTag && (
            <button
              type="button"
              onClick={() => onSelectTag(null)}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Clear
            </button>
          )}
        </div>
        {tags.length === 0 ? (
          <p className="px-2.5 text-xs text-[var(--text-muted)]">No tags yet</p>
        ) : (
          <div className="flex flex-wrap gap-1.5 px-2">
            {tags.map((tag) => {
              const active = activeTag === tag.name;
              return (
                <button
                  key={tag.name}
                  type="button"
                  onClick={() => {
                    onSelectTag(active ? null : tag.name);
                    onCloseMobile();
                  }}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  }`}
                >
                  <Hash className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{tag.name}</span>
                  <span className="tabular-nums opacity-70">{tag.task_count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        aria-label="Workspace navigation"
        className="hidden w-[264px] shrink-0 border-r border-[var(--border)] bg-[var(--surface)]/70 lg:block"
      >
        {sidebarBody}
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {openMobile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-40 flex lg:hidden"
          >
            <div
              className="fixed inset-0 bg-black/50"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.aside
              aria-label="Workspace navigation"
              initial={prefersReduced ? { opacity: 0 } : { x: -280 }}
              animate={prefersReduced ? { opacity: 1 } : { x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { x: -280 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[272px] max-w-[85vw] border-r border-[var(--border)] bg-[var(--surface)] shadow-2xl"
            >
              {sidebarBody}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
