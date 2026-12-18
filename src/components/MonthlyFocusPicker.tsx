import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState } from '../game';
import { MAX_MONTHLY_FOCUS, monthlyFocusGoals, toggleMonthlyFocus } from '../monthlyFocus';
import ScreenDialog from './ScreenDialog';

export default function MonthlyFocusPicker({ state, onChange, now, onClose }: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  now: Date;
  onClose: () => void;
}) {
  const selected = monthlyFocusGoals(state, now);
  const [query, setQuery] = useState('');
  const selectedIds = new Set(selected.map(goal => goal.id));
  const choices = [
    ...selected,
    ...state.goals.filter(goal => !selectedIds.has(goal.id) && goal.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))),
  ];
  return (
    <ScreenDialog label="Главные проекты месяца" className="quick-task-dialog" onClose={onClose}>
      <section className="panel quick-task-form monthly-focus-picker">
        <h2>Главные проекты месяца</h2>
        <p>Выбрано {selected.length} из {MAX_MONTHLY_FOCUS}</p>
        {state.goals.length > 0 && <input type="search" aria-label="Поиск проектов" placeholder="Поиск проектов" value={query} onChange={event => setQuery(event.target.value)} />}
        {choices.length ? choices.map(goal => {
          const checked = selectedIds.has(goal.id);
          return (
            <label key={goal.id}>
              <input type="checkbox" checked={checked} disabled={!checked && selected.length >= MAX_MONTHLY_FOCUS} onChange={event => {
                const nextChecked = event.currentTarget.checked;
                onChange(current => {
                  if (monthlyFocusGoals(current, now).some(item => item.id === goal.id) === nextChecked) return current;
                  try { return toggleMonthlyFocus(current, goal.id, now); } catch { return current; }
                });
              }} />
              <span>{goal.name}</span>
            </label>
          );
        }) : <p>{state.goals.length ? 'Проекты не найдены.' : 'Сначала добавь проект.'}</p>}
        <button type="button" className="primary-button" onClick={onClose}>Готово</button>
      </section>
    </ScreenDialog>
  );
}
