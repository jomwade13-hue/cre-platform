/**
 * Full-data backup: Export All Data / Import All Data.
 * --------------------------------------------------------------------
 * Snapshots (see `snapshots.ts`) deliberately skip the binary-blob keys —
 * photos, documents, client logos — so they are NOT complete backups. This
 * module produces a single file that contains EVERYTHING the app keeps in
 * the browser for this origin:
 *
 *   - every localStorage key
 *   - every entry in the IndexedDB `kv` store, including the split-record
 *     attachment rows (`cre_lease_photos__entry:*`, `cre_lease_documents__*`,
 *     `cre_client_logos__*`) and their `__index` rows
 *   - optionally, every saved snapshot in the `snapshots` store
 *
 * File format — JSON Lines (`.jsonl`), one record per line:
 *
 *   {"t":"header","schema":"twforesite-full-backup/v1", ...}
 *   {"t":"ls","k":"cre_leases","v":"[...]"}
 *   {"t":"kv","k":"cre_lease_photos__entry:42","v":[...]}
 *   {"t":"snap","v":{...}}
 *   {"t":"footer","records":1234,"hash":"9f2c01ab","counts":{...}}
 *
 * Why line-delimited:
 *   - Export never builds one giant string. Each record is serialised on
 *     its own and handed to the output sink (streamed straight to disk via
 *     the File System Access API where available, or accumulated as Blob
 *     parts that the browser can page to disk).
 *   - Import reads the file in 8 MB slices and parses one record at a time,
 *     so memory use is bounded by the largest single record, not the file.
 *   - The footer carries a record count and an FNV-1a hash of every record
 *     line. Import verifies both BEFORE touching any data, so a truncated or
 *     corrupted download is rejected instead of half-restored.
 *
 * Values that JSON can't represent natively (Blob/File, ArrayBuffer, typed
 * arrays, Date, Map, Set, NaN/Infinity, BigInt) are tagged as
 * `{"__twf":"<kind>", ...}` and flagged with `"e":1` on the record, so plain
 * records (the vast majority — data-URL strings and JSON objects) are
 * written and read with zero extra processing.
 *
 * Import safety:
 *   1. Verify pass — header, every line's shape, record count, and hash.
 *   2. Lock persisted-state hooks in this tab and all other tabs so stale
 *      React state can't overwrite the restore (see `storageLock.ts`).
 *   3. Take a "Before full-data import" snapshot (manual, not auto-pruned).
 *   4. Write every record (overwrite in place). Old data is not deleted yet,
 *      so a failure mid-way leaves a superset of old + new, never a gap.
 *   5. Only after every write succeeded: delete kv keys and `cre_*`
 *      localStorage keys that are not in the backup, so the result matches
 *      the backup exactly. Saved snapshots are merged, never deleted.
 *   6. Reload (done by the caller) so React re-hydrates from storage.
 */

import { getCreDB, KV_STORE_NAME, SNAPSHOT_STORE_NAME } from './useIDBPersistedState';
import { createSnapshot } from './snapshots';
import { announceBulkImportDone, engageBulkWriteLock } from './storageLock';

export const FULL_BACKUP_SCHEMA = 'twforesite-full-backup/v1';
export const CANONICAL_HOST = 'twforesite.com';
export const FULL_BACKUP_EXTENSION = '.jsonl';

const TAG = '__twf';
const READ_CHUNK_BYTES = 8 * 1024 * 1024; // import read slice
const WRITE_FLUSH_CHARS = 4 * 1024 * 1024; // file-sink write batching
const BLOB_CONSOLIDATE_CHARS = 32 * 1024 * 1024; // download-sink blob folding
const PROGRESS_INTERVAL_MS = 100;

// ─── Types ────────────────────────────────────────────────────────────

export type BackupPhase =
  | 'preparing'
  | 'exporting'
  | 'finalizing'
  | 'verifying'
  | 'snapshotting'
  | 'restoring'
  | 'cleaning'
  | 'done';

export interface BackupProgress {
  phase: BackupPhase;
  /** Records processed so far in this phase. */
  itemsDone: number;
  /** Records expected in this phase (0 if unknown). */
  itemsTotal: number;
  /** Bytes (import) or approx. characters (export) processed so far. */
  bytesDone: number;
  /** File size for import phases; 0 for export. */
  bytesTotal: number;
  /** 0–100 overall percentage for this phase. */
  percent: number;
  /** Key currently being processed (for the status line). */
  currentKey?: string;
}

export type ProgressFn = (p: BackupProgress) => void;

export interface BackupCounts {
  localStorage: number;
  kv: number;
  snapshots: number;
}

export interface BackupHeader {
  t: 'header';
  schema: typeof FULL_BACKUP_SCHEMA;
  app: 'TW Foresite';
  createdAt: string;
  origin: string;
  dbName: string;
  dbVersion: number;
  includesSnapshots: boolean;
  /** Counts at the start of export (the footer has the authoritative ones). */
  counts: BackupCounts;
}

export interface BackupFooter {
  t: 'footer';
  records: number;
  hash: string;
  counts: BackupCounts;
  /** Approximate number of bytes held in attachment (photo/doc/logo) keys. */
  attachmentChars: number;
}

export interface ExportResult {
  filename: string;
  /** 'file' = streamed via Save dialog; 'download' = browser download. */
  delivery: 'file' | 'download';
  counts: BackupCounts;
  records: number;
  /** Exact for downloads, approximate for streamed files. */
  sizeBytes: number;
}

export interface BackupInspection {
  fileName: string;
  fileSize: number;
  header: BackupHeader;
  footer: BackupFooter;
  storage?: { usage?: number; quota?: number };
  /** True when free quota looks smaller than the file. Not a hard block. */
  lowStorageWarning: boolean;
  /** True when the file was exported from a different origin than this one. */
  originMismatch: boolean;
}

export interface ImportResult {
  counts: BackupCounts;
  removedKv: number;
  removedLocalStorage: number;
  safetySnapshotId?: string;
}

export class BackupCancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'BackupCancelledError';
  }
}

/** Thrown when an import fails after writes started. The page must reload. */
export class ImportInterruptedError extends Error {
  readonly writesStarted = true;
  constructor(message: string) {
    super(message);
    this.name = 'ImportInterruptedError';
  }
}

// ─── Hashing (FNV-1a 32-bit, incremental) ─────────────────────────────

const FNV_OFFSET = 0x811c9dc5;

function fnv1a(str: string, h: number): number {
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ─── Value encoding ───────────────────────────────────────────────────

const ATTACHMENT_PREFIXES = ['cre_lease_documents', 'cre_lease_photos', 'cre_client_logos'];

export function isAttachmentKey(key: string): boolean {
  return ATTACHMENT_PREFIXES.some(p => key === p || key.startsWith(p + '__'));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Cheap synchronous scan: does this value contain anything JSON would lose? */
function needsEncoding(v: unknown, depth = 0): boolean {
  if (depth > 200) return false;
  if (v === undefined) return depth === 0;
  if (typeof v === 'number') return !Number.isFinite(v);
  if (typeof v === 'bigint') return true;
  if (v === null || typeof v !== 'object') return false;
  if (Array.isArray(v)) {
    for (const x of v) if (needsEncoding(x, depth + 1)) return true;
    return false;
  }
  if (!isPlainObject(v)) return true; // Blob, File, ArrayBuffer, view, Date, Map, Set, …
  if (Object.prototype.hasOwnProperty.call(v, TAG)) return true;
  for (const k in v) {
    if (needsEncoding((v as Record<string, unknown>)[k], depth + 1)) return true;
  }
  return false;
}

function readAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    fr.onerror = () => reject(fr.error || new Error('Failed to read binary data'));
    fr.readAsDataURL(blob);
  });
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function encodeValue(v: unknown): Promise<unknown> {
  if (v === undefined) return { [TAG]: 'undef' };
  if (typeof v === 'number') return Number.isFinite(v) ? v : { [TAG]: 'num', v: String(v) };
  if (typeof v === 'bigint') return { [TAG]: 'bigint', v: v.toString() };
  if (v === null || typeof v !== 'object') return v;

  if (typeof File !== 'undefined' && v instanceof File) {
    return { [TAG]: 'blob', type: v.type, name: v.name, lastModified: v.lastModified, data: await readAsBase64(v) };
  }
  if (typeof Blob !== 'undefined' && v instanceof Blob) {
    return { [TAG]: 'blob', type: v.type, data: await readAsBase64(v) };
  }
  if (v instanceof ArrayBuffer) {
    return { [TAG]: 'ab', data: await readAsBase64(new Blob([v])) };
  }
  if (ArrayBuffer.isView(v)) {
    const bytes = new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset, v.byteLength);
    return { [TAG]: 'view', ctor: v.constructor.name, data: await readAsBase64(new Blob([bytes])) };
  }
  if (v instanceof Date) return { [TAG]: 'date', v: v.getTime() };
  if (v instanceof Map) {
    const entries: unknown[] = [];
    for (const [a, b] of Array.from(v.entries())) entries.push([await encodeValue(a), await encodeValue(b)]);
    return { [TAG]: 'map', v: entries };
  }
  if (v instanceof Set) {
    const items: unknown[] = [];
    for (const x of Array.from(v.values())) items.push(await encodeValue(x));
    return { [TAG]: 'set', v: items };
  }
  if (Array.isArray(v)) {
    const out: unknown[] = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = needsEncoding(v[i], 1) ? await encodeValue(v[i]) : v[i];
    return out;
  }
  const src = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) {
    const x = src[k];
    out[k] = needsEncoding(x, 1) ? await encodeValue(x) : x;
  }
  // Escape user objects that happen to carry our tag key.
  return Object.prototype.hasOwnProperty.call(src, TAG) ? { [TAG]: 'obj', v: out } : out;
}

function decodePlain(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) out[k] = decodeValue(o[k]);
  return out;
}

function decodeValue(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(decodeValue);
  const o = v as Record<string, any>;
  const tag = o[TAG];
  if (typeof tag === 'string') {
    switch (tag) {
      case 'blob': {
        const bytes = base64ToBytes(String(o.data || ''));
        if (typeof o.name === 'string' && typeof File !== 'undefined') {
          return new File([bytes], o.name, { type: o.type || '', lastModified: o.lastModified });
        }
        return new Blob([bytes], { type: o.type || '' });
      }
      case 'ab':
        return base64ToBytes(String(o.data || '')).buffer;
      case 'view': {
        const bytes = base64ToBytes(String(o.data || ''));
        if (o.ctor === 'DataView') return new DataView(bytes.buffer);
        const C = (globalThis as any)[o.ctor];
        if (typeof C === 'function' && typeof C.BYTES_PER_ELEMENT === 'number') return new C(bytes.buffer);
        return bytes;
      }
      case 'date':
        return new Date(o.v);
      case 'map':
        return new Map((o.v as unknown[][]).map(([a, b]) => [decodeValue(a), decodeValue(b)]));
      case 'set':
        return new Set((o.v as unknown[]).map(decodeValue));
      case 'num':
        return Number(o.v);
      case 'bigint':
        return BigInt(o.v);
      case 'undef':
        return undefined;
      case 'obj':
        return decodePlain(o.v || {});
    }
  }
  return decodePlain(o);
}

// ─── Output sinks ─────────────────────────────────────────────────────

interface Sink {
  delivery: 'file' | 'download';
  write(chunk: string): Promise<void>;
  /** Finish and return the final size in bytes (approximate for 'file'). */
  close(): Promise<number>;
  abort(): Promise<void>;
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Large downloads need the URL alive while the browser copies the blob.
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}

function createDownloadSink(filename: string): Sink {
  let parts: BlobPart[] = [];
  let pendingChars = 0;
  return {
    delivery: 'download',
    async write(chunk) {
      parts.push(chunk);
      pendingChars += chunk.length;
      // Fold accumulated strings into a Blob so the browser can move them
      // out of the JS heap (Chrome pages large blobs to disk).
      if (pendingChars >= BLOB_CONSOLIDATE_CHARS) {
        parts = [new Blob(parts)];
        pendingChars = 0;
      }
    },
    async close() {
      const blob = new Blob(parts, { type: 'application/x-ndjson' });
      parts = [];
      triggerBlobDownload(filename, blob);
      return blob.size;
    },
    async abort() {
      parts = [];
    },
  };
}

async function createFileSink(filename: string): Promise<Sink | null> {
  const picker = (window as any).showSaveFilePicker;
  if (typeof picker !== 'function') return null;
  let handle: any;
  try {
    handle = await picker.call(window, {
      suggestedName: filename,
      types: [
        {
          description: 'TW Foresite full backup',
          accept: { 'application/x-ndjson': [FULL_BACKUP_EXTENSION] },
        },
      ],
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw new BackupCancelledError();
    return null; // SecurityError (iframe / no gesture) etc. → fall back to download
  }
  const writable = await handle.createWritable();
  let pending: string[] = [];
  let pendingChars = 0;
  let written = 0;
  const flush = async () => {
    if (pending.length === 0) return;
    const s = pending.length === 1 ? pending[0] : pending.join('');
    pending = [];
    pendingChars = 0;
    await writable.write(s);
  };
  return {
    delivery: 'file',
    async write(chunk) {
      written += chunk.length;
      if (chunk.length >= WRITE_FLUSH_CHARS) {
        await flush();
        await writable.write(chunk);
        return;
      }
      pending.push(chunk);
      pendingChars += chunk.length;
      if (pendingChars >= WRITE_FLUSH_CHARS) await flush();
    },
    async close() {
      await flush();
      await writable.close();
      try {
        const f: File = await handle.getFile();
        return f.size;
      } catch {
        return written;
      }
    },
    async abort() {
      pending = [];
      try { await writable.abort(); } catch { /* noop */ }
    },
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────

function backupFilename(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `twforesite-full-backup_${stamp}${FULL_BACKUP_EXTENSION}`;
}

function makeReporter(onProgress?: ProgressFn) {
  let last = 0;
  return (p: Omit<BackupProgress, 'percent'>, force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - last < PROGRESS_INTERVAL_MS) return;
    last = now;
    const percent = p.bytesTotal > 0
      ? (p.bytesDone / p.bytesTotal) * 100
      : p.itemsTotal > 0 ? (p.itemsDone / p.itemsTotal) * 100 : 0;
    onProgress({ ...p, percent: Math.max(0, Math.min(100, percent)) });
  };
}

const yieldToUI = () => new Promise<void>(r => setTimeout(r, 0));

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new BackupCancelledError();
}

function keyLabel(k: IDBValidKey): string {
  return typeof k === 'string' ? k : JSON.stringify(k);
}

async function estimateStorage(): Promise<{ usage?: number; quota?: number } | undefined> {
  try {
    if (navigator?.storage?.estimate) {
      const e = await navigator.storage.estimate();
      return { usage: e.usage, quota: e.quota };
    }
  } catch { /* noop */ }
  return undefined;
}

// ─── Export ───────────────────────────────────────────────────────────

/**
 * Export every localStorage key and every IndexedDB record to one file.
 * Call directly from a click handler (the Save dialog needs the user
 * gesture). Falls back to a normal browser download where the File System
 * Access API isn't available (Safari, Firefox).
 */
export async function exportAllData(options: {
  includeSnapshots?: boolean;
  onProgress?: ProgressFn;
  signal?: AbortSignal;
} = {}): Promise<ExportResult> {
  const { includeSnapshots = true, onProgress, signal } = options;
  const filename = backupFilename();
  const report = makeReporter(onProgress);

  // Must be the first await so the Save dialog still has user activation.
  const sink = (await createFileSink(filename)) ?? createDownloadSink(filename);

  try {
    report({ phase: 'preparing', itemsDone: 0, itemsTotal: 0, bytesDone: 0, bytesTotal: 0 }, true);

    const lsKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k != null) lsKeys.push(k);
    }
    const db = await getCreDB();
    const kvKeys = (await db.getAllKeys(KV_STORE_NAME)) as IDBValidKey[];
    const snapKeys = includeSnapshots && db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)
      ? ((await db.getAllKeys(SNAPSHOT_STORE_NAME)) as IDBValidKey[])
      : [];
    const itemsTotal = lsKeys.length + kvKeys.length + snapKeys.length;

    const header: BackupHeader = {
      t: 'header',
      schema: FULL_BACKUP_SCHEMA,
      app: 'TW Foresite',
      createdAt: new Date().toISOString(),
      origin: window.location.origin,
      dbName: db.name,
      dbVersion: db.version,
      includesSnapshots: includeSnapshots,
      counts: { localStorage: lsKeys.length, kv: kvKeys.length, snapshots: snapKeys.length },
    };
    await sink.write(JSON.stringify(header) + '\n');

    const counts: BackupCounts = { localStorage: 0, kv: 0, snapshots: 0 };
    let hash = FNV_OFFSET;
    let records = 0;
    let chars = 0;
    let attachmentChars = 0;
    let itemsDone = 0;

    const emit = async (rec: Record<string, unknown>) => {
      const line = JSON.stringify(rec) + '\n';
      hash = fnv1a(line, hash);
      records++;
      chars += line.length;
      await sink.write(line);
      return line.length;
    };
    const tick = async (currentKey: string) => {
      itemsDone++;
      report({ phase: 'exporting', itemsDone, itemsTotal, bytesDone: chars, bytesTotal: 0, currentKey });
      if (itemsDone % 25 === 0) await yieldToUI();
      checkAbort(signal);
    };

    // 1) localStorage
    for (const k of lsKeys) {
      const v = window.localStorage.getItem(k);
      if (v != null) {
        await emit({ t: 'ls', k, v });
        counts.localStorage++;
      }
      await tick(k);
    }

    // 2) IndexedDB kv — one read per key so each transaction stays small and
    //    only one attachment is in memory at a time.
    for (const key of kvKeys) {
      const v = await db.get(KV_STORE_NAME, key);
      if (v !== undefined) {
        const rec: Record<string, unknown> = { t: 'kv' };
        if (typeof key === 'string') rec.k = key;
        else { rec.k = await encodeValue(key); rec.ke = 1; }
        if (needsEncoding(v)) { rec.v = await encodeValue(v); rec.e = 1; }
        else rec.v = v;
        const n = await emit(rec);
        if (typeof key === 'string' && isAttachmentKey(key)) attachmentChars += n;
        counts.kv++;
      }
      await tick(keyLabel(key));
    }

    // 3) Saved snapshots (keyPath 'id', so the value carries its own key).
    for (const key of snapKeys) {
      const v = await db.get(SNAPSHOT_STORE_NAME, key);
      if (v !== undefined) {
        const rec: Record<string, unknown> = { t: 'snap' };
        if (needsEncoding(v)) { rec.v = await encodeValue(v); rec.e = 1; }
        else rec.v = v;
        await emit(rec);
        counts.snapshots++;
      }
      await tick(`snapshot ${keyLabel(key)}`);
    }

    report({ phase: 'finalizing', itemsDone, itemsTotal, bytesDone: chars, bytesTotal: 0 }, true);
    const footer: BackupFooter = { t: 'footer', records, hash: hash.toString(16), counts, attachmentChars };
    await sink.write(JSON.stringify(footer) + '\n');
    const sizeBytes = await sink.close();

    report({ phase: 'done', itemsDone, itemsTotal, bytesDone: chars, bytesTotal: 0 }, true);
    return { filename, delivery: sink.delivery, counts, records, sizeBytes };
  } catch (err) {
    await sink.abort();
    throw err;
  }
}

// ─── Import: line reader ──────────────────────────────────────────────

/**
 * Yields each line of the file, reading it in 8 MB slices. Memory use is
 * bounded by the largest single line (one record), not the whole file.
 */
async function* readLines(
  file: Blob,
  onBytes: (bytesRead: number) => void,
): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8');
  let pieces: string[] = [];
  for (let offset = 0; offset < file.size; offset += READ_CHUNK_BYTES) {
    const buf = await file.slice(offset, offset + READ_CHUNK_BYTES).arrayBuffer();
    const text = decoder.decode(buf, { stream: true });
    onBytes(Math.min(file.size, offset + READ_CHUNK_BYTES));
    let start = 0;
    let idx: number;
    while ((idx = text.indexOf('\n', start)) !== -1) {
      pieces.push(text.slice(start, idx));
      let line = pieces.length === 1 ? pieces[0] : pieces.join('');
      pieces = [];
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line) yield line;
      start = idx + 1;
    }
    if (start < text.length) pieces.push(text.slice(start));
  }
  const tail = decoder.decode();
  if (tail) pieces.push(tail);
  let last = pieces.join('');
  if (last.endsWith('\r')) last = last.slice(0, -1);
  if (last) yield last;
}

function recordType(line: string): 'ls' | 'kv' | 'snap' | 'footer' | null {
  if (line.startsWith('{"t":"ls"')) return 'ls';
  if (line.startsWith('{"t":"kv"')) return 'kv';
  if (line.startsWith('{"t":"snap"')) return 'snap';
  if (line.startsWith('{"t":"footer"')) return 'footer';
  return null;
}

function parseHeader(line: string | undefined): BackupHeader {
  if (!line) throw new Error('The file is empty.');
  if (line.startsWith('{"__schema":"cre-platform-snapshot')) {
    throw new Error(
      'This is a single-snapshot file (no photos, documents, or logos). ' +
        'Use "Import from file" in the snapshot list instead.',
    );
  }
  let header: any;
  try { header = JSON.parse(line); } catch { header = null; }
  if (!header || header.t !== 'header' || header.schema !== FULL_BACKUP_SCHEMA) {
    throw new Error('This is not a TW Foresite full-data backup file.');
  }
  return header as BackupHeader;
}

// ─── Import: verify ───────────────────────────────────────────────────

/**
 * Read the whole file once without writing anything. Confirms it is a
 * complete, unmodified full backup and returns its summary for the
 * confirmation step.
 */
export async function inspectBackupFile(
  file: File,
  options: { onProgress?: ProgressFn; signal?: AbortSignal } = {},
): Promise<BackupInspection> {
  const { onProgress, signal } = options;
  const report = makeReporter(onProgress);
  let bytesDone = 0;
  let itemsDone = 0;
  let header: BackupHeader | null = null;
  let footer: BackupFooter | null = null;
  let hash = FNV_OFFSET;
  const seen: BackupCounts = { localStorage: 0, kv: 0, snapshots: 0 };

  report({ phase: 'verifying', itemsDone: 0, itemsTotal: 0, bytesDone: 0, bytesTotal: file.size }, true);

  for await (const line of readLines(file, b => { bytesDone = b; })) {
    checkAbort(signal);
    if (!header) {
      header = parseHeader(line);
      continue;
    }
    if (footer) throw new Error('The file has extra data after its end marker and may be damaged.');
    const type = recordType(line);
    if (type === null) throw new Error(`Unrecognised record on line ${itemsDone + 2}; the file may be damaged.`);
    if (type === 'footer') {
      try { footer = JSON.parse(line) as BackupFooter; } catch { throw new Error('The file end marker is damaged.'); }
      continue;
    }
    hash = fnv1a(line + '\n', hash);
    itemsDone++;
    if (type === 'ls') seen.localStorage++;
    else if (type === 'kv') seen.kv++;
    else seen.snapshots++;
    report({ phase: 'verifying', itemsDone, itemsTotal: 0, bytesDone, bytesTotal: file.size });
    if (itemsDone % 50 === 0) await yieldToUI();
  }

  if (!header) throw new Error('The file is empty.');
  if (!footer) {
    throw new Error('The backup is incomplete (it has no end marker). The download or copy was probably cut off.');
  }
  if (footer.records !== itemsDone || footer.hash !== hash.toString(16)) {
    throw new Error('The backup failed its integrity check (record count or checksum mismatch). The file may be damaged.');
  }

  const storage = await estimateStorage();
  const free = storage?.quota != null && storage?.usage != null ? storage.quota - storage.usage : undefined;
  report({ phase: 'verifying', itemsDone, itemsTotal: itemsDone, bytesDone: file.size, bytesTotal: file.size }, true);

  return {
    fileName: file.name,
    fileSize: file.size,
    header,
    footer: { ...footer, counts: footer.counts || seen },
    storage,
    lowStorageWarning: free != null && free < file.size * 1.1,
    originMismatch: header.origin !== window.location.origin,
  };
}

// ─── Import: restore ──────────────────────────────────────────────────

/**
 * Restore a verified backup. Call `inspectBackupFile` first and only call
 * this after the user confirms. On success, the caller should reload the
 * page. On ImportInterruptedError, storage holds the old data plus whatever
 * was written so far (nothing was deleted); the caller should still reload.
 */
export async function importAllData(
  file: File,
  inspection: BackupInspection,
  options: { onProgress?: ProgressFn } = {},
): Promise<ImportResult> {
  const report = makeReporter(options.onProgress);
  const total = inspection.footer.records;

  // From here on, no persisted-state hook in any tab may write.
  engageBulkWriteLock();

  // Safety net: a manual snapshot of the current (non-binary) state.
  report({ phase: 'snapshotting', itemsDone: 0, itemsTotal: total, bytesDone: 0, bytesTotal: file.size }, true);
  let safetySnapshotId: string | undefined;
  try {
    const s = await createSnapshot({ label: 'Before full-data import', autoSaved: false });
    safetySnapshotId = s.id;
  } catch { /* don't block the import if the safety snapshot can't be saved */ }

  let db;
  try {
    db = await getCreDB();
  } catch (err: any) {
    throw new ImportInterruptedError(`Could not open browser storage: ${err?.message || err}`);
  }

  const seenKv = new Set<string>();
  const seenLs = new Set<string>();
  const counts: BackupCounts = { localStorage: 0, kv: 0, snapshots: 0 };
  const failures: string[] = [];
  let hash = FNV_OFFSET;
  let bytesDone = 0;
  let itemsDone = 0;
  let isHeader = true;

  try {
    for await (const line of readLines(file, b => { bytesDone = b; })) {
      if (isHeader) { isHeader = false; continue; }
      const type = recordType(line);
      if (type === 'footer') break;
      hash = fnv1a(line + '\n', hash);

      const rec = JSON.parse(line);
      let currentKey = '';
      if (type === 'ls') {
        const k = String(rec.k);
        currentKey = k;
        seenLs.add(k);
        // Recovery flags are device-local by convention (see snapshots.ts).
        if (!k.includes('recovery')) {
          try {
            window.localStorage.setItem(k, String(rec.v));
            counts.localStorage++;
          } catch (err: any) {
            failures.push(`localStorage "${k}": ${err?.name || err}`);
          }
        }
      } else if (type === 'kv') {
        const key = (rec.ke ? decodeValue(rec.k) : rec.k) as IDBValidKey;
        const value = rec.e ? decodeValue(rec.v) : rec.v;
        currentKey = keyLabel(key);
        if (typeof key === 'string') seenKv.add(key);
        try {
          await db.put(KV_STORE_NAME, value, key);
          counts.kv++;
        } catch (err: any) {
          if (err?.name === 'QuotaExceededError') {
            throw new ImportInterruptedError(
              `The browser ran out of storage space while restoring "${currentKey}". ` +
                'No existing data was deleted. Free up disk space (or clear old snapshots) and try again.',
            );
          }
          failures.push(`IndexedDB "${currentKey}": ${err?.name || err}`);
        }
      } else if (type === 'snap') {
        const value = rec.e ? decodeValue(rec.v) : rec.v;
        currentKey = `snapshot ${(value as any)?.id ?? ''}`;
        try {
          if (db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
            await db.put(SNAPSHOT_STORE_NAME, value);
            counts.snapshots++;
          }
        } catch (err: any) {
          // Snapshots are a convenience — a failure here doesn't block cleanup.
          // eslint-disable-next-line no-console
          console.warn('[fullBackup] snapshot restore skipped:', err);
        }
      }

      itemsDone++;
      report({ phase: 'restoring', itemsDone, itemsTotal: total, bytesDone, bytesTotal: file.size, currentKey });
      if (itemsDone % 25 === 0) await yieldToUI();
    }
  } catch (err: any) {
    if (err instanceof ImportInterruptedError) throw err;
    throw new ImportInterruptedError(`Restore stopped unexpectedly: ${err?.message || err}. No existing data was deleted.`);
  }

  if (hash.toString(16) !== inspection.footer.hash || itemsDone !== total) {
    throw new ImportInterruptedError(
      'The file changed while it was being restored. Restored records were kept and nothing was deleted; ' +
        'please run the import again.',
    );
  }
  if (failures.length > 0) {
    throw new ImportInterruptedError(
      `${failures.length} record(s) could not be written, so old data was left in place. First error: ${failures[0]}`,
    );
  }

  // Every record is in. Now remove anything the backup doesn't contain so the
  // result matches the backup exactly.
  report({ phase: 'cleaning', itemsDone: total, itemsTotal: total, bytesDone: file.size, bytesTotal: file.size }, true);
  let removedKv = 0;
  let removedLocalStorage = 0;
  try {
    const existing = (await db.getAllKeys(KV_STORE_NAME)) as IDBValidKey[];
    for (const k of existing) {
      if (typeof k === 'string' && !seenKv.has(k)) {
        try { await db.delete(KV_STORE_NAME, k); removedKv++; } catch { /* noop */ }
      }
    }
  } catch { /* noop */ }
  const lsToRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith('cre_') && !k.includes('recovery') && !seenLs.has(k)) lsToRemove.push(k);
  }
  for (const k of lsToRemove) {
    try { window.localStorage.removeItem(k); removedLocalStorage++; } catch { /* noop */ }
  }

  report({ phase: 'done', itemsDone: total, itemsTotal: total, bytesDone: file.size, bytesTotal: file.size }, true);
  announceBulkImportDone();
  return { counts, removedKv, removedLocalStorage, safetySnapshotId };
}
