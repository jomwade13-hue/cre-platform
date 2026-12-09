import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  BackupCancelledError,
  CANONICAL_HOST,
  exportAllData,
  FULL_BACKUP_EXTENSION,
  importAllData,
  ImportInterruptedError,
  inspectBackupFile,
  type BackupInspection,
  type BackupProgress,
  type ExportResult,
} from '@/lib/fullBackup';
import { formatBytes, formatSnapshotTime } from '@/lib/snapshots';

type Mode =
  | { kind: 'idle' }
  | { kind: 'exporting' }
  | { kind: 'exported'; result: ExportResult }
  | { kind: 'verifying'; file: File }
  | { kind: 'confirm'; file: File; inspection: BackupInspection }
  | { kind: 'importing' }
  | { kind: 'imported' }
  | { kind: 'importFailed'; message: string };

const PHASE_LABEL: Record<BackupProgress['phase'], string> = {
  preparing: 'Preparing…',
  exporting: 'Exporting',
  finalizing: 'Finishing file…',
  verifying: 'Checking backup file',
  snapshotting: 'Saving a safety snapshot of current data…',
  restoring: 'Restoring',
  cleaning: 'Removing data not in the backup…',
  done: 'Done',
};

function isLocalHost(h: string) {
  return h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local');
}

interface Props {
  /** Reports whether a long-running export/import is in progress so the
   *  surrounding dialog can refuse to close mid-operation. */
  onBusyChange?: (busy: boolean) => void;
}

export function FullDataBackupPanel({ onBusyChange }: Props) {
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeSnapshots, setIncludeSnapshots] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const busy = mode.kind === 'exporting' || mode.kind === 'verifying' || mode.kind === 'importing' || mode.kind === 'imported' || mode.kind === 'importFailed';
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  // Warn before closing the tab while an import is writing.
  useEffect(() => {
    if (mode.kind !== 'importing' && mode.kind !== 'exporting') return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [mode.kind]);

  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const offCanonical = host !== CANONICAL_HOST && !isLocalHost(host);

  // ── Export ──────────────────────────────────────────────────────────
  const onExport = async () => {
    setError(null);
    setProgress(null);
    const ac = new AbortController();
    abortRef.current = ac;
    setMode({ kind: 'exporting' });
    try {
      // Called synchronously from the click so the Save dialog can open.
      const result = await exportAllData({ includeSnapshots, onProgress: setProgress, signal: ac.signal });
      setMode({ kind: 'exported', result });
    } catch (e: any) {
      if (e instanceof BackupCancelledError) setMode({ kind: 'idle' });
      else {
        setError(e?.message || 'Export failed');
        setMode({ kind: 'idle' });
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  // ── Import ──────────────────────────────────────────────────────────
  const onPickFile = () => fileInputRef.current?.click();

  const onFileChosen = async (file: File) => {
    setError(null);
    setProgress(null);
    const ac = new AbortController();
    abortRef.current = ac;
    setMode({ kind: 'verifying', file });
    try {
      const inspection = await inspectBackupFile(file, { onProgress: setProgress, signal: ac.signal });
      setMode({ kind: 'confirm', file, inspection });
    } catch (e: any) {
      if (!(e instanceof BackupCancelledError)) setError(e?.message || 'Could not read the backup file');
      setMode({ kind: 'idle' });
    } finally {
      abortRef.current = null;
      setProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onConfirmImport = async () => {
    if (mode.kind !== 'confirm') return;
    const { file, inspection } = mode;
    setError(null);
    setProgress(null);
    setMode({ kind: 'importing' });
    try {
      await importAllData(file, inspection, { onProgress: setProgress });
      setMode({ kind: 'imported' });
      // Give the user a moment to see the success state, then re-hydrate.
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (e: any) {
      const msg = e instanceof ImportInterruptedError ? e.message : (e?.message || 'Import failed');
      setMode({ kind: 'importFailed', message: msg });
    }
  };

  const onCancel = () => {
    abortRef.current?.abort();
  };

  // ── Render helpers ─────────────────────────────────────────────────
  const progressBlock = progress && (
    <div className="mt-3" data-testid="full-backup-progress">
      <div className="flex justify-between text-xs text-gray-600 mb-1">
        <span>
          {PHASE_LABEL[progress.phase]}
          {progress.itemsTotal > 0 && (progress.phase === 'exporting' || progress.phase === 'restoring') &&
            ` — ${progress.itemsDone.toLocaleString()} of ${progress.itemsTotal.toLocaleString()} items`}
          {progress.phase === 'verifying' && progress.itemsDone > 0 && ` — ${progress.itemsDone.toLocaleString()} items`}
        </span>
        <span>
          {progress.bytesTotal > 0
            ? `${formatBytes(progress.bytesDone)} / ${formatBytes(progress.bytesTotal)}`
            : progress.bytesDone > 0 ? `~${formatBytes(progress.bytesDone)}` : ''}
          {' '}{Math.round(progress.percent)}%
        </span>
      </div>
      <Progress value={progress.percent} className="h-2" />
      {progress.currentKey && (
        <div className="text-[11px] text-gray-400 mt-1 truncate" title={progress.currentKey}>
          {progress.currentKey}
        </div>
      )}
    </div>
  );

  return (
    <div className="p-3 rounded border border-[#003A70]/20 bg-[#003A70]/[0.03] dark:bg-white/[0.02]" data-testid="full-backup-panel">
      <div className="text-sm font-medium">Full data backup (includes photos, documents, and logos)</div>
      <div className="text-xs text-gray-600 mt-0.5">
        Snapshots skip attachments to save space. Export All Data saves everything — every setting,
        property record, note, photo, document, client logo, and (optionally) your saved snapshots — into
        one {FULL_BACKUP_EXTENSION} file. Import All Data restores that file into this browser, replacing
        what's here.
      </div>
      {offCanonical && (
        <div className="mt-2 px-2 py-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          You're on {host}, not {CANONICAL_HOST}. Browser data is stored separately for each web address,
          so an import here won't show up on {CANONICAL_HOST}.
        </div>
      )}

      {/* Idle / exported controls */}
      {(mode.kind === 'idle' || mode.kind === 'exported') && (
        <>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <Button size="sm" onClick={onExport} data-testid="button-export-all-data">
              Export All Data
            </Button>
            <Button size="sm" variant="outline" onClick={onPickFile} data-testid="button-import-all-data">
              Import All Data
            </Button>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 ml-1 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSnapshots}
                onChange={e => setIncludeSnapshots(e.target.checked)}
                data-testid="toggle-include-snapshots"
              />
              Include saved snapshots
            </label>
          </div>
          {mode.kind === 'exported' && (
            <div className="mt-2 px-2 py-1.5 rounded bg-green-50 border border-green-200 text-green-800 text-xs" data-testid="full-backup-exported">
              {mode.result.delivery === 'file' ? 'Saved' : 'Downloaded'} {mode.result.filename} ({formatBytes(mode.result.sizeBytes)}):{' '}
              {mode.result.counts.kv.toLocaleString()} database entries, {mode.result.counts.localStorage.toLocaleString()} settings
              {mode.result.counts.snapshots > 0 && `, ${mode.result.counts.snapshots} snapshots`}. Keep this file somewhere safe.
            </div>
          )}
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={`${FULL_BACKUP_EXTENSION},application/x-ndjson,application/jsonl`}
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) onFileChosen(f);
        }}
      />

      {/* Running export / verify */}
      {(mode.kind === 'exporting' || mode.kind === 'verifying') && (
        <>
          {progressBlock || <div className="mt-3 text-xs text-gray-600">{mode.kind === 'exporting' ? 'Choose where to save the file…' : 'Opening file…'}</div>}
          <div className="mt-2">
            <Button size="sm" variant="ghost" onClick={onCancel} data-testid="button-cancel-full-backup">Cancel</Button>
          </div>
        </>
      )}

      {/* Confirm import */}
      {mode.kind === 'confirm' && (
        <div className="mt-3 p-2.5 rounded border bg-white dark:bg-white/[0.03] text-xs" data-testid="full-backup-confirm">
          <div className="font-medium text-sm mb-1">Backup verified — ready to restore</div>
          <ul className="space-y-0.5 text-gray-700 dark:text-white/70">
            <li>File: {mode.inspection.fileName} ({formatBytes(mode.inspection.fileSize)})</li>
            <li>Created: {formatSnapshotTime(Date.parse(mode.inspection.header.createdAt))} on {mode.inspection.header.origin}</li>
            <li>
              Contains {mode.inspection.footer.counts.kv.toLocaleString()} database entries
              {mode.inspection.footer.attachmentChars > 0 && ` (~${formatBytes(mode.inspection.footer.attachmentChars)} of photos, documents, and logos)`},{' '}
              {mode.inspection.footer.counts.localStorage.toLocaleString()} settings
              {mode.inspection.footer.counts.snapshots > 0 && `, ${mode.inspection.footer.counts.snapshots} snapshots`}
            </li>
          </ul>
          {mode.inspection.originMismatch && (
            <div className="mt-2 px-2 py-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
              This backup came from {mode.inspection.header.origin}. It will be restored into {window.location.origin}.
            </div>
          )}
          {mode.inspection.lowStorageWarning && (
            <div className="mt-2 px-2 py-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
              This browser reports only {formatBytes((mode.inspection.storage?.quota || 0) - (mode.inspection.storage?.usage || 0))} of free
              storage. The import may run out of space. If it does, nothing is deleted, but you'll need to free up disk space and try again.
            </div>
          )}
          <div className="mt-2 px-2 py-1.5 rounded bg-red-50 border border-red-200 text-red-800">
            This replaces all data in this browser with the backup. A "Before full-data import" snapshot of
            your current records is saved first. Close other TW Foresite tabs before you continue.
          </div>
          <div className="flex gap-2 mt-2.5">
            <Button size="sm" onClick={onConfirmImport} data-testid="button-confirm-full-import">Replace data and restore</Button>
            <Button size="sm" variant="outline" onClick={() => setMode({ kind: 'idle' })}>Cancel</Button>
          </div>
        </div>
      )}

      {/* Import running / finished */}
      {mode.kind === 'importing' && (
        <>
          {progressBlock}
          <div className="mt-2 text-xs text-gray-600">Keep this tab open until the restore finishes. The app reloads when it's done.</div>
        </>
      )}
      {mode.kind === 'imported' && (
        <div className="mt-3 px-2 py-1.5 rounded bg-green-50 border border-green-200 text-green-800 text-xs" data-testid="full-backup-imported">
          Restore complete. Reloading…
        </div>
      )}
      {mode.kind === 'importFailed' && (
        <div className="mt-3 px-2 py-1.5 rounded bg-red-50 border border-red-200 text-red-800 text-xs" data-testid="full-backup-import-failed">
          <div>{mode.message}</div>
          <div className="mt-1">Reload the app before you continue working. Your "Before full-data import" snapshot is in Version History.</div>
          <Button size="sm" className="mt-2" onClick={() => window.location.reload()}>Reload app</Button>
        </div>
      )}

      {error && (
        <div className="mt-2 px-2 py-1.5 rounded bg-red-50 border border-red-200 text-red-700 text-xs" data-testid="full-backup-error">
          {error}
        </div>
      )}
    </div>
  );
}

/** Standalone dialog for the account menu's "Export / Import All Data" item. */
export function FullDataBackupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={o => { if (!o && busy) return; onOpenChange(o); }}>
      <DialogContent className="max-w-2xl" onInteractOutside={e => { if (busy) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>Export / Import All Data</DialogTitle>
        </DialogHeader>
        <FullDataBackupPanel onBusyChange={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

export default FullDataBackupPanel;
