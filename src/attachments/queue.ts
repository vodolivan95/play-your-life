import { checksum, DriveError, signedOut, type Meta, type Target } from './drive.ts';

export const prefix = 'pyl-file:';
export const isRef = (url: string, id: string) => /^[a-zA-Z0-9_-]{1,100}$/.test(id) && url === prefix + id;
export const limit = 20 * 1024 * 1024;
export type Job = {
  owner: string; meta: Meta; revision: number; stagedAt: number;
  phase: 'draft' | 'pending' | 'login' | 'denied' | 'retry' | 'failed' | 'cancelled';
  attempt: number; next: number; error: string;
};
type Cipher = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
export interface Store {
  jobs(owner: string): Promise<Job[]>;
  read(owner: string, id: string): Promise<Blob | undefined>;
  add(job: Job, blob: Blob): Promise<void>;
  change(job: Job, next?: Job): Promise<boolean>;
}
const dbName = 'pyl-attachments-v1';
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('keys');
      req.result.createObjectStore('bytes');
      req.result.createObjectStore('jobs').createIndex('owner', 'owner');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(new Error('Защищённое хранилище недоступно.'));
  });
}
async function transaction<T>(names: string[], mode: IDBTransactionMode, action: (tx: IDBTransaction, done: (v: T) => void) => void) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(new Error('Не удалось записать файл. Проверьте свободное место и доступ к хранилищу.'));
      action(tx, value => { result = value; });
    });
  } finally { db.close(); }
}
async function ownerKey(owner: string) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return transaction<CryptoKey>(['keys'], 'readwrite', (tx, done) => {
    const store = tx.objectStore('keys');
    const req = store.get(owner);
    req.onsuccess = () => {
      if (!req.result) store.add(key, owner);
      done(req.result ?? key);
    };
  });
}
const aad = (owner: string, id: string) => new TextEncoder().encode(JSON.stringify([owner, id]));
export async function seal(key: CryptoKey, owner: string, id: string, data: ArrayBuffer): Promise<Cipher> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, bytes: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(owner, id) }, key, data) };
}
export function unseal(key: CryptoKey, owner: string, id: string, value: Cipher) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: value.iv, additionalData: aad(owner, id) }, key, value.bytes);
}
export const cache: Store = {
  jobs: owner => transaction<Job[]>(['jobs'], 'readonly', (tx, done) => {
    const req = tx.objectStore('jobs').index('owner').getAll(owner);
    req.onsuccess = () => done(req.result);
  }),
  async add(job, blob) {
    const { owner, meta } = job;
    const value = await seal(await ownerKey(owner), owner, meta.id, await blob.arrayBuffer());
    await transaction<void>(['jobs', 'bytes'], 'readwrite', (tx, done) => {
      const key = [owner, meta.id];
      tx.objectStore('jobs').add(job, key);
      tx.objectStore('bytes').add(value, key);
      done();
    });
  },
  async read(owner, id) {
    const value = await transaction<Cipher | undefined>(['bytes'], 'readonly', (tx, done) => {
      const req = tx.objectStore('bytes').get([owner, id]);
      req.onsuccess = () => done(req.result);
    });
    if (value) return new Blob([await unseal(await ownerKey(owner), owner, id, value)]);
  },
  change: (job, next) => transaction<boolean>(['jobs', 'bytes'], 'readwrite', (tx, done) => {
    const key = [job.owner, job.meta.id];
    const store = tx.objectStore('jobs');
    const req = store.get(key);
    req.onsuccess = () => {
      if (req.result?.revision !== job.revision) return done(false);
      if (next) store.put({ ...next, revision: job.revision + 1 }, key);
      else {
        store.delete(key);
        tx.objectStore('bytes').delete(key);
      }
      done(true);
    };
  }),
};
export async function stage(owner: string, target: Target, file: File,
  id: string = crypto.randomUUID(), store: Store = cache) {
  if (!owner || !isRef(prefix + id, id)) throw new Error('Проверьте аккаунт и идентификатор файла.');
  if (file.size > limit) throw new Error('Максимальный размер файла — 20 МБ.');
  const meta: Meta = { ...target, id, name: file.name.slice(0, 200) || 'Файл', mime: file.type.slice(0, 150) || 'application/octet-stream',
    size: file.size, checksum: await checksum(await file.arrayBuffer()), status: 'pending', itemId: '', path: '', driveId: '', eTag: '' };
  await store.add({ owner, meta, revision: 1, stagedAt: Date.now(), phase: 'draft', attempt: 0, next: 0, error: '' }, file);
  return { id, name: meta.name, size: meta.size, type: 'file' as const, url: prefix + id };
}
export function retry(job: Job): Job {
  return { ...job, phase: 'pending', error: '', next: 0, meta: { ...job.meta, status: 'pending' } };
}
export function failed(job: Job, error: unknown, now: number): Job {
  const e = error instanceof DriveError ? error : undefined;
  const phase = e?.status === 401 ? 'login' : e?.status === 403 ? 'denied' :
    e && e.status < 500 && ![408, 429].includes(e.status) ? 'failed' : 'retry';
  return { ...job, phase, attempt: job.attempt + 1,
    error: e?.message ?? 'Нет связи. Повторим автоматически.',
    next: now + Math.max(e?.delay ?? 0, Math.min(300000, 1000 * 2 ** Math.min(job.attempt, 9))) };
}
export type Sync = {
  send: (meta: Meta, blob: Blob) => Promise<Meta>;
  publish: (meta: Meta) => Promise<void>;
};
// Загрузка и подтверждение Firestore разделены. Если второе прервалось, повторяется только оно.
export async function drain(store: Store, owner: string, sync: Sync, signal: AbortSignal, online: boolean, clock?: number) {
  const now = clock ?? Date.now();
  if (!online || owner === 'local') return;
  for (let job of await store.jobs(owner)) {
    if (signal.aborted) return;
    if (job.owner !== owner || !['pending', 'retry'].includes(job.phase) || job.next > now) continue;
    try {
      if (!job.meta.itemId) {
        const blob = await store.read(owner, job.meta.id);
        if (!blob || await checksum(await blob.arrayBuffer()) !== job.meta.checksum)
          throw new DriveError(422, 'Файл не прошёл проверку целостности. Прикрепите его заново.');
        signal.throwIfAborted();
        const meta = await sync.send(job.meta, blob);
        if (!meta.itemId || !meta.eTag || meta.id !== job.meta.id || meta.checksum !== job.meta.checksum)
          throw new DriveError(422, 'OneDrive не подтвердил файл.');
        const updated = { ...job, meta, error: '' };
        if (signal.aborted || !await store.change(job, updated)) return;
        job = { ...updated, revision: job.revision + 1 };
      }
      signal.throwIfAborted();
      await sync.publish(job.meta);
      if (!signal.aborted) await store.change(job);
    } catch (error) {
      if (signal.aborted) return;
      const next = failed(job, error, clock ?? Date.now());
      await store.change(job, next);
      if (error instanceof DriveError && [401, 403, 429].includes(error.status)) {
        // Общий предел Graph относится ко всей очереди пользователя.
        for (const other of await store.jobs(owner)) {
          if (other.owner === owner && other.meta.id !== job.meta.id && !other.meta.itemId &&
              ['pending', 'retry'].includes(other.phase) && other.next <= now)
            await store.change(other, { ...next, meta: other.meta, stagedAt: other.stagedAt, revision: other.revision });
        }
        break;
      }
    }
  }
}
export function describe(job?: Job, meta?: Meta) {
  if (job?.phase === 'cancelled' || (!job && meta?.status === 'cancelled')) return 'Загрузка отменена';
  if (!job && meta?.itemId) return meta.status === 'conflict' ? 'Копия в конфликтах' :
    meta.status === 'archived' ? 'В архиве' : 'В OneDrive';
  return 'Ожидает загрузки' + (job?.error ? ' · ' + (job.phase === 'login' ? signedOut : job.error) : '');
}
