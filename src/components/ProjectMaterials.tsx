import { StagePromptContext } from './useStagePrompts';
import { reportId } from '../stagePrompts';
import { stageMetrics, stageAccess } from '../goalWorkspace';
import { useContext, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState, Goal } from '../game';
import { MAX_MATERIAL_FILE_BYTES, updateProjectMaterial } from '../projectMaterials';
import type { ProjectMaterial } from '../projectMaterials';
import { materialFile } from '../localMaterialFiles';
import { useAttachments } from '../attachments/controller';
import { FileAction } from './AttachmentFiles';
import Icon from './Icon';

type Props = { state: GameState; goal: Goal; ownerId: string; onChange: Dispatch<SetStateAction<GameState>>; notify: (message: string) => void; onLegacyNotes: () => void };
export function ProjectFavorites({ goal, onOpen, onLegacyNotes }: { goal: Goal; onOpen: () => void; onLegacyNotes: () => void }) {
  const starred = (goal.materials ?? []).filter(m => m.starred);
  if (!starred.length && !(goal.notesStarred && goal.notes)) return null;
  return <section className="ss-panel pw-favorites" aria-label="Избранные материалы"><h3><Icon name="star" /> Избранные материалы</h3>
    {goal.notesStarred && goal.notes && <button className="ss-tool" onClick={onLegacyNotes}><Icon name="document" /><span><strong>Заметки проекта</strong><small>{goal.notes}</small></span></button>}
    {starred.map(m => <button key={m.id} className="ss-tool" onClick={onOpen}><Icon name={m.kind === 'note' ? 'document' : 'attachment'} /><span><strong>{m.title}</strong><small>{m.kind === 'file' ? 'Вложение проекта' : m.text}</small></span></button>)}
  </section>;
}
export default function ProjectMaterials({ state, goal, ownerId, onChange, notify, onLegacyNotes }: Props) {
  const { files, jobs, remote } = useAttachments();
  const tracked = (id: string) => jobs.some(j => j.meta.id === id) || remote.some(m => m.id === id);
  const showSummary = useContext(StagePromptContext);
  function openNote(m: ProjectMaterial) {
    const stage = goal.stages?.find(s => reportId(s) === m.id);
    if (!stage) return onLegacyNotes();
    if (stageAccess(state, goal, stage) || !stageMetrics(state, goal, stage).complete) {
      notify('Редактировать итоги можно после завершения этапа.');
      return;
    }
    showSummary({goalId: goal.id, stageId: stage.id});
  }
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(0);
  useEffect(() => { mounted.current += 1; return () => { mounted.current += 1; }; }, [ownerId, goal.id]);
  function apply(action: (s: GameState) => GameState) {
    try { action(state); } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось сохранить материал.'); return false; }
    onChange(s => { try { return action(s); } catch { return s; } });
    return true;
  }
  function toggle(m: ProjectMaterial) {
    apply(s => { const latest = s.goals.find(g => g.id === goal.id)?.materials?.find(x => x.id === m.id); return latest ? updateProjectMaterial(s, goal.id, { ...latest, starred: !latest.starred }) : s; });
  }
  async function upload(file?: File) {
    if (!file || busy) return;
    if (file.size > MAX_MATERIAL_FILE_BYTES) { notify('Максимальный размер файла — 20 МБ.'); return; }
    const m: ProjectMaterial = { id: crypto.randomUUID(), kind: 'file', title: file.name.slice(0, 200), mime: file.type.slice(0, 150), size: file.size, starred: false, updatedAt: new Date().toISOString() };
    const generation = mounted.current;
    setBusy(true);
    try {
      updateProjectMaterial(state, goal.id, m);
      await files.add({ kind: 'project', key: goal.id, sphere: goal.sphere }, file, m.id);
      if (mounted.current !== generation || !apply(s => updateProjectMaterial(s, goal.id, m))) await files.control(m.id, 'discard');
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось добавить файл.'); }
    finally { if (mounted.current === generation) setBusy(false); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function download(m: ProjectMaterial) {
    try {
      if (!tracked(m.id) && !await files.hasLocal(m.id)) {
        const old = await materialFile(ownerId, goal.id, m.id, 'get');
        if (!old) return notify('Для переноса откройте файл на устройстве, где он был добавлен.');
        await files.add({ kind: 'project', key: goal.id, sphere: goal.sphere },
          new File([old], m.title, { type: m.mime }), m.id);
      }
      await files.download(m.id, m.title);
    } catch (e) { notify(e instanceof Error ? e.message : 'Файл недоступен.'); }
  }
  async function remove(m: ProjectMaterial) {
    if (!window.confirm(`Удалить материал «${m.title}»?`)) return;
    if (apply(s => updateProjectMaterial(s, goal.id, { id: m.id, remove: true })) && m.kind === 'file') {
      try { await materialFile(ownerId, goal.id, m.id, 'delete'); } catch { notify('Материал удалён из проекта; очистка файла на устройстве не удалась.'); }
    }
  }
  return <section className="ss-panel pw-materials"><div className="ss-panel-head"><h3><Icon name="attachment" /> Материалы проекта</h3><div className="ss-actions">
    <button className="ss-secondary" disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? 'Сохраняем…' : '+ Файл'}</button>
    <input ref={fileInput} type="file" hidden aria-label="Прикрепить файл проекта" onChange={e => void upload(e.target.files?.[0])} /></div></div>
    <p>До 20 МБ. Для переноса старого файла откройте его на исходном устройстве.</p>
    <article className="pw-material"><Icon name="document" /><button className="pw-material-copy" onClick={onLegacyNotes}><strong>Заметки проекта</strong><span>{goal.notes || 'Добавьте общие заметки по проекту'}</span></button><button className="pw-star" aria-label="Избранное: Заметки проекта" aria-pressed={!!goal.notesStarred} onClick={() => apply(s => ({ ...s, goals: s.goals.map(g => g.id === goal.id ? { ...g, notesStarred: !g.notesStarred } : g) }))}>★</button></article>
    {(goal.materials ?? []).map(m => <article className="pw-material" key={m.id} data-material={m.id}><Icon name={m.kind === 'note' ? 'document' : 'attachment'} /><button className="pw-material-copy" disabled={busy} onClick={() => m.kind === 'file' ? void download(m) : openNote(m)}><strong>{m.title}</strong><span>{m.kind === 'note' ? m.text || 'Пустая заметка' : `${Math.ceil((m.size ?? 0) / 1024)} КБ`}</span></button>{m.kind === 'file' && (tracked(m.id) ? <FileAction id={m.id} name={m.title} /> : <small>Открыть на исходном устройстве</small>)}<button className="pw-star" aria-label={`Избранное: ${m.title}`} aria-pressed={m.starred} onClick={() => toggle(m)}>★</button><button className="ss-link" aria-label={`Удалить материал: ${m.title}`} onClick={() => void remove(m)}>×</button></article>)}
  </section>;
}
