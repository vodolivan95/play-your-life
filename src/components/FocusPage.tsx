import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { dateKey, type GameState } from '../game';
import {
  dayFocus, discardFocus, finishFocus, focusRecords, focusSnapshot, formatClock,
  formatFocus, pauseFocus, resumeFocus, startFocus, startStopwatch, FOCUS_CUSTOM_MINUTES,
} from '../focusSessions';
import { useNow } from '../useNow';
import BrandLogo from './BrandLogo';
import Icon from './Icon';
import { useDeviceSetting } from './useDeviceSetting';
import './FocusPage.css';

type Preferences = { presets: number[]; short: number; long: number; cycles: number; goal: number };
const defaults: Preferences = { presets: [25, 45, 60], short: 5, long: 15, cycles: 4, goal: 120 };
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
const valid = (v: unknown): v is Preferences => {
  if (!v || typeof v !== 'object') return false;
  const p = v as Preferences;
  return Array.isArray(p.presets) && p.presets.length > 0 && p.presets.length <= 20 &&
    new Set(p.presets).size === p.presets.length && p.presets.every(n => integer(n, 1, FOCUS_CUSTOM_MINUTES.max)) &&
    integer(p.short, 1, 60) && integer(p.long, 1, 120) && integer(p.cycles, 1, 12) && integer(p.goal, 1, 1440);
};

export default function FocusPage({ state, onChange, notify, onCreate, ownerId }: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  notify: (text: string) => void;
  onCreate: () => void;
  ownerId: string;
}) {
  const [prefs, setPrefs] = useDeviceSetting('pyl-focus-prefs:' + ownerId, defaults, valid);
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState<'timer' | 'stopwatch'>('timer');
  const [minutes, setMinutes] = useState(25);
  const [cycle, setCycle] = useState(1);
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [breakEnd, setBreakEnd] = useState<number>();
  const [breakPaused, setBreakPaused] = useState<number>();
  const [breakMinutes, setBreakMinutes] = useState(5);
  const [dialog, setDialog] = useState<'duration' | 'settings' | 'finish'>();
  const [hours, setHours] = useState('0');
  const [custom, setCustom] = useState('25');
  const [draft, setDraft] = useState(prefs);
  const [result, setResult] = useState('');
  const [filter, setFilter] = useState('all');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const session = state.focusSession;
  const active = !!session;
  const tasks = state.quests.filter(task => !task.done || task.id === session?.taskId);
  const task = tasks.find(item => item.id === (session?.taskId ?? selected)) ?? (active ? undefined : tasks[0]);
  const now = useNow(active || breakEnd !== undefined);
  const snap = session ? focusSnapshot(session, now) : undefined;
  const stopwatch = session ? snap?.stopwatch : mode === 'stopwatch';
  const rest = !active && phase === 'break' && !stopwatch;
  const breakSeconds = breakEnd === undefined ? breakPaused ?? breakMinutes * 60 : Math.max(0, Math.ceil((breakEnd - now.getTime()) / 1000));
  const expiredBreak = rest && breakEnd !== undefined && breakSeconds === 0;
  const seconds = snap ? (snap.stopwatch ? snap.focusedSeconds : snap.remainingSeconds) : rest ? breakSeconds : stopwatch ? 0 : minutes * 60;
  const ratio = snap ? (snap.stopwatch ? (snap.focusedSeconds % 60) / 60 : snap.remainingSeconds / snap.plannedSeconds) : rest ? breakSeconds / (breakMinutes * 60) : stopwatch ? 0 : 1;
  const today = dayFocus(state, dateKey(now));
  const progress = Math.min(100, Math.round(today.totalSeconds / (prefs.goal * 60) * 100));
  const records = focusRecords(state).filter(r => filter === 'all' || r.status === filter).slice(0, 15);
  useEffect(() => { if (dialog) dialogRef.current?.showModal(); }, [dialog]);

  const run = (action: (s: GameState) => GameState) => {
    try { action(state); } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось сохранить сессию.'); return false; }
    onChange(current => {
      try { return action(current); } catch (e) { queueMicrotask(() => notify(e instanceof Error ? e.message : 'Не удалось сохранить сессию.')); return current; }
    });
    return true;
  };
  function resetBreak() { setBreakEnd(undefined); setBreakPaused(undefined); }
  function nextFocus() {
    resetBreak(); setPhase('focus'); setCycle(n => n >= prefs.cycles ? 1 : n + 1);
  }
  function start() {
    const at = new Date();
    if (rest) {
      if (expiredBreak) { nextFocus(); return; }
      if (breakEnd !== undefined) { setBreakPaused(Math.max(0, Math.ceil((breakEnd - Date.now()) / 1000))); setBreakEnd(undefined); }
      else { setBreakEnd(Date.now() + (breakPaused ?? breakMinutes * 60) * 1000); setBreakPaused(undefined); }
      return;
    }
    if (snap?.status === 'active') { run(s => pauseFocus(s, at)); return; }
    if (snap?.status === 'paused') { run(s => resumeFocus(s, at)); return; }
    if (snap?.status === 'expired') { setResult(''); setDialog('finish'); return; }
    if (!task) { notify('Добавьте задачу для начала фокуса.'); return; }
    const id = crypto.randomUUID();
    run(s => stopwatch ? startStopwatch(s, { taskId: task.id }, at, id) : startFocus(s, { taskId: task.id, minutes }, at, id));
  }
  function finish() {
    const completed = snap?.status === 'expired' && !stopwatch;
    const at = new Date();
    if (run(s => s.focusSession?.id === session?.id ? finishFocus(s, { result }, at) : s)) {
      setDialog(undefined); setResult(''); notify('Сессия сохранена.');
      if (completed) {
        setBreakMinutes(cycle >= prefs.cycles ? prefs.long : prefs.short);
        setPhase('break'); resetBreak();
      }
    }
  }
  function reset() {
    if (active && window.confirm('Отменить сессию без учёта времени?')) run(s => s.focusSession?.id === session?.id ? discardFocus(s) : s);
    if (!active) { resetBreak(); setPhase('focus'); setCycle(1); }
  }
  function applyDuration(save: boolean) {
    const h = Number(hours), m = Number(custom), total = h * 60 + m;
    if (!integer(h, 0, 3) || !integer(m, 0, 59) || !integer(total, 1, FOCUS_CUSTOM_MINUTES.max)) {
      notify('Укажите продолжительность от 1 до 180 минут.'); return;
    }
    if (save && !prefs.presets.includes(total)) {
      if (prefs.presets.length >= 20) { notify('Удалите ненужный интервал в настройках.'); return; }
      setPrefs({ ...prefs, presets: [...prefs.presets, total] });
    }
    setMinutes(total); setDialog(undefined);
  }
  const action = rest ? expiredBreak ? 'Следующий фокус' : breakEnd !== undefined ? 'Пауза' : breakPaused !== undefined ? 'Продолжить' : 'Начать перерыв' : snap?.status === 'active' ? 'Пауза' : snap?.status === 'paused' ? 'Продолжить' : snap?.status === 'expired' ? 'Завершить сессию' : 'Начать фокус';
  return <section className="pyl-focus-page glass-focus" aria-label="Фокус">
    <div className="gf-task gf-card">
      <div className="gf-line"><label htmlFor="gf-task-select">Задача для фокуса</label><button type="button" onClick={onCreate}><Icon name="plus" size={18}/> Задача</button></div>
      <select id="gf-task-select" value={task?.id ?? ''} disabled={active} onChange={e => setSelected(e.target.value)}>
        {!task && <option value="">Добавьте задачу</option>}
        {tasks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
    <div className="gf-timer gf-card">
      <div className="gf-line gf-settings"><span></span><button type="button" aria-label="Настройки фокуса" onClick={() => { setDraft(prefs); setDialog('settings'); }}><Icon name="settings" size={22}/></button></div>
      <div className="gf-modes" role="group" aria-label="Режим">
        <button type="button" aria-pressed={!stopwatch} disabled={active} onClick={() => { setMode('timer'); setPhase('focus'); resetBreak(); }}><Icon name="timer" size={21}/> Помодоро</button>
        <button type="button" aria-pressed={!!stopwatch} disabled={active} onClick={() => { setMode('stopwatch'); setPhase('focus'); resetBreak(); }}><Icon name="history" size={21}/> Секундомер</button>
      </div>
      {!stopwatch && <div className="gf-presets"><div className="gf-preset-scroll" role="group" aria-label="Быстрые интервалы">{prefs.presets.map(m => <button key={m} type="button" disabled={active || rest} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} мин</button>)}</div><button type="button" disabled={active || rest} aria-label="Добавить интервал" onClick={() => { setHours(String(Math.floor(minutes / 60))); setCustom(String(minutes % 60)); setDialog('duration'); }}><Icon name="plus" size={26}/></button></div>}
      <div className="gf-dial">
        <svg viewBox="0 0 300 300" aria-hidden="true"><defs><linearGradient id="gf-rim" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#d0f4ff"/><stop offset=".45" stopColor="#7bc9f5"/><stop offset="1" stopColor="#3b8abc"/></linearGradient></defs><circle cx="150" cy="150" r="141" fill="none" stroke="#547b99" strokeWidth="2"/><circle cx="150" cy="150" r="137" fill="none" stroke="#365874" strokeWidth="7"/><circle cx="150" cy="150" r="137" fill="none" stroke="url(#gf-rim)" strokeWidth="9" strokeLinecap="round" pathLength="100" strokeDasharray={Math.max(0, Math.min(1, ratio)) * 100 + ' 100'} transform="rotate(-90 150 150)"/></svg>
        <div className="gf-clock"><BrandLogo size={76} decorative/><strong role="timer" aria-live="off">{formatClock(seconds).padStart(5, '0')}</strong><span>{rest ? 'Время перерыва' : stopwatch ? 'Секундомер' : 'Время фокуса'}</span><small>{snap?.status === 'paused' ? 'На паузе' : snap?.status === 'expired' || expiredBreak ? 'Время вышло' : ''}</small></div>
      </div>
      {!stopwatch && <div className="gf-phases"><button type="button" disabled={active} aria-pressed={!rest} onClick={() => { setPhase('focus'); resetBreak(); }}>Фокус</button><button type="button" disabled={active} aria-pressed={rest} onClick={() => { setPhase('break'); setBreakMinutes(cycle >= prefs.cycles ? prefs.long : prefs.short); resetBreak(); }}>Перерыв</button><span>{cycle} из {prefs.cycles}</span></div>}
      <div className="gf-actions"><button type="button" className="gf-start" disabled={!active && !rest && !task} onClick={start}><Icon name="playFill" size={23}/>{action}</button><button type="button" className="gf-reset" aria-label={active ? 'Отменить без учёта' : 'Сбросить'} onClick={reset}><Icon name="history" size={25}/></button></div>
      {active && snap?.status !== 'expired' && <button type="button" onClick={() => { setResult(''); setDialog('finish'); }}>Завершить сессию</button>}
    </div>
    <div className="gf-today gf-card"><h3><Icon name="statistics" size={22}/> Сегодня</h3><div className="gf-metrics"><div><strong>{today.sessions}</strong><span>сессии</span></div><div><strong>{Math.floor(today.totalSeconds / 60)}</strong><span>мин</span></div><div><span>Цель</span><strong>{progress}%</strong></div></div><progress value={progress} max={100} aria-label="Дневная цель"/></div>
    <div className="gf-history gf-card"><div className="gf-line"><h3><Icon name="history" size={22}/> История сессий</h3><select aria-label="Фильтр истории" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Все</option><option value="completed">Завершённые</option><option value="interrupted">Прерванные</option></select></div>
      {records.length ? <div className="gf-history-list"><table><thead><tr><th>Задача</th><th>Время</th><th>Статус</th></tr></thead><tbody>{records.map(r => <tr key={r.id}><td>{state.quests.find(q => q.id === r.taskId)?.name ?? 'Удалённая задача'}<small>{new Date(r.startedAt).toLocaleDateString('ru-RU')}</small></td><td>{formatFocus(r.seconds)}</td><td>{r.status === 'completed' ? 'Завершена' : 'Прервана'}</td></tr>)}</tbody></table></div> : <p>Пока нет сохранённых сессий.</p>}
    </div>
    {dialog && <dialog ref={dialogRef} className="gf-dialog" onCancel={() => setDialog(undefined)} onClose={() => setDialog(undefined)}>
      <div className="gf-line"><h3>{dialog === 'duration' ? 'Своё время фокуса' : dialog === 'settings' ? 'Настройки фокуса' : 'Завершить сессию'}</h3><button type="button" aria-label="Закрыть" onClick={() => setDialog(undefined)}><Icon name="close"/></button></div>
      {dialog === 'duration' ? <><div className="gf-fields"><label>Часы<input type="number" min="0" max="3" value={hours} onChange={e => setHours(e.target.value)}/></label><label>Минуты<input type="number" min="0" max="59" value={custom} onChange={e => setCustom(e.target.value)}/></label></div><button type="button" onClick={() => applyDuration(false)}>Применить сейчас</button><button type="button" className="gf-start" onClick={() => applyDuration(true)}>Добавить в быстрый доступ</button></> :
        dialog === 'settings' ? <><div className="gf-fields">{([['short','Короткий перерыв, мин'],['long','Длинный перерыв, мин'],['cycles','Циклы'],['goal','Дневная цель, мин']] as const).map(([key,label]) => <label key={key}>{label}<input type="number" min="1" value={draft[key]} onChange={e => setDraft({...draft,[key]:Number(e.target.value)})}/></label>)}</div><h4>Быстрые интервалы</h4>{draft.presets.map((m,i) => <div className="gf-line" key={m}><span>{m} мин</span><button type="button" disabled={i === 0} onClick={() => {const a = [...draft.presets]; [a[i-1],a[i]]=[a[i],a[i-1]]; setDraft({...draft,presets:a});}}>↑</button><button type="button" disabled={draft.presets.length === 1} aria-label={'Удалить '+m+' мин'} onClick={() => setDraft({...draft,presets:draft.presets.filter(x=>x!==m)})}>×</button></div>)}<button type="button" className="gf-start" onClick={() => {if (!valid(draft)) {notify('Проверьте значения настроек.'); return;} setPrefs(draft); setCycle(n => Math.min(n,draft.cycles)); setDialog(undefined);}}>Сохранить</button></> :
        <><p>Будет сохранено {formatFocus(snap?.focusedSeconds ?? 0)} фактического времени.</p><label>Результат (необязательно)<textarea value={result} maxLength={500} onChange={e=>setResult(e.target.value)}/></label><button type="button" className="gf-start" onClick={finish}>Сохранить сессию</button></>}
    </dialog>}
  </section>;
}
