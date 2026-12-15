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
  return (
    <ScreenDialog label="Главные проекты месяца" className="quick-task-dialog" onClose={onClose}>
      <section className="panel quick-task-form monthly-focus-picker">
        <h2>Главные проекты месяца</h2>
        <p>Выбрано {selected.length} из {MAX_MONTHLY_FOCUS}</p>
        {state.goals.length ? state.goals.map(goal => {
          const checked = selected.some(item => item.id === goal.id);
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
        }) : <p>Сначала добавь проект.</p>}
        <button type="button" className="primary-button" onClick={onClose}>Готово</button>
      </section>
    </ScreenDialog>
  );
}
