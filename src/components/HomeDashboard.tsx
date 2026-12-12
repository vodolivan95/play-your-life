import { useContext, useEffect, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { GameState, Quest } from '../game';
import {
  streak, streakRewards, dateKey as localDate,
  todayEarnings, weekCompletedQuests,
} from '../game';
import { calendarItem, openTaskCount, questsForCalendarDay } from '../tasksCalendar';
import { quoteForDay, quoteForNow } from '../quoteOfDay';
import { homeGreeting, nextHomeUpdate } from '../homeGreeting';
import { doneDays, isScheduled } from '../habitsView';
import { TickTickContext, TickTickHabitsContext } from '../tickTickContext';
import { MAX_MONTHLY_FOCUS, monthlyFocusGoals, toggleMonthlyFocus } from '../monthlyFocus';
import { goalPeak } from '../nextPeak';
import { menuIconSrc } from '../menuIcons';
import { useMenuTheme } from '../menuTheme';
import HomeBanner from './HomeBanner';
import HomeYearSummary from './HomeYearSummary';
import { isBoolean, useDeviceSetting } from './useDeviceSetting';
import ScreenDialog from './ScreenDialog';
import './HomeDashboard.css';

type Props = {
  state: GameState;
  ownerId: string;
  onSphere: (id: string | null) => void;
  onQuests: () => void;
  onTaskList: () => void;
  onIntegration: () => void;
  onCreate: () => void;
  onStart: () => void;
  onNavigate: (page: string) => void;
  onChange: Dispatch<SetStateAction<GameState>>;
  onOpenTask: (id: string) => void;
  onOpenHabit: (id: string) => void;
  renderQuest: (quest: Quest) => ReactNode;
};

const homeDate = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', month: 'long', day: 'numeric' });

function TodayProgress({ kind, label, empty, done, total, onClick }: {
  kind: 'tasks' | 'quests'; label: string; empty: string; done: number; total: number; onClick: () => void;
}) {
  return <button type="button" className={`home-today-progress home-today-progress-${kind}`} aria-label={total ? `${label}, выполнено ${done} из ${total}` : empty} onClick={onClick}>
    <img src={menuIconSrc(kind)} alt="" width={32} height={32} />
    <span>{total ? label : empty}</span>
    {total > 0 && <strong>{done}<span>/{total}</span></strong>}
    <span className="home-today-meter" aria-hidden="true"><i style={{ width: `${total ? 100 * done / total : 0}%` }} /></span>
  </button>;
}

export default function HomeDashboard({
  state, ownerId, onSphere, onQuests, onTaskList, onIntegration, onCreate, onStart,
  onNavigate, onChange, onOpenTask, onOpenHabit, renderQuest,
}: Props) {
  const tickTick = useContext(TickTickContext);
  const tickTickHabits = useContext(TickTickHabitsContext);
  const [theme] = useMenuTheme();
  const [focusPicker, setFocusPicker] = useState(false);
  const [bannerHidden, setBannerHidden] = useDeviceSetting(`pyl-home-banner:${ownerId}`, false, isBoolean);
  const [yearHidden, setYearHidden] = useDeviceSetting(`pyl-home-year:${ownerId}`, false, isBoolean);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const scheduleRefresh = () => {
      window.clearTimeout(timer);
      const current = new Date();
      const next = nextHomeUpdate(current);
      timer = window.setTimeout(() => {
        setNow(new Date());
        scheduleRefresh();
      }, next.getTime() - current.getTime());
    };
    const refreshWhenVisible = () => {
      if (!document.hidden) {
        setNow(new Date());
        scheduleRefresh();
      }
    };
    scheduleRefresh();
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);
  // Главная использует тот же точный день и порядок, что календарь и вкладка
  // «Задачи на сегодня»: задачи без даты, просроченные и будущие не попадают.
  const todayKey = localDate(now);
  const tasks = questsForCalendarDay(state.quests, todayKey, ownerId);
  const tasksDone = tasks.filter(task => task.done).length;
  const undatedCount = openTaskCount(state.quests.filter(task => !calendarItem(task)));
  const nextTask = tasks.find(task => !task.done && !task.wontDo);
  const habits = (state.habits ?? []).filter(habit => habit.ownerId === ownerId && isScheduled(habit, todayKey));
  const habitsDone = habits.filter(habit =>
    doneDays(habit, state.habitCompletions ?? [], tickTickHabits?.external.get(habit.id)).has(todayKey),
  ).length;
  const nextHabit = habits.find(habit => !doneDays(habit, state.habitCompletions ?? [], tickTickHabits?.external.get(habit.id)).has(todayKey));
  const selectedGoals = monthlyFocusGoals(state, now);
  const peaks = selectedGoals.map(goal => goalPeak(state, goal, now));
  const currentStreak = streak(state.activeDates);
  const monday = new Date(now);
  monday.setDate(now.getDate() - (now.getDay() + 6) % 7);
  const quote = quoteForNow(now);
  const earnings = todayEarnings(state, now);
  const week = weekCompletedQuests(state, now);
  const weekDayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const weekMax = Math.max(1, ...week.counts);
  const todayIndex = (now.getDay() + 6) % 7;

  return (
    <div className="home-dashboard" data-theme={theme}>
      <section className="home-mobile-intro" aria-label="Сегодня">
        <time dateTime={todayKey}>{homeDate.format(now)}</time>
        <h2>{homeGreeting(now, state.profile.name)}</h2>
        <p>{quoteForDay(now).text}</p>
        <div className="home-daily-progress" role="group" aria-label="Прогресс на сегодня">
          <TodayProgress kind="tasks" label="Задачи" empty="На сегодня задач нет" done={tasksDone} total={tasks.length} onClick={onQuests} />
          <TodayProgress kind="quests" label="Привычки" empty="На сегодня привычек нет" done={habitsDone} total={habits.length} onClick={() => onNavigate('quests')} />
        </div>
        {undatedCount > 0 && <button className="text-button home-up-next" onClick={onTaskList}>Открытых задач без даты — {undatedCount}</button>}
        {nextTask ? <button className="text-button home-up-next" onClick={() => onOpenTask(nextTask.id)}>Следующая задача — {nextTask.name}</button>
          : nextHabit && <button className="text-button home-up-next" onClick={() => onOpenHabit(nextHabit.id)}>Следующая привычка — {nextHabit.title}</button>}
      </section>
      {bannerHidden ? <button className="text-button home-expand-banner" onClick={() => setBannerHidden(false)}>Показать баннер «Ты творец своей истории»</button> : <HomeBanner
        peaks={peaks}
        demo={state.profile.mode === 'demo'}
        onContinue={() => onNavigate('goals')}
        onNavigate={onNavigate}
        onChooseFocus={() => setFocusPicker(true)}
        onStart={onStart}
        onCollapse={() => setBannerHidden(true)}
      />}
      {focusPicker && <ScreenDialog label="Главные проекты месяца" className="quick-task-dialog" onClose={() => setFocusPicker(false)}>
        <section className="panel quick-task-form">
          <h2>Главные проекты месяца</h2>
          <p>Выбрано {selectedGoals.length} из {MAX_MONTHLY_FOCUS}</p>
          {state.goals.length ? state.goals.map(goal => {
            const checked = selectedGoals.some(item => item.id === goal.id);
            return <p key={goal.id}><label><input type="checkbox" checked={checked} disabled={!checked && selectedGoals.length >= MAX_MONTHLY_FOCUS} onChange={() => {
              onChange(current => {
                try { return toggleMonthlyFocus(current, goal.id, now); } catch { return current; }
              });
            }} /> {goal.name}</label></p>;
          }) : <p>Сначала добавь проект.</p>}
          <button type="button" className="primary-button" onClick={() => setFocusPicker(false)}>Готово</button>
        </section>
      </ScreenDialog>}
      <section className="home-panel home-today">
        <div className="home-section-title">
          <h2>Мои задачи на сегодня <span>{tasks.length - tasksDone}</span></h2>
          <button onClick={onCreate}>＋ Добавить задачу</button>
        </div>
        <div className="home-ticktick-status">
          {tickTick?.connected ? 'Задачи твоей игры · TickTick подключён' : 'Задачи твоей игры · TickTick не подключён'}
          <button onClick={onIntegration}>Настроить</button>
        </div>
        {tasks.map(q => renderQuest(q))}
        {!tasks.length && (
          <div className="home-empty">
            <strong>Сегодня начинается с одного шага</strong>
            <p>Добавь задачу на день или выбери шаблон задачи.</p>
          </div>
        )}
        <button className="home-all-tasks" onClick={onQuests}>Все задачи →</button>
      </section>
      <div className="home-right-stack">
        <section className="home-panel home-quote">
          <div className="home-quote-label">Цитата дня</div>
          <p className="home-quote-text">«{quote.text}»</p>
        </section>

        <section className="home-panel home-streak">
          <div className="home-section-title"><h2>Серия дней</h2><strong>{currentStreak} дн.</strong></div>
          <div className="home-week">
            {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name, i) => {
              const day = new Date(monday);
              day.setDate(monday.getDate() + i);
              const date = localDate(day);
              const completed = state.activeDates.includes(date);
              return (
                <div key={name}>
                  <span className={completed ? 'completed' : date === localDate(now) ? 'today' : ''}>{completed ? '✓' : ''}</span>
                  <small>{name}</small>
                </div>
              );
            })}
          </div>
          <p className="home-streak-note">Выполняй хотя бы одну задачу в день: на рубежах серии даётся бонус XP. Пропуск дня сбрасывает серию.</p>
          <div className="home-streak-rewards">
            <h3>Награды за серию</h3>
            {Object.entries(streakRewards).map(([days, xp]) => (
              <div key={days} className={currentStreak >= Number(days) ? 'is-reached' : ''}>
                <span>{days} дней</span><b>+{xp} XP</b>
              </div>
            ))}
          </div>
        </section>

        <section className="home-panel home-balance">
          <div className="home-balance-label">Баланс сегодня</div>
          <div className="home-balance-row">
            <div><strong>+{earnings.xp}</strong><small>опыта</small></div>
            <div><strong>+{earnings.coins}</strong><small>монет</small></div>
            <div><strong>{earnings.habitsDone}/{earnings.habitsTotal}</strong><small>привычек</small></div>
          </div>
        </section>

        <section className="home-panel home-week-done">
          <div className="home-balance-label">Выполнено за неделю</div>
          <div className="home-week-done-total"><strong>{week.total}</strong><span>задач{week.topSphereName ? ` · больше всего в сфере «${week.topSphereName}»` : ''}</span></div>
          <div className="home-week-done-bars">
            {weekDayNames.map((name, i) => {
              const count = week.counts[i];
              const height = count ? Math.max(10, Math.round((count / weekMax) * 100)) : 0;
              return (
                <div key={name} className={i === todayIndex ? 'is-today' : ''}>
                  <div className="home-week-done-bar-track">
                    <span style={{ height: `${height}%` }} title={`${count}`} />
                  </div>
                  <small>{name}</small>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <div className="home-year-section">
        <button type="button" className="text-button" aria-expanded={!yearHidden} onClick={() => setYearHidden(!yearHidden)}>{yearHidden ? 'Показать годовые итоги' : 'Свернуть годовые итоги'}</button>
        {!yearHidden && <HomeYearSummary state={state} onSphere={onSphere} />}
      </div>
    </div>
  );
}
