import { migrateAttachments } from './attachments/migration.ts';
import { canonical } from './stateFingerprint.ts';
import {
  deleteDoc,
  doc,
  getDocFromServer as readStream,
  runTransaction,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import type { DocumentReference, Firestore } from "firebase/firestore";
import { revisionConflictOnDenial } from './revisionConflict.ts';
import {
  assembleFromCloud,
  cloudWrites,
  historyDocumentId,
  isCloudForm,
  matchesMonth,
  splitForCloud,
  unusedImages,
} from "./cloudSplit.ts";
import type { CloudSplit } from "./cloudSplit.ts";
import type { Event } from "./game.ts";
import { restoreBackup } from "./backup.ts";
import type { GameState } from "./game.ts";
import { newAccountGame } from "./accountGame.ts";
import {
  economyRecords,
  recordChanges,
  recordIncome,
  stageRewards,
} from "./questEconomy.ts";
import type { EconomyRecords } from "./questEconomy.ts";
import { validateState } from "./stateValidation.ts";
import type { SaveDriver, SaveProgress, SaveRow } from "./accountPersistence.ts";
function decode(data: Record<string, unknown>): SaveRow {
  if (!Number.isSafeInteger(data.revision) || Number(data.revision) < 1)
    throw new Error("Некорректная версия сохранения.");
  const state = restoreBackup(JSON.stringify(data.state));
  if (state.profile.mode !== "personal")
    throw new Error("Некорректный тип игры.");
  return { state, revision: Number(data.revision) };
}
/** Готовит основной документ: полная игра делится, облачная форма проходит как есть. */
function clean(state: GameState, now = new Date()) {
  if (state.profile.mode !== "personal")
    throw new Error("В аккаунте сохраняется только личная игра.");
  validateState(state);
  if (state.quests.some(q => q.details?.attachments?.some(a => a.url.startsWith('data:'))))
    throw new Error('Перед отправкой нужно перенести старые вложения в защищённый кэш.');
  const stored = splitForCloud(state, now).stored;
  validateState(stored);
  const result = JSON.parse(JSON.stringify(stored));
  if (new TextEncoder().encode(JSON.stringify(result)).length > 800000)
    throw new Error("Сохранение слишком большое. Скачайте резервную копию.");
  return result;
}
/**
 * Жёсткий предел Firestore — 1 048 576 байт на документ. `clean()` выше проверяет
 * только `state`, а в документ уходят ещё `economyRecords`/`rewardProofs` —
 * карта, которая растёт с каждой новой задачей/привычкой и сейчас никогда не
 * уменьшается (решение, что с этим делать, требует отдельной, аккуратной правки
 * `firestore.rules`: это единственная защита от повторной выплаты уже
 * начисленной награды, её нельзя просто обрезать). До такой правки — хотя бы
 * понятная ошибка здесь, а не непонятный отказ Firestore у предела документа.
 */
export const DOCUMENT_SIZE_LIMIT = 950000;
export function assertDocumentFits(payload: Record<string, unknown>) {
  const size = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (size > DOCUMENT_SIZE_LIMIT)
    throw new Error(
      "Сохранение в аккаунте выросло до предела Firestore (учёт наград за много лет использования). Скачайте резервную копию и сообщите об этом — часть истории нужно будет перенести в архив отдельной доработкой.",
    );
}
export function firebaseSave(database: Firestore, userId: string, preferHttps = false): SaveDriver {
  // При недоступности Listen используем серверное чтение SDK через BatchGet.
  // Нет чтения из кеша, обхода правил или подмены ошибки пустой игрой.
  async function getDocFromServer(target: DocumentReference, direct = false) {
    if (!preferHttps && !direct) {
      try {
        return await readStream(target);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error &&
          (error.code === 'unavailable' || error.code === 'deadline-exceeded'))) throw error;
      }
    }
    const result = await runTransaction(database, tx => tx.get(target), { maxAttempts: 2 });
    preferHttps = true;
    return result;
  }
  const ref = doc(database, "players", userId);
  const historyRef = (month: string, signature?: string) =>
    doc(
      database,
      "players",
      userId,
      "history",
      signature ? historyDocumentId(month, signature) : month,
    );
  const imageRef = (id: string) => doc(database, "players", userId, "images", id);
  // Архивные месяцы и обложки не меняются без смены подписи, поэтому их можно не перечитывать.
  const monthCache = new Map<string, Event[]>();
  const imageCache = new Map<string, string>();
  /** Собирает полную игру из основного документа, архива и обложек. */
  async function assemble(row: SaveRow): Promise<SaveRow> {
    const stored = row.state;
    if (!isCloudForm(stored)) return row;
    const history: Record<string, Event[]> = {};
    const images: Record<string, string> = {};
    await Promise.all([
      ...Object.entries(stored.historyIndex ?? {}).map(async ([month, signature]) => {
        const cached = monthCache.get(month);
        if (cached && matchesMonth(cached, signature)) {
          history[month] = cached;
          return;
        }
        let snapshot = await getDocFromServer(historyRef(month, signature));
        // Старые аккаунты используют изменяемый путь YYYY-MM; читаем его до их следующего save.
        if (!snapshot.exists()) snapshot = await getDocFromServer(historyRef(month));
        const events = snapshot.exists() ? snapshot.data().events : undefined;
        if (Array.isArray(events)) {
          history[month] = events as Event[];
          monthCache.set(month, events as Event[]);
        }
      }),
      ...Object.values(stored.imageRefs ?? {}).map(async (id) => {
        const cached = imageCache.get(id);
        if (cached) {
          images[id] = cached;
          return;
        }
        const snapshot = await getDocFromServer(imageRef(id));
        const data = snapshot.exists() ? snapshot.data().data : undefined;
        if (typeof data === "string") {
          images[id] = data;
          imageCache.set(id, data);
        }
      }),
    ]);
    // Полная игра проходит ту же проверку, что резервная копия.
    const full = restoreBackup(JSON.stringify(assembleFromCloud(stored, history, images)));
    return { state: full, revision: row.revision };
  }
  /** Записывает архив и обложки до основного документа, который на них ссылается. */
  async function upload(parts: CloudSplit[], previous: GameState | null) {
    const writes: Promise<unknown>[] = [];
    const months = new Set<string>(), images = new Set<string>();
    for (const part of parts) {
      const changed = cloudWrites(part, previous);
      for (const month of changed.months) {
        if (months.has(month)) continue;
        months.add(month);
        const events = JSON.parse(JSON.stringify(part.history[month])) as Event[];
        const signature = part.stored.historyIndex?.[month];
        if (!signature)
          throw new Error(`Не найдена подпись архива за ${month}.`);
        writes.push(
          (async () => {
            const ref = historyRef(month, signature);
            const serialized = canonical(events);
            const existing = await getDocFromServer(ref);
            if (existing.exists()) {
              if (canonical(existing.data().events) !== serialized)
                throw new Error(`Архив за ${month} уже существует с другим содержимым.`);
              monthCache.set(month, events);
              return;
            }
            try {
              await setDoc(ref, { events, updatedAt: serverTimestamp() });
            } catch (error) {
              // Другой клиент мог одновременно создать ту же неизменяемую версию.
              const raced = await getDocFromServer(ref);
              if (
                !raced.exists() ||
                canonical(raced.data().events) !== serialized
              )
                throw error;
            }
            monthCache.set(month, events);
          })(),
        );
      }
      for (const id of changed.images) {
        if (images.has(id)) continue;
        images.add(id);
        const data = part.images[id];
        writes.push(
          setDoc(imageRef(id), { data, updatedAt: serverTimestamp() }).then(
            () => imageCache.set(id, data),
          ),
        );
      }
    }
    await Promise.all(writes);
  }
  return {
    async load(direct = false) {
      const snapshot = await getDocFromServer(ref, direct);
      return snapshot.exists() ? assemble(decode(snapshot.data())) : null;
    },
    async create(state) {
      const now = new Date();
      const existing = await getDocFromServer(ref);
      if (existing.exists()) return assemble(decode(existing.data()));
      // Правила разрешают создание документа только при xp=0 и coins=0 (иначе игру
      // можно было бы начать не с нуля). Если игрок успел что-то сделать до первой
      // синхронизации (например, сразу после регистрации выполнил задачу), в state
      // уже есть прогресс — тогда создаём аккаунт с пустой игрой, как при обычной
      // регистрации, и сразу переносим реальный прогресс обычным save(), который
      // проверяет каждую награду доказательством, как и при обычной игре.
      const blank: GameState = {
        ...newAccountGame(state.profile.name),
        profile: state.profile,
      };
      await upload([splitForCloud(blank, now)], null);
      const row = await runTransaction(database, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (snapshot.exists()) return decode(snapshot.data());
        transaction.set(ref, {
          state: clean(blank, now),
          revision: 1,
          updatedAt: serverTimestamp(),
        });
        return { state: blank, revision: 1 };
      });
      if (row.state !== blank) return assemble(row);
      return (await this.save(state, row.revision)) ?? row;
    },
    async save(state, revision, progress?: SaveProgress) {
      state = {
        ...state,
        quests: state.quests.map((q) => ({
          ...q,
          ownerId: q.ownerId === "local" || !q.ownerId ? userId : q.ownerId,
        })),
        habits: state.habits?.map((h) => ({
          ...h,
          ownerId: h.ownerId === "local" ? userId : h.ownerId,
        })),
        habitCompletions: state.habitCompletions?.map((c) => ({
          ...c,
          ownerId: c.ownerId === "local" ? userId : c.ownerId,
        })),
        coinTransactions: state.coinTransactions?.map((t) => ({
          ...t,
          userId: t.userId === "local" || !t.userId ? userId : t.userId,
        })),
      };
      const now = new Date();
      validateState(state);
      state = await migrateAttachments(state, userId);
      clean(state, now);
      for (const q of state.quests)
        if (q.ownerId && q.ownerId !== userId)
          throw new Error("Задача принадлежит другому пользователю.");
      for (const h of state.habits ?? [])
        if (h.ownerId !== userId)
          throw new Error("Привычка принадлежит другому пользователю.");
      const initial = await getDocFromServer(ref);
      if (!initial.exists() || initial.data().revision !== revision)
        return null;
      const before = await migrateAttachments(decode(initial.data()).state, userId);
      // Архив и обложки текущей игры (и прежней полной формы при первой миграции)
      // записываются до любого коммита, который может на них сослаться.
      const finalPart = splitForCloud(state, now);
      await upload(
        isCloudForm(before) ? [finalPart] : [finalPart, splitForCloud(before, now)],
        isCloudForm(before) ? before : null,
      );
      const uploadedImages = [
        ...Object.values(before.imageRefs ?? {}),
        ...Object.keys(finalPart.images),
        ...(isCloudForm(before) ? [] : Object.keys(splitForCloud(before, now).images)),
      ];
      let records: EconomyRecords = initial.data().economyRecords ?? {};
      let currentRevision = revision;
      let lastCommittedState: GameState | null = null;
      const active = structuredClone(state);
      active.quests = active.quests.map((q) => {
        const old = before.quests.find((item) => item.id === q.id);
        // Завершённые до импорта записи не получают награду. Новое определение
        // сразу блокирует повторную выплату (создание record не даёт доход).
        const historical = q.tickTickHistoryImported === true && q.rewardClaimed === true && q.rewardLocked === true &&
          q.rewardCoins === 0 && !q.virtualRewardId && Boolean(q.rewardClaimedAt);
        return records[`quest:${q.id}`] || (!old && historical)
          ? q
          : (old ?? {
              ...q,
              done: false,
              rewardClaimed: false,
              rewardClaimedAt: undefined,
              completedAt: undefined,
              currentValue: 0,
              rewardLocked: false,
            });
      });
      active.habitCompletions = active.habitCompletions?.filter(
        (c) => !!records[`habit:${c.habitId}`],
      );
      active.habits = active.habits?.map((h) =>
        records[`habit:${h.id}`] ? h : { ...h, rewardLocked: false },
      );
      const definitions = economyRecords(active, records);
      const seed = { ...records };
      for (const [id, definition] of Object.entries(definitions))
        if (!records[id]) seed[id] = definition;
      async function commit(
        nextRecords: EconomyRecords,
        savedState: GameState,
      ) {
        const expected = currentRevision;
        const changes = recordChanges(records, nextRecords);
        const rewardProofs: Record<
          string,
          {
            sourceIndex: number;
            receiptIndex: number;
            completionIndex?: number;
            claimDay?: string;
          }
        > = {};
        for (const id of changes) {
          const old = records[id],
            next = nextRecords[id];
          if (!old) continue;
          if (next.type === "quest" && !old.completed && next.completed) {
            rewardProofs[id] = {
              sourceIndex: savedState.quests.findIndex(
                (q) => `quest:${q.id}` === id,
              ),
              receiptIndex: (savedState.coinTransactions ?? []).findIndex(
                (t) => t.transactionId === id,
              ),
            };
          }
          if (next.type === "habit") {
            const day = Object.keys(next.claims).find(
              (day) => !old.claims[day],
            );
            if (day !== undefined) {
              const completionIndex = (
                savedState.habitCompletions ?? []
              ).findIndex(
                (c) =>
                  `habit:${c.habitId}` === id && c.dayOrdinal === Number(day),
              );
              const completion = savedState.habitCompletions?.[completionIndex];
              rewardProofs[id] = {
                sourceIndex: (savedState.habits ?? []).findIndex(
                  (h) => `habit:${h.id}` === id,
                ),
                completionIndex,
                claimDay: day,
                receiptIndex: (savedState.coinTransactions ?? []).findIndex(
                  (t) => t.transactionId === completion?.id,
                ),
              };
            }
          }
        }
        if (progress?.({ state: savedState, revision: expected + 1 }, false) === false)
          throw new Error("Сохранение остановлено: игру закрыли.");
        const cleanState = clean(savedState, now);
        assertDocumentFits({
          state: cleanState,
          rewardProofs,
          economyRecords: nextRecords,
          recordChanges: changes,
          revision: expected + 1,
        });
        const row = await revisionConflictOnDenial(() => runTransaction(database, async (transaction) => {
          const snapshot = await transaction.get(ref);
          if (!snapshot.exists() || snapshot.data().revision !== expected)
            return null;
          transaction.update(ref, {
            state: cleanState,
            rewardProofs,
            economyRecords: nextRecords,
            recordChanges: changes,
            revision: expected + 1,
            updatedAt: serverTimestamp(),
          });
          return expected + 1;
        }), expected, async () => {
          const current = await getDocFromServer(ref);
          return current.exists() ? current.data().revision : undefined;
        });
        if (row === null) return false;
        currentRevision = row;
        records = nextRecords;
        lastCommittedState = savedState;
        // Запись идёт несколькими коммитами: после каждого сообщаем, что облако уже изменилось,
        // чтобы при обрыве связи это не выглядело как правка с другого устройства.
        progress?.({ state: savedState, revision: row }, true);
        return true;
      }
      // Keep each reward transaction within the Security Rules expression limit.
      // Split migration and offline queues without dropping any queued action.
      const seeds = recordChanges(records, seed);
      for (let i = 0; i < seeds.length; i += 1) {
        const chunk = { ...records };
        for (const id of seeds.slice(i, i + 1)) chunk[id] = seed[id];
        if (!(await commit(chunk, before))) return null;
      }
      const wanted = economyRecords(state, records);
      // An unlocked reward can be edited before its first completion; approve the new definition first.
      const edits = Object.keys(wanted).filter(
        (id) =>
          records[id] &&
          !records[id].locked &&
          (wanted[id].coins !== records[id].coins ||
            wanted[id].xp !== records[id].xp ||
            wanted[id].sphere !== records[id].sphere ||
            wanted[id].item !== records[id].item),
      );
      for (let i = 0; i < edits.length; i += 1) {
        const chunk = { ...records };
        for (const id of edits.slice(i, i + 1))
          chunk[id] = {
            ...records[id],
            coins: wanted[id].coins,
            xp: wanted[id].xp,
            sphere: wanted[id].sphere,
            item: wanted[id].item,
          };
        if (!(await commit(chunk, before))) return null;
      }
      const approvedIncome = Object.entries(wanted).reduce(
        (sum, [id, r]) => sum + recordIncome(records[id], r),
        0,
      );
      if (state.coins > before.coins + approvedIncome)
        throw new Error("Баланс не соответствует однократным наградам.");
      let changes = recordChanges(records, wanted);
      while (changes.length) {
        const chunk = { ...records };
        for (const id of changes.slice(0, 1)) {
          const old = records[id],
            next = wanted[id];
          if (next.type === "habit") {
            const added = Object.keys(next.claims).filter(
              (day) => !old.claims[day],
            );
            const claims = { ...old.claims };
            if (added.length) claims[added[0]] = true;
            chunk[id] = { ...next, claims };
          } else chunk[id] = next;
        }
        if (!(await commit(chunk, stageRewards(state, chunk, wanted))))
          return null;
        changes = recordChanges(records, wanted);
      }
      // Also save non-economic changes (planning, rooms, profile) when no record changed.
      const storedForm = (value: GameState | null) =>
        value && JSON.stringify(splitForCloud(value, now).stored);
      if (
        storedForm(lastCommittedState) !== storedForm(state) &&
        !(await commit(records, state))
      )
        return null;
      // Обложки, которые больше не нужны, удаляются после успешного сохранения.
      await Promise.all(
        unusedImages(uploadedImages, finalPart.stored).map((id) =>
          deleteDoc(imageRef(id))
            .then(() => imageCache.delete(id))
            .catch(() => undefined),
        ),
      );
      return { state, revision: currentRevision };
    },
  };
}
