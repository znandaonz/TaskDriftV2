import { useMemo, useRef, useState } from "react";
import { Hash, X } from "lucide-react";

interface TagInputAutocompleteProps {
  tags: string[];
  availableTags: string[];
  onChange: (nextTags: string[]) => void;
  placeholder?: string;
  compact?: boolean;
}

export function TagInputAutocomplete({
  tags,
  availableTags,
  onChange,
  placeholder = "Add tag...",
  compact = false,
}: TagInputAutocompleteProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const existing = new Set(tags.map((t) => t.toLowerCase()));
    return availableTags
      .filter((t) => !existing.has(t.toLowerCase()))
      .filter((t) => (q ? t.toLowerCase().includes(q) : true))
      .slice(0, 6);
  }, [availableTags, query, tags]);

  const addTag = (raw: string) => {
    const clean = raw.trim().toLowerCase().replace(/,/g, "").slice(0, 50);
    if (!clean) return;
    if (!tags.some((t) => t.toLowerCase() === clean)) {
      onChange([...tags, clean]);
    }
    setQuery("");
    setHighlightIndex(0);
    setOpen(false);
  };

  const removeTag = (tagToRemove: string) => {
    onChange(tags.filter((t) => t !== tagToRemove));
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node)) {
          setOpen(false);
        }
      }}
    >
      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 ${
          compact ? "py-1" : "py-1.5"
        }`}
      >
        <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-xs font-medium text-[var(--text)]"
          >
            <span>{tag}</span>
            <button
              type="button"
              onClick={() => removeTag(tag)}
              aria-label={`Remove tag ${tag}`}
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setHighlightIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              if (open && suggestions.length > 0 && query.trim() === "") {
                addTag(suggestions[highlightIndex] ?? suggestions[0]);
              } else if (
                open &&
                suggestions.length > 0 &&
                suggestions.some((s) => s === query.trim().toLowerCase())
              ) {
                addTag(query);
              } else if (open && suggestions.length > 0 && highlightIndex >= 0 && query.trim() && suggestions[highlightIndex]?.startsWith(query.trim().toLowerCase()) && e.key === "Enter" && false) {
                addTag(suggestions[highlightIndex]);
              } else {
                addTag(query);
              }
            } else if (e.key === "ArrowDown" && suggestions.length > 0) {
              e.preventDefault();
              setOpen(true);
              setHighlightIndex((i) => (i + 1) % suggestions.length);
            } else if (e.key === "ArrowUp" && suggestions.length > 0) {
              e.preventDefault();
              setHighlightIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Backspace" && !query && tags.length > 0) {
              removeTag(tags[tags.length - 1]);
            }
          }}
          placeholder={tags.length === 0 ? placeholder : "Add..."}
          aria-label="Add tag"
          aria-expanded={open && suggestions.length > 0}
          className="min-w-[80px] flex-1 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
      </div>

      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 z-30 mt-1 max-h-44 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
        >
          {suggestions.map((item, idx) => (
            <li key={item} role="option" aria-selected={idx === highlightIndex}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addTag(item);
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs ${
                  idx === highlightIndex
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                    : "text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <Hash className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                <span>{item}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
