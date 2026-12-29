import { useState } from 'react';
import type { GameState } from '../game';
import { backupText, stateStorageKey, recoveryStorageKey } from '../backup';

function download(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Export and local-data controls. Remote account deletion deliberately needs re-authentication. */
export default function AccountDataControls({ state, ownerId, onDeleted }: { state: GameState; ownerId: string; onDeleted?: () => void }) {
  const [message, setMessage] = useState('');
  const exportData = () => {
    download(backupText(state), `play-your-life-export-${new Date().toISOString().slice(0, 10)}.json`);
    setMessage('Экспорт скачан. Храни файл в безопасном месте.');
  };
  const clearDeviceData = async () => {
    if (!window.confirm('Удалить все локальные данные PLAY YOUR LIFE на этом устройстве? Сначала скачай экспорт.')) return;
    if (!window.confirm('Подтвердить очистку? Это действие нельзя отменить без резервной копии.')) return;
    const keys = [stateStorageKey, recoveryStorageKey, `play-your-life-account:${ownerId}:recovery`, `pyl-navigation-scroll:${ownerId}`, `pyl-attachments:${ownerId}`];
    keys.forEach(key => { try { localStorage.removeItem(key); } catch { /* storage may be unavailable */ } });
    try {
      const databases = await indexedDB.databases?.() ?? [];
      await Promise.all(databases.filter(db => db.name?.includes('play-your-life') || db.name?.includes('pyl')).map(db => db.name ? new Promise<void>(resolve => { const request = indexedDB.deleteDatabase(db.name!); request.onsuccess = request.onerror = request.onblocked = () => resolve(); }) : Promise.resolve()));
    } catch { /* IndexedDB is optional */ }
    setMessage('Локальные данные очищены. Облачные данные аккаунта не удалялись.');
    onDeleted?.();
  };
  return <section className="panel profile-data-controls" aria-label="Экспорт и удаление данных">
    <h2>Экспорт и данные</h2>
    <p>Скачай полную копию задач, проектов, XP и настроек перед переносом на другое устройство.</p>
    <div className="backup-actions">
      <button type="button" className="secondary-button" onClick={exportData}>Экспортировать все данные</button>
      <button type="button" className="text-button danger-button" onClick={() => void clearDeviceData()}>Очистить данные на устройстве</button>
    </div>
    <small>Очистка удаляет только локальный кэш и черновики. Для удаления облачного аккаунта сначала экспортируй данные и обратись в поддержку, чтобы пройти повторную проверку личности.</small>
    {message && <p role="status">{message}</p>}
  </section>;
}
