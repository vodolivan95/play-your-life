import type { GameState } from './game.ts';
import type { ConflictPreviewInput, TaskConflictPlan } from './accountTaskConflictPlan.ts';
import { browserAccountDraftStore } from './accountDraftStore.ts';
import type { AccountDraftStore } from './accountDraftStore.ts';
import { restoreBackup } from './backup.ts';
import { repairTickTickHistoryDraft } from './ticktickHistoryDraft.ts';
import { saveError } from './saveError.ts';
import { canonical, fingerprint } from './stateFingerprint.ts';
import { mergeStates } from './stateMerge.ts';
import { validateState } from './stateValidation.ts';
import { pendingAccountRecords, resolveAccountFields, withPendingRecord } from './accountDiff.ts';
import type { PendingAccountRecord } from './accountDiff.ts';
export type SaveRow = { state: GameState; revision: number };
/**
 * Запись в облако может состоять из нескольких коммитов. Драйвер сообщает о каждом:
 * `committed = false` — сразу перед отправкой (версия, которая может оказаться в облаке,
 * даже если ответ потеряется), `committed = true` — после подтверждения.
 * Ответ `false` перед отправкой означает «хватит»: игру закрыли, следующий шаг не отправляется.
 */
export type SaveProgress = (row: SaveRow, committed: boolean) => boolean | void;
export interface SaveDriver {
  load(direct?: boolean): Promise<SaveRow | null>;
  create(state: GameState): Promise<SaveRow>;
  save(
    state: GameState,
    revision: number,
    progress?: SaveProgress,
  ): Promise<SaveRow | null>;
}
export type SaveStatus =
  | 'loading'
  | 'saved'
  | 'pending'
  | 'saving'
  | 'offline'
  | 'conflict'
  | 'error';
export type SaveSnapshot = {
  state: GameState | null;
  status: SaveStatus;
  message: string;
  remote: SaveRow | null;
  localSaved: boolean;
  syncedAt?: number;
};
/** Пауза после последней правки перед отправкой. */
const DEBOUNCE_MS = 650;
/** Как долго можно откладывать отправку при непрерывных правках. */
const MAX_WAIT_MS = 5000;
const SAVE_RETRY_MIN_MS = 1500;
const SAVE_RETRY_MAX_MS = 30000;

function isTemporarySaveError(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return !!code && ['unavailable', 'deadline-exceeded', 'aborted', 'internal'].includes(code);
}
/** Сколько отпечатков «наших» версий хранить в черновике. */
const SENT_LIMIT = 24;
/** Сколько раз подряд можно пересесть на новую версию облака, если там лежит наша же запись. */
const REBASE_LIMIT = 3;
/** Сколько раз подряд можно попытаться автоматически слить правки с другим устройством. */
const MERGE_LIMIT = 3;
/** Сколько страховочных копий каждого вида оставлять. */
const RECOVERY_KEEP = 3;
const SAVED_TEXT = 'Прогресс сохранён в аккаунте';
type Draft = SaveRow & {
  userId: string;
  savedAt: number;
  sent: number[];
  lineage: string[];
  /** Версия, от которой начались эти правки — нужна для автослияния при восстановлении черновика. */
  base?: GameState;
};
type DraftCopy = { draft: Draft; key: string; raw: string; indexed?: true };
type RecoveryKind = 'recovery' | 'retired';
const lineageKey = (key: string, row: SaveRow & { savedAt: number }) =>
  `${key}/${row.savedAt}/${row.revision}/${fingerprint(row.state)}`;
/**
 * Отпечатки версии: как есть и в виде, в котором её вернёт облако
 * (облако чинит и дополняет игру при чтении, поэтому видимая версия может отличаться).
 */
function marks(state: GameState): number[] {
  const own = fingerprint(state);
  try {
    const stored = fingerprint(restoreBackup(JSON.stringify(state)));
    return stored === own ? [own] : [own, stored];
  } catch {
    return [own];
  }
}
export class AccountSave {
  private driver: SaveDriver;
  private storage: Storage;
  private userId: string;
  private cacheKey: string;
  private draftKey: string;
  private draftPrefix: string;
  private indexedDraft: AccountDraftStore | undefined;
  private indexedDraftRaw: string | undefined;
  private indexedDraftQueue = Promise.resolve();
  private draftAttempt = 0;
  /** Черновики, найденные при запуске: самый новый первым. После сохранения они убираются. */
  private copies: DraftCopy[] = [];
  private lineage: string[] = [];
  private deferredBoot = false;
  private bootRead: Promise<void> | null = null;
  private revision = 0;
  /** Версия, подтверждённая облаком последней — опорная точка для автослияния при конфликте. */
  private base: GameState | null = null;
  private confirmedBaseRevision: number | null = null;
  /** Отпечатки версий, про которые известно, что их записали мы (или они были в облаке до наших правок). */
  private sent: number[] = [];
  private dirty = false;
  private edit = 0;
  private firstDirtyAt = 0;
  private copyCounter = 0;
  /** Часы черновиков: только растут, даже если системное время сдвинули назад или две правки в одну миллисекунду. */
  private clock = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryDelay = SAVE_RETRY_MIN_MS;
  private active = true;
  private inFlight: Promise<void> | null = null;
  private readInFlight: Promise<void> | null = null;
  private readQueued = false;
  private snapshot: SaveSnapshot = {
    state: null,
    status: 'loading',
    message: '',
    remote: null,
    localSaved: true,
  };
  private listeners = new Set<(snapshot: SaveSnapshot) => void>();
  constructor(
    userId: string,
    driver: SaveDriver,
    storage: Storage,
    writerId = crypto.randomUUID(),
    indexedDraft = browserAccountDraftStore,
  ) {
    this.userId = userId;
    this.driver = driver;
    this.storage = storage;
    this.cacheKey = `play-your-life-account:${userId}:cache`;
    this.draftPrefix = `play-your-life-account:${userId}:draft:`;
    this.draftKey = this.draftPrefix + writerId;
    this.indexedDraft = indexedDraft;
  }
  get current() {
    return this.snapshot;
  }
  /** Номер облачной версии, которую движок считает последней известной. */
  get knownRevision() {
    return this.revision;
  }
  /** Есть изменения, которые ещё не подтверждены облаком. */
  get pending() {
    return (
      this.active &&
      this.snapshot.status !== 'conflict' &&
      (this.dirty || this.inFlight !== null)
    );
  }
  get pendingRecords() {
    return this.pending && this.base && this.snapshot.state ? pendingAccountRecords(this.snapshot.state, this.base) : [];
  }
  /** Другие активные локальные ветки: только для явной выгрузки на устройстве. */
  get alternateDraftBackups() {
    const current = this.snapshot.state;
    if (this.snapshot.status !== 'conflict' || !current) return [];
    const seen = new Set([canonical(current)]);
    return this.copies.flatMap(({ draft }) => {
      const content = canonical(draft.state);
      if (seen.has(content)) return [];
      seen.add(content);
      const { state, revision, savedAt } = draft;
      return [{ state, revision, savedAt }];
    });
  }
  subscribe(listener: (snapshot: SaveSnapshot) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(patch: Partial<SaveSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, ...(patch.status === 'saved' ? { syncedAt: Date.now() } : {}) };
    if (this.active) this.listeners.forEach((l) => l(this.snapshot));
  }
  private decode(raw: string | null): Draft | null {
    try {
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (
        d.userId !== this.userId || d.retired === true ||
        !Number.isInteger(d.revision) ||
        d.revision < 1 ||
        !Number.isFinite(d.savedAt)
      )
        return null;
      let base: GameState | undefined;
      if (d.base !== undefined) {
        try {
          const b = restoreBackup(JSON.stringify(d.base));
          if (b.profile.mode === 'personal') base = b;
        } catch { /* Без подтверждённой базы не трогаем ошибочные исторические награды. */ }
      }
      const state = restoreBackup(JSON.stringify(base ? repairTickTickHistoryDraft(d.state, base) : d.state));
      if (state.profile.mode !== 'personal') return null;
      const sent: number[] = Array.isArray(d.sent)
        ? d.sent.filter((n: unknown) => typeof n === 'number' && Number.isFinite(n))
        : [];
      return {
        userId: this.userId,
        state,
        revision: d.revision,
        savedAt: d.savedAt,
        sent: sent.slice(-SENT_LIMIT),
        lineage: Array.isArray(d.lineage) ? d.lineage.filter((v: unknown) => typeof v === 'string').slice(0, SENT_LIMIT) : [],
        base,
      };
    } catch {
      return null;
    }
  }
  private readCache() {
    try {
      return this.decode(this.storage.getItem(this.cacheKey));
    } catch {
      return null;
    }
  }
  /** Все читаемые черновики этого пользователя, самый новый первым. */
  private readDrafts(): DraftCopy[] {
    const copies: DraftCopy[] = [];
    try {
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (!key?.startsWith(this.draftPrefix))
          continue;
        const raw = this.storage.getItem(key),
          draft = this.decode(raw);
        if (draft && raw) copies.push({ draft, key, raw });
      }
    } catch {
      /* Cloud data remains available without local storage. */
    }
    return copies.sort((a, b) => b.draft.savedAt - a.draft.savedAt);
  }
  private async restoreIndexedDrafts(copies: DraftCopy[]) {
    try {
      const rows = await this.indexedDraft?.read(this.draftPrefix);
      for (const { key, raw } of rows ?? []) {
        if (!key.startsWith(this.draftPrefix)) continue;
        const draft = this.decode(raw);
        if (draft) copies.push({ draft, key, raw, indexed: true });
      }
    } catch {
      /* Недоступный резерв не мешает использовать localStorage или облако. */
    }
    return copies.sort((a, b) => b.draft.savedAt - a.draft.savedAt);
  }
  private persistDraft() {
    if (!this.snapshot.state) return;
    const attempt = ++this.draftAttempt;
    this.clock = Math.max(this.clock + 1, Date.now());
    const row = { state: this.snapshot.state, revision: this.revision, savedAt: this.clock };
    const text = JSON.stringify({
      ...row, userId: this.userId, sent: this.sent, lineage: this.lineage, base: this.base ?? undefined,
    });
    try {
      this.storage.setItem(this.draftKey, text);
      this.emit({ localSaved: true });
      return;
    } catch {
      /* Не хватило места: копия последнего облачного состояния менее ценна, чем неотправленные правки. */
    }
    try {
      this.storage.removeItem(this.cacheKey);
      this.storage.setItem(this.draftKey, text);
      this.emit({ localSaved: true });
    } catch {
      this.emit({ localSaved: false });
      if (!this.indexedDraft) return;
      const write = this.indexedDraft.put(this.draftKey, text).then(() => true, () => false);
      this.indexedDraftQueue = Promise.all([this.indexedDraftQueue, write]).then(([, stored]) => {
        if (!stored) return; // Оба хранилища недоступны; не скрываем предупреждение.
        this.indexedDraftRaw = text;
        if (this.active && this.draftAttempt === attempt)
          this.emit({ localSaved: true });
      });
    }
  }
  private cache(row: SaveRow) {
    try {
      const previous = this.readCache();
      if (!previous || previous.revision <= row.revision)
        this.storage.setItem(
          this.cacheKey,
          JSON.stringify({ ...row, userId: this.userId, savedAt: Date.now() }),
        );
    } catch {
      /* A confirmed cloud save is still durable without this cache. */
    }
  }
  /** Запоминает версию как «нашу»: если она окажется в облаке, это не чужая запись. */
  private remember(state: GameState) {
    for (const mark of marks(state))
      if (!this.sent.includes(mark)) this.sent.push(mark);
    if (this.sent.length > SENT_LIMIT)
      this.sent.splice(0, this.sent.length - SENT_LIMIT);
  }
  private known(row: SaveRow) {
    return this.sent.includes(fingerprint(row.state));
  }
  /** Принимает облачную строку как новую опорную точку: номер версии, копия, отпечатки. */
  private adopt(row: SaveRow) {
    this.revision = row.revision;
    this.base = row.state;
    this.confirmedBaseRevision = row.revision;
    this.cache(row);
    this.remember(row.state);
  }
  /**
   * Пробует слить три версии (общий предок + обе разошедшиеся правки) в одну и
   * проверяет результат так же строго, как перед обычной отправкой. При любой
   * проблеме возвращает null — тогда остаётся прежний путь, окно ручного выбора.
   */
  private tryAutoMerge(base: GameState, local: GameState, remote: SaveRow): GameState | null {
    try {
      const merged = mergeStates(base, local, remote.state);
      validateState(merged);
      return merged;
    } catch (error) {
      // Причина молча терялась и было невозможно понять, почему автослияние не
      // сработало в конкретном случае у игрока — само слияние бросило ошибку или
      // результат не прошёл validateState(). Теперь видно в консоли разработчика.
      console.error('Автослияние не удалось, показываю окно ручного выбора:', error);
      return null;
    }
  }
  /** Сохраняет прежнюю версию в отдельную копию; хранятся только самые свежие. */
  private keepRecovery(state: GameState | null, kind: RecoveryKind) {
    if (!state) return true;
    const prefix = `${this.cacheKey}:${kind}:`;
    try {
      this.storage.setItem(
        `${prefix}${Date.now()}-${++this.copyCounter}`,
        JSON.stringify(state),
      );
    } catch {
      return false;
    }
    try {
      const order = (key: string) =>
        key
          .slice(prefix.length)
          .split('-')
          .map((part) => Number(part) || 0);
      const keys: string[] = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key?.startsWith(prefix)) keys.push(key);
      }
      keys.sort((a, b) => {
        const [at, ac] = order(a),
          [bt, bc] = order(b);
        return at - bt || ac - bc;
      });
      for (const key of keys.slice(0, Math.max(0, keys.length - RECOVERY_KEEP)))
        this.storage.removeItem(key);
    } catch {
      /* Лишние копии не мешают работе. */
    }
    return true;
  }
  /** Старая ветка остаётся копией для восстановления, но больше не может отправиться автоматически. */
  private retireDraft(copy: DraftCopy) {
    // Без базы и отпечатков запись короче, чем действующий черновик. Сами данные
    // пользователя сохраняем из исходной записи без повторной миграции.
    const { userId, revision, savedAt, state } = JSON.parse(copy.raw);
    return JSON.stringify({ userId, revision, savedAt, state, retired: true });
  }
  private readLocalDraftRaw(key: string) {
    try { return this.storage.getItem(key); }
    catch { return null; }
  }
  private removeLocalDraft(key: string, raw: string) {
    try {
      if (this.storage.getItem(key) === raw) this.storage.removeItem(key);
      return true;
    } catch { return false; }
  }
  /** Сначала гасим старые ветки, затем убираем подтверждённый новый черновик. */
  private finishDraft(saved: GameState | null) {
    ++this.draftAttempt;
    const indexed = this.indexedDraft;
    const ownLocal = this.readLocalDraftRaw(this.draftKey);
    const [newest, ...older] = this.copies;
    this.copies = [];
    const savedContent = saved ? canonical(saved) : null;
    const failed: DraftCopy[] = [];
    const actions: Array<() => Promise<void>> = [];
    for (const copy of older) {
      const same = savedContent === canonical(copy.draft.state);
      if (copy.indexed) {
        if (!indexed) continue;
        actions.push(async () => {
          try {
            if (same) await indexed.removeIfUnchanged(copy.key, copy.raw);
            else await indexed.retireIfUnchanged(copy.key, copy.raw, this.retireDraft(copy));
          } catch { failed.push(copy); }
        });
        continue;
      }
      try { if (this.storage.getItem(copy.key) !== copy.raw) continue; }
      catch { failed.push(copy); continue; }
      if ((same || this.keepRecovery(copy.draft.state, 'retired')) && this.removeLocalDraft(copy.key, copy.raw)) continue;
      const retired = this.retireDraft(copy);
      try {
        if (this.storage.getItem(copy.key) === copy.raw) this.storage.setItem(copy.key, retired);
      } catch {
        if (!indexed) { failed.push(copy); continue; }
        actions.push(async () => {
          try {
            await indexed.put(`${this.cacheKey}:retired-indexed:${copy.draft.savedAt}:${copy.key.slice(this.draftPrefix.length)}`, retired);
            if (!this.removeLocalDraft(copy.key, copy.raw)) failed.push(copy);
          } catch { failed.push(copy); }
        });
      }
    }
    const keepUnretired = () => {
      if (!failed.length) return false;
      // Без долговечного карантина не оставляем старую ветку единственной
      // активной. Сохраняем обе исходные копии до явного восстановления.
      for (const copy of [newest, ...failed])
        if (copy && !this.copies.includes(copy)) this.copies.push(copy);
      return true;
    };
    const finishLocal = () => {
      if (newest && !newest.indexed) this.removeLocalDraft(newest.key, newest.raw);
      if (ownLocal !== null) this.removeLocalDraft(this.draftKey, ownLocal);
    };
    if (!indexed) {
      if (!keepUnretired()) finishLocal();
      return;
    }
    // Записи IndexedDB подтверждаются асинхронно. Новая правка может появиться
    // до конца очистки, поэтому каждое удаление сравнивает прочитанный снимок.
    this.indexedDraftQueue = this.indexedDraftQueue.then(async () => {
      const ownIndexed = this.indexedDraftRaw;
      for (const action of actions) await action();
      if (keepUnretired()) return;
      finishLocal();
      if (newest?.indexed)
        await indexed.removeIfUnchanged(newest.key, newest.raw).catch(() => undefined);
      if (ownIndexed !== undefined) {
        await indexed.removeIfUnchanged(this.draftKey, ownIndexed).catch(() => undefined);
        if (this.indexedDraftRaw === ownIndexed) this.indexedDraftRaw = undefined;
      }
    });
  }
  /** Без местной копии сначала читаем аккаунт. Пустую игру вручную не создаём. */
  async synchronize() {
    if (this.deferredBoot) return this.resumeDeferredBoot();
    if (!this.active || this.current.status === 'conflict') return;
    if (!this.current.state) {
      if (this.current.status === 'error') await this.start();
      return;
    }
    const sending = this.dirty || !!this.inFlight;
    await this.flush();
    if (sending && this.current.status === 'saved') await this.refresh();
  }

  /** Opt-in preview only: caller supplies a planner; cannot start a send. */
  async previewTaskConflict(plan: (input: ConflictPreviewInput) => TaskConflictPlan) {
    const { state: local, localSaved } = this.snapshot;
    const base = this.base, revision = this.revision, edit = this.edit;
    if (!this.active || !local || !base || !localSaved || !this.dirty || this.inFlight ||
        this.confirmedBaseRevision !== revision || this.deferredBoot || this.copies.length > 1) return null;
    let cloud: SaveRow | null;
    try { cloud = await this.driver.load(true); } catch { return null; }
    if (!cloud || !this.active || this.edit !== edit || this.snapshot.state !== local ||
        this.revision !== revision || this.base !== base || !this.snapshot.localSaved ||
        !this.dirty || this.inFlight || this.deferredBoot) return null;
    return plan(structuredClone({ base: { state: base, revision }, local, cloud }));
  }

  private isAncestor(copy: DraftCopy, recovered: Draft) {
    // Ключ автора уникален для запуска: localStorage и IndexedDB могут
    // содержать разные последовательные снимки одной открытой вкладки.
    return copy.key === this.copies[0]?.key || recovered.lineage.includes(lineageKey(copy.key, copy.draft));
  }
  private hasOtherDraft(recovered: Draft, remote?: SaveRow | null) {
    if (this.copies.length < 2) return false;
    const local = canonical(recovered.state), cloud = remote ? canonical(remote.state) : null;
    if (local === cloud) return false;
    const compatible = remote && ((recovered.base && canonical(recovered.base) === cloud) || this.known(remote));
    return this.copies.slice(1).some(copy => {
      const content = canonical(copy.draft.state);
      return content !== local && content !== cloud &&
        !(compatible && this.isAncestor(copy, recovered));
    });
  }
  private draftConflict(recovered: Draft, remote: SaveRow | null) {
    if (remote) this.cache(remote);
    this.dirty = false;
    this.revision = recovered.revision;
    this.emit({
      state: recovered.state, status: 'conflict', remote, localSaved: true,
      message: 'Найдено несколько разных черновиков. Автоматическая отправка остановлена.',
    });
  }
  private resumeDeferredBoot() {
    if (this.bootRead) return this.bootRead;
    if (!this.active || !this.deferredBoot) return Promise.resolve();
    this.bootRead = (async () => {
      try {
        const remote = await this.driver.load(true);
        if (!this.active || !remote) return;
        this.deferredBoot = false;
        const draft = this.copies[0]?.draft;
        await this.openRemote(remote, draft && this.dirty && this.snapshot.state
          ? { ...draft, state: this.snapshot.state } : draft ?? null);
      } catch {
        /* Живой обмен повторит только чтение при появлении связи. */
      } finally { this.bootRead = null; }
    })();
    return this.bootRead;
  }
  private async openRemote(remote: SaveRow, recovered: Draft | null) {
    if (recovered && this.hasOtherDraft(recovered, remote)) {
      this.draftConflict(recovered, remote);
      return;
    }
    if (!recovered) {
      this.adopt(remote);
      this.emit({
        state: remote.state,
        status: 'saved',
        message: SAVED_TEXT,
        remote: null,
      });
      return;
    }
    if (marks(recovered.state).includes(fingerprint(remote.state))) {
      this.adopt(remote);
      this.dirty = false;
      this.finishDraft(remote.state);
      this.emit({
        state: remote.state,
        status: 'saved',
        remote: null,
        message: SAVED_TEXT,
      });
      return;
    }
    this.dirty = true;
    this.emit({ state: recovered.state, status: 'pending', remote: null, localSaved: true });
    // Облако изменено другим устройством, только если там лежит не наша запись.
    if (recovered.revision !== remote.revision && !this.known(remote)) {
      // Если у черновика сохранилась общая точка отсчёта — пробуем слить правки
      // обоих устройств автоматически, как при обычном расхождении во время работы.
      const merged =
        recovered.base && this.tryAutoMerge(recovered.base, recovered.state, remote);
      if (merged) {
        this.adopt(remote);
        this.dirty = true;
        this.emit({
          state: merged,
          status: 'pending',
          message: 'Объединяем правки с обоих устройств…',
        });
        this.persistDraft();
        await this.flush();
        return;
      }
      this.cache(remote);
      this.emit({
        status: 'conflict',
        remote,
        message:
          'На другом устройстве сохранена более новая версия. Обе копии сохранены.',
      });
      return;
    }
    this.adopt(remote);
    this.emit({
      status: 'pending',
      message: 'Отправляем сохранённые изменения…',
    });
    this.persistDraft();
    await this.flush();
  }
  async start(create?: () => GameState) {
    if (!this.active || this.snapshot.state) return;
    const cache = this.readCache();
    const localDrafts = this.readDrafts();
    this.copies = this.indexedDraft ? await this.restoreIndexedDrafts(localDrafts) : localDrafts;
    if (!this.active) return;
    const newest = this.copies[0];
    const recovered = newest?.draft ?? null;
    if (this.snapshot.status === 'error')
      this.emit({ status: 'loading', message: 'Проверяем сохранение в облаке…' });
    this.clock = Math.max(this.clock, recovered?.savedAt ?? 0, cache?.savedAt ?? 0);
    this.sent = recovered ? [...recovered.sent] : [];
    this.lineage = newest ? [lineageKey(newest.key, newest.draft), ...newest.draft.lineage].slice(0, SENT_LIMIT) : [];
    this.dirty = false;
    try {
      let remote = await this.driver.load(!create);
      if (!this.active) return;
      if (!remote && recovered && this.hasOtherDraft(recovered)) {
        this.deferredBoot = true;
        this.draftConflict(recovered, null);
        return;
      }
      if (!remote) {
        const initial = recovered?.state ?? cache?.state ?? create?.();
        if (!initial || (!create && !recovered)) {
          this.emit({ status: 'error', message: 'В облаке нет игры, доступного черновика на устройстве тоже нет. Ничего не отправлено.' });
          return;
        }
        remote = await this.driver.create(initial);
      }
      if (this.active) await this.openRemote(remote, recovered);
    } catch (error) {
      if (!this.active) return;
      const local = recovered ?? cache;
      if (local) {
        this.revision = local.revision;
        this.base = recovered ? recovered.base ?? null : local.state;
        if (recovered && this.hasOtherDraft(recovered)) {
          this.deferredBoot = true;
          // Не выдаём потомков нашего собственного черновика за конфликт
          // только из-за пропавшей сети. До чтения облака запись всё равно закрыта.
          const different = this.copies.slice(1).some(copy =>
            canonical(copy.draft.state) !== canonical(recovered.state) &&
            !this.isAncestor(copy, recovered),
          );
          if (different) this.draftConflict(recovered, null);
          else {
            this.dirty = true;
            this.emit({ state: local.state, status: 'offline', message: saveError(error, true) });
          }
          return;
        }
        this.dirty = !!recovered;
        if (!recovered && cache) this.remember(cache.state);
        this.emit({
          state: local.state,
          status: 'offline',
          message: saveError(error, !!recovered),
        });
      } else this.emit({ status: 'error', message: saveError(error, false) });
    }
  }
  change(state: GameState) {
    if (
      !this.active ||
      this.snapshot.status === 'conflict' ||
      !this.snapshot.state
    )
      return;
    if (!this.dirty) this.firstDirtyAt = Date.now();
    this.edit++;
    this.dirty = true;
    this.emit({ state, status: 'pending', message: 'Сохраняем изменения…' });
    this.persistDraft();
    clearTimeout(this.timer);
    if (this.retryTimer !== undefined) return;
    const wait = Math.max(
      0,
      Math.min(DEBOUNCE_MS, this.firstDirtyAt + MAX_WAIT_MS - Date.now()),
    );
    this.timer = setTimeout(() => void this.flush(), wait);
  }
  private canRefresh() {
    return this.active && !this.dirty && !this.inFlight && this.snapshot.status !== 'conflict' && !!this.snapshot.state;
  }
  refresh(): Promise<void> {
    if (this.deferredBoot) return this.resumeDeferredBoot();
    if (!this.canRefresh()) return Promise.resolve();
    if (this.readInFlight) {
      this.readQueued = true;
      return this.readInFlight;
    }
    const read = async () => {
      try {
        do {
          this.readQueued = false;
          await this.readRemote();
        } while (this.readQueued && this.canRefresh());
      } finally {
        // Освобождаем слот в том же микрозадании, которое проверяет очередь.
        this.readInFlight = null;
      }
    };
    this.readInFlight = read();
    return this.readInFlight;
  }
  private async readRemote() {
    const requestedRevision = this.revision;
    try {
      const row = await this.driver.load();
      if (!this.canRefresh()) return;
      if (!row) {
        if (this.revision !== requestedRevision) return;
        this.emit({
          status: 'error',
          message:
            'Облачная игра недоступна. Скачайте локальную копию перед повторным подключением.',
        });
        return;
      }
      if (row.revision < this.revision) {
        if (this.revision !== requestedRevision) return;
        this.emit({ status: 'error', message: 'В облаке более старая версия. Скачайте копию с устройства.' });
        return;
      }
      if (row.revision > this.revision) {
        this.adopt(row);
        this.emit({
          state: row.state,
          status: 'saved',
          message: 'Загружен прогресс из аккаунта',
        });
      } else this.emit({ status: 'saved', message: SAVED_TEXT });
    } catch (error) {
      if (this.canRefresh() && this.revision === requestedRevision)
        this.emit({ status: 'offline', message: saveError(error, false) });
    }
  }
  private cancelRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }
  private scheduleRetry(error: unknown) {
    if (!this.active || !this.dirty || !isTemporarySaveError(error) || globalThis.navigator?.onLine === false) return 0;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(delay * 2, SAVE_RETRY_MAX_MS);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (globalThis.navigator?.onLine !== false) void this.flush();
    }, delay);
    return delay;
  }
  flush(): Promise<void> {
    if (this.deferredBoot) return this.resumeDeferredBoot();
    clearTimeout(this.timer);
    if (this.inFlight) return this.inFlight;
    if (!this.active || this.snapshot.status === 'conflict')
      return Promise.resolve();
    if (!this.dirty) return this.refresh();
    this.cancelRetry();
    this.inFlight = this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  retryRecord(record: PendingAccountRecord): Promise<void> {
    if (this.deferredBoot) return this.resumeDeferredBoot();
    if (this.inFlight) return this.inFlight;
    if (!this.pendingRecords.some(entry => entry.collection === record.collection && entry.id === record.id)) return Promise.resolve();
    clearTimeout(this.timer);
    this.cancelRetry();
    this.inFlight = this.run(record).finally(() => { this.inFlight = null; });
    return this.inFlight;
  }
  /** Шаг многошаговой записи: версия, которую мы вот-вот отправим или уже отправили. */
  private progress(step: SaveRow, committed: boolean) {
    if (!this.active) return false;
    const before = this.sent.length;
    this.remember(step.state);
    if (committed) this.revision = step.revision;
    // Отпечаток и номер версии должны пережить закрытие страницы посреди записи.
    if (committed || this.sent.length !== before) this.persistDraft();
    return true;
  }
  /** Облако подтвердило именно эту версию. */
  private confirm(row: SaveRow, edit: number) {
    this.adopt(row);
    if (edit === this.edit) {
      this.dirty = false;
      this.retryDelay = SAVE_RETRY_MIN_MS;
      this.finishDraft(row.state);
      this.emit({ status: 'saved', message: SAVED_TEXT, remote: null, localSaved: true });
    } else this.persistDraft();
  }
  private async run(record?: PendingAccountRecord) {
    let rebases = 0,
      merges = 0;
    while (
      this.active &&
      this.dirty &&
      this.snapshot.state &&
      this.snapshot.status !== 'conflict'
    ) {
      const local = this.snapshot.state,
        edit = this.edit,
        revision = this.revision;
      let state = local;
      if (record && this.base) {
        state = withPendingRecord(this.base, local, record);
        try { validateState(state); } catch {
          this.emit({ status: 'pending', message: 'Эта запись связана с другими правками. Для неё доступна общая отправка.' });
          return;
        }
      }
      const confirm = (row: SaveRow) => {
        if (state === local || fingerprint(local) === fingerprint(row.state)) this.confirm(row, edit);
        else {
          this.adopt(row);
          this.persistDraft();
          this.emit({ status: 'pending', syncedAt: Date.now(), message: 'Запись отправлена. Остальные изменения в очереди.' });
        }
      };
      // Отпечаток записывается до отправки: потерянный ответ не должен выглядеть как чужая запись.
      this.remember(state);
      this.persistDraft();
      this.emit({ status: 'saving', message: 'Сохраняем в аккаунте…' });
      try {
        const row = await this.driver.save(state, revision, (step, committed) =>
          this.progress(step, committed),
        );
        if (!this.active) return;
        if (row) {
          confirm(row);
          if (record) return;
          continue;
        }
        const remote = await this.driver.load();
        if (!this.active) return;
        if (remote && marks(state).includes(fingerprint(remote.state))) {
          // Запись дошла, а ответ потерялся: в облаке уже именно эта версия.
          confirm(remote);
          if (record) return;
          continue;
        }
        if (remote && this.known(remote) && rebases < REBASE_LIMIT) {
          // В облаке наша прежняя запись: продолжаем поверх неё, ничего чужого не затираем.
          rebases++;
          this.adopt(remote);
          continue;
        }
        if (remote && this.base && merges < MERGE_LIMIT) {
          // Облако действительно изменило другое устройство — пробуем слить правки,
          // а не сразу останавливаться и спрашивать игрока.
          const merged = this.tryAutoMerge(this.base, local, remote);
          if (merged) {
            merges++;
            this.adopt(remote);
            this.emit({ state: merged, status: 'saving', message: 'Сохраняем в аккаунте…' });
            this.persistDraft();
            continue;
          }
        }
        this.emit({
          status: 'conflict',
          remote,
          message:
            'Прогресс изменён на другом устройстве. Ваши изменения не перезаписаны.',
        });
        this.persistDraft();
        return;
      } catch (error) {
        if (this.active) {
          this.persistDraft();
          // При ручной отправке одной записи не расширяем повтор на всю очередь.
          const retry = record ? 0 : this.scheduleRetry(error);
          const message = saveError(error, this.dirty);
          this.emit({ status: 'offline', message: retry ? `${message} Повторим автоматически.` : message });
        }
        return;
      }
    }
  }
  async chooseRemote(backupDownloaded = false) {
    const remote = this.snapshot.remote;
    if (!remote)
      throw new Error('Облачная версия недоступна. Повторите загрузку.');
    if (!this.keepRecovery(this.snapshot.state, 'recovery') && !backupDownloaded)
      throw new Error('Сначала скачайте резервную копию своих изменений.');
    this.sent = [];
    this.lineage = [];
    this.adopt(remote);
    this.dirty = false;
    this.finishDraft(remote.state);
    this.emit({
      state: remote.state,
      status: 'saved',
      remote: null,
      message: 'Открыта облачная версия. Предыдущая копия сохранена.',
    });
  }
  async chooseLocal() {
    await this.finishConflict(this.snapshot.state);
  }

  async chooseFields(fromCloud: ReadonlySet<string>) {
    const local = this.snapshot.state;
    const remote = this.snapshot.remote;
    if (!local || !remote) throw new Error('Для сравнения нужны обе версии игры.');
    const candidate = resolveAccountFields(local, remote.state, fromCloud);
    validateState(candidate);
    if (!this.keepRecovery(local, 'recovery') || !this.keepRecovery(remote.state, 'recovery')) {
      throw new Error('Не удалось сохранить обе страховочные копии. Освободи место в браузере.');
    }
    await this.finishConflict(candidate);
  }

  private async finishConflict(state: GameState | null) {
    const remote = this.snapshot.remote;
    if (!remote || !state)
      throw new Error('Облачная версия недоступна. Повторите загрузку.');
    // Облачная версия будет заменена: оставляем её копию на случай, если выбор окажется ошибкой.
    this.keepRecovery(remote.state, 'recovery');
    this.adopt(remote);
    // `adopt()` для записи поверх нужен только номер версии — отброшенная игроком
    // облачная версия не должна становиться опорной точкой для будущих автослияний
    // (иначе её накопительные поля, например xp, снова примешаются к локальным при
    // следующем конфликте, хотя игрок уже явно отказался от этой версии). Опорная
    // точка — само сохраняемое сейчас состояние устройства.
    this.base = state;
    this.confirmedBaseRevision = null;
    this.dirty = true;
    this.emit({
      state,
      status: 'pending',
      remote: null,
      message: 'Сохраняем выбранную версию…',
    });
    this.persistDraft();
    await this.flush();
  }
  dispose() {
    this.active = false;
    clearTimeout(this.timer);
    this.cancelRetry();
    this.listeners.clear();
  }
}
