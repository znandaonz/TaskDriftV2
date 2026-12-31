import { useEffect, useState } from "react";
import { Calendar, Plus, Repeat } from "lucide-react";
import type { PriorityType, RecurrenceType, TaskCreateInput, TaskList } from "../types";
import { toDateInputValue, toUtcNoonIsoFromDateInput } from "../utils/dates";
import { TagInputAutocomplete } from "./TagInputAutocomplete";

interface TaskComposerProps {
  lists: TaskList[];
  availableTags: string[];
  defaultListId: number | null;
  defaultDueDateIso?: string | null;
  onCreate: (input: TaskCreateInput) => Promise<unknown>;
}

export function TaskComposer({
  lists,
  availableTags,
  defaultListId,
  defaultDueDateIso = null,
  onCreate,
}: TaskComposerProps) {
  const [title, setTitle] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [dueDateStr, setDueDateStr] = useState(() => toDateInputValue(defaultDueDateIso));
  const [listId, setListId] = useState<number | null>(defaultListId);
  const [tags, setTags] = useState<string[]>([]);
  const [recurrence, setRecurrence] = useState<RecurrenceType>("none");
  const [interval, setInterval] = useState(1);
  const [priority, setPriority] = useState<PriorityType>("none");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setListId(defaultListId);
  }, [defaultListId]);

  useEffect(() => {
    setDueDateStr(toDateInputValue(defaultDueDateIso));
  }, [defaultDueDateIso]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setValidationError("Enter a task title first.");
      return;
    }
    setValidationError(null);
    setSubmitting(true);
    try {
      const dueIso = dueDateStr ? toUtcNoonIsoFromDateInput(dueDateStr) : null;
      await onCreate({
        title: trimmed,
        due_date: dueIso,
        tags,
        list_id: listId,
        recurrence,
        recurrence_interval: recurrence === "none" ? 1 : interval,
        priority,
      });
      setTitle("");
      setTags([]);
      setRecurrence("none");
      setInterval(1);
      setPriority("none");
      if (!defaultDueDateIso) {
        setDueDateStr("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)]"
    >
      <div className="flex items-center gap-2.5">
        <input
          type="text"
          value={title}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setTitle(e.target.value);
            if (validationError) setValidationError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setExpanded(false);
              setValidationError(null);
            }
          }}
          placeholder="Add a task..."
          aria-label="New task title"
          maxLength={200}
          className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm font-medium text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] whitespace-nowrap"
        >
          {expanded ? "Less" : "Options"}
        </button>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      {validationError && (
        <p role="alert" className="mt-1.5 px-1 text-xs text-[var(--danger)]">
          {validationError}
        </p>
      )}

      {expanded && (
        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[var(--border)] pt-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
            <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">Due date</span>
            <input
              type="date"
              value={dueDateStr}
              onChange={(e) => setDueDateStr(e.target.value)}
              aria-label="Due date"
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
            <span className="shrink-0">List</span>
            <select
              value={listId ?? ""}
              onChange={(e) => setListId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Assign list"
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--text)] focus:outline-none"
            >
              <option value="">Inbox</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
            <Repeat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RecurrenceType)}
              aria-label="Repeat cadence"
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--text)] focus:outline-none"
            >
              <option value="none">No repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            {recurrence !== "none" && (
              <input
                type="number"
                min={1}
                max={365}
                value={interval}
                onChange={(e) => setInterval(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                aria-label="Repeat interval"
                className="w-11 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--text)]"
              />
            )}
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
            <span className="shrink-0">Priority</span>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityType)}
              aria-label="Task priority"
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--text)] focus:outline-none"
            >
              <option value="none">None</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>

          <div className="sm:col-span-2 lg:col-span-1">
            <TagInputAutocomplete
              tags={tags}
              availableTags={availableTags}
              onChange={setTags}
              compact
            />
          </div>
        </div>
      )}
    </form>
  );
}
