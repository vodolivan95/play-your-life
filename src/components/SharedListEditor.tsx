import { useRef, useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { SharedTask } from '../sharedTasks';
import { dateKey } from '../game';
import type { GameState } from '../game';
import { projectState } from '../sharedWorkspace';
import { writeTask } from '../sharedWorkspaceWrite';
import TaskWindow from './TaskWindow';

export default function SharedListEditor({ database, userId, spaceId, task, onClose, notify }: {
  database: Firestore; userId: string; spaceId: string; task: SharedTask; onClose: () => void; notify: (message: string) => void;
}) {
  const [local, setLocal] = useState<GameState>();
  const queue = useRef(Promise.resolve());
  const draft = useRef<GameState | null>(null);
  const [pending, setPending] = useState(false);
  const base = projectState({ projectId: 'inbox', project: '', stages: [],
    tasks: [{ id: task.id, name: task.name, done: task.done, stageId: null, details: task }] }, local);
  base.goals = [];
  base.quests[0].goalId = undefined;
  const state = pending && local ? local : base;
  const change = (action: import('react').SetStateAction<GameState>) => {
    const current = draft.current ?? state;
    const next = typeof action === 'function' ? action(current) : action;
    draft.current = next;
    setLocal(next);
    setPending(true);
    const save = queue.current.then(() => writeTask({ database, userId, spaceId }, current.quests[0], next.quests[0]));
    queue.current = save;
    void save.catch(() => notify('Не удалось сохранить общую задачу. Проверь изменения второго участника.')).finally(() => {
      if (queue.current === save) {
        queue.current = Promise.resolve();
        draft.current = null;
        setPending(false);
      }
    });
  };
  const finish = (done: boolean) => change(current => ({ ...current,
    quests: current.quests.map(q => ({ ...q, done, completedAt: done ? new Date().toISOString() : undefined })) }));
  return <TaskWindow ownerId={userId} taskId={task.id} state={state} today={dateKey(new Date())}
    onChange={change} onClose={onClose} onComplete={() => finish(true)} onUndo={() => finish(false)} notify={notify}
    notice="Общая задача. Дополнительные личные настройки доступны в текущем окне." />;
}
