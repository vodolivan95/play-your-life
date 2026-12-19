import { useEffect, useRef, useState } from 'react';
import { showSystemNotification } from '../systemNotify';
import { habitDate, habitDue, habitRecordedValue } from '../personalQuests';
import type { Habit, HabitCompletion } from '../personalQuests';

type Alert = { key: string; name: string; id: string };
export default function TaskReminders({ habits, history, ownerId, onOpenHabit }: {
  habits: Habit[]; history: HabitCompletion[]; ownerId: string;
  onOpenHabit: () => void;
}) {
  const latest = useRef({ habits, history, ownerId });
  useEffect(() => { latest.current = { habits, history, ownerId }; }, [habits, history, ownerId]);
  const fired = useRef(new Set<string>());
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(() => {
    function check() {
      const current = latest.current;
      const now = new Date();
      const pending: Alert[] = [];
      for (const habit of current.habits) {
        if (habit.ownerId !== current.ownerId || habit.reminder?.source !== 'pyl' || !habitDue(habit, now)) continue;
        const time = habitDate(habit, now).toISOString();
        const [day, local] = time.split('T');
        if (local.slice(0, 5) < habit.reminder.time || habitRecordedValue(habit, day, current.history) >= habit.targetValue) continue;
        pending.push({ key: `habit-${habit.id}-${day}`, name: habit.title, id: habit.id });
      }
      const next = pending.filter(r => !fired.current.has(r.key));
      if (!next.length) return;
      next.forEach(r => {
        fired.current.add(r.key);
        void showSystemNotification('Напоминание о привычке', r.name, '#open=quests', r.key);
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
    {alerts.map(r => <div key={r.key}><button onClick={() => { onOpenHabit(); setAlerts(old => old.filter(x => x.key !== r.key)); }}>♧ {r.name}</button>
      <button aria-label={`Закрыть напоминание ${r.name}`} onClick={() => setAlerts(old => old.filter(x => x.key !== r.key))}>×</button></div>)}
  </aside>;
}
