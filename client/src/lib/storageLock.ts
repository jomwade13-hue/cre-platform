/**
 * Bulk-write lock for persisted-state hooks.
 * --------------------------------------------------------------------
 * While a full-data import is replacing localStorage / IndexedDB, the
 * React hooks that persist state (`usePersistedState`,
 * `useIDBPersistedState`, `useIDBSplitRecordState`) must not write their
 * stale in-memory copies back over the freshly restored data. The import
 * engages this lock before its first write and never releases it: the page
 * reloads once the import finishes, and the reload clears the lock.
 *
 * The lock is also broadcast to other open tabs on the same origin, so a
 * second twforesite.com tab stops writing and reloads after the import
 * completes instead of overwriting the restored data with its old copy.
 */

const CHANNEL_NAME = 'twf-bulk-storage';

type LockMessage = { type: 'lock' } | { type: 'done' } | { type: 'release' };

let locked = false;
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (e: MessageEvent<LockMessage>) => {
        const msg = e.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'lock') locked = true;
        else if (msg.type === 'release') locked = false;
        else if (msg.type === 'done') {
          // Another tab finished a full import — reload so this tab picks up
          // the restored data instead of holding stale state.
          try { window.location.reload(); } catch { /* noop */ }
        }
      };
    } catch {
      channel = null;
    }
  }
  return channel;
}

// Start listening as soon as any hook module loads.
getChannel();

/** True while a bulk import owns storage. Persist hooks must skip writes. */
export function isBulkWriteLocked(): boolean {
  return locked;
}

/** Engage the lock in this tab and every other open tab on this origin. */
export function engageBulkWriteLock(): void {
  locked = true;
  try { getChannel()?.postMessage({ type: 'lock' } satisfies LockMessage); } catch { /* noop */ }
}

/** Release the lock (used only when an import is cancelled before any writes). */
export function releaseBulkWriteLock(): void {
  locked = false;
  try { getChannel()?.postMessage({ type: 'release' } satisfies LockMessage); } catch { /* noop */ }
}

/** Tell other tabs the import finished so they reload. */
export function announceBulkImportDone(): void {
  try { getChannel()?.postMessage({ type: 'done' } satisfies LockMessage); } catch { /* noop */ }
}
