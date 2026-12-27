import type { GameState } from '../game.ts';
import { checksum } from './drive.ts';
import { cache, prefix, stage, type Store } from './queue.ts';

// В старых сохранениях URL мог содержать сам файл. Перенос выполняется до первой записи,
// повторный импорт адресует тот же объект. При ошибке исходная игра остаётся нетронутой.
export async function migrateAttachments(state: GameState, uid: string, store: Store = cache) {
  if (!state.quests.some(q => q.details?.attachments?.some(a => a.url.startsWith('data:')))) return state;
  const quests = [];
  for (const q of state.quests) {
    const list = q.details?.attachments;
    if (!list?.some(a => a.url.startsWith('data:'))) { quests.push(q); continue; }
    if (q.ownerId && q.ownerId !== uid && q.ownerId !== 'local') throw new Error('Вложение другого владельца.');
    const details = { ...q.details };
    const attachments = [];
    let coverImage = q.coverImage;
    for (const a of list) {
      if (!a.url.startsWith('data:')) { attachments.push(a); continue; }
      const [header, data] = a.url.split(',');
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const digest = await checksum(bytes.buffer);
      const id = 'legacy-' + await checksum(new TextEncoder().encode(JSON.stringify([a.id, digest])).buffer);
      if (!(await store.jobs(uid)).some(j => j.meta.id === id && j.meta.checksum === digest))
        await stage(uid, { kind: 'task', key: q.id, sphere: q.sphere },
          new File([bytes], a.name, { type: header.slice(5).split(';')[0] }), id, store);
      attachments.push({ id, name: a.name, size: bytes.length, type: a.type, url: prefix + id });
      if (coverImage === a.url) { coverImage = undefined; details.coverAttachmentId = id; }
    }
    quests.push({ ...q, details: { ...details, attachments }, coverImage });
  }
  return { ...state, quests };
}
