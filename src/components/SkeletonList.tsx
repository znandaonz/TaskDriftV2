export function SkeletonList() {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="Loading tasks">
      {Array.from({ length: 5 }, (_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 animate-pulse"
        >
          <div className="flex items-center gap-3">
            <div className="h-5 w-5 rounded-md bg-[var(--surface-subtle)]" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-3/5 rounded bg-[var(--surface-subtle)]" />
              <div className="h-3 w-2/5 rounded bg-[var(--surface-subtle)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
