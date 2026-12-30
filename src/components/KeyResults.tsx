import { lazy, Suspense, useState } from 'react';
import type { Dispatch, SetStateAction, KeyboardEvent } from 'react';
import type { GameState } from '../game';
import { monthKey, monthLabel, moveMonth, validMonth } from '../monthly';
import { focusSeconds, formatFocus } from '../focusCore';
import MonthReport from './MonthReport';
import MyResults from './MyResults';
import './MyResults.css';
import './MonthReport.css';
import './KeyResults.css';

const VictoryResults = lazy(() => import('./PersonalResultsViews').then((module) => ({ default: module.VictoryResults })));
const PersonalDynamics = lazy(() => import('./PersonalResultsViews').then((module) => ({ default: module.PersonalDynamics })));
const YearResults = lazy(() => import('./PersonalResultsViews').then((module) => ({ default: module.YearResults })));

type Tab = 'compare' | 'report' | 'mine' | 'victory' | 'dynamics' | 'year';
const tabs: { id: Tab; label: string; hint: string }[] = [
  { id: 'compare', label: 'Сравнение периодов', hint: 'Текущий и предыдущий год' },
  { id: 'mine', label: 'Мои итоги', hint: 'Выводы и планы' },
  { id: 'victory', label: 'Ключевой результат', hint: 'Личные победы' },
  { id: 'dynamics', label: 'Динамика', hint: 'Путь по месяцам' },
  { id: 'year', label: 'Итоги года', hint: 'Целый год по сферам' },
  { id: 'report', label: 'Итоги месяца', hint: 'Факты и графики' },
];

type PeriodMetric = { label: string; current: number; previous: number; format?: (value: number) => string };

function inYear(value: string | undefined, year: number) {
  return !!value && value.slice(0, 4) === String(year);
}

function comparisonPercent(current: number, previous: number) {
  if (previous === 0) return current === 0 ? '—' : 'новые данные';
  const delta = Math.round(((current - previous) / previous) * 100);
  return `${delta > 0 ? '+' : ''}${delta}%`;
}

function periodMetrics(state: GameState, year: number): PeriodMetric[] {
  const tasks = state.quests.filter((task) => task.done && inYear(task.completedAt, year)).length;
  const stages = state.goals.reduce((total, goal) => total + (goal.stages ?? []).filter((stage) => stage.status === 'completed' && inYear(stage.completedAt, year)).length, 0);
  const projects = state.goals.filter((goal) => inYear(goal.projectReview?.completedAt, year)).length;
  const habits = (state.habitCompletions ?? []).filter((completion) => completion.value > 0 && inYear(completion.day || completion.completedAt, year)).length;
  const focus = focusSeconds(state, { from: `${year}-01-01`, to: `${year}-12-31` });
  return [
    { label: 'Выполненные задачи', current: tasks, previous: 0 },
    { label: 'Завершённые этапы', current: stages, previous: 0 },
    { label: 'Фокус', current: focus, previous: 0, format: formatFocus },
    { label: 'Завершённые проекты', current: projects, previous: 0 },
    { label: 'Выполненные привычки', current: habits, previous: 0 },
  ];
}

function PeriodComparison({ state }: { state: GameState }) {
  const currentYear = Number(monthKey().slice(0, 4));
  const previousYear = currentYear - 1;
  const current = periodMetrics(state, currentYear);
  const previous = periodMetrics(state, previousYear);
  const metrics = current.map((item, index) => ({ ...item, previous: previous[index].current }));
  const growth = metrics.map((item) => ({ item, delta: item.current - item.previous })).filter(({ delta }) => delta > 0).sort((a, b) => b.delta - a.delta)[0];
  return <div className="kr-period-comparison">
    <section className="kr-hero" aria-labelledby="kr-comparison-title">
      <div>
        <p className="kr-eyebrow">ФАКТИЧЕСКИЕ РЕЗУЛЬТАТЫ</p>
        <h2 id="kr-comparison-title">Сравнение периодов</h2>
        <p>Показатели приложения за {currentYear} год в сравнении с {previousYear} годом.</p>
      </div>
      <div className="kr-comparison-years" aria-label={`Сравнение ${currentYear} и ${previousYear}`}>
        <b>{currentYear}</b><span>vs</span><b>{previousYear}</b>
      </div>
    </section>
    <section className="kr-card" aria-labelledby="kr-period-cards-title">
      <div className="kr-section-head"><div><p className="kr-eyebrow">ИТОГИ ПЕРИОДОВ</p><h3 id="kr-period-cards-title">Реальные результаты</h3></div>
        <p className="kr-muted">Процент рассчитан автоматически по сохранённым данным.</p></div>
      <div className="kr-comparison-grid">
        {metrics.map((metric) => <article className="kr-comparison-card" key={metric.label}>
          <strong>{metric.label}</strong>
          <div className="kr-comparison-values"><span><b>{metric.format ? metric.format(metric.current) : metric.current}</b><small>{currentYear}</small></span><span><b>{metric.format ? metric.format(metric.previous) : metric.previous}</b><small>{previousYear}</small></span></div>
          <em>{comparisonPercent(metric.current, metric.previous)}</em>
        </article>)}
      </div>
    </section>
    <section className="kr-card kr-comparison-highlight" aria-label="Главный рост">
      <p className="kr-eyebrow">ГЛАВНЫЙ РОСТ</p>
      <h3>{growth ? growth.item.label : 'Пока нет положительной динамики'}</h3>
      <p className="kr-muted">{growth ? `Показатель вырос на ${growth.delta} единиц по сравнению с прошлым годом.` : 'Добавляй фактические результаты, чтобы увидеть динамику.'}</p>
    </section>
  </div>;
}

/** Пять представлений одной истории. Месяц не теряется при смене вкладки. */
export default function KeyResults({
  state, onChange, ownerId, notify, initialTab = 'compare',
}: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  ownerId: string;
  notify: (text: string) => void;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [month, setMonth] = useState(monthKey);
  function openMonth(next: string) {
    if (!validMonth(next) || next > monthKey()) return;
    setMonth(next);
    setTab('mine');
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next].id);
    document.getElementById(`kr-tab-${tabs[next].id}`)?.focus();
  }
  return (
    <div className="key-results kr-workspace">
      <div className="kr-navigation">
        <div className="myr-tabs kr-tabs" role="tablist" aria-label="Ключевые итоги">
          {tabs.map((item, index) => (
            <button key={item.id} id={`kr-tab-${item.id}`} role="tab" aria-selected={tab === item.id}
              aria-controls={`kr-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={(event) => tabKey(event, index)} onClick={() => setTab(item.id)}>
              <span className="kr-tab-label">{item.label}</span>
              <small>{item.hint}</small>
            </button>
          ))}
        </div>
        {tab !== 'year' && tab !== 'compare' && (
          <div className="kr-period-bar">
            <div className="kr-period">
              <button className="kr-arrow" aria-label="Предыдущий месяц" onClick={() => setMonth(moveMonth(month, -1))}>←</button>
              <label className="kr-month-picker">
                <span>{monthLabel(month)}</span>
                <input type="month" aria-label="Выбрать месяц итогов" value={month} max={monthKey()}
                  onChange={(event) => { if (validMonth(event.target.value) && event.target.value <= monthKey()) setMonth(event.target.value); }} />
              </label>
              <button className="kr-arrow" aria-label="Следующий месяц" disabled={month >= monthKey()}
                onClick={() => setMonth(moveMonth(month, 1))}>→</button>
            </div>
            <span className="kr-period-note">{month === monthKey() ? 'Месяц ещё идёт · промежуточные данные' : 'История выбранного месяца'}</span>
          </div>
        )}
      </div>
      <div className="kr-panel" id={`kr-panel-${tab}`} role="tabpanel" aria-labelledby={`kr-tab-${tab}`}>
        <Suspense fallback={<div className="kr-card kr-muted" role="status">Открываем твою историю…</div>}>
        {tab === 'compare' && <PeriodComparison state={state} />}
        {tab === 'report' && <MonthReport state={state} onChange={onChange} selectedMonth={month}
          onOpenMine={() => setTab('mine')} onOpenVictory={() => setTab('victory')} />}
        {tab === 'mine' && <MyResults state={state} onChange={onChange} ownerId={ownerId} notify={notify}
          selectedMonth={month} onOpenVictory={() => setTab('victory')} />}
        {tab === 'victory' && <VictoryResults state={state} onChange={onChange} month={month} onOpenMine={() => setTab('mine')} />}
        {tab === 'dynamics' && <PersonalDynamics state={state} month={month} onOpenMonth={openMonth} />}
        {tab === 'year' && <YearResults state={state} month={month} onOpenMonth={openMonth} />}
        </Suspense>
      </div>
    </div>
  );
}
