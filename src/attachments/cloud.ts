import { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction } from 'firebase/firestore';
import { auth, database } from '../firebaseClient.ts';
import { DriveError, noAccess, OneDrive, planFolders, signedOut, system } from './drive.ts';
import type { Binding, Meta, Session, Sphere } from './drive.ts';

const current = () => auth.currentUser?.uid;
const collectionFor = (uid: string) => collection(database, 'players', uid, 'attachments');
export function watch(uid: string, receive: (items: Meta[]) => void, error: () => void) {
  return onSnapshot(collectionFor(uid), snapshot => {
    if (current() === uid) receive(snapshot.docs.map(row => row.data() as Meta).filter(m => m.id && m.name));
  }, error);
}
export function publish(uid: string, meta: Meta) {
  const ref = doc(collectionFor(uid), meta.id);
  return runTransaction(database, async tx => {
    const old = (await tx.get(ref)).data() as Meta | undefined;
    if (current() !== uid) throw new DriveError(401, signedOut);
    if (old?.itemId && !meta.itemId && old.checksum === meta.checksum) return;
    if (old && (old.checksum !== meta.checksum || (old.itemId && old.itemId !== meta.itemId)))
      throw new DriveError(409, 'Для вложения уже есть другая версия. Локальная копия сохранена.');
    if (old?.status === 'archived' || (old && old.status === meta.status && old.eTag === meta.eTag && old.sphere === meta.sphere)) return;
    tx.set(ref, meta);
  });
}
export async function reader(uid: string, session: Session, signal: AbortSignal) {
  const graph = new OneDrive(uid, session, current, signal);
  const { root, driveId } = await graph.probe();
  const catalog = (await getDocFromServer(doc(database, 'players', uid, 'attachmentSettings', 'catalog'))).data();
  signal.throwIfAborted();
  if (current() !== uid || catalog?.rootId !== root.id || catalog.driveId !== driveId) throw new DriveError(403, noAccess);
  return graph;
}
export async function prepare(uid: string, session: Session, spheres: Sphere[], signal: AbortSignal) {
  const graph = new OneDrive(uid, session, current, signal);
  const { root, driveId } = await graph.probe();
  // Бронируем номера до POST. Вторая вкладка или устройство получит те же имена.
  const ref = doc(database, 'players', uid, 'attachmentSettings', 'catalog');
  const bindings = await runTransaction(database, async tx => {
    const snapshot = (await tx.get(ref)).data();
    signal.throwIfAborted();
    if (current() !== uid || (snapshot && (snapshot.driveId !== driveId || snapshot.rootId !== root.id)))
      throw new DriveError(403, noAccess);
    const rows = planFolders(snapshot?.rows ?? [], spheres);
    if (JSON.stringify(snapshot?.rows) !== JSON.stringify(rows)) tx.set(ref, { rootId: root.id, driveId, rows });
    return rows;
  });
  const folders = await graph.prepare(bindings);
  await runTransaction(database, async tx => {
    const snapshot = (await tx.get(ref)).data();
    signal.throwIfAborted();
    if (current() !== uid || snapshot?.driveId !== driveId || snapshot?.rootId !== root.id) throw new DriveError(403, noAccess);
    const rows: Binding[] = snapshot.rows.map((row: Binding) => {
      const folder = folders.get(row.id);
      if (!folder || row.archived) return row;
      if (row.folderId && row.folderId !== folder.id) throw new DriveError(409, 'Изменилась папка сферы.');
      return { ...row, folderId: folder.id };
    });
    if (JSON.stringify(snapshot.rows) !== JSON.stringify(rows)) tx.update(ref, { rows });
  });
  const retired = bindings.filter(b => b.archived && b.folderId);
  if (retired.length) {
    for (const row of (await getDocsFromServer(collectionFor(uid))).docs) {
      const meta = row.data() as Meta;
      const previous = retired.find(b => b.id === meta.sphere);
      if (previous && meta.status === 'synced') {
        const moved = await graph.archive(meta, previous.folderId, folders.get(system[3])!);
        await publish(uid, moved);
      }
    }
  }
  return { graph, folders };
}
