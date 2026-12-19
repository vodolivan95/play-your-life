import { useEffect, useRef, useState } from 'react';
import type { Quest } from '../game';
import { taskRoute } from '../taskRoutes';
import { dueTaskReminders } from '../taskReminders';
import { showSystemNotification } from '../systemNotify';
import { habitDate, habitDue, habitRecordedValue } from '../personalQuests';
import type { Habit, HabitCompletion } from '../personalQuests';

type Alert = { key: string; name: string; id: string; kind: 'task' | 'habit' };
export default function TaskReminders({ tasks, habits, history, ownerId, onOpen, onOpenHabit }: {
  tasks: Quest[]; habits: Habit[]; history: HabitCompletion[]; ownerId: string;
  onOpen: (id: string) => void; onOpenHabit: () => void;
}) {
  const latest = useRef({ tasks, habits, history, ownerId });
  useEffect(() => { latest.current = { tasks, habits, history, ownerId }; }, [tasks, habits, history, ownerId]);
  const fired = useRef(new Set<string>());
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(() => {
    function check() {
      const current = latest.current;
      const now = new Date();
      const pending: Alert[] = dueTaskReminders(current.tasks, now.getTime()).map(reminder => ({ key: `task-${reminder.key}`, name: reminder.name, id: reminder.taskId, kind: 'task' }));
      for (const habit of current.habits) {
        if (habit.ownerId !== current.ownerId || habit.reminder?.source !== 'pyl' || !habitDue(habit, now)) continue;
        const time = habitDate(habit, now).toISOString();
        const [day, local] = time.split('T');
        if (local.slice(0, 5) < habit.reminder.time || habitRecordedValue(habit, day, current.history) >= habit.targetValue) continue;
        pending.push({ key: `habit-${habit.id}-${day}`, name: habit.title, id: habit.id, kind: 'habit' });
      }
      const next = pending.filter(r => !fired.current.has(r.key));
      if (!next.length) return;
      next.forEach(r => {
        fired.current.add(r.key);
        void showSystemNotification(r.kind === 'habit' ? 'Напоминание о привычке' : '⏰ Напоминание о задаче', r.name, r.kind === 'habit' ? '#open=quests' : '#' + taskRoute(r.id), r.key);
      });
      setAlerts(old => [...old, ...next].slice(-10));
    }
    const interval = window.setInterval(check, 15000);
    check();
    window.addEventListener('focus', check);
    return () => { clearInterval(interval); window.removeEventListener('focus', check); };
  }, []);
  if (!alerts.length) return null;
  return <aside className="task-reminder-alerts" aria-label="Напоминания" aria-live="polite">
    {alerts.map(r => <div key={r.key}><button onClick={() => { if (r.kind === 'habit') onOpenHabit(); else onOpen(r.id); setAlerts(old => old.filter(x => x.key !== r.key)); }}>♧ {r.name}</button>
      <button aria-label={`Закрыть напоминание ${r.name}`} onClick={() => setAlerts(old => old.filter(x => x.key !== r.key))}>×</button></div>)}
  </aside>;
}
