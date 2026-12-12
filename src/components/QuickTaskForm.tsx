import ScreenDialog from './ScreenDialog';
import { useDeviceSetting } from './useDeviceSetting';

const isDraftName = (value: unknown): value is string => typeof value === 'string' && value.length <= 100;

export default function QuickTaskForm({ ownerId, onSave, onAdvanced, onClose }: {
  ownerId: string;
  onSave: (name: string) => void;
  onAdvanced: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useDeviceSetting(`pyl-quick-task:${ownerId}`, '', isDraftName);
  return <ScreenDialog label="Быстрая задача" className="quick-task-dialog" onClose={onClose}>
    <form className="panel quick-task-form" onSubmit={event => {
      event.preventDefault();
      if (!name.trim()) return;
      onSave(name.trim());
      setName('');
    }}>
      <label>Название задачи<input required autoFocus maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
      <div className="quick-task-actions">
        <button type="button" className="secondary-button" onClick={() => { onAdvanced(name.trim()); setName(''); }}>Все поля</button>
        <button type="submit" className="primary-button" disabled={!name.trim()}>Сохранить</button>
      </div>
    </form>
  </ScreenDialog>;
}
