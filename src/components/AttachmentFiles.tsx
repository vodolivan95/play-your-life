import { useEffect, useState, type ReactNode } from 'react';
import { Attachments, AttachmentContext, useAttachments } from '../attachments/controller';
import { prefix } from '../attachments/queue';
import { configured } from '../attachments/session';
import { unavailable } from '../attachments/drive';
import type { GameState } from '../game';
import { downloadBlob, fetchVerifiedApk, isUpdateAvailable, loadUpdateManifest, type AppUpdateEntry } from '../appUpdates';

export function FileProvider({ uid, state, children }: { uid: string; state: GameState; children: ReactNode }) {
  const [files] = useState(() => new Attachments(uid));
  useEffect(() => files.start(), [files]);
  useEffect(() => files.reconcile(state), [files, state]);
  return <AttachmentContext.Provider value={files}>{children}</AttachmentContext.Provider>;
}

export function FileImage({ url, alt }: { url: string; alt: string }) {
  const { files, remote, generation } = useAttachments();
  const [photo, setPhoto] = useState({ url: '', src: '' });
  const ready = remote.find(m => prefix + m.id === url)?.itemId;
  useEffect(() => {
    if (!url.startsWith(prefix)) return;
    let active = true;
    let src: string | undefined;
    void files.read(url.slice(prefix.length)).then(blob => {
      if (!active) return;
      src = URL.createObjectURL(blob);
      setPhoto({ url, src });
    }).catch(() => { /* Оставляем доступной кнопку загрузки и статус. */ });
    return () => { active = false; if (src) URL.revokeObjectURL(src); };
  }, [files, url, ready, generation]);
  const src = url.startsWith(prefix) ? photo.url === url ? photo.src : '' : url;
  return src ? <img src={src} alt={alt} /> : <span>{alt} · На исходном устройстве</span>;
}

export function FileAction({ id, name }: { id: string; name: string }) {
  const { files, status, jobs } = useAttachments();
  const [error, setError] = useState('');
  const job = jobs.find(j => j.meta.id === id);
  return <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, overflowWrap: 'anywhere' }}>
    <small role="status">{status(id)}</small>
    <button type="button" onClick={() => void files.download(id, name).catch(e => setError(e.message))}>Скачать</button>
    {job && job.phase !== 'draft' && files.uid !== 'local' && <>
      {job.phase !== 'cancelled' && <button type="button" onClick={() => void files.control(id, 'cancel')}>Отменить загрузку</button>}
      {['login', 'denied', 'cancelled', 'failed'].includes(job.phase) &&
        <button type="button" onClick={() => void files.control(id, 'retry')}>Повторить</button>}
    </>}
    {error && <small role="alert">{error}</small>}
  </span>;
}

export function StoragePanel() {
  const { files, jobs, message, connecting } = useAttachments();
  const [apkVersions, setApkVersions] = useState<{ name: string; size: number; modifiedAt: string }[]>([]);
  const [apkBusy, setApkBusy] = useState(false);
  const [apkMessage, setApkMessage] = useState('');
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateEntry | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');
  const currentVersion = document.querySelector('meta[name="application-version"]')?.getAttribute('content') ?? '0.0.0';
  const checkForUpdate = async () => {
    setUpdateBusy(true);
    setUpdateMessage('Проверяем официальный манифест обновлений…');
    try {
      const manifest = await loadUpdateManifest();
      if (!isUpdateAvailable(currentVersion, manifest.latest)) {
        setAvailableUpdate(null);
        setUpdateMessage(`Установлена последняя версия ${currentVersion}.`);
      } else if (!manifest.latest.apkUrl || !manifest.latest.sha256) {
        setAvailableUpdate(manifest.latest);
        setUpdateMessage(`Доступна версия ${manifest.latest.version}. APK ещё не опубликован в манифесте.`);
      } else {
        setAvailableUpdate(manifest.latest);
        setUpdateMessage(`Доступна версия ${manifest.latest.version}. Перед скачиванием будет проверен SHA-256.`);
      }
    } catch (error) {
      setAvailableUpdate(null);
      setUpdateMessage(error instanceof Error ? error.message : 'Не удалось проверить обновления.');
    } finally { setUpdateBusy(false); }
  };
  const downloadVerifiedUpdate = async () => {
    if (!availableUpdate) return;
    setUpdateBusy(true);
    setUpdateMessage(`Скачиваем ${availableUpdate.version} и проверяем целостность…`);
    try {
      const blob = await fetchVerifiedApk(availableUpdate);
      downloadBlob(blob, `play-your-life-${availableUpdate.version}.apk`);
      setUpdateMessage(`APK ${availableUpdate.version} проверен и скачивание началось.`);
    } catch (error) {
      setUpdateMessage(error instanceof Error ? error.message : 'Проверка APK не пройдена.');
    } finally { setUpdateBusy(false); }
  };
  const loadApks = async () => {
    setApkBusy(true);
    setApkMessage('Читаем папку «Приложение APK»…');
    try {
      const versions = await files.listApkVersions();
      setApkVersions(versions);
      setApkMessage(versions.length ? `Найдено версий: ${versions.length}.` : 'Папка готова, версий APK пока нет.');
    } catch (error) {
      setApkMessage(error instanceof Error ? error.message : 'Не удалось прочитать версии APK.');
    } finally { setApkBusy(false); }
  };
  const downloadApk = async (name: string) => {
    setApkMessage(`Готовим скачивание ${name}…`);
    try {
      const blob = await files.downloadApkVersion(name);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setApkMessage(`Скачивание ${name} началось.`);
    } catch (error) { setApkMessage(error instanceof Error ? error.message : 'Не удалось скачать APK.'); }
  };
  const uploadApk = async (file: File) => {
    setApkBusy(true);
    setApkMessage(`Загружаем ${file.name} в OneDrive…`);
    try {
      await files.uploadApkVersion(file);
      await loadApks();
      setApkMessage(`Версия ${file.name} сохранена в OneDrive.`);
    } catch (error) {
      setApkMessage(error instanceof Error ? error.message : 'Не удалось сохранить APK.');
    } finally { setApkBusy(false); }
  };
  return <details className="panel"><summary>Вложения · OneDrive · На устройстве {jobs.length}</summary>
    {files.uid !== 'local' ? <>
      {configured && <p>Microsoft запросит право читать, создавать, изменять и удалять файлы на всём OneDrive (Files.ReadWrite). Play Your Life работает только внутри «01. PLAY YOUR LIFE» в корне. После входа приложение проверит папку, создаст недостающие подпапки и отправит ожидающие файлы.</p>}
      <p role="status">{message || (!configured && unavailable)}</p>
      {configured && <button type="button" className="secondary-button" disabled={connecting} onClick={() => void files.login()}>Войти в Microsoft и подключить OneDrive</button>}
    </> : <p>Гостевые файлы доступны только на этом устройстве.</p>}
    {files.uid !== 'local' && configured && <section className="pyl-apk-downloads" aria-label="Скачать приложение">
      <h3>Скачать приложение</h3>
      <div className="pyl-apk-update-check" aria-label="Проверка обновления APK">
        <p><strong>Официальное обновление</strong> · текущая версия {currentVersion}</p>
        <button type="button" className="secondary-button" disabled={updateBusy || connecting} onClick={() => void checkForUpdate()}>
          {updateBusy ? 'Проверяем…' : 'Проверить обновление APK'}
        </button>
        {availableUpdate?.changelog?.length ? <ul>{availableUpdate.changelog.map(change => <li key={change}>{change}</li>)}</ul> : null}
        {availableUpdate?.apkUrl && availableUpdate.sha256 && <button type="button" disabled={updateBusy} onClick={() => void downloadVerifiedUpdate()}>Скачать проверенный APK {availableUpdate.version}</button>}
        {updateMessage && <p role="status">{updateMessage}</p>}
      </div>
      <p>Версии хранятся в OneDrive каждого пользователя: <strong>01. PLAY YOUR LIFE/Приложение APK</strong>. Имя файла должно быть вида <code>0.99.40.1.apk</code>.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="secondary-button" disabled={apkBusy || connecting} onClick={() => void loadApks()}>Показать версии</button>
        <label className="secondary-button" style={{ cursor: apkBusy ? 'wait' : 'pointer' }}>
          Загрузить APK в OneDrive
          <input type="file" accept=".apk,application/vnd.android.package-archive" hidden disabled={apkBusy || connecting} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadApk(file);
          }} />
        </label>
      </div>
      {apkMessage && <p role="status">{apkMessage}</p>}
      {apkVersions.map(version => <div key={version.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span><strong>{version.name}</strong> <small>{Math.round(version.size / 1024 / 1024 * 10) / 10} МБ</small></span>
        <button type="button" onClick={() => void downloadApk(version.name)}>Скачать APK</button>
      </div>)}
    </section>}
    <p>До завершения загрузки сохраните данные приложения и браузера.</p>
    {jobs.map(job => <div key={job.meta.id}>
      <strong>{job.meta.name}</strong> {job.phase === 'draft' && 'Черновик'}
      <FileAction id={job.meta.id} name={job.meta.name} />
      {['cancelled', 'draft'].includes(job.phase) && <button type="button" onClick={() => {
        if (confirm('Удалить локальную копию? Это может быть единственный экземпляр файла.')) void files.control(job.meta.id, 'discard');
      }}>Удалить с устройства</button>}
    </div>)}
  </details>;
}
export function SphereFiles({ sphere }: { sphere: string }) {
  const { files, jobs, remote } = useAttachments();
  const [error, setError] = useState('');
  const items = new Map([...remote, ...jobs.map(job => job.meta)]
    .filter(m => m.kind === 'sphere' && m.key === sphere).map(m => [m.id, m]));
  return <details className="panel"><summary>Личные файлы сферы · {items.size}</summary>
    <label>Добавить файл <input type="file" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void files.add({ kind: 'sphere', key: sphere, sphere }, file).catch(e => setError(e.message));
    }} /></label>
    {error && <p role="alert">{error}</p>}
    {[...items.values()].map(m => <div key={m.id}><strong>{m.name}</strong><FileAction id={m.id} name={m.name} /></div>)}
  </details>;
}
