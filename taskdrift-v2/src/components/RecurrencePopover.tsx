import { useEffect, useRef } from "react";
import { Repeat } from "lucide-react";
import type { RecurrenceType } from "../types";

interface RecurrencePopoverProps {
  recurrence: RecurrenceType;
  interval: number;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onChange: (recurrence: RecurrenceType, interval: number) => void;
}

const OPTIONS: { value: RecurrenceType; label: string; unit: string }[] = [
  { value: "none", label: "None", unit: "" },
  { value: "daily", label: "Daily", unit: "day" },
  { value: "weekly", label: "Weekly", unit: "week" },
  { value: "monthly", label: "Monthly", unit: "month" },
];

export function formatRecurrenceLabel(recurrence: RecurrenceType, interval: number): string {
  if (recurrence === "none") return "Repeat";
  if (interval <= 1) {
    return recurrence.charAt(0).toUpperCase() + recurrence.slice(1);
  }
  const unit = recurrence === "daily" ? "days" : recurrence === "weekly" ? "wks" : "mos";
  return `Every ${interval} ${unit}`;
}

export function RecurrencePopover({
  recurrence,
  interval,
  open,
  onToggle,
  onClose,
  onChange,
}: RecurrencePopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open, onClose]);

  const active = recurrence !== "none";
  const currentOption = OPTIONS.find((o) => o.value === recurrence);

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`Set recurrence, currently ${formatRecurrenceLabel(recurrence, interval)}`}
        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors whitespace-nowrap ${
          active
            ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
            : "text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
        }`}
      >
        <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{formatRecurrenceLabel(recurrence, interval)}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Repeat schedule"
          className="absolute left-0 top-full z-40 mt-1.5 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 shadow-xl"
        >
          <p className="mb-1.5 px-1 text-xs font-medium text-[var(--text-muted)]">Repeat</p>
          <div className="space-y-0.5">
            {OPTIONS.map((opt) => {
              const selected = recurrence === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value, opt.value === "none" ? 1 : interval);
                    if (opt.value === "none") onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    selected
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                      : "text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <span>{opt.label}</span>
                  {selected && <span aria-hidden="true">✓</span>}
                </button>
              );
            })}
          </div>

          {recurrence !== "none" && (
            <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--border)] pt-2.5 px-1">
              <label htmlFor="recurrence-interval-input" className="text-xs text-[var(--text-muted)]">
                Every
              </label>
              <input
                id="recurrence-interval-input"
                type="number"
                min={1}
                max={365}
                value={interval}
                onChange={(e) => {
                  const nextVal = Math.max(1, Math.min(365, Number(e.target.value) || 1));
                  onChange(recurrence, nextVal);
                }}
                className="w-14 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs tabular-nums text-[var(--text)]"
              />
              <span className="text-xs text-[var(--text-muted)]">
                {currentOption?.unit}
                {interval > 1 ? "s" : ""}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
