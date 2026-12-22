/// Saved games in the browser's IndexedDB, plus export to and import from files.
import { checkSave, type SaveGame } from '../sim/saveGame';

/** A save as stored: the game plus what the load screen shows. */
export interface SaveRecord {
  id: string;
  name: string;
  /** Wall-clock time of saving, ms since 1970. */
  savedAt: number;
  /** The game date at saving, for the list. */
  date: string;
  /** Where the camera was, so loading puts the player back where they were. */
  view?: { col: number; row: number; zoom: number };
  /** A small JPEG data URL of the view. */
  thumbnail?: string;
  game: SaveGame;
}

const DB = 'firstfolk';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open save storage'));
  });
}

async function run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = body(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? new Error('Save storage failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Save storage failed'));
    });
  } finally {
    db.close();
  }
}

/** Every save, newest first. Records that are not valid saves are left out. */
export async function listSaves(): Promise<SaveRecord[]> {
  const all = await run('readonly', (s) => s.getAll() as IDBRequest<SaveRecord[]>);
  return all.filter((r) => checkSave(r.game).save !== null).sort((a, b) => b.savedAt - a.savedAt);
}

export async function getSave(id: string): Promise<SaveRecord | null> {
  const record = await run('readonly', (s) => s.get(id) as IDBRequest<SaveRecord | undefined>);
  // Checking also fills in settings the save is older than.
  if (record) checkSave(record.game);
  return record ?? null;
}

export async function putSave(record: SaveRecord): Promise<void> {
  await run('readwrite', (s) => s.put(record));
}

export async function deleteSave(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}

export function newSaveId(): string {
  return `save-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Download a save as a .json file. */
export function exportSave(record: SaveRecord): void {
  const { id: _id, ...file } = record;
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const slug = record.name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'save';
  const a = document.createElement('a');
  a.href = url;
  a.download = `firstfolk-${slug}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Read an exported save file into a new record. Throws with a message for the player. */
export async function importSave(file: File): Promise<SaveRecord> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not a save file.`);
  }
  const p = (parsed ?? {}) as Partial<SaveRecord>;
  const { save, problem } = checkSave(p.game);
  if (!save) throw new Error(problem ?? 'Not a save file.');
  return {
    id: newSaveId(),
    name: typeof p.name === 'string' && p.name ? p.name : file.name.replace(/\.json$/i, ''),
    savedAt: typeof p.savedAt === 'number' ? p.savedAt : Date.now(),
    date: typeof p.date === 'string' ? p.date : `tick ${save.tick}`,
    ...(p.view ? { view: p.view } : {}),
    ...(typeof p.thumbnail === 'string' && p.thumbnail.startsWith('data:image/')
      ? { thumbnail: p.thumbnail }
      : {}),
    game: save,
  };
}
