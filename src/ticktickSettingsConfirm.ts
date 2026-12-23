import { canonical } from './stateFingerprint.ts';
import { validateTickTickSettings } from './ticktickSettings.ts';
import type { TickTickSettings } from './ticktickSettings.ts';

/** Запись с потерянным ответом считается успешной только после подтверждения того же содержимого. */
export async function confirmTickTickSettings(
  desired: TickTickSettings,
  write: () => Promise<unknown>,
  read: () => Promise<unknown>,
): Promise<TickTickSettings> {
  const submitted = validateTickTickSettings(desired);
  try {
    return validateTickTickSettings(await write());
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    // После сетевого сбоя или конфликта ревизий не повторяем запись вслепую.
    if (!(error instanceof TypeError || name === 'TimeoutError' || name === 'AbortError' ||
      (error instanceof Error && /\((409|5\d\d)\)$/.test(error.message)))) throw error;
    try {
      const confirmed = validateTickTickSettings(await read());
      if (confirmed.revision > submitted.revision &&
        canonical({ ...confirmed, revision: 0 }) === canonical({ ...submitted, revision: 0 })) return confirmed;
    } catch { /* Сеть ещё недоступна: сохраняем исходную ошибку и черновик. */ }
    throw error;
  }
}
