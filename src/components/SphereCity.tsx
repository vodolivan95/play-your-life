import { shownSphereProgress, MAX_SPHERE_LEVEL } from '../sphereProgress';
import CityBuildingArt from './CityBuildingArt';
import type { CSSProperties } from 'react';
import { spheres } from '../game';
import type { GameState, Goal } from '../game';
import { formatDate, goalStatus } from '../planning';
import { goalProgressValue } from '../goalWorkspace';
import GameArt from './GameArt';
import Icon from './Icon';
import ProjectArt from './ProjectArt';
import { projectStyle } from './projectStyle';
import './SphereCity.css';

export function SphereBuilding({ id, wide = false, banner = false }: { id: string; wide?: boolean; banner?: boolean }) {
  return <CityBuildingArt id={id} variant={banner ? 'banner' : wide ? 'wide' : 'scene'} />;
}

export function SphereDistricts({
  state,
  selected,
  onSelect,
  sphereIds,
  showHeading = true,
}: {
  state: GameState;
  selected: string | null;
  onSelect: (id: string) => void;
  sphereIds?: string[];
  showHeading?: boolean;
}) {
  return (
    <section className="districts" aria-label="Мои сферы жизни">
      {showHeading && <div className="districts-heading">
        <span>МОИ СФЕРЫ</span>
        <small>Твой город жизни · {spheres.length} районов</small>
      </div>}
      <div className="district-strip">
        {spheres.filter(s => !sphereIds || sphereIds.includes(s.id)).map((s) => (
          <button
            key={s.id}
            className={`district-card ${selected === s.id ? 'is-selected' : ''}`}
            aria-pressed={selected === s.id}
            onClick={() => onSelect(s.id)}
            style={{ '--district-color': s.color } as CSSProperties}
          >
            <SphereBuilding id={s.id} />
            <div className="district-caption">
              <>{s.id === 'english' ? <CityBuildingArt id={s.id} variant="icon" /> : <GameArt kind={s.id} />}</>
              <div>
                <strong>{s.name}</strong>
                <span>LVL {shownSphereProgress(state, s.id).level} / {MAX_SPHERE_LEVEL}</span></div>
            </div>
            <div className="district-meter">
              <span
                style={{ width: `${shownSphereProgress(state, s.id).progress}%` }}
              />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

export function SphereProjects({
  onMap,
  state,
  id,
  onOpen,
  onNew,
}: {
  state: GameState;
  id: string;
  onOpen: (goal: Goal) => void;
  onMap: () => void;
  onNew: () => void;
}) {
  const goals = state.goals.filter((g) => g.sphere === id);
  // Прогресс проекта всегда считается заново по текущим задачам (goalProgressValue),
  // а не по сохранённому goal.current — так он остаётся полностью динамичным:
  // добавление или удаление задачи сразу меняет процент цели.
  const active = goals.filter((g) => goalProgressValue(state, g) < 100);
  const completed = goals.filter((g) => goalProgressValue(state, g) >= 100);
  function card(goal: Goal) {
    const tasks = state.quests.filter((q) => q.goalId === goal.id);
    const done = tasks.filter((q) => q.done).length;
    const next = goal.stages?.find(
      (stage) =>
        !tasks.some((q) => q.stageId === stage.id) ||
        tasks.some((q) => q.stageId === stage.id && !q.done),
    );
    const percent = Math.min(100, Math.round(goalProgressValue(state, goal)));
    const finished = percent >= 100;
    const { color } = projectStyle(goal.name, id);
    return (
      <article
        className={`district-project ${finished ? 'project-finished' : ''}`}
        key={goal.id}
        style={{ '--project-color': color } as CSSProperties}
      >
        <div className="project-heading">
          {finished && !goal.image ? (
            <span className="project-done-icon">
              <Icon name="check" size={22} />
            </span>
          ) : (
            <ProjectArt name={goal.name} sphere={id} image={goal.image} />
          )}
          <div>
            <h3>
              <button onClick={() => onOpen(goal)}>{goal.name}</button>
            </h3>
            <p>{goal.description || 'Каждая задача — шаг к твоему проекту.'}</p>
          </div>
          <button
            className="project-menu"
            aria-label={`Настроить проект: ${goal.name}`}
            onClick={() => onOpen(goal)}
          >
            ⋮
          </button>
        </div>
        {!finished && (
          <div className="project-tags">
            <span>{goalStatus(state, goal)}</span>
            <span>
              {goal.progressMode === 'tasks' ? 'Поэтапно' : 'По результату'}
            </span>
            <span>{goal.dueAt ? 'Есть срок' : 'Гибкий срок'}</span>
          </div>
        )}
        <div className="project-numbers">
          <div>
            <small>{finished ? 'Завершён' : 'Прогресс проекта'}</small>
            <div className="project-result">
              <strong>
                {goal.progressMode === 'tasks' && tasks.length
                  ? `${done} / ${tasks.length}`
                  : `${percent}%`}
              </strong>
              <span>
                {goal.progressMode === 'tasks'
                  ? 'задач'
                  : `Цель: ${goal.target}`}
              </span>
            </div>
            <div className="progress">
              <span
                style={{
                  width: `${percent}%`,
                  background: finished ? '#24c69c' : color,
                }}
              />
            </div>
          </div>
          <div>
            <small>{finished ? 'Награда проекта' : 'Следующий этап'}</small>
            <b>
              {next?.name ||
                (finished
                  ? 'Проект завершён'
                  : tasks.find((q) => !q.done)?.name || 'Добавить первый шаг')}
            </b>
            <span className="xp-tag">
              ⚡ +{goal.reward} XP{goal.rewarded ? ' · получены' : ''}
            </span>
          </div>
        </div>
        <div className="project-footer">
          <div
            className="project-task-dots"
            aria-label={`${done} из ${tasks.length} задач выполнено`}
          >
            {tasks.length ? (
              tasks.slice(0, 8).map((task) => (
                <span
                  key={task.id}
                  className={task.done ? 'is-done' : ''}
                  title={`${task.name}: ${task.done ? 'выполнено' : 'в плане'}`}
                >
                  {task.done && <Icon name="check" size={9} />}
                </span>
              ))
            ) : (
              <small>Пока нет задач</small>
            )}
            {tasks.length > 8 && <small>+{tasks.length - 8}</small>}
          </div>
          <button className="primary-button" onClick={() => onOpen(goal)}>
            {finished ? (goal.projectReview ? 'Практика навыка' : 'Завершить проект') : 'Открыть'}
          </button>
        </div>
        {goal.dueAt && (
          <small className="project-deadline">
            До {formatDate(goal.dueAt)}
          </small>
        )}
      </article>
    );
  }
  return (
    <div className="district-projects">
      {id === 'sport' && <button className="secondary-button" onClick={onMap}>Открыть общую карту →</button>}
      <div className="section-heading">
        <h2>
          {id === 'together' ? 'Личные активные проекты' : 'Активные проекты'}{' '}
          <span className="project-count">{active.length}</span>
        </h2>
        <button className="primary-button" onClick={onNew}>
          <Icon name="plus" size={16} /> {id === 'together' ? 'Добавить личный проект' : 'Добавить проект'}
        </button>
      </div>
      {active.length ? (
        <div className="district-project-grid">{active.map(card)}</div>
      ) : (
        <div className="district-empty">
          <h3>{id === 'together' ? 'Личных активных проектов пока нет' : 'Здесь начинается развитие этой сферы'}</h3>
          <p>
            Создай свой проект или выбери идею ниже. Внутри можно добавлять
            этапы и конкретные задачи.
          </p>
        </div>
      )}
      {completed.length > 0 && (
        <>
          <h2 className="project-section-title">
            Завершённые проекты{' '}
            <span className="project-count">{completed.length}</span>
          </h2>
          <div className="district-project-grid">
            {completed.map(card)}
            <button className="project-add-tile" onClick={onNew}>
              <Icon name="plus" />
              <strong>Добавить новый проект</strong>
              <small>Создай свой проект в этой сфере</small>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
