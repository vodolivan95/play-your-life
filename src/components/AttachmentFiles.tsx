import { useEffect, useState, type ReactNode } from 'react';
import { Attachments, AttachmentContext, useAttachments } from '../attachments/controller';
import { prefix } from '../attachments/queue';
import { configured } from '../attachments/session';
import { unavailable } from '../attachments/drive';
import type { GameState } from '../game';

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
  return <details className="panel"><summary>Вложения · OneDrive · На устройстве {jobs.length}</summary>
    {files.uid !== 'local' ? <>
      {configured && <p>Microsoft запросит право читать, создавать, изменять и удалять файлы на всём OneDrive (Files.ReadWrite). Play Your Life работает только внутри «01. PLAY YOUR LIFE» в корне. После входа приложение проверит папку, создаст недостающие подпапки и отправит ожидающие файлы.</p>}
      <p role="status">{message || (!configured && unavailable)}</p>
      {configured && <button type="button" className="secondary-button" disabled={connecting} onClick={() => void files.login()}>Войти в Microsoft и подключить OneDrive</button>}
    </> : <p>Гостевые файлы доступны только на этом устройстве.</p>}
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
