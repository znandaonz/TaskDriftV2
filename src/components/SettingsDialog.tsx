import { useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import {
  applyImportedStore,
  exportDataJson,
  parseExportJson,
} from "../localApi";
import type { ImportSummary, ParsedExport } from "../localApi";
import { ConfirmDialog } from "./ConfirmDialog";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  localMode: boolean;
  onImported: (summary: ImportSummary) => void;
}

export function SettingsDialog({
  open,
  onClose,
  localMode,
  onImported,
}: SettingsDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<ParsedExport | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleExport = () => {
    const json = exportDataJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `drift-tasks-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleFile = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      setPendingImport(parseExportJson(text));
    } catch (err) {
      setPendingImport(null);
      setError(err instanceof Error ? err.message : "Could not read that file.");
    }
  };

  const confirmImport = () => {
    if (!pendingImport) return;
    try {
      applyImportedStore(pendingImport.store);
      onImported(pendingImport.summary);
      setPendingImport(null);
      onClose();
    } catch (err) {
      setPendingImport(null);
      setError(err instanceof Error ? err.message : "The import could not be applied.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="settings-dialog-title" className="font-display text-lg font-semibold text-[var(--text)]">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!localMode ? (
          <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">
            JSON export/import is available in local browser mode. In remote mode, use the
            backend backup/export process instead.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Export downloads a JSON backup of this browser. Import validates a file and asks
              for confirmation before replacing the current workspace.
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-subtle)]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                  event.target.value = "";
                }}
              />
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                {error}
              </p>
            )}

            <p className="text-[11px] text-[var(--text-muted)]">
              Import replaces all current tasks, lists, and tags in this browser after confirmation.
            </p>
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)]"
          >
            Close
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={pendingImport !== null}
        title="Replace current data?"
        description={
          pendingImport
            ? `Import ${pendingImport.summary.taskCount} tasks from ${pendingImport.summary.listCount} lists? This replaces everything currently in this browser.`
            : ""
        }
        confirmLabel="Replace data"
        onCancel={() => setPendingImport(null)}
        onConfirm={confirmImport}
      />
    </div>
  );
}