import type { Quest } from '../game';
import { addDays, calendarItem, mondayOf } from '../tasksCalendar';
import { completedInWeek, matchesTaskStatus } from '../taskSummary';
import './TasksSummary.css';

export default function TasksSummary({ quests, today }: { quests: Quest[]; today: string }) {
  const open = quests.filter((q) => !q.done && !q.wontDo);
  // День по местной зоне через calendarItem(), не по UTC-срезу строки (см. TasksAside.tsx).
  const day = (q: Quest) => calendarItem(q)?.day;
  const weekEnd = addDays(mondayOf(today), 6);
  const tiles: [string, number, string][] = [
    ['Сегодня', quests.filter(q => matchesTaskStatus(q, 'today', today)).length, 'не выполнено'],
    ['Просрочено', quests.filter(q => matchesTaskStatus(q, 'overdue', today)).length, 'требуют внимания'],
    ['На неделе', open.filter((q) => (day(q) ?? '') >= today && (day(q) ?? '') <= weekEnd).length, 'до воскресенья'],
    ['Без срока', open.filter(q => !day(q)).length, 'активных'],
    ['Входящие', open.filter(q => !q.goalId).length, 'без проекта'],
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
