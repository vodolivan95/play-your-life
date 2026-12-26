import { useEffect, useState } from 'react';
import { accountStorage } from '../accountStorage';
import { browserAccountDraftStore } from '../accountDraftStore';
import { exportArchivedTask, listTaskArchive, previewArchivedTask } from '../accountTaskArchive';

export default function AccountTaskArchive({ uid }: { uid: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof listTaskArchive>>>();
  const [copyIndex, setCopyIndex] = useState(-1);
  const [selectedId, setSelectedId] = useState('');
  useEffect(() => {
    let closed = false;
    void listTaskArchive(uid, accountStorage, browserAccountDraftStore).then(next => {
      if (!closed) setResult(next);
    });
    return () => { closed = true; };
  }, [uid]);
  const copy = result?.copies[copyIndex];
  const preview = previewArchivedTask(copy, selectedId);
  function download() {
    const text = exportArchivedTask(copy, selectedId);
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], { type:'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'play-your-life-task.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!result) return <p role="status">Читаем локальный архив…</p>;
  return <section aria-label="Архив задач на устройстве">
    <p>Показываются архивные копии этого устройства. Скачать можно одну задачу; в аккаунте ничего не меняется.</p>
    {result.incomplete && <p>Часть копий недоступна или превышен лимит просмотра.</p>}
    {result.copies.length ? <>
      <label>Копия <select value={copyIndex} onChange={event => {
        setCopyIndex(Number(event.target.value)); setSelectedId('');
      }}>
        <option value="-1">Выберите копию</option>
        {result.copies.map((item, index) => <option key={index} value={index}>
          №{index + 1} · {new Date(item.savedAt).toLocaleString('ru-RU')} · {item.tasks.length} задач
        </option>)}
      </select></label>
      {copy && <label>Задача <select value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Выберите задачу</option>
        {copy.tasks.map(({ id, view }, index) => <option key={id} value={id}>
          {index + 1}. {view.name}{(view.dueAt || view.startsAt) && ' · ' + (view.dueAt || view.startsAt)?.slice(0, 10)}
        </option>)}
      </select></label>}
      {preview && <div>
        <strong>{preview.name}</strong>
        <p>{preview.wontDo ? 'Не буду делать' : preview.done ? 'Выполнена' : 'Открыта'}</p>
        {preview.notes && <p>{preview.notes}</p>}
        {preview.startsAt && <p>Начало: {preview.startsAt}</p>}
        {preview.dueAt && <p>Окончание: {preview.dueAt}</p>}
        {preview.deadlineAt && <p>Дедлайн: {preview.deadlineAt}</p>}
        <button type="button" onClick={download}>Скачать выбранную задачу</button>
      </div>}
    </> : <p>Доступных архивных копий с вашими задачами нет.</p>}
  </section>;
}
