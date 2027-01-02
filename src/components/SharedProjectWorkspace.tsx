import { useRef, useState } from 'react';
import type { ReactNode, SetStateAction } from 'react';
import type { GameState } from '../game';
import { readGoalRoute } from '../goalRoutes';
import { projectState } from '../sharedWorkspace';
import type { ProjectData } from '../sharedWorkspace';
import { writeProject } from '../sharedWorkspaceWrite';
import type { SharedTarget } from '../sharedWorkspaceWrite';
import GoalsBoard from './GoalsBoard';

type Props = ProjectData & {
  userId: string; spaceId: string; target?: SharedTarget;
  onClose: () => void; children?: ReactNode;
};

// Store only additional settings under the current member's key.
function preferences(state: GameState) {
  const goal = state.goals[0];
  return {
    goal: { image: goal.image, description: goal.description, motivation: goal.motivation,
      startsAt: goal.startsAt, dueAt: goal.dueAt, paused: goal.paused, reward: goal.reward,
      rarity: goal.rarity, achievementTitle: goal.achievementTitle, materials: goal.materials },
    stages: goal.stages?.map(stage => ({ ...stage, name: undefined })),
    tasks: state.quests.map(task => ({ id: task.id, details: task.details, planning: task.planning,
      estimateMinutes: task.estimateMinutes, difficulty: task.difficulty, xp: task.xp, rewardCoins: task.rewardCoins,
      required: task.required, coverImage: task.coverImage, labelId: task.labelId })),
    taskLabels: state.taskLabels,
  };
}

function restore(data: ProjectData, key: string) {
  const state = projectState(data);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return state;
    const saved = JSON.parse(raw) as ReturnType<typeof preferences>;
    const goal = state.goals[0];
    Object.assign(goal, saved.goal);
    goal.stages = goal.stages?.map(s => ({ ...s, ...saved.stages?.find(item => item.id === s.id), name: s.name }));
    state.quests = state.quests.map(q => ({ ...q, ...saved.tasks.find(item => item.id === q.id) }));
    state.taskLabels = saved.taskLabels;
    return projectState(data, state);
  } catch { return projectState(data); }
}

export default function SharedProjectWorkspace(props: Props) {
  const { projectId, userId, spaceId, target, onClose } = props;
  const key = JSON.stringify(['shared-view', userId, spaceId, projectId]);
  const [local, setLocal] = useState(() => restore(props, key));
  const [stageId, setStageId] = useState<string>();
  const [message, notify] = useState('');
  const [error, fail] = useState('');
  const [pending, setPending] = useState(false);
  const queue = useRef(Promise.resolve());
  const draft = useRef<GameState | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const state = pending ? local : projectState(props, local);
  const navigate = (id?: string) => {
    setStageId(id);
    root.current?.closest('dialog')?.scrollTo(0, 0);
  };
  const change = (action: SetStateAction<GameState>) => {
    if (!target) { fail('Это копия для просмотра. Для редактирования владелец должен подключить совместную работу.'); return; }
    const before = draft.current ?? state;
    const next = typeof action === 'function' ? action(before) : action;
    if (before === next) return;
    draft.current = next;
    setLocal(next);
    setPending(true);
    fail('');
    const save = queue.current.then(async () => {
      await writeProject(target, before, next);
      try { localStorage.setItem(key, JSON.stringify(preferences(next))); }
      catch { fail('Не удалось сохранить личные настройки на устройстве.'); }
    });
    queue.current = save;
    void save.catch(reason => fail(reason instanceof Error ? reason.message : 'Изменения не сохранены.')).finally(() => {
      if (queue.current === save) {
        queue.current = Promise.resolve();
        draft.current = null;
        setPending(false);
      }
    });
  };
  return <div ref={root} onClickCapture={event => {
    const link = (event.target as Element).closest('a');
    const route = link && readGoalRoute(link.hash);
    if (route && route.goalId === projectId) {
      event.preventDefault();
      event.stopPropagation();
      navigate(route.stageId);
    }
  }}>
    <small>{target ? 'Общие данные — названия, задачи, сроки задач, чек-листы и выполнение. Оформление и дополнительные настройки остаются на этом устройстве.' : 'Опубликованная копия доступна для просмотра.'}</small>
    {(error || pending || message) && <div role="status" className="shared-feedback">{error || (pending ? 'Сохранение…' : message)}</div>}
    <GoalsBoard embedded state={state} ownerId={userId} onChange={change} selectedId={projectId}
      stageId={stageId} onNotify={notify} onSelect={(id, stage) => id ? navigate(stage) : onClose()}
      onNew={onClose} onNewTask={onClose} onSphere={onClose} backLabel="← Совместные проекты" />
    {!stageId && <div className="shared-tools">{props.children}</div>}
  </div>;
}
