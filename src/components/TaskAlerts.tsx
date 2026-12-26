import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, Dispatch, SetStateAction } from 'react';
import type { GameState, Quest } from '../game';
import ReminderFocus from './ReminderFocus';
import FocusGlass from './FocusGlass';
import { androidAlarms, inAndroidApp, listenAndroidAlarms, resolveAndroidAlarm, syncAndroidAlarms } from '../androidBridge';
import { reminderTime, snoozeChoices, taskSchedule, webAlarmQueue } from '../taskReminders';
import type { TaskAlarm } from '../taskReminders';
import { showTaskNotification, cancelTaskNotification, reconcileTaskNotifications } from '../taskNotificationDelivery';
import { taskRoute } from '../taskRoutes';
import Icon from './Icon';
import './TaskAlerts.css';

type Props = {
  owner: string; confirmed?: boolean; state: GameState; onChange: Dispatch<SetStateAction<GameState>>;
  onOpen: (id: string, schedule: boolean) => void; onFinish: (task: Quest) => string | undefined; notify: (message: string) => void;
};

function readMemory(key: string) {
  try { return new Map<string, number>(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { return new Map<string, number>(); }
}

function useWebAlerts(owner: string, schedule: TaskAlarm[], confirmed: boolean) {
  const storage = 'pyl-task-alerts:' + owner;
  const [active, setActive] = useState<string[]>([]);
  const memory = useRef(new Map<string, number>());
  const previous = useRef(new Set<string>());
  const awaiting = useRef(new Set<string>());
  const authoritative = useRef(false);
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
    const keys = new Set(schedule.map(alarm => alarm.key));
    for (const key of previous.current) if (!keys.has(key)) awaiting.current.add(key);
    const firstConfirmed = confirmed && !authoritative.current;
    previous.current = keys;
    authoritative.current = confirmed;
    if (awaiting.current.size) queueMicrotask(() => setActive(items => items.filter(key => previous.current.has(key))));
    const keep = (key: string) => !authoritative.current || previous.current.has(key);
    if (firstConfirmed) void reconcileTaskNotifications(owner, keep);
    for (const key of awaiting.current) {
      if (keys.has(key)) awaiting.current.delete(key);
      else if (confirmed) void cancelTaskNotification(owner + key, () => keep(key)).then(closed => {
        if (closed) awaiting.current.delete(key);
      });
    }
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
        void showTaskNotification(r.name, [reminderTime(r), r.sphere, r.priority + ' приоритет', r.project, r.stage, r.description].filter(Boolean).join(' · '), '#' + taskRoute(r.taskId), owner + r.key);
      }
    }
    const timer = window.setInterval(check, 5000);
    check();
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [schedule, storage, owner, confirmed]);
  function dismiss(key: string, minutes: number) {
    if (minutes) {
      memory.current.set(key, Date.now() + minutes * 60000);
      try { localStorage.setItem(storage, JSON.stringify([...memory.current])); } catch { /* session only */ }
    }
    setActive(items => items.filter(k => k !== key));
    void cancelTaskNotification(owner + key);
  }
  return { active, dismiss };
}

export default function TaskAlerts({ owner, confirmed = true, state, onChange, onFinish, onOpen, notify }: Props) {
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  useEffect(() => {
    const refresh = () => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    window.addEventListener('focus', refresh);
    window.addEventListener('pyl-app-resume', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('pyl-app-resume', refresh); };
  }, []);
  // Reparse floating calendar times after a timezone change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const schedule = useMemo(() => taskSchedule(state.quests, owner, state.goals), [owner, state.quests, state.goals, zone]);
  const [focusKey, setFocusKey] = useState<string>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  useEffect(() => {
    if (inAndroidApp) syncAndroidAlarms(owner, schedule);
  }, [owner, schedule]);
  const native = useSyncExternalStore(listenAndroidAlarms, androidAlarms);
  const web = useWebAlerts(owner, schedule, confirmed);
  const handled = useRef(new Set<string>());
  const rows = native?.owner === owner ? native.active : [];
  const visible = schedule.filter(r => inAndroidApp
    ? rows.some(item => item.key === r.key && !item.command) : web.active.includes(r.key));

  function execute(alarm: TaskAlarm, action: 'open' | 'plan' | 'finish') {
    const task = state.quests.find(q => q.id === alarm.taskId);
    if (!task) return;
    if (action !== 'finish') { onOpen(task.id, action === 'plan'); return; }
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

function AlarmDescription({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const node = ref.current!;
    const observer = new ResizeObserver(() => {
      if (!expanded) setLong(node.scrollHeight > node.clientHeight + 1);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, expanded]);
  return <>
    <div className="pyl-alarm-notes" id="alarm-description" ref={ref} data-expanded={expanded}>{text}</div>
    {long && <button className="pyl-alarm-more" aria-expanded={expanded} aria-controls="alarm-description"
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Свернуть' : 'Развернуть'}<Icon name="chevronDown" size={17} /></button>}
  </>;
}

function AlertCard({ alarm, count, act, error }: {
  alarm: TaskAlarm; count: number; error?: string; act: (action: 'open' | 'plan' | 'focus' | 'finish' | number) => void;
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
    <header><button className="pyl-alarm-when" aria-label={'Изменить время задачи · ' + reminderTime(alarm)} onClick={() => act('plan')}>
      <Icon name="bell" size={20} />{reminderTime(alarm)}<Icon name="pencil" size={16} />
    </button>
      <button aria-label="Закрыть напоминание" onClick={() => act(0)}><Icon name="close" /></button>
    </header>
    <div className="pyl-alarm-content">
    <button className="pyl-alarm-title" id="pyl-alarm-title" onClick={() => act('open')}>{alarm.name}</button>
    {alarm.description && <AlarmDescription text={alarm.description} />}
    <dl className="pyl-alarm-tags">
      <div><dt>{alarm.sphereIcon === '💼'
        ? <svg width="23" height="23" viewBox="0 0 24 24" fill="#2789eb" stroke="#7adeff" strokeWidth="1.6" aria-hidden="true">
            <path d="M8 7V4Q8 3 10 3H14Q16 3 16 4V7M2 10Q2 7 5 7H19Q22 7 22 10V18Q22 21 19 21H5Q2 21 2 18ZM2 12H22M12 12V15"/>
          </svg>
        : <i aria-hidden="true">{alarm.sphereIcon}</i>}Сфера</dt><dd>{alarm.sphere}</dd></div>
      <div className="pyl-alarm-priority" style={{ '--accent': alarm.priorityColor } as CSSProperties}>
        <dt><Icon name="flag" size={23} />Приоритет</dt><dd>{alarm.priority}</dd>
      </div>
      {alarm.project && <div>
        <dt><svg width="23" height="23" viewBox="0 0 24 24" fill="#268cea" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2 7a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20"/>
        </svg>Проект</dt><dd>{alarm.project}</dd>
      </div>}
      {alarm.stage && <div><dt><Icon name="layers" size={23} />Этап</dt><dd>{alarm.stage}</dd></div>}
    </dl>
    {count > 1 && <div className="pyl-alarm-count">Ещё напоминаний · {count - 1}</div>}
    {error && <p role="alert">{error}</p>}
    </div>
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
