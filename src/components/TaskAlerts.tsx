import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, Dispatch, SetStateAction } from 'react';
import { spheres } from '../game';
import { updateTaskSettings, type TaskPatch } from '../taskSettings';
import type { GameState, Quest } from '../game';
import ReminderFocus from './ReminderFocus';
import FocusGlass from './FocusGlass';
import { androidAlarms, inAndroidApp, listenAndroidAlarms, resolveAndroidAlarm, syncAndroidAlarms } from '../androidBridge';
import { reminderTime, snoozeChoices, taskSchedule, webAlarmQueue } from '../taskReminders';
import type { TaskAlarm } from '../taskReminders';
import { acknowledgeSystemClicks, showSystemNotification } from '../systemNotify';
import { notificationText, quietUntil, readNotificationSettings } from '../notificationSettings';
import { taskRoute } from '../taskRoutes';
import Icon from './Icon';
import './TaskAlerts.css';

type Props = {
  owner: string; state: GameState; onChange: Dispatch<SetStateAction<GameState>>;
  onOpen: (id: string, schedule: boolean) => void; onFinish: (task: Quest) => string | undefined; notify: (message: string) => void;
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
      setActive(items => items.filter(key => !memory.current.has(key)));
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [storage]);
  useEffect(() => {
    if (inAndroidApp) return;
    const tags = new Map(schedule.map(alarm => [owner + alarm.key, alarm.key]));
    function check() {
      const queuedClicks = acknowledgeSystemClicks(new Set(tags.keys()));
      for (const tag of queuedClicks) memory.current.set(tags.get(tag)!, 0);
      if (queuedClicks.length) {
        try { localStorage.setItem(storage, JSON.stringify([...memory.current])); } catch { /* session only */ }
      }
      const now = Date.now();
      const preferences = readNotificationSettings();
      const next = webAlarmQueue(schedule, memory.current, now, preferences.repeatUnacknowledged);
      const old = JSON.stringify([...memory.current]);
      memory.current = next.memory;
      const quietEnd = quietUntil(new Date(now), preferences);
      if (quietEnd) next.active.forEach(r => memory.current.set(r.key, quietEnd));
      else if (preferences.repeatUnacknowledged) next.active.forEach(r => memory.current.set(r.key, -(now + preferences.repeatMinutes * 60000)));
      const saved = JSON.stringify([...next.memory]);
      if (saved !== old) {
        try { localStorage.setItem(storage, saved); } catch { /* session only */ }
      }
      if (!next.active.length || quietEnd) return;
      setActive(items => [...new Set([...items, ...next.active.map(r => r.key)])]);
      if (preferences.vibrate && document.visibilityState === 'visible') navigator.vibrate?.([220, 100, 300]);
      for (const r of next.active) {
        const { title, body } = notificationText(preferences.lockScreen, r.name,
          [reminderTime(r), r.sphere, r.priority + ' приоритет', r.project, r.stage, r.description].filter(Boolean).join(' · '));
        void showSystemNotification(title, body, '#' + taskRoute(r.taskId), owner + r.key, preferences.sound ? undefined : true);
      }
    }
    const timer = window.setInterval(check, 5000);
    check();
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [schedule, storage, owner]);
  useEffect(() => {
    if (inAndroidApp) return;
    const opened = (event: Event) => {
      const tag = (event as CustomEvent<unknown>).detail;
      const alarm = schedule.find(item => owner + item.key === tag);
      if (alarm) { acknowledgeSystemClicks(new Set([owner + alarm.key])); acknowledge(alarm.key, 0); }
    };
    let visibility = readNotificationSettings().lockScreen;
    const privacyChanged = () => {
      const mode = readNotificationSettings().lockScreen;
      if (visibility === mode) return;
      visibility = mode;
      if (!('serviceWorker' in navigator)) return;
      const prefix = owner + '[';
      void navigator.serviceWorker.getRegistration().then(reg => reg?.getNotifications())
        .then(notes => notes?.filter(note => note.tag.startsWith(prefix)).forEach(note => note.close())).catch(() => undefined);
    };
    window.addEventListener('pyl-notification-opened', opened);
    window.addEventListener('pyl-notification-settings', privacyChanged);
    return () => {
      window.removeEventListener('pyl-notification-opened', opened);
      window.removeEventListener('pyl-notification-settings', privacyChanged);
    };
    function acknowledge(key: string, minutes: number) {
      memory.current.set(key, minutes ? Date.now() + minutes * 60000 : 0);
      try { localStorage.setItem(storage, JSON.stringify([...memory.current])); } catch { /* session only */ }
      setActive(items => items.filter(k => k !== key));
    }
  }, [storage, schedule, owner]);
  function dismiss(key: string, minutes: number) {
    memory.current.set(key, minutes ? Date.now() + minutes * 60000 : 0);
    try { localStorage.setItem(storage, JSON.stringify([...memory.current])); } catch { /* session only */ }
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
  const [preferences, setPreferences] = useState(() => readNotificationSettings());
  useEffect(() => { const refresh = () => setPreferences(readNotificationSettings()); window.addEventListener('pyl-notification-settings', refresh); return () => window.removeEventListener('pyl-notification-settings', refresh); }, []);
  const schedule = useMemo(() => { void zone; return taskSchedule(state.quests, owner, state.goals, preferences); }, [owner, state.quests, state.goals, preferences, zone]);
  const [focusKey, setFocusKey] = useState<string>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  useEffect(() => {
    if (inAndroidApp) syncAndroidAlarms(owner, schedule, preferences.lockScreen);
  }, [owner, schedule, preferences.lockScreen]);
  const native = useSyncExternalStore(listenAndroidAlarms, androidAlarms);
  const web = useWebAlerts(owner, schedule);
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
  const task = state.quests.find(q => q.id === alarm.taskId);
  if (!task) return null;
  function edit(patch: TaskPatch) {
    try {
      const next = updateTaskSettings(state, task!.id, patch);
      onChange(next);
      setFailure(undefined);
    } catch (error) {
      setFailure({ key: alarm.key, message: (error as Error).message });
    }
  }
  return <AlertCard task={task} edit={edit} key={alarm.key} alarm={alarm} count={visible.length} snoozes={preferences.snoozeMinutes}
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

function AlertCard({ alarm, count, snoozes, act, error, task, edit }: {
  task: Quest; edit: (patch: TaskPatch) => void;
  alarm: TaskAlarm; count: number; snoozes: number[]; error?: string; act: (action: 'open' | 'plan' | 'focus' | 'finish' | number) => void;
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
    <div className="pyl-alarm-tags">
      <label>
        <span aria-hidden="true">{alarm.sphereIcon}</span><span>{alarm.sphere}</span>
        <select aria-label="Сфера задачи" value={task.sphere} onChange={event => {
          const sphere = event.target.value;
          if (task.goalId && !window.confirm('Смена сферы отвяжет задачу от проекта и этапа. Продолжить?')) return;
          edit({ sphere, goalId: null });
        }}>
          {spheres.map(area => <option key={area.id} value={area.id}>{area.name}</option>)}
        </select>
      </label>
      <label className="pyl-alarm-priority" style={{ '--accent': alarm.priorityColor } as CSSProperties}>
        <Icon name="flag" size={19} /><span><span>{alarm.priority}</span> приоритет</span>
        <select aria-label="Приоритет задачи" value={task.priority === 'high' && task.planning?.urgent ? 'critical' : task.priority ?? 'normal'}
          onChange={event => {
            const value = event.target.value;
            edit({ priority: value === 'critical' ? 'high' : value as Quest['priority'],
              planning: { ...task.planning, urgent: value === 'critical' } });
          }}>
          <option value="low">Низкий</option><option value="normal">Средний</option>
          <option value="high">Высокий</option><option value="critical">Критичный</option>
        </select>
      </label>
    </div>
    {alarm.project && <div className="pyl-alarm-project"><span>{alarm.project}</span>{alarm.stage && <> · <span>{alarm.stage}</span></>}</div>}
    {count > 1 && <div className="pyl-alarm-count">Ещё напоминаний · {count - 1}</div>}
    {error && <p role="alert">{error}</p>}
    </div>
    {choose ? <div className="pyl-alarm-delays">
      <button onClick={() => setChoose(false)}>← Назад</button>
      {(snoozes.length ? snoozes : snoozeChoices).map(n => <button key={n} onClick={() => act(n)}>{n} мин</button>)}
    </div> : <div className="pyl-alarm-actions">
      <button onClick={() => setChoose(true)}><Icon name="clock" size={22} />Отсрочка</button>
      <button onClick={() => act('focus')}><FocusGlass size={27} />Фокус</button>
      <button onClick={() => act('finish')}><Icon name="check" size={22} />Завершить</button>
    </div>}
  </dialog>;
}
