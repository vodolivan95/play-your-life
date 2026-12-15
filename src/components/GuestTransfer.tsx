import { useState } from 'react';
import type { GameState } from '../game';
import { saveGoal } from '../planning';
import { saveCustomQuest, saveHabit } from '../personalQuests';

const same = (a: string, b: string) => a.trim().toLocaleLowerCase('ru') === b.trim().toLocaleLowerCase('ru');

export default function GuestTransfer({ device, cloud, ownerId, onImport, onClose }: {
  device: GameState; cloud: GameState; ownerId: string; onImport: (state: GameState) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<string>();
  const [notice, setNotice] = useState('');
  const projects = device.goals.filter(goal => !goal.rewarded);
  const tasks = device.quests.filter(task => !task.done && !task.wontDo && !task.planning?.archivedAt);
  const habits = (device.habits ?? []).filter(habit => habit.isActive);
  const rows = [
    ...projects.map(goal => ({ key: `goal:${goal.id}`, label: `Проект · ${goal.name}`, exists: cloud.goals.some(item => item.id === goal.id || item.sphere === goal.sphere && same(item.name, goal.name)) })),
    ...tasks.map(task => ({ key: `task:${task.id}`, label: `Задача · ${task.name}`, exists: cloud.quests.some(item => item.id === task.id || item.sphere === task.sphere && same(item.name, task.name)) })),
    ...habits.map(habit => ({ key: `habit:${habit.id}`, label: `Привычка · ${habit.title}`, exists: (cloud.habits ?? []).some(item => item.id === habit.id || item.sphere === habit.sphere && same(item.title, habit.title)) })),
  ];
  function copy() {
    if (!rows.some(row => row.key === picked && !row.exists)) return;
    try {
      const goal = projects.find(item => `goal:${item.id}` === picked);
      const task = tasks.find(item => `task:${item.id}` === picked);
      const habit = habits.find(item => `habit:${item.id}` === picked);
      if (goal) onImport(saveGoal(cloud, { name: goal.name, sphere: goal.sphere, target: goal.target, reward: goal.reward, progressMode: goal.progressMode, description: goal.description }));
      if (task) {
        const origin = projects.find(item => item.id === task.goalId);
        const destination = origin && cloud.goals.find(item => item.sphere === origin.sphere && same(item.name, origin.name));
        onImport(saveCustomQuest(cloud, { name: task.name, sphere: task.sphere, difficulty: task.difficulty, notes: task.notes, dueAt: task.dueAt, startsAt: task.startsAt, goalId: destination?.id }, ownerId));
      }
      if (habit) {
        const { title, sphere, iconId, targetValue, unit, weekdays, rewardCoins } = habit;
        onImport(saveHabit(cloud, { title, sphere, iconId, targetValue, unit, weekdays, rewardCoins }, ownerId));
      }
      setPicked(undefined);
      setNotice('Запись скопирована в игру аккаунта. Локальная копия сохранена.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Запись не удалось перенести.'); }
  }
  return <section className="panel" aria-label="Перенос игры с устройства">
    <h2>Записи на этом устройстве</h2>
    <p>Можно копировать открытые задачи, незавершённые проекты и активные привычки. История выполнения, этапы и награды остаются в локальной игре.</p>
    {!rows.length ? <p>Записей для переноса пока нет.</p> : <ul>{rows.map(row => <li key={row.key}>
      <label><input type="radio" name="device-game-record" disabled={row.exists} checked={picked === row.key} onChange={() => setPicked(row.key)} /> {row.label}{row.exists && ' · уже в аккаунте'}</label>
    </li>)}</ul>}
    {notice && <p role="status">{notice}</p>}
    <div className="quick-task-actions">
      <button className="secondary-button" type="button" onClick={onClose}>Закрыть список</button>
      <button className="primary-button" type="button" disabled={!picked} onClick={copy}>Скопировать запись</button>
    </div>
  </section>;
}
