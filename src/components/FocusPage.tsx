import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState } from '../game';
import FocusSection from './FocusSection';
import './TaskWindow.css';

export default function FocusPage({ state, onChange, notify, onCreate }: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  notify: (text: string) => void;
  onCreate: () => void;
}) {
  const [selected, setSelected] = useState('');
  const active = state.focusSession?.taskId;
  const tasks = state.quests.filter(task => !task.done || task.id === active);
  const task = tasks.find(item => item.id === (active ?? selected)) ?? tasks[0];

  if (!task) return <div className="panel">
    <p>Чтобы начать фокус, добавьте задачу.</p>
    <button type="button" className="primary-button" onClick={onCreate}>Добавить задачу</button>
  </div>;

  return <div className="twin pyl-focus-page">
    <label>Задача для фокуса
      <select value={task.id} disabled={!!active} onChange={event => setSelected(event.target.value)}>
        {tasks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <FocusSection key={task.id} task={task} state={state} onChange={onChange} notify={notify} />
  </div>;
}
