import { useContext } from 'react';
import type { Quest } from '../game';
import { TickTickContext } from '../tickTickContext';
import { addDays, calendarItem, mondayOf } from '../tasksCalendar';
import { completedInWeek, matchesTaskStatus } from '../taskSummary';
import './TasksSummary.css';

export default function TasksSummary({ quests, today }: { quests: Quest[]; today: string }) {
  const manager = useContext(TickTickContext);
  const open = quests.filter((q) => !q.done && !q.wontDo);
  // День по местной зоне через calendarItem(), не по UTC-срезу строки (см. TasksAside.tsx).
  const day = (q: Quest) => calendarItem(q)?.day;
  const weekEnd = addDays(mondayOf(today), 6);
  const tiles: [string, number, string][] = [
    ['Сегодня', quests.filter(q => matchesTaskStatus(q, 'today', today)).length, 'не выполнено'],
    ['Просрочено', quests.filter(q => matchesTaskStatus(q, 'overdue', today)).length, 'требуют внимания'],
    ['На неделе', open.filter((q) => (day(q) ?? '') >= today && (day(q) ?? '') <= weekEnd).length, 'до воскресенья'],
    ['Из TickTick', quests.filter((q) => q.tickTickSharedAt || manager?.connection?.links[q.id]).length, 'в синхронизации'],
    ['Входящие', manager?.incoming.length ?? 0, 'ждут выбора'],
    ['Выполнено', completedInWeek(quests, today).length, 'за неделю'],
  ];
  return (
    <section className="tsum" aria-label="Сводка по задачам">
      {tiles.map(([label, value, hint]) => (
        <div key={label}><small>{label}</small><b>{value}</b><span>{hint}</span></div>
      ))}
    </section>
  );
}
