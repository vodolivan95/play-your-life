import { createContext, useContext, useSyncExternalStore } from 'react';
import { spheres, type GameState } from '../game.ts';
import { backupText } from '../backup.ts';
import { fingerprint } from '../stateFingerprint.ts';
import { androidSaveMaterial, inAndroidApp } from '../androidBridge.ts';
import { cache, describe, drain, isRef, retry, stage, type Job } from './queue.ts';
import { DriveError, noAccess, unavailable, signedOut, system, type ApkVersion, type Meta, type Session, type Target } from './drive.ts';
import { configured, connect } from './session.ts';
import { prepare, publish, reader, watch } from './cloud.ts';

type Snapshot = { jobs: Job[]; remote: Meta[]; message: string; connecting: boolean; generation: number; backupAt?: number; backupError?: string };

export class Attachments {
  readonly uid: string;
  private listeners = new Set<() => void>();
  private value: Snapshot = { jobs: [], remote: [], message: '', connecting: false, generation: 0 };
  private lifetime = new AbortController();
  private operation?: AbortController;
  private timer?: number;
  private session?: Session;
  private targets = new Map<string, Target>();
  private running = false;
  private requested = false;
  private announced = new Map<string, string>();
  private metadataRetry = 0;
  private probe = false;
  private backupTimer?: number;
  private backupPending?: { state: GameState; hash: number };
  private backupHash = 0;
  private backupEtag = '';
  private backupDeltaLink = '';
  private backupSyncKey: string;
  constructor(uid: string) {
    this.uid = uid;
    this.backupSyncKey = `play-your-life-account:${uid}:onedrive-backup-cursor`;
    try {
      const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(this.backupSyncKey);
      if (saved) {
        const value = JSON.parse(saved) as { deltaLink?: unknown; eTag?: unknown };
        if (typeof value.deltaLink === 'string') this.backupDeltaLink = value.deltaLink;
        if (typeof value.eTag === 'string') this.backupEtag = value.eTag;
      }
    } catch { /* Повреждённый курсор безопасно заменится новым. */ }
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.value;
  private update(patch: Partial<Snapshot>) {
    if (this.lifetime.signal.aborted) return;
    this.value = { ...this.value, ...patch };
    this.listeners.forEach(fn => fn());
  }
  start() {
    this.lifetime = new AbortController();
    const options = { signal: this.lifetime.signal };
    const stop = this.uid === 'local' ? undefined : watch(this.uid, remote => this.update({ remote }),
      () => this.update({ message: 'Не удалось прочитать метаданные вложений в аккаунте.' }));
    window.addEventListener('online', this.wake, options);
    window.addEventListener('online', this.tryPendingBackup, options);
    window.addEventListener('pageshow', this.wake, options);
    document.addEventListener('visibilitychange', this.wake, options);
    this.wake();
    return () => {
      this.lifetime.abort();
      this.operation?.abort();
      this.session = undefined;
      clearTimeout(this.timer);
      clearTimeout(this.backupTimer);
      stop?.();
    };
  }
  reconcile(state: GameState) {
    this.targets.clear();
    for (const q of state.quests) {
      if (q.ownerId && q.ownerId !== this.uid) continue;
      for (const a of q.details?.attachments ?? []) if (isRef(a.url, a.id))
        this.targets.set(a.id, { kind: 'task', key: q.id, sphere: q.sphere });
    }
    for (const g of state.goals) for (const m of g.materials ?? []) if (m.kind === 'file')
      this.targets.set(m.id, { kind: 'project', key: g.id, sphere: g.sphere });
    this.scheduleBackup(state);
    this.wake();
  }
  private scheduleBackup(state: GameState) {
    if (this.uid === 'local' || state.profile.mode !== 'personal') return;
    const hash = fingerprint(state);
    if (!hash || hash === this.backupHash || this.backupPending?.hash === hash) return;
    this.backupPending = { state, hash };
    clearTimeout(this.backupTimer);
    this.backupTimer = window.setTimeout(this.tryPendingBackup, 30_000);
  }
  private tryPendingBackup = () => {
    const pending = this.backupPending;
    if (!pending || !this.session || !navigator.onLine) return;
    void this.writeBackup(pending.state, pending.hash).catch(error => {
      if (!this.lifetime.signal.aborted)
        this.update({ backupError: error instanceof Error ? error.message : 'Не удалось сохранить копию OneDrive.' });
    });
  };
  async add(target: Target, file: File, id?: string) {
    const ref = await stage(this.uid, target, file, id);
    this.lifetime.signal.throwIfAborted();
    if (target.kind !== 'task' && target.kind !== 'project') await this.activate(ref.id);
    this.wake();
    return ref;
  }
  private async activate(id: string) {
    const job = (await cache.jobs(this.uid)).find(j => j.meta.id === id);
    if (job?.phase === 'draft') await cache.change(job, retry(job));
  }
  private report = (error: unknown) => this.update({ message: error instanceof Error ? error.message : 'Хранилище недоступно.' });
  async login() {
    if (this.value.connecting) return;
    this.update({ connecting: true, message: 'Ожидаем вход в Microsoft…' });
    try {
      if (!configured) { this.update({ message: unavailable }); return; }
      this.operation?.abort();
      this.session = undefined;
      const signal = this.lifetime.signal;
      const session = await connect(this.uid, signal);
      signal.throwIfAborted();
      this.operation?.abort();
      this.session = session;
      this.update({ generation: this.value.generation + 1, message: 'Проверяем папку OneDrive…' });
      for (const job of await cache.jobs(this.uid))
        if (job.phase === 'login' || job.phase === 'denied') await cache.change(job, retry(job));
      this.probe = true;
      this.wake();
      const pending = this.backupPending;
      if (pending) await this.writeBackup(pending.state, pending.hash);
    } catch (e) { this.report(e); }
    finally { this.update({ connecting: false }); }
  }
  private async ensureSession() {
    if (this.session) return this.session;
    if (!configured) throw new DriveError(403, unavailable);
    const session = await connect(this.uid, this.lifetime.signal);
    this.session = session;
    return session;
  }
  private async writeBackup(state: GameState, hash = fingerprint(state)) {
    if (this.uid === 'local' || state.profile.mode !== 'personal') return;
    const session = await this.ensureSession();
    const prepared = await prepare(this.uid, session, spheres, this.lifetime.signal);
    const folder = prepared.folders.get(system[0]);
    if (!folder) throw new DriveError(403, noAccess);
    const delta = await prepared.graph.delta(folder, this.backupDeltaLink);
    this.backupDeltaLink = delta.deltaLink;
    const current = delta.items.find(row => row.name === 'play-your-life-current.json' && row.file && !row.deleted);
    if (!this.backupEtag && current?.eTag) this.backupEtag = current.eTag;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(this.backupSyncKey, JSON.stringify({ deltaLink: this.backupDeltaLink, eTag: this.backupEtag }));
    } catch { /* Локальный курсор ускоряет следующую запись, но не влияет на её надёжность. */ }
    const result = await prepared.graph.uploadBackup(folder, 'play-your-life-current.json', backupText(state), this.backupEtag, current);
    this.backupHash = hash;
    this.backupPending = undefined;
    this.backupEtag = result.eTag;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(this.backupSyncKey, JSON.stringify({ deltaLink: this.backupDeltaLink, eTag: this.backupEtag }));
    } catch { /* Подтверждённая запись OneDrive остаётся действительной без курсора. */ }
    this.update({ backupAt: Date.now(), backupError: '', message: 'Резервная копия OneDrive обновлена.' });
  }
  async backupNow(state: GameState) {
    if (this.value.connecting) return;
    this.update({ connecting: true, backupError: '' });
    try { await this.writeBackup(state); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось сохранить резервную копию в OneDrive.';
      this.update({ backupError: message, message });
      throw error;
    } finally { this.update({ connecting: false }); }
  }
  private async apkGraph() {
    const session = await this.ensureSession();
    return prepare(this.uid, session, spheres, this.lifetime.signal).then(result => result.graph);
  }
  async listApkVersions(): Promise<ApkVersion[]> {
    return (await this.apkGraph()).listApkVersions();
  }
  async downloadApkVersion(name: string) {
    return (await this.apkGraph()).downloadApk(name);
  }
  async uploadApkVersion(file: File) {
    return (await this.apkGraph()).uploadApk(file.name, file);
  }
  async restoreBackup() {
    const session = await this.ensureSession();
    const prepared = await prepare(this.uid, session, spheres, this.lifetime.signal);
    const folder = prepared.folders.get(system[0]);
    if (!folder) throw new DriveError(403, noAccess);
    const current = await prepared.graph.downloadBackup(folder, 'play-your-life-current.json');
    this.backupEtag = current.eTag;
    return current.text;
  }
  disconnectOneDrive() {
    this.operation?.abort();
    this.session = undefined;
    this.backupEtag = '';
    this.update({ message: 'OneDrive отключён.' });
  }
  async control(id: string, action: 'cancel' | 'retry' | 'discard') {
    try {
      this.operation?.abort();
      const job = (await cache.jobs(this.uid)).find(j => j.meta.id === id);
      if (!job) return;
      if (action === 'discard') await cache.change(job);
      else if (action === 'retry') await cache.change(job, retry(job));
      else await cache.change(job, { ...job, phase: 'cancelled' });
      this.wake();
    } catch (e) { this.report(e); }
  }
  private wake = () => {
    if (this.lifetime.signal.aborted) return;
    if (this.running) { this.requested = true; return; }
    this.running = true;
    clearTimeout(this.timer);
    const op = this.operation = new AbortController();
    const run = () => this.process(op.signal);
    const work = navigator.locks ? navigator.locks.request('pyl-attachments:' + this.uid, { signal: op.signal }, run) : run();
    void work.catch(e => { if (!op.signal.aborted) this.report(e); }).finally(() => {
      this.running = false;
      if (this.requested) { this.requested = false; this.wake(); }
    });
  };
  private async process(signal: AbortSignal) {
    const uid = this.uid;
    let jobs = await cache.jobs(uid);
    for (const job of jobs) {
      signal.throwIfAborted();
      const target = this.targets.get(job.meta.id);
      if (target && job.phase !== 'draft' && !job.meta.itemId && job.meta.sphere !== target.sphere) {
        await cache.change(job, { ...job, meta: { ...job.meta, ...target } });
        this.announced.delete(job.meta.id);
      } else if (target && job.phase === 'draft')
        await cache.change(job, retry({ ...job, meta: { ...job.meta, ...target } }));
      else if (!target && ['task', 'project'].includes(job.meta.kind) && job.phase !== 'draft' && job.phase !== 'cancelled')
        await cache.change(job, { ...job, phase: 'cancelled' });
    }
    jobs = await cache.jobs(uid);
    signal.throwIfAborted();
    this.update({ jobs });
    if (uid === 'local' || !navigator.onLine) return;
    // Отказ Graph не скрывает ожидающий файл на втором устройстве.
    if (this.metadataRetry <= Date.now()) {
      this.metadataRetry = 0;
      for (const job of jobs) {
        signal.throwIfAborted();
        const meta = job.meta;
        const status = job.phase === 'cancelled' ? 'cancelled' : 'pending';
        if (job.phase === 'draft' || meta.itemId || this.announced.get(meta.id) === status) continue;
        try {
          await publish(uid, { ...meta, status });
          this.announced.set(meta.id, status);
        } catch {
          this.metadataRetry = Date.now() + 60000;
          this.update({ message: 'Не удалось сохранить статус в Firestore. Файл остаётся на устройстве.' });
          break;
        }
      }
    }
    let ready: ReturnType<typeof prepare> | undefined;
    const disk = () => {
      if (!this.session) throw new DriveError(configured ? 401 : 403, configured ? signedOut : unavailable);
      return ready ??= prepare(uid, this.session, spheres, signal).catch(error => {
        if (error?.code === 'permission-denied') throw new DriveError(403,
          'Firestore не разрешил доступ к каталогу вложений. Проверьте аккаунт и публикацию правил синхронизации. Файлы остаются на устройстве.');
        throw error;
      });
    };
    if (this.probe) {
      this.probe = false;
      try { await disk(); this.update({ message: 'Папки OneDrive проверены.' }); }
      catch (e) { if (!signal.aborted) this.report(e); }
    }
    await drain(cache, uid, {
      send: async (meta, blob) => {
        const { graph, folders } = await disk();
        return graph.upload(meta, blob, folders);
      },
      publish: meta => publish(uid, meta),
    }, signal, navigator.onLine);
    signal.throwIfAborted();
    jobs = await cache.jobs(uid);
    this.update({ jobs });
    const next = jobs.filter(j => j.phase === 'retry').map(j => j.next);
    if (this.metadataRetry) next.push(this.metadataRetry);
    if (next.length) this.timer = window.setTimeout(this.wake, Math.max(100, Math.min(2147483647, Math.min(...next) - Date.now())));
  }
  async hasLocal(id: string) {
    return (await cache.jobs(this.uid)).some(row => row.meta.id === id);
  }
  async read(id: string) {
    if (!this.uid) throw new Error('Не выбран владелец файлов.');
    const blob = await cache.read(this.uid, id);
    this.lifetime.signal.throwIfAborted();
    if (blob) return blob;
    const meta = this.value.remote.find(m => m.id === id);
    if (!meta?.itemId) throw new Error('Файл ожидает загрузки на исходном устройстве.');
    if (!this.session) throw new Error(configured ? signedOut : unavailable);
    const graph = await reader(this.uid, this.session, this.lifetime.signal);
    return graph.download(meta);
  }
  async download(id: string, name: string) {
    const blob = await this.read(id);
    if (inAndroidApp) return androidSaveMaterial(name, blob);
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
// Изолированные редакторы без провайдера не имеют доступа даже к гостевому хранилищу.
export const AttachmentContext = createContext(new Attachments(''));
export function useAttachments() {
  const files = useContext(AttachmentContext);
  const state = useSyncExternalStore(files.subscribe, files.snapshot);
  function status(id: string) {
    return describe(state.jobs.find(j => j.meta.id === id), state.remote.find(m => m.id === id));
  }
  return { files, ...state, status };
}
