import type { Dispatch, SetStateAction } from 'react';
import { saveGoal, saveStage, saveTask } from '../planning';
import { useEffect, useRef, useState } from 'react';
import { dateKey, difficulties } from '../game';
import type { GameState, Quest, TaskLabel } from '../game';
import { validateTaskEditorFields } from '../taskEditor';
import { validTaskPlanning } from '../planningData';
import { validTaskDetails } from '../taskDetails';
import TaskWindow from './TaskWindow';

export type TaskInput = Partial<Quest> & Pick<Quest, 'name' | 'sphere' | 'difficulty'>;

function saveEditorDraft(key: string, draft: Quest, text: { name: string; notes?: string }) {
  const { sphere, difficulty, goalId, stageId, startsAt, dueAt, deadlineAt, priority, estimateMinutes, subtasks, repeat, repeatRule } = draft;
  try { localStorage.setItem(key, JSON.stringify({ details: draft.details, planning: draft.planning, rewardCoins: draft.rewardCoins, virtualRewardId: draft.virtualRewardId, sphere, difficulty, goalId, stageId, startsAt, dueAt, deadlineAt, priority, estimateMinutes, subtasks, repeat, repeatRule, ...text })); } catch { /* Хранилище недоступно. */ }
}
/** The same editor as existing tasks, backed by an isolated draft until commit. */
export default function TaskCreationForm({ quest, initial, state, taskLabels, onClose, onSave, submitLabel, scopeSphere, onGlobalChange, draftKey, quick }: {
  quest?: Quest; initial?: Partial<Quest>; state: GameState; taskLabels?: TaskLabel[];
  onClose: () => void; onSave: (task: TaskInput, labels: TaskLabel[], mode?: "more" | "edit") => void | Promise<void>;
  submitLabel?: string; scopeSphere?: string; onGlobalChange?: Dispatch<SetStateAction<GameState>>;
  draftKey?: string;
  quick?: React.ComponentProps<typeof TaskWindow>['quick'];
}) {
  const base = quest ?? initial;
  const [restoredText] = useState(() => {
    if (!draftKey || quest || initial?.name) return {};
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}') as Partial<Quest> & { attachments?: NonNullable<Quest['details']>['attachments'] };
      const goal = state.goals.find(item => item.id === saved.goalId);
      const fields: Partial<Quest> = {
        name: typeof saved?.name === 'string' ? saved.name.slice(0, 100) : '',
        notes: typeof saved?.notes === 'string' ? saved.notes.slice(0, 2000) : '',
        ...(saved.sphere && state.spheres[saved.sphere] ? { sphere: saved.sphere } : {}),
        ...(saved.difficulty && Object.hasOwn(difficulties, saved.difficulty) ? { difficulty: saved.difficulty } : {}),
        ...(goal ? { goalId: goal.id, sphere: goal.sphere, stageId: goal.stages?.find(item => item.id === saved.stageId)?.id } : {}),
        ...(saved.details && validTaskDetails(saved.details) ? { details: saved.details } : saved.attachments?.length ? { details: { attachments: saved.attachments } } : {}),
        planning: validTaskPlanning(saved.planning) ? saved.planning : undefined, rewardCoins: saved.rewardCoins, virtualRewardId: saved.virtualRewardId,
        startsAt: saved.startsAt, dueAt: saved.dueAt, deadlineAt: saved.deadlineAt,
        priority: saved.priority, estimateMinutes: saved.estimateMinutes, subtasks: saved.subtasks, repeat: saved.repeat, repeatRule: saved.repeatRule,
      };
      validateTaskEditorFields(fields);
      return fields;
    } catch { return {}; }
  });
  const [draft, setDraft] = useState<Quest>(() => ({
    name: '', sphere: 'tasks', difficulty: 'Medium', xp: 20, done: false, sourceType: 'USER_CREATED',
    ...base, ...restoredText, id: quest?.id ?? crypto.randomUUID(),
  }));
  const draftTextRef = useRef({ name: draft.name, notes: draft.notes });
  const [initialLabels] = useState(taskLabels ?? state.taskLabels ?? []);
  const [draftLabels, setLabels] = useState(initialLabels);
  const labels = [...(state.taskLabels ?? []), ...draftLabels.filter(label => !initialLabels.some(old => old.id === label.id) && !state.taskLabels?.some(old => old.id === label.id))];
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Keep focus on the task editor's own focus trap. Focusing the outer
    // native dialog would swallow Escape before TaskWindow can close it.
    const focusTarget = element?.querySelector<HTMLElement>('.twin');
    (focusTarget ?? element)?.focus();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (draftKey) saveEditorDraft(draftKey, draft, draftTextRef.current);
  }, [draftKey, draft]);
  function view(current: Quest): GameState {
    return { ...state, taskLabels: labels, quests: [...state.quests.filter(q => q.id !== current.id), current] };
  }
  return <dialog className={quick ? "task-editor-draft quick-task-form" : "task-editor-draft"} ref={dialog} tabIndex={-1} aria-label={quick ? "Быстрая задача" : submitLabel ?? (quest ? 'Изменить задачу' : 'Создать задачу')}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); }}>
    <TaskWindow quick={quick} taskId={draft.id} state={view(draft)} today={dateKey()} draftMode
      scopeSphere={scopeSphere} submitLabel={submitLabel ?? (quest ? 'Сохранить задачу' : 'Создать задачу')}
      notify={setNotice} onClose={onClose} notice={notice}
      onDraftText={draftKey ? (name, notes) => {
        draftTextRef.current = { name, notes };
        saveEditorDraft(draftKey, draft, draftTextRef.current);
      } : undefined}
      onChange={action => setDraft(current => {
        const next = typeof action === 'function' ? action(view(current)) : action;
        return next.quests.find(q => q.id === current.id) ?? current;
      })}
      onNewProject={onGlobalChange ? title => {
        const next = saveGoal(state, { name: title, sphere: draft.sphere, target: 100, reward: 100, progressMode: 'tasks' });
        const goal = next.goals.find(g => !state.goals.some(old => old.id === g.id))!;
        onGlobalChange(next); setDraft(q => ({ ...q, goalId: goal.id, stageId: undefined }));
      } : undefined}
      onNewStage={onGlobalChange && draft.goalId ? title => {
        const next = saveStage(state, draft.goalId!, { name: title, status: 'active' });
        const stage = next.goals.find(g => g.id === draft.goalId)!.stages!.at(-1)!;
        onGlobalChange(next); setDraft(q => ({ ...q, stageId: stage.id }));
      } : undefined}
      draftLabels={labels} onDraftLabels={setLabels}
      onSaveDraft={async (q, mode) => {
        validateTaskEditorFields(q);
        if (!q.name.trim()) throw new Error('Добавь название задачи.');
        const input: TaskInput = { ...q, xp: difficulties[q.difficulty as keyof typeof difficulties] };
        if (!quest) delete input.id;
        saveTask({ ...state, taskLabels: labels }, input);
        await onSave(input, labels, mode);
        if (draftKey) try { localStorage.removeItem(draftKey); } catch { /* Хранилище недоступно. */ }
        if (!mode) onClose();
      }} />
  </dialog>;
}
