import type { AccountSave } from './accountPersistence.ts';
import type { GameState } from './game.ts';

export type SyncAccount = Pick<AccountSave, 'current' | 'pending' | 'flush'>;

export async function confirmedGame(account: SyncAccount) {
  await account.flush();
  const { state, status } = account.current;
  if (!state || status !== 'saved' || account.pending)
    throw new Error('Обмен с TickTick отложен. Сначала синхронизируйте игру с аккаунтом.');
  return state;
}

// GET списка и GET конкретной задачи могут занять несколько секунд.
// При смене версии между чтением и записью нужен новый цикл с обеими свежими копиями.
export function guardTickTickWrites(
  state: GameState,
  current: () => GameState | null,
  revision: number | undefined,
  readRevision: () => Promise<number>,
) {
  return async () => {
    if ((revision !== undefined && await readRevision() !== revision) || current() !== state)
      throw new DOMException('Данные изменились во время обмена. Повторите синхронизацию.', 'AbortError');
  };
}
