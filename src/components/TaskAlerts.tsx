import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState, Quest } from '../game';
import ReminderFocus from './ReminderFocus';
import FocusGlass from './FocusGlass';
import { androidAlarms, inAndroidApp, listenAndroidAlarms, resolveAndroidAlarm, syncAndroidAlarms } from '../androidBridge';
import { reminderTime, snoozeChoices, taskSchedule, webAlarmQueue } from '../taskReminders';
import type { TaskAlarm } from '../taskReminders';
import { showSystemNotification } from '../systemNotify';
import { taskRoute } from '../taskRoutes';
import Icon from './Icon';
import './TaskAlerts.css';

type Props = {
  owner: string; state: GameState; onChange: Dispatch<SetStateAction<GameState>>;
  onOpen: (id: string) => void; onFinish: (task: Quest) => string | undefined; notify: (message: string) => void;
};

function readMemory(key: string) {
  try { return new Map<string, number>(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { return new Map<string, number>(); }
}

function useWebAlerts(owner: string, schedule: TaskAlarm[]) {
  const storage = 'pyl-task-alerts:' + owner;
  const [active, setActive] = useState<string[]>([]);
  const memory = useRef(new Map<string, number>());
  useEffect(() => {
    if (inAndroidApp) return;
    memory.current = readMemory(storage);
    const changed = (event: StorageEvent) => {
      if (event.key !== storage) return;
      memory.current = readMemory(storage);
      setActive(items => items.filter(key => !memory.current.get(key)));
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [storage]);
  useEffect(() => {
    if (inAndroidApp) return;
    function check() {
      const now = Date.now();
      const next = webAlarmQueue(schedule, memory.current, now);
      const old = JSON.stringify([...memory.current]);
      memory.current = next.memory;
      const saved = JSON.stringify([...next.memory]);
      if (saved !== old) {
        try { localStorage.setItem(storage, saved); } catch { /* session only */ }
      }
      if (!next.active.length) return;
      setActive(items => [...new Set([...items, ...next.active.map(r => r.key)])]);
      if (document.visibilityState === 'visible') navigator.vibrate?.([220, 100, 300]);
      for (const r of next.active) {
        void showSystemNotification(r.name, reminderTime(r), '#' + taskRoute(r.taskId), owner + r.key);
      }
    }
    const timer = window.setInterval(check, 5000);
    check();
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [schedule, storage, owner]);
  function dismiss(key: string, minutes: number) {
    if (minutes) {
      memory.current.set(key, Date.now() + minutes * 60000);
      try { localStorage.setItem(storage, JSON.stringify([...memory.current])); } catch { /* session only */ }
    }
    setActive(items => items.filter(k => k !== key));
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration().then(reg => reg?.getNotifications({ tag: owner + key }))
        .then(notes => notes?.forEach(note => note.close())).catch(() => undefined);
    }
  }
  return { active, dismiss };
}

export default function TaskAlerts({ owner, state, onChange, onFinish, onOpen, notify }: Props) {
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  useEffect(() => {
    const refresh = () => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    window.addEventListener('focus', refresh);
    window.addEventListener('pyl-app-resume', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('pyl-app-resume', refresh); };
  }, []);
  // Reparse floating calendar times after a timezone change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const schedule = useMemo(() => taskSchedule(state.quests, owner), [owner, state.quests, zone]);
  const [focusKey, setFocusKey] = useState<string>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  useEffect(() => {
    if (inAndroidApp) syncAndroidAlarms(owner, schedule);
  }, [owner, schedule]);
  const native = useSyncExternalStore(listenAndroidAlarms, androidAlarms);
  const web = useWebAlerts(owner, schedule);
  const handled = useRef(new Set<string>());
  const rows = native?.owner === owner ? native.active : [];
  const visible = schedule.filter(r => inAndroidApp
    ? rows.some(item => item.key === r.key && !item.command) : web.active.includes(r.key));

  function execute(alarm: TaskAlarm, action: 'open' | 'finish') {
    const task = state.quests.find(q => q.id === alarm.taskId);
    if (!task) return;
    if (action === 'open') { onOpen(task.id); return; }
    return onFinish(task);
  }

  // Resolve only the exact occurrence for the loaded account, never an id from an external URL.
  useEffect(() => {
    const item = rows.find(row => row.command && !handled.current.has(row.token));
    if (!item?.command) return;
    const alarm = schedule.find(r => r.key === item.key);
    if (alarm && item.command === 'focus') return;
    handled.current.add(item.token);
    const reason = alarm && item.command !== 'focus' && execute(alarm, item.command);
    if (!alarm) notify('Это напоминание уже неактуально.');
    if (reason) queueMicrotask(() => setFailure({ key: item.key, message: reason }));
    resolveAndroidAlarm(item.token, 0, !!reason);
  });

  const command = rows.find(row => row.command === 'focus');
  const selected = command ? schedule.find(r => r.key === command.key) : visible.find(r => r.key === focusKey);
  const target = selected && state.quests.find(q => q.id === selected.taskId);
  if (selected && target) {
    const leave = (message?: string) => {
      setFocusKey(undefined);
      if (command) handled.current.add(command.token);
      if (message) {
        const token = rows.find(r => r.key === selected.key)?.token;
        if (token) resolveAndroidAlarm(token);
        else web.dismiss(selected.key, 0);
        notify(message);
      } else if (command) resolveAndroidAlarm(command.token, 0, true);
    };
    return <ReminderFocus key={selected.key} owner={owner} alarm={selected} state={state} task={target}
      onChange={onChange} onBack={() => leave()} onStarted={leave} />;
  }

  const alarm = visible[0];
  if (!alarm) return null;
  return <AlertCard key={alarm.key} alarm={alarm} count={visible.length}
    error={failure?.key === alarm.key ? failure.message : undefined} act={action => {
    if (action === 'focus') { setFocusKey(alarm.key); return; }
    const reason = typeof action === 'string' && execute(alarm, action);
    if (reason) { setFailure({ key: alarm.key, message: reason }); return; }
    setFailure(undefined);
    const minutes = typeof action === 'number' ? action : 0;
    if (inAndroidApp) {
      const item = rows.find(row => row.key === alarm.key);
      if (item) resolveAndroidAlarm(item.token, minutes);
    } else web.dismiss(alarm.key, minutes);
    if (minutes) notify('Напомню через ' + minutes + ' мин');
  }} />;
}

function AlertCard({ alarm, count, act, error }: {
  alarm: TaskAlarm; count: number; error?: string; act: (action: 'open' | 'focus' | 'finish' | number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choose, setChoose] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="pyl-alarm" aria-labelledby="pyl-alarm-title"
    onCancel={event => { event.preventDefault(); act(0); }}>
    <header><Icon name="bell" size={20} />{reminderTime(alarm)}
      <button aria-label="Закрыть напоминание" onClick={() => act(0)}><Icon name="close" /></button>
    </header>
    <button className="pyl-alarm-title" id="pyl-alarm-title" onClick={() => act('open')}>{alarm.name}</button>
    <div className="pyl-alarm-list"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 7a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>Мои задачи{count > 1 && ' · ещё ' + (count - 1)}</div>
    {error && <p role="alert">{error}</p>}
    {choose ? <div className="pyl-alarm-delays">
      <button onClick={() => setChoose(false)}>← Назад</button>
      {snoozeChoices.map(n => <button key={n} onClick={() => act(n)}>{n} мин</button>)}
    </div> : <div className="pyl-alarm-actions">
      <button onClick={() => setChoose(true)}><Icon name="clock" size={34} />Отсрочка</button>
      <button onClick={() => act('focus')}><FocusGlass size={48} />Фокус</button>
      <button onClick={() => act('finish')}><Icon name="check" size={32} />Завершить</button>
    </div>}
  </dialog>;
}
