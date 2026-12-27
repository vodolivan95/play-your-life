import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import GameArt from './GameArt';
import { sphereAssets } from '../sphereAssets';
import { dateKey, spheres, type GameState } from '../game';
import {
  dayFocus, discardFocus, finishFocus, focusSnapshot, formatClock,
  formatFocus, pauseFocus, resumeFocus, startFocus, startStopwatch, FOCUS_CUSTOM_MINUTES,
} from '../focusSessions';
import { useNow } from '../useNow';
import BrandLogo from './BrandLogo';
import { inAndroidApp } from '../androidBridge';
import Icon from './Icon';
import FocusHistory from './FocusHistory';
import { useFocusSignals, type Signals } from './useFocusSignals';
import { readDeviceSetting, useDeviceSetting } from './useDeviceSetting';
import './FocusPage.css';

type Preferences = Signals & { auto?: boolean; presets: number[]; short: number; long: number; cycles: number; goal: number };
const defaults: Preferences = { presets: [25, 45, 60], short: 5, long: 15, cycles: 4, goal: 120 };
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
const valid = (v: unknown): v is Preferences => {
  if (!v || typeof v !== 'object') return false;
  const p = v as Preferences;
  return [p.auto,p.sound,p.notifications,p.vibrate,p.awake].every(v => v === undefined || typeof v === 'boolean') && Array.isArray(p.presets) && p.presets.length > 0 && p.presets.length <= 20 &&
    new Set(p.presets).size === p.presets.length && p.presets.every(n => integer(n, 1, FOCUS_CUSTOM_MINUTES.max)) &&
    integer(p.short, 1, 60) && integer(p.long, 1, 120) && integer(p.cycles, 1, 12) && integer(p.goal, 1, 1440);
};

type Branch = { sphere:string; goalId?:string; stageId?:string };
type Round = { branch?:Branch; selected:string; mode:'timer'|'stopwatch'; minutes:number; cycle:number; phase:'focus'|'break'; breakEnd?:number; breakPaused?:number; breakMinutes:number; sessionId?:string };
const initial: Round = { selected:'', mode:'timer', minutes:25, cycle:1, phase:'focus', breakMinutes:5 };
function validRound(value: unknown): value is Round {
  const r = value as Round;
  return !!r && (r.branch === undefined || (!!r.branch && typeof r.branch.sphere === 'string' &&
    [r.branch.goalId,r.branch.stageId].every(v => v === undefined || typeof v === 'string'))) && typeof r.selected === 'string' && ['timer','stopwatch'].includes(r.mode) &&
    ['focus','break'].includes(r.phase) && integer(r.minutes,1,180) && integer(r.cycle,1,12) &&
    integer(r.breakMinutes,1,120) && (r.breakPaused === undefined || integer(r.breakPaused,0,r.breakMinutes*60)) &&
    (r.breakEnd === undefined || integer(r.breakEnd,1,Number.MAX_SAFE_INTEGER));
}

function Level({label, items, value, empty, icon, active, onSelect, onOpen, className}: {
  label:string; items:{id:string; name:string}[]; value:string; empty?:string; icon:ReactNode;
  active:boolean; onSelect:(id:string)=>void; onOpen?:()=>void; className?:string;
}) {
  const name = items.find(item=>item.id===value)?.name ?? empty;
  return <div className={`gf-level${className ? ` ${className}` : ''}`}>
    <button type="button" disabled={!onOpen} aria-label={'Открыть · '+name} onClick={onOpen}>{icon}</button>
    <div className="gf-choice">
      <span aria-hidden="true"><small>{label}</small>{name}</span>
      <Icon name="chevronDown" size={18}/>
      <select aria-label={label} value={value} disabled={active || !items.length} onChange={e=>onSelect(e.target.value)}>
        {items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        {empty && <option value="">{empty}</option>}
      </select>
    </div>
  </div>;
}

export default function FocusPage({ visible, created, onRest, state, onChange, notify, onCreate, ownerId, onSphere, onProject }: {
  onSphere: (id:string) => void;
  onProject: (id:string, stage?:string) => void;
  visible: boolean;
  created: string;
  onRest: (value:boolean) => void;
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  notify: (text: string) => void;
  onCreate: (branch:Branch) => void;
  ownerId: string;
}) {
  const [prefs, setPrefs] = useDeviceSetting('pyl-focus-prefs:' + ownerId, defaults, valid);
  const key = 'pyl-focus-round:' + ownerId;
  const [saved] = useState(() => readDeviceSetting(key,initial,validRound));
  const [selected, setSelected] = useState(saved.selected);
  const [branch,setBranch] = useState(saved.branch);
  const [query,setQuery] = useState('');
  const [search,setSearch] = useState(false);
  const [previous,setPrevious] = useState(created);
  if (previous !== created) {
    setPrevious(created); setSelected(created); setQuery(''); setSearch(false);
  }
  const [mode, setMode] = useState(saved.mode);
  const [minutes, setMinutes] = useState(saved.minutes);
  const [cycle, setCycle] = useState(Math.min(saved.cycle,prefs.cycles));
  const [phase, setPhase] = useState<Round['phase']>(state.focusSession ? 'focus' : saved.phase);
  const [breakEnd, setBreakEnd] = useState(state.focusSession ? undefined : saved.breakEnd);
  const [breakPaused, setBreakPaused] = useState(state.focusSession ? undefined : saved.breakPaused);
  const [breakMinutes, setBreakMinutes] = useState(saved.breakMinutes);
  const [sessionId,setSessionId] = useState(saved.sessionId);
  const [error,setError] = useState('');
  const [dialog, setDialog] = useState<'duration' | 'settings' | 'finish'>();
  const [hours, setHours] = useState('0');
  const [custom, setCustom] = useState('25');
  const [draft, setDraft] = useState(prefs);
  const [result, setResult] = useState('');

  const dialogRef = useRef<HTMLDialogElement>(null);
  const session = state.focusSession;
  const active = !!session;
  const {sphere, projects, project, stages, stage, tasks, task} = useMemo(() => {
    const available = state.quests.filter(q => session ? q.id === session.taskId : !q.done);
    // Восстановленная или перенесённая задача определяет всю цепочку.
    const current = available.find(q => q.id === (session?.taskId ?? selected)) ?? (!branch ? available[0] : undefined);
    const goals = new Map(state.goals.map(g => [g.id,g]));
    const sphereOf = (q:GameState['quests'][number]) => (q.goalId && goals.get(q.goalId)?.sphere) || q.sphere || '';
    const sphereId = current ? sphereOf(current) : branch?.sphere ?? 'tasks';
    const sphere = spheres.find(s=>s.id===sphereId);
    const projects = state.goals.filter(g=>g.sphere===sphereId);
    const goalId = current ? current.goalId : branch?.goalId;
    const project = goalId === undefined && !current ? projects[0] : projects.find(g=>g.id===goalId);
    const stages = project?.stages ?? [];
    const stageId = current ? current.stageId : branch?.stageId;
    const stage = stageId === undefined && !current ? stages[0] : stages.find(s=>s.id===stageId);
    const term = query.trim().toLowerCase();
    const tasks = session ? available : available.filter(q =>
      sphereOf(q) === sphereId &&
      (project ? q.goalId === project.id : !q.goalId || !goals.has(q.goalId)) &&
      (stage ? q.stageId === stage.id : !stages.some(s=>s.id===q.stageId)) &&
      q.name.toLowerCase().includes(term));
    const task = tasks.find(q=>q.id===current?.id) ?? tasks[0];
    return {sphere, projects, project, stages, stage, tasks, task};
  }, [state.quests,state.goals,session,selected,branch,query]);

  function chooseBranch(next:Branch) {
    setBranch(next);
    setSelected('');
    setQuery('');
    setSearch(false);
  }
  const scope = {sphere:sphere?.id ?? '', goalId:project?.id, stageId:stage?.id};
  const cover = project && (project.image || sphereAssets[project.sphere as keyof typeof sphereAssets]?.buildingThumbnail);
  const now = useNow(visible || active || breakEnd !== undefined);
  const snap = session ? focusSnapshot(session, now) : undefined;
  const stopwatch = session ? snap?.stopwatch : mode === 'stopwatch';
  const rest = !active && phase === 'break' && !stopwatch;
  const breakSeconds = breakEnd === undefined ? breakPaused ?? breakMinutes * 60 : Math.min(breakMinutes*60, Math.max(0, Math.ceil((breakEnd - now.getTime()) / 1000)));
  const expiredBreak = rest && breakEnd !== undefined && breakSeconds === 0;
  const seconds = snap ? (snap.stopwatch ? snap.focusedSeconds : snap.remainingSeconds) : rest ? breakSeconds : stopwatch ? 0 : minutes * 60;
  const ratio = snap ? (snap.stopwatch ? (snap.focusedSeconds % 60) / 60 : snap.remainingSeconds / snap.plannedSeconds) : rest ? breakSeconds / (breakMinutes * 60) : stopwatch ? 0 : 1;
  const rimAngle = Math.max(0, Math.min(1, ratio)) * Math.PI * 2;
  const today = visible ? dayFocus(state, dateKey(now)) : {sessions:0,totalSeconds:0};
  const progress = Math.min(100, Math.floor(today.totalSeconds / (prefs.goal * 60) * 100));
  const signal = expiredBreak ? 'rest:'+breakEnd : snap?.status === 'expired' && session?.id === sessionId ? 'work:'+sessionId : '';
  const unlock = useFocusSignals(prefs, snap?.status === 'active' || (rest && !!breakEnd && !expiredBreak), signal, ownerId);
  useEffect(() => { if (dialog && visible) dialogRef.current?.showModal(); }, [dialog,visible]);
  useEffect(() => { onRest(rest); }, [rest,onRest]);
  useEffect(() => {
    const round:Round = { branch,selected,mode,minutes,cycle,phase,breakEnd,breakPaused,breakMinutes,sessionId };
    try { localStorage.setItem(key,JSON.stringify(round)); } catch { /* Режим без хранилища. */ }
  },[key,branch,selected,mode,minutes,cycle,phase,breakEnd,breakPaused,breakMinutes,sessionId]);
  const advance = useEffectEvent(() => {
    if (expiredBreak) {
      nextFocus();
      if (task && task.id === selected) begin(task.id);
      else notify('Перерыв окончен. Выберите активную задачу.');
    } else if (session && !stopwatch && tasks.length) finish(true);
  });
  useEffect(() => {
    if (signal && prefs.auto && !dialog) advance();
  },[signal,prefs.auto,dialog]);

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
  function begin(taskId:string) {
    const id = crypto.randomUUID(), at = new Date();
    if (run(s => stopwatch ? startStopwatch(s, { taskId }, at, id) : startFocus(s, { taskId, minutes }, at, id))) {
      setSessionId(id); setSelected(taskId); setQuery(''); setSearch(false);
    }
  }
  function start() {
    if (prefs.sound) unlock();
    const at = new Date();
    if (rest) {
      if (expiredBreak) { nextFocus(); return; }
      if (breakEnd !== undefined) { setBreakPaused(Math.max(0, Math.ceil((breakEnd - Date.now()) / 1000))); setBreakEnd(undefined); }
      else { if (task) setSelected(task.id); setBreakEnd(Date.now() + (breakPaused ?? breakMinutes * 60) * 1000); setBreakPaused(undefined); }
      return;
    }
    if (snap?.status === 'active') { run(s => s.focusSession?.id === session?.id ? pauseFocus(s, at) : s); return; }
    if (snap?.status === 'paused') { run(s => s.focusSession?.id === session?.id ? resumeFocus(s, at) : s); return; }
    if (snap?.status === 'expired') { setError(''); setResult(''); setDialog('finish'); return; }
    if (!task) { notify('Добавьте задачу для начала фокуса.'); return; }
    begin(task.id);
  }
  function finish(auto = false) {
    const at = new Date();
    const completed = session && focusSnapshot(session,at).status === 'expired' && !stopwatch;
    if (!session || !focusSnapshot(session,at).focusedSeconds) { setError('Для сохранения нужна хотя бы секунда работы.'); return; }
    if (run(s => s.focusSession?.id === session?.id ? finishFocus(s, { result }, at) : s)) {
      setDialog(undefined); setResult(''); notify('Сессия сохранена.');
      if (completed) {
        const length = cycle >= prefs.cycles ? prefs.long : prefs.short;
        setSelected(session.taskId); setMode('timer'); setBreakMinutes(length);
        setPhase('break'); resetBreak();
        if (auto) setBreakEnd(at.getTime() + length*60000);
      }
    }
  }
  function reset() {
    if (active) {
      if (!window.confirm('Отменить сессию без учёта времени?')) return;
      run(s => s.focusSession?.id === session?.id ? discardFocus(s) : s);
      setDialog(undefined);
    }
    if (rest && !window.confirm('Сбросить перерыв и номер цикла?')) return;
    if (!active) { resetBreak(); setPhase('focus'); setCycle(1); }
  }
  function applyDuration(save: boolean) {
    const h = Number(hours), m = Number(custom), total = h * 60 + m;
    if (!hours || !custom || !integer(h, 0, 3) || !integer(m, 0, 59) || !integer(total, 1, FOCUS_CUSTOM_MINUTES.max)) {
      setError('Укажите продолжительность от 1 до 180 минут.'); return;
    }
    if (save && !prefs.presets.includes(total)) {
      if (prefs.presets.length >= 20) { setError('Удалите ненужный интервал в настройках.'); return; }
      setPrefs({ ...prefs, presets: [...prefs.presets, total] });
    }
    setMinutes(total); setDialog(undefined);
  }
  const action = rest ? expiredBreak ? 'Следующий фокус' : breakEnd !== undefined ? 'Пауза' : breakPaused !== undefined ? 'Продолжить' : 'Начать перерыв' : snap?.status === 'active' ? 'Пауза' : snap?.status === 'paused' ? 'Продолжить' : snap?.status === 'expired' ? 'Завершить сессию' : 'Начать фокус';
  if (!visible) return null;
  return <section className={`pyl-focus-page glass-focus${inAndroidApp ? " gf-android" : ""}`} aria-label="Фокус">
      <div className="gf-line gf-settings"><span></span><button type="button" aria-label="Настройки фокуса" onClick={() => { setError(''); setDraft(prefs); setDialog('settings'); }}><Icon name="settings" size={22}/></button></div>
    <div className="gf-task gf-card">
      <div className="gf-links">
        <div className="gf-level gf-level-task">
          <button type="button" aria-label="Найти задачу" disabled={active} aria-pressed={search} onClick={()=>{setSearch(!search);setQuery('');}}><Icon name="search" size={20}/></button>
          <div className="gf-task-module-body">
            <div className="gf-line gf-task-heading"><label htmlFor="gf-task-select">Задача для фокуса</label><button type="button" disabled={active || !sphere} onClick={()=>onCreate(scope)}><Icon name="plus" size={18}/> Задача</button></div>
            {search && <input type="search" aria-label="Поиск задачи" placeholder="Поиск по названию" value={query} onChange={e=>setQuery(e.target.value)}/>}
            <div className="gf-picker">
              <div className="gf-choice">
                <span aria-hidden="true">{task?.name ?? (query ? 'Нет совпадений' : 'Добавьте задачу')}</span>
                <Icon name="chevronDown" size={18}/>
                <select id="gf-task-select" value={task?.id ?? ''} disabled={active} onChange={e => {setSelected(e.target.value); setQuery('');setSearch(false);}}>
                  {!task && <option value="">{query ? 'Нет совпадений' : 'Добавьте задачу'}</option>}
                  {tasks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            </div>
          </div>
        </div>
        <Level className="gf-level-stage" label="Этап" items={stages} value={stage?.id ?? ''} empty="Без этапа" active={active}
          icon={<b>{stage ? String(stages.indexOf(stage)+1).padStart(2,'0') : '—'}</b>}
          onOpen={project && stage && (()=>onProject(project.id,stage.id))} onSelect={id=>chooseBranch({...scope,stageId:id})}/>
        <Level className="gf-level-project" label="Проект" items={projects} value={project?.id ?? ''} empty="Без проекта" active={active}
          icon={<b>{cover ? <img alt="" src={cover}/> : '—'}</b>}
          onOpen={project && (()=>onProject(project.id))} onSelect={id=>chooseBranch({sphere:scope.sphere, goalId:id})}/>
        <Level className="gf-level-sphere" label="Сфера" items={spheres} value={scope.sphere} active={active} empty={!sphere ? 'Без сферы' : undefined}
          icon={sphere && <b style={{borderColor:sphere.color}}><GameArt kind={sphere.id}/></b>}
          onOpen={sphere && (()=>onSphere(sphere.id))} onSelect={id=>chooseBranch({sphere:id})}/>
      </div>
    </div>
    <div className="gf-timer gf-card">
      <div className="gf-modes" role="group" aria-label="Режим">
        <button type="button" aria-pressed={!stopwatch} disabled={active} onClick={() => { setMode('timer'); setPhase('focus'); resetBreak(); }}><Icon name="timer" size={21}/> Помодоро</button>
        <button type="button" aria-pressed={!!stopwatch} disabled={active} onClick={() => { setMode('stopwatch'); setPhase('focus'); resetBreak(); }}><Icon name="history" size={21}/> Секундомер</button>
      </div>
      {!stopwatch && <div className="gf-presets"><div className="gf-preset-scroll" role="group" aria-label="Быстрые интервалы">{prefs.presets.map(m => <button key={m} type="button" disabled={active || rest} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} мин</button>)}</div><button type="button" disabled={active || rest} aria-label="Добавить интервал" onClick={() => { setError(''); setHours(String(Math.floor(minutes / 60))); setCustom(String(minutes % 60)); setDialog('duration'); }}><Icon name="plus" size={26}/></button></div>}
      <div className="gf-dial">
        <svg viewBox="0 0 300 300" aria-hidden="true"><defs><linearGradient id="gf-rim" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#dbe8ff"/><stop offset=".45" stopColor="#83a9ee"/><stop offset="1" stopColor="#416fc4"/></linearGradient></defs><circle cx="150" cy="150" r="141" fill="none" stroke="#5d83c4" strokeWidth="2"/><circle cx="150" cy="150" r="137" fill="none" stroke="#23477e" strokeWidth="7"/><circle cx="150" cy="150" r="137" fill="none" className="gf-progress-ring" stroke="url(#gf-rim)" strokeWidth="6" strokeLinecap="round" pathLength="100" strokeDasharray={Math.max(0, Math.min(1, ratio)) * 100 + ' 100'} transform="rotate(-90 150 150)"/>{inAndroidApp && <circle className="gf-rim-marker" cx={150 + 137 * Math.sin(rimAngle)} cy={150 - 137 * Math.cos(rimAngle)} r="5" fill="#e6efff"/>}</svg>
        <div className={'gf-clock'+(seconds>=3600?' gf-hours':'')}><BrandLogo size={76} decorative/><strong role="timer" aria-live="off">{formatClock(seconds).padStart(seconds>=3600 ? 8 : 5, '0')}</strong><span>{rest ? 'Время перерыва' : stopwatch ? 'Секундомер' : 'Время фокуса'}</span><small>{snap?.status === 'paused' ? 'На паузе' : snap?.status === 'expired' || expiredBreak ? 'Время вышло' : ''}</small></div>
      </div>
      {!stopwatch && <div className="gf-phases"><button type="button" disabled={active} aria-pressed={!rest} onClick={() => { if (rest) nextFocus(); }}>Фокус</button><button type="button" disabled={active} aria-pressed={rest} onClick={() => { if (rest) return; setPhase('break'); setBreakMinutes(cycle >= prefs.cycles ? prefs.long : prefs.short); resetBreak(); }}>Перерыв</button><span>{cycle} из {prefs.cycles}</span></div>}
      <div className="gf-actions"><button type="button" className="gf-start" disabled={!active && !rest && !task} onClick={start}>{action === 'Пауза' ? <span aria-hidden="true">Ⅱ</span> : <Icon name="playFill" size={23}/>}{action}</button><button type="button" className="gf-reset" aria-label={active ? 'Отменить без учёта' : 'Сбросить'} onClick={reset}><Icon name="history" size={25}/></button></div>
      {active && snap?.status !== 'expired' && <button type="button" onClick={() => { setError(''); setResult(''); setDialog('finish'); }}>Завершить сессию</button>}
    </div>
    <div className="gf-today gf-card"><h3><Icon name="statistics" size={22}/> Сегодня</h3><div className="gf-metrics"><div><strong>{today.sessions}</strong><span>сессии</span></div><div><strong>{today.totalSeconds > 0 && today.totalSeconds < 60 ? '< 1' : Math.round(today.totalSeconds / 60)}</strong><span>мин</span></div><div><span>Цель</span><strong>{progress}%</strong></div></div><progress value={progress} max={100} aria-label="Дневная цель"/></div>
    <FocusHistory state={state} today={dateKey(now)} goal={prefs.goal}/>
    {dialog && <dialog aria-labelledby="gf-dialog-title" ref={dialogRef} className="gf-dialog" onCancel={() => setDialog(undefined)} onClose={() => setDialog(undefined)}>
      <div className="gf-line"><h3 id="gf-dialog-title">{dialog === 'duration' ? 'Своё время фокуса' : dialog === 'settings' ? 'Настройки фокуса' : 'Завершить сессию'}</h3><button type="button" aria-label="Закрыть" onClick={() => setDialog(undefined)}><Icon name="close"/></button></div>
      {error && <p role="alert">{error}</p>}
      {dialog === 'duration' ? <><div className="gf-fields"><label>Часы<input type="number" min="0" max="3" value={hours} onChange={e => setHours(e.target.value)}/></label><label>Минуты<input type="number" min="0" max="59" value={custom} onChange={e => setCustom(e.target.value)}/></label></div><button type="button" onClick={() => applyDuration(false)}>Применить сейчас</button><button type="button" className="gf-start" onClick={() => applyDuration(true)}>Добавить в быстрый доступ</button></> :
        dialog === 'settings' ? <><div className="gf-fields">{([['short','Короткий перерыв, мин'],['long','Длинный перерыв, мин'],['cycles','Циклы'],['goal','Дневная цель, мин']] as const).map(([key,label]) => <label key={key}>{label}<input type="number" min="1" value={draft[key]} onChange={e => setDraft({...draft,[key]:Number(e.target.value)})}/></label>)}</div><div className="gf-options">{([['auto','Автопереход на отдых и работу'],['sound','Звук'],['vibrate','Вибрация'],['notifications','Уведомления'],['awake','Не выключать экран']] as const).map(([key,title])=>
          <label key={key}><input type="checkbox" checked={!!draft[key]} disabled={(key==='awake' && !navigator.wakeLock) || (key==='notifications' && !('Notification' in window)) || (key==='vibrate' && !navigator.vibrate)} onChange={e=>{
            const checked = e.target.checked;
            if (key==='sound' && checked) unlock();
            setDraft({...draft,[key]:checked});
          }}/>{title}</label>)}</div><h4>Быстрые интервалы</h4>{draft.presets.map((m,i) => <div className="gf-line" key={i}><input aria-label={'Интервал '+(i+1)+', мин'} type="number" min="1" max="180" value={m || ''} onChange={e=>setDraft({...draft,presets:draft.presets.map((x,j)=>i===j?Number(e.target.value):x)})}/><button type="button" aria-label={'Переместить выше '+m+' мин'} disabled={i === 0} onClick={() => {const a = [...draft.presets]; [a[i-1],a[i]]=[a[i],a[i-1]]; setDraft({...draft,presets:a});}}>↑</button><button type="button" disabled={draft.presets.length === 1} aria-label={'Удалить '+m+' мин'} onClick={() => setDraft({...draft,presets:draft.presets.filter((_,j)=>i!==j)})}>×</button></div>)}<button type="button" className="gf-start" onClick={async () => {
          if (!valid(draft)) {setError('Проверьте настройки. Интервалы должны быть разными, от 1 до 180 минут.'); return;}
          if (draft.notifications) {
            try {
              if (await Notification.requestPermission() !== 'granted') throw new Error();
            } catch {
              setDraft({...draft,notifications:false}); setError('Уведомления недоступны. Можно сохранить остальные настройки.'); return;
            }
          }
          setPrefs(draft); setCycle(n => Math.min(n,draft.cycles)); setDialog(undefined);}}>Сохранить</button></> :
        <><p>Будет сохранено {formatFocus(snap?.focusedSeconds ?? 0)} фактического времени.</p><label>Результат (необязательно)<textarea value={result} maxLength={500} onChange={e=>setResult(e.target.value)}/></label><button type="button" className="gf-start" onClick={()=>finish()}>Сохранить сессию</button><button type="button" onClick={reset}>Отменить сессию без учёта</button></>}
    </dialog>}
  </section>;
}
