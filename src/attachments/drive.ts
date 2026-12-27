export const rootName = '01. PLAY YOUR LIFE';
export const scope = 'Files.ReadWrite.AppFolder';
export const noAccess = 'OneDrive ограничен папкой приложения. Нет подтверждённого доступа к «01. PLAY YOUR LIFE» в корне. Файлы остаются на устройстве. Права и папки не изменены.';
export const signedOut = 'Для загрузки войдите в связанный аккаунт Microsoft повторно.';
export const system = ['Резервные копии', 'Экспорт', 'Входящие материалы', 'Конфликты синхронизации'];
export const defaults = [
  ['health', 'Здоровье'], ['sport', 'Спорт'], ['growth', 'Саморазвитие'], ['finance', 'Финансы'],
  ['english', 'Английский'], ['career', 'Карьера и бизнес'], ['family', 'Семья и отношения'],
  ['hobby', 'Досуг и хобби'], ['psychology', 'Психология'], ['driving', 'Вождение'], ['together', 'Общие задачи'],
];
export type Sphere = { id: string; name: string };
export type Binding = { id: string; name: string; number: number; folderId: string; archived: boolean };
export type Folder = { id: string; path: string };
export type Target = { kind: 'task' | 'project' | 'note' | 'article' | 'sphere'; key: string; sphere: string };
export type Meta = Target & {
  id: string; name: string; mime: string; size: number; checksum: string;
  status: 'pending' | 'synced' | 'conflict' | 'archived' | 'cancelled';
  itemId: string; path: string; eTag: string; driveId: string;
};
export class DriveError extends Error {
  status: number;
  delay: number;
  constructor(status: number, message: string, delay = 0) {
    super(message);
    this.status = status;
    this.delay = delay;
  }
}
export function retryAfter(value: string | null, now = Date.now()) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  return Math.max(0, (Date.parse(value) || 0) - now);
}
export function safeName(name: string) {
  return name.normalize('NFC').replace(/["*:<>?/\\|\p{Cc}]/gu, '_').trim().slice(0, 140).replace(/[. ]+$/, '') || 'Файл';
}
export async function checksum(bytes: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

// Стабильная привязка. Номера выбывших сфер остаются занятыми. Каталог передаётся целиком.
export function planFolders(previous: Binding[], spheres: Sphere[]): Binding[] {
  const rows = previous.map(row => ({ ...row, archived: !spheres.some(s => s.id === row.id) }));
  let number = Math.max(defaults.length, ...rows.map(r => r.number));
  for (const { id, name } of spheres) {
    if (id === 'tasks' || rows.some(r => r.id === id)) continue;
    const index = defaults.findIndex(([key]) => key === id);
    const n = index < 0 ? ++number : index + 1;
    rows.push({ id, name: String(n).padStart(2, '0') + ' ' + safeName(defaults[index]?.[1] ?? name),
      number: n, folderId: '', archived: false });
  }
  return rows.sort((a, b) => a.number - b.number);
}

type Item = {
  id: string; name: string; eTag: string; size: number; folder?: object; file?: object; remoteItem?: object;
  specialFolder?: { name?: string }; parentReference: { driveId: string; id: string };
};
export type Session = { uid: string; token: (refresh: boolean) => Promise<{ accessToken: string; scopes: string[] }> };
const part = encodeURIComponent;
const itemPath = (id: string) => '/items/' + part(id);
const byName = (folder: Folder, name: string) => itemPath(folder.id) + ':/' + part(name);
const conflictKey = '@microsoft.graph.conflictBehavior';
const conflict = () => new DriveError(409, 'Объект изменён или занят. Оригинал сохранён.');
export class OneDrive {
  private root?: Folder;
  private drive = '';
  private uid: string;
  private session: Session;
  private signal: AbortSignal;
  private current: () => string | undefined;
  constructor(uid: string, session: Session, current: () => string | undefined, signal: AbortSignal) {
    this.uid = uid;
    this.session = session;
    this.current = current;
    this.signal = signal;
  }
  private check() {
    this.signal.throwIfAborted();
    if (this.uid !== this.session.uid || this.current() !== this.uid || this.uid === 'local')
      throw new DriveError(401, signedOut);
  }
  private async request(path: string, init: RequestInit = {}, refresh = false): Promise<Response> {
    this.check();
    if (!this.root && (init.method || path !== '/root:/' + part(rootName))) throw new DriveError(403, noAccess);
    const auth = await this.session.token(refresh);
    this.check();
    if (!auth.accessToken || !auth.scopes.some(s => s.toLowerCase() === scope.toLowerCase()) ||
        auth.scopes.some(s => /^(files|sites)\./i.test(s) && s.toLowerCase() !== scope.toLowerCase()))
      throw new DriveError(403, noAccess);
    const response = await fetch('https://graph.microsoft.com/v1.0/me/drive' + path, {
      ...init, signal: this.signal, cache: 'no-store', credentials: 'omit',
      headers: { ...init.headers, Authorization: 'Bearer ' + auth.accessToken },
    });
    this.check();
    if (response.status === 401 && !refresh) return this.request(path, init, true);
    if (!response.ok) throw new DriveError(response.status,
      response.status === 401 ? signedOut : response.status === 403 ? noAccess : 'OneDrive: HTTP ' + response.status,
      retryAfter(response.headers.get('Retry-After')));
    return response;
  }
  private async item(path: string, method?: string, data?: object, headers?: Record<string, string>): Promise<Item> {
    return (await this.request(path, method ? { method, headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data) } : {})).json();
  }
  // Никакого GET special/approot: первое обращение туда способно создать другую папку.
  async probe() {
    this.root = undefined;
    try {
      const row = await this.item('/root:/' + part(rootName));
      if (!row.id || !row.folder || row.remoteItem || row.name !== rootName || !row.parentReference?.driveId ||
          row.specialFolder?.name?.toLowerCase() !== 'approot') throw new DriveError(403, noAccess);
      this.drive = row.parentReference.driveId;
      this.root = { id: row.id, path: '/' + rootName };
      return { root: this.root, driveId: this.drive };
    } catch (error) {
      if (error instanceof DriveError && [403, 404].includes(error.status)) throw new DriveError(403, noAccess);
      throw error;
    }
  }
  private async find(path: string) {
    try { return await this.item(path); }
    catch (error) { if (error instanceof DriveError && error.status === 404) return; throw error; }
  }
  private child(row: Item, parent: Folder) {
    if (!row.id || row.remoteItem || row.parentReference?.driveId !== this.drive || row.parentReference.id !== parent.id)
      throw conflict();
    return { id: row.id, path: parent.path + '/' + row.name };
  }
  private async folder(parent: Folder, name: string, id = ''): Promise<Folder> {
    const path = byName(parent, name);
    let row = await this.find(id ? itemPath(id) : path);
    if (!row && id) throw conflict();
    if (!row) {
      try { row = await this.item(itemPath(parent.id) + '/children', 'POST', { name, folder: {}, [conflictKey]: 'fail' }); }
      catch (error) {
        if (!(error instanceof DriveError) || error.status !== 409) throw error;
        row = await this.item(path);
      }
    }
    if (!row.folder || (id && row.id !== id) || (!id && row.name !== name)) throw conflict();
    return this.child(row, parent);
  }
  async prepare(bindings: Binding[]) {
    if (!this.root) throw new DriveError(403, noAccess);
    const base = await this.folder(this.root, '_Система');
    const folders = new Map<string, Folder>();
    for (const name of system) folders.set(name, await this.folder(base, name));
    for (const binding of bindings) {
      if (!binding.archived) folders.set(binding.id, await this.folder(this.root, binding.name, binding.folderId));
    }
    return folders;
  }
  async download(meta: Meta) {
    if (!this.root || this.drive !== meta.driveId || !meta.itemId) throw new DriveError(403, noAccess);
    const row = await this.item(itemPath(meta.itemId));
    if (row.eTag !== meta.eTag || row.size !== meta.size || !row.file) throw conflict();
    const data = await (await this.request(itemPath(row.id) + '/content')).arrayBuffer();
    if (await checksum(data) !== meta.checksum) throw conflict();
    return new Blob([data], { type: meta.mime });
  }
  // Повтор после потери ответа сверяет содержимое, не заменяя существующий объект.
  async upload(meta: Meta, blob: Blob, folders: Map<string, Folder>, copy = false): Promise<Meta> {
    if (!this.root || (meta.driveId && this.drive !== meta.driveId)) throw new DriveError(403, noAccess);
    const folder = folders.get(copy ? system[3] : meta.sphere === 'tasks' ? system[2] : meta.sphere);
    if (!folder && !copy) return this.upload(meta, blob, folders, true);
    if (!folder) throw conflict();
    const name = meta.id + '-' + safeName(meta.name);
    const path = byName(folder, name);
    try {
      let row = await this.find(path);
      if (row) {
        this.child(row, folder);
        if (!row.file || row.size !== meta.size || (meta.eTag && !copy && row.eTag !== meta.eTag)) throw conflict();
        const data = await (await this.request(itemPath(row.id) + '/content')).arrayBuffer();
        if (await checksum(data) !== meta.checksum) throw conflict();
      } else {
        if (meta.itemId && !copy) throw conflict();
        row = await (await this.request(path + ':/content?@microsoft.graph.conflictBehavior=fail', {
          method: 'PUT', headers: { 'If-None-Match': '*', 'Content-Type': 'application/octet-stream' }, body: blob,
        })).json() as Item;
      }
      if (!row.file || !row.eTag || row.size !== meta.size) throw conflict();
      return { ...meta, itemId: row.id, path: this.child(row, folder).path, driveId: this.drive,
        eTag: row.eTag, status: copy ? 'conflict' : 'synced' };
    } catch (error) {
      if (copy || !(error instanceof DriveError) || ![409, 412].includes(error.status)) throw error;
      if (error.status === 409) {
        // Другой клиент мог выиграть гонку PUT. Сначала сверяем появившийся файл.
        const existing = await this.find(path);
        if (existing) this.child(existing, folder);
        if (existing?.file && existing.eTag && existing.size === meta.size && (!meta.eTag || meta.eTag === existing.eTag)) {
          const data = await (await this.request(itemPath(existing.id) + '/content')).arrayBuffer();
          if (await checksum(data) === meta.checksum)
            return { ...meta, itemId: existing.id, path: this.child(existing, folder).path, driveId: this.drive, eTag: existing.eTag, status: 'synced' };
        }
      }
      return this.upload(meta, blob, folders, true);
    }
  }
  async archive(meta: Meta, from: string, to: Folder): Promise<Meta> {
    if (!this.root || this.drive !== meta.driveId || !meta.eTag || !meta.itemId) throw new DriveError(403, noAccess);
    let row = await this.item(itemPath(meta.itemId));
    if (!row.file || row.remoteItem || row.parentReference.driveId !== this.drive || !row.name.startsWith(meta.id + '-')) throw conflict();
    if (row.parentReference.id !== to.id) {
      if (row.parentReference.id !== from || row.eTag !== meta.eTag) throw conflict();
      row = await this.item(itemPath(row.id), 'PATCH', { parentReference: { id: to.id }, [conflictKey]: 'fail' }, { 'If-Match': meta.eTag });
    }
    return { ...meta, status: 'archived', eTag: row.eTag, path: this.child(row, to).path };
  }
}
