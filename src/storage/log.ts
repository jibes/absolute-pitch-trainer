import type { AppEvent } from '../engine/events';

const STORE = 'events';

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted'));
  });

type StoredRecord = AppEvent | AppEvent[];
const COMPACT_ABOVE = 500;

/**
 * Append-only event log. Keys auto-increment, so order never depends on the clock.
 * New events are single records; load() merges them into one array record, because reading
 * 100,000 separate records takes seconds.
 */
export class EventLog {
  private constructor(private readonly db: IDBDatabase) {}

  static open(name = 'absolute-pitch-trainer'): Promise<EventLog> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { autoIncrement: true });
      req.onsuccess = () => resolve(new EventLog(req.result));
      req.onerror = () => reject(req.error ?? new Error('Cannot open storage'));
    });
  }

  /** Compaction runs in the same transaction as the read, so it cannot lose or reorder events. */
  async load(): Promise<AppEvent[]> {
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const records = req.result as StoredRecord[];
      const loose = records.filter((r) => !Array.isArray(r));
      if (loose.length <= COMPACT_ABOVE) return;
      store.clear();
      for (const r of records) if (Array.isArray(r)) store.add(r);
      store.add(loose);
    };
    await done(tx);
    return (req.result as StoredRecord[]).flat();
  }

  append(event: AppEvent): Promise<void> {
    const tx = this.db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).add(event);
    return done(tx);
  }

  /** Import and delete. One transaction: either everything is replaced or nothing is. */
  replaceAll(events: readonly AppEvent[]): Promise<void> {
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    try {
      store.clear();
      if (events.length > 0) store.add([...events]);
    } catch (error) {
      tx.abort();
      throw error;
    }
    return done(tx);
  }
}
