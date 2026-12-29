export const rootName = '01. PLAY YOUR LIFE';
/** Folder reserved for versioned Android installers owned by the user. */
export const apkFolderName = 'Приложение APK';
export const apkVersionPattern = /^\d+\.\d+\.\d+(?:\.\d+)?\.apk$/i;
export const scope = 'Files.ReadWrite';
export const noAccess = 'Проверьте вход в связанный аккаунт Microsoft и доступ к папке «01. PLAY YOUR LIFE» в корне OneDrive. Файлы остаются на устройстве.';
export const unavailable = 'Подключение Microsoft для этой сборки ещё не настроено. Файлы остаются на устройстве.';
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
export type ApkVersion = { id: string; name: string; size: number; modifiedAt: string; eTag: string };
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
  id: string; name: string; eTag: string; size: number; lastModifiedDateTime?: string; folder?: object; file?: object; remoteItem?: object;
  deleted?: object; '@microsoft.graph.downloadUrl'?: string; parentReference: { driveId: string; id: string };
};
export type Session = { uid: string; token: (refresh: boolean) => Promise<{ accessToken: string; scopes: string[] }> };
const part = encodeURIComponent;
const rootPath = '/root:/' + part(rootName);
const denied = () => new DriveError(403, noAccess);
function segment(name: string) {
  if (!name || name === '.' || name === '..' || /[\\/:|\p{Cc}]/u.test(name) || /[. ]$/.test(name)) throw denied();
  return part(name);
}
function byName(folder: Folder, name: string) {
  const [, root, ...parts] = folder.path.split('/');
  if (root !== rootName || !folder.path.startsWith('/')) throw denied();
  return rootPath + '/' + [...parts, name].map(segment).join('/');
}
function childrenPath(folder: Folder) {
  const [, root, ...parts] = folder.path.split('/');
  if (root !== rootName || !folder.path.startsWith('/')) throw denied();
  return rootPath + (parts.length ? '/' + parts.map(segment).join('/') : '') + ':/children';
}
function filename(meta: Meta) {
  if (!/^[\w-]{1,100}$/.test(meta.id)) throw denied();
  return meta.id + '-' + safeName(meta.name);
}
function sphereName(name: string) {
  if (!/^\d{2,} \S/.test(name)) throw denied();
  segment(name);
}
export function checkScope(scopes: string[]) {
  const files = scopes.map(s => s.toLowerCase()).filter(s => /^(files|sites)\./.test(s));
  if (!files.includes('files.readwrite') || files.some(s => s !== 'files.readwrite' && s !== 'files.readwrite.appfolder'))
    throw new DriveError(403, 'Для работы с корневой папкой требуется разрешение Microsoft Files.ReadWrite. Проверьте согласие и войдите повторно.');
}
const conflictKey = '@microsoft.graph.conflictBehavior';
const conflict = () => new DriveError(409, 'Объект изменён или занят. Оригинал сохранён.');
export class OneDrive {
  private root?: Folder;
  private drive = '';
  private known = new Map<string, string>();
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
    const graphBase = 'https://graph.microsoft.com/v1.0/me/drive';
    let safePath = path;
    if (path.startsWith('https://')) {
      const url = new URL(path);
      if (url.origin !== 'https://graph.microsoft.com' || !url.pathname.startsWith('/v1.0/me/drive')) throw denied();
      safePath = url.pathname.slice('/v1.0/me/drive'.length) + url.search;
    }
    // Только путь от выбранного корня. Единственный запрос по ID — условный перенос проверенного файла.
    const pathWithoutQuery = safePath.split('?', 1)[0];
    if (!this.root && (init.method || pathWithoutQuery !== rootPath)) throw denied();
    if (pathWithoutQuery !== rootPath && pathWithoutQuery !== rootPath + ':/children' && !pathWithoutQuery.startsWith(rootPath + '/') && !(init.method === 'PATCH' && pathWithoutQuery.startsWith('/items/')))
      throw denied();
    const auth = await this.session.token(refresh);
    this.check();
    if (!auth.accessToken) throw denied();
    checkScope(auth.scopes);
    const response = await fetch(graphBase + safePath, {
      ...init, signal: this.signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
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
  private async rootItem() {
    try {
      const row = await this.item(rootPath);
      if (!row.id || !row.folder || row.file || row.remoteItem || row.deleted ||
          row.name !== rootName || !row.parentReference?.driveId) throw denied();
      return row;
    } catch (error) {
      if (error instanceof DriveError && error.status === 404)
        throw new DriveError(403, 'В корне OneDrive не найдена «01. PLAY YOUR LIFE». Проверьте аккаунт и имя папки. Новая папка не создавалась.');
      throw error;
    }
  }
  async probe() {
    this.root = undefined;
    this.known.clear();
    const row = await this.rootItem();
    this.drive = row.parentReference.driveId;
    this.root = { id: row.id, path: '/' + rootName };
    return { root: { ...this.root }, driveId: this.drive };
  }
  private async verifyRoot() {
    const row = await this.rootItem();
    if (row.id !== this.root?.id || row.parentReference.driveId !== this.drive) throw denied();
  }
  private async find(path: string) {
    try { return await this.item(path); }
    catch (error) { if (error instanceof DriveError && error.status === 404) return; throw error; }
  }
  private child(row: Item, parent: Folder) {
    if (!row.id || row.deleted || row.remoteItem || row.parentReference?.driveId !== this.drive || row.parentReference.id !== parent.id)
      throw conflict();
    return { id: row.id, path: parent.path + '/' + row.name };
  }
  private async folder(parent: Folder, name: string, id = '', create = true): Promise<Folder> {
    const path = byName(parent, name);
    let row = await this.find(path);
    if (!row && (id || !create)) throw conflict();
    if (!row) {
      await this.verifyRoot();
      try { row = await this.item(path.slice(0, path.lastIndexOf('/')) + ':/children', 'POST', { name, folder: {}, [conflictKey]: 'fail' }); }
      catch (error) {
        if (!(error instanceof DriveError) || error.status !== 409) throw error;
        row = await this.item(path);
      }
    }
    if (!row.folder || row.file || (id && row.id !== id) || row.name !== name) throw conflict();
    const child = this.child(row, parent);
    const known = this.known.get(child.path);
    if (known && known !== child.id) throw denied();
    this.known.set(child.path, child.id);
    return child;
  }
  async prepare(bindings: Binding[]) {
    if (!this.root) throw new DriveError(403, noAccess);
    for (const binding of bindings) {
      sphereName(binding.name);
      if (!binding.name.startsWith(String(binding.number).padStart(2, '0') + ' ') || system.includes(binding.id)) throw denied();
    }
    const base = await this.folder(this.root, '_Система');
    const folders = new Map<string, Folder>();
    for (const name of system) folders.set(name, await this.folder(base, name));
    for (const binding of bindings) {
      if (!binding.archived) folders.set(binding.id, await this.folder(this.root, binding.name, binding.folderId));
    }
    return folders;
  }
  /** Create or resolve the user's private APK folder under 01. PLAY YOUR LIFE. */
  async ensureApkFolder() {
    if (!this.root) throw new DriveError(403, noAccess);
    await this.verifyRoot();
    return this.folder(this.root, apkFolderName);
  }
  async listApkVersions(): Promise<ApkVersion[]> {
    const folder = await this.ensureApkFolder();
    const data = await (await this.request(childrenPath(folder))).json() as { value?: Item[] };
    return (data.value ?? [])
      .filter(row => row.file && !row.folder && apkVersionPattern.test(row.name) && row.parentReference?.id === folder.id && row.parentReference.driveId === this.drive)
      .map(row => ({ id: row.id, name: row.name, size: row.size, modifiedAt: row.lastModifiedDateTime ?? '', eTag: row.eTag }))
      .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
  }
  async downloadApk(name: string) {
    if (!apkVersionPattern.test(name)) throw denied();
    const folder = await this.ensureApkFolder();
    const row = await this.find(byName(folder, name));
    if (!row || !row.file || row.folder || row.name !== name || !row.eTag || row.parentReference?.id !== folder.id || row.parentReference.driveId !== this.drive)
      throw new DriveError(404, 'Версия APK не найдена в OneDrive.');
    const meta = { id: 'apk', name, mime: 'application/vnd.android.package-archive', size: row.size, checksum: '', status: 'synced' as const,
      itemId: row.id, path: folder.path + '/' + row.name, eTag: row.eTag, driveId: this.drive,
      kind: 'note' as const, key: 'apk', sphere: 'tasks' } satisfies Meta;
    return new Blob([await this.content(row, folder, meta)], { type: meta.mime });
  }
  async uploadApk(name: string, blob: Blob) {
    if (!apkVersionPattern.test(name)) throw new DriveError(400, 'Имя APK должно быть вида 0.99.40.1.apk.');
    if (blob.size > 100 * 1024 * 1024) throw new DriveError(413, 'APK больше 100 МБ.');
    const folder = await this.ensureApkFolder();
    const path = byName(folder, name);
    if (await this.find(path)) throw new DriveError(409, 'Такая версия APK уже есть в OneDrive.');
    const row = await (await this.request(path + ':/content?@microsoft.graph.conflictBehavior=fail', {
      method: 'PUT', headers: { 'If-None-Match': '*', 'Content-Type': 'application/vnd.android.package-archive' }, body: blob,
    })).json() as Item;
    if (!row.file || row.name !== name || !row.eTag || row.size !== blob.size) throw conflict();
    return { id: row.id, name: row.name, size: row.size, modifiedAt: row.lastModifiedDateTime ?? '', eTag: row.eTag } satisfies ApkVersion;
  }
  // Всегда заново разрешаем путь. Не передаём Graph идентификаторы из кэша или Firestore вслепую.
  private async resolve(path: string) {
    if (!this.root) throw denied();
    const parts = path.split('/');
    if (parts[0] !== '' || parts[1] !== rootName) throw denied();
    if (parts.length === 3) sphereName(parts[2]);
    else if (parts.length !== 4 || parts[2] !== '_Система' || !system.includes(parts[3])) throw denied();
    await this.verifyRoot();
    let folder = this.root;
    for (const name of parts.slice(2)) folder = await this.folder(folder, name, '', false);
    return folder;
  }
  private async verifyFolder(folder: Folder) {
    if (!folder?.id || this.known.get(folder.path) !== folder.id || (await this.resolve(folder.path)).id !== folder.id)
      throw denied();
  }
  private async content(row: Item, parent: Folder, meta: Meta) {
    this.child(row, parent);
    if (!row.file || row.folder || row.name !== filename(meta) || !row.eTag || row.size !== meta.size) throw conflict();
    // Graph /content возвращает 302 после CORS preflight. Временный URL берём только из ответа Graph.
    const link = row['@microsoft.graph.downloadUrl'];
    if (!link || new URL(link).protocol !== 'https:') throw conflict();
    this.check();
    const result = await fetch(link, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: this.signal });
    if (!result.ok) throw new DriveError(result.status, 'Не удалось скачать файл из OneDrive.', retryAfter(result.headers.get('Retry-After')));
    const data = await result.arrayBuffer();
    this.check();
    if (data.byteLength !== meta.size || (meta.checksum && await checksum(data) !== meta.checksum)) throw conflict();
    return data;
  }
  private async locate(meta: Meta, from?: string, fallback?: Folder) {
    if (!this.root || this.drive !== meta.driveId || !meta.itemId || !meta.eTag) throw denied();
    const name = filename(meta);
    if (!meta.path.endsWith('/' + name)) throw denied();
    let folder = await this.resolve(meta.path.slice(0, -name.length - 1));
    if (from && folder.id !== from) throw denied();
    let row = await this.find(byName(folder, name));
    if (!row && fallback) {
      folder = fallback;
      row = await this.find(byName(folder, name));
    }
    if (!row || row.id !== meta.itemId || row.name !== name || !row.file || row.folder || row.size !== meta.size || !row.eTag)
      throw conflict();
    this.child(row, folder);
    if (folder !== fallback && row.eTag !== meta.eTag) throw conflict();
    return { row, folder };
  }
  async download(meta: Meta) {
    const { row, folder } = await this.locate(meta);
    return new Blob([await this.content(row, folder, meta)], { type: meta.mime });
  }

  /**
   * Рабочая копия состояния приложения. Резервные копии используют отдельную
   * папку и условную запись по eTag, поэтому параллельное устройство не может
   * молча перезаписать более новую версию.
   */
  async listBackups(folder: Folder) {
    await this.verifyFolder(folder);
    const response = await this.request(childrenPath(folder));
    const data = await response.json() as { value?: Item[] };
    return (data.value ?? []).filter(row => row.file && row.name.startsWith('play-your-life-') && row.name.endsWith('.json'))
      .filter(row => row.parentReference?.driveId === this.drive && row.parentReference.id === folder.id)
      .map(row => ({ id: row.id, name: row.name, eTag: row.eTag, size: row.size, modifiedAt: row.lastModifiedDateTime ?? '' }))
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  /** Возвращает только изменения папки после предыдущего delta-токена. */
  async delta(folder: Folder, deltaLink = ''): Promise<{ items: Item[]; deltaLink: string }> {
    await this.verifyFolder(folder);
    let next = deltaLink || childrenPath(folder).replace(/:\/children$/, ':/delta');
    let token = deltaLink;
    const items: Item[] = [];
    try {
      do {
        const data = await (await this.request(next)).json() as {
          value?: Item[];
          '@odata.nextLink'?: string;
          '@odata.deltaLink'?: string;
        };
        items.push(...(data.value ?? []));
        token = data['@odata.deltaLink'] ?? token;
        next = data['@odata.nextLink'] ?? '';
      } while (next);
    } catch (error) {
      // Delta-токен может истечь. Полная дельта-загрузка восстанавливает курсор
      // одним запросом, после чего последующие записи снова инкрементальны.
      if (deltaLink && error instanceof DriveError && [400, 404, 410].includes(error.status))
        return this.delta(folder, '');
      throw error;
    }
    return { items, deltaLink: token };
  }

  async downloadBackup(folder: Folder, name: string) {
    await this.verifyFolder(folder);
    const row = await this.find(byName(folder, name));
    if (!row || !row.file || row.name !== name || row.parentReference?.id !== folder.id || row.parentReference.driveId !== this.drive)
      throw new DriveError(404, 'Резервная копия не найдена в OneDrive.');
    if (!row.eTag || row.size > 10 * 1024 * 1024) throw conflict();
    const meta = { id: 'backup', name, mime: 'application/json', size: row.size, checksum: '', status: 'synced' as const,
      itemId: row.id, path: folder.path + '/' + row.name, eTag: row.eTag, driveId: this.drive,
      kind: 'note' as const, key: 'backup', sphere: 'tasks' } satisfies Meta;
    return { text: new TextDecoder().decode(await this.content(row, folder, meta)), eTag: row.eTag, modifiedAt: row.lastModifiedDateTime ?? '' };
  }

  async uploadBackup(folder: Folder, name: string, text: string, expectedETag = '', known?: Item) {
    await this.verifyFolder(folder);
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength > 10 * 1024 * 1024) throw new DriveError(413, 'Резервная копия больше 10 МБ.');
    const path = byName(folder, name);
    const current = known ?? await this.find(path);
    if (current) {
      this.child(current, folder);
      if (!current.file || current.name !== name || !current.eTag) throw conflict();
      if (expectedETag && current.eTag !== expectedETag) {
        const conflictName = `play-your-life-conflict-${new Date().toISOString().replace(/[.:]/g, '-')}.json`;
        const conflictPath = byName(folder, conflictName);
        await this.request(conflictPath + ':/content?@microsoft.graph.conflictBehavior=fail', {
          method: 'PUT', headers: { 'If-None-Match': '*', 'Content-Type': 'application/json;charset=utf-8' }, body: bytes,
        });
        throw new DriveError(409, 'В OneDrive появилась более новая копия. Локальная версия сохранена в конфликтной копии.');
      }
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json;charset=utf-8' };
    if (current?.eTag) headers['If-Match'] = current.eTag;
    else headers['If-None-Match'] = '*';
    try {
      const row = await (await this.request(path + ':/content?@microsoft.graph.conflictBehavior=fail', {
        method: 'PUT', headers, body: bytes,
      })).json() as Item;
      if (!row.file || row.name !== name || !row.eTag || row.size !== bytes.byteLength) throw conflict();
      return { eTag: row.eTag, modifiedAt: row.lastModifiedDateTime ?? '' };
    } catch (error) {
      if (error instanceof DriveError && [409, 412].includes(error.status))
        throw new DriveError(409, 'OneDrive отклонил запись из-за конфликта. Исходная версия сохранена.');
      throw error;
    }
  }
  // Повтор после потери ответа сверяет содержимое, не заменяя существующий объект.
  async upload(meta: Meta, blob: Blob, folders: Map<string, Folder>, copy = false): Promise<Meta> {
    if (!this.root || (meta.driveId && this.drive !== meta.driveId)) throw new DriveError(403, noAccess);
    const folder = folders.get(copy ? system[3] : meta.sphere === 'tasks' ? system[2] : meta.sphere);
    if (!folder && !copy) return this.upload(meta, blob, folders, true);
    if (!folder) throw conflict();
    await this.verifyFolder(folder);
    const name = filename(meta);
    const path = byName(folder, name);
    try {
      let row = await this.find(path);
      if (row) {
        this.child(row, folder);
        if (!row.file || row.size !== meta.size || (meta.eTag && !copy && row.eTag !== meta.eTag)) throw conflict();
        await this.content(row, folder, meta);
      } else {
        if (meta.itemId && !copy) throw conflict();
        row = await (await this.request(path + ':/content?@microsoft.graph.conflictBehavior=fail', {
          method: 'PUT', headers: { 'If-None-Match': '*', 'Content-Type': 'application/octet-stream' }, body: blob,
        })).json() as Item;
      }
      if (!row.file || row.name !== name || !row.eTag || row.size !== meta.size) throw conflict();
      return { ...meta, itemId: row.id, path: this.child(row, folder).path, driveId: this.drive,
        eTag: row.eTag, status: copy ? 'conflict' : 'synced' };
    } catch (error) {
      if (copy || !(error instanceof DriveError) || ![409, 412].includes(error.status)) throw error;
      if (error.status === 409) {
        // Другой клиент мог выиграть гонку PUT. Сначала сверяем появившийся файл.
        const existing = await this.find(path);
        if (existing) this.child(existing, folder);
        if (existing?.file && existing.eTag && existing.size === meta.size && (!meta.eTag || meta.eTag === existing.eTag)) {
          try {
            await this.content(existing, folder, meta);
            return { ...meta, itemId: existing.id, path: this.child(existing, folder).path, driveId: this.drive, eTag: existing.eTag, status: 'synced' };
          } catch (e) { if (!(e instanceof DriveError) || e.status !== 409) throw e; }
        }
      }
      return this.upload(meta, blob, folders, true);
    }
  }
  async archive(meta: Meta, from: string, to: Folder): Promise<Meta> {
    if (!from || to?.path !== '/' + rootName + '/_Система/' + system[3]) throw denied();
    await this.verifyFolder(to);
    const source = await this.locate(meta, from, to);
    let { row } = source;
    if (source.folder !== to) {
      row = await this.item('/items/' + segment(row.id), 'PATCH',
        { parentReference: { id: to.id }, [conflictKey]: 'fail' }, { 'If-Match': meta.eTag });
    }
    if (row.id !== meta.itemId || row.name !== filename(meta) || !row.file || !row.eTag) throw conflict();
    return { ...meta, status: 'archived', eTag: row.eTag, path: this.child(row, to).path };
  }
}
