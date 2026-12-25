import type { Quest } from "../game";

type QuickFilter = "today" | "inbox" | "overdue" | "week" | "all";

export default function MyTasksHeader({
  filter,
  onFilter,
  search,
  onSearch,
  todayCount,
  overdueCount,
  completedWeek,
  onPlan,
}: {
  filter: QuickFilter;
  onFilter: (value: QuickFilter) => void;
  search: string;
  onSearch: (value: string) => void;
  todayCount: number;
  overdueCount: number;
  completedWeek: number;
  onPlan: () => void;
}) {
  const filters: Array<[QuickFilter, string]> = [
    ["today", "Сегодня"],
    ["inbox", "Входящие"],
    ["overdue", "Просрочено"],
    ["week", "Неделя"],
    ["all", "Все"],
  ];
  return (
    <section className="my-tasks-hero" aria-labelledby="my-tasks-title">
      <div className="my-tasks-heading">
        <div>
          <p className="my-tasks-eyebrow">PLAY YOUR LIFE</p>
          <h1 id="my-tasks-title">Мои задачи</h1>
        </div>
        <button type="button" className="my-tasks-plan-button" onClick={onPlan}>
          <span aria-hidden="true">◫</span> План жизни
        </button>
      </div>
      <div className="my-tasks-toolbar">
        <label className="my-tasks-search">
          <span aria-hidden="true">⌕</span>
          <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Найти задачу" aria-label="Поиск задач" />
        </label>
        <div className="my-tasks-filter-row" role="group" aria-label="Быстрые фильтры">
          {filters.map(([value, label]) => (
            <button key={value} type="button" className={filter === value ? "is-active" : ""} aria-pressed={filter === value} onClick={() => onFilter(value)}>
              {label}
              {value === "today" && todayCount ? <b>{todayCount}</b> : null}
              {value === "overdue" && overdueCount ? <b>{overdueCount}</b> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="my-tasks-overview" aria-label="Обзор задач">
        <span><b>{todayCount}</b> сегодня</span>
        <span><b>{overdueCount}</b> просрочено</span>
        <span><b>{completedWeek}</b> выполнено за неделю</span>
      </div>
      <div className="my-tasks-legend" aria-label="Легенда задач">
        <span><i className="task-marker task-marker-deadline" />Дедлайн</span>
        <span><i className="task-marker task-marker-duration" />Длительность</span>
        <span><i className="task-marker task-marker-project" />Проект</span>
      </div>
    </section>
  );
}
