import { useState } from 'react';
import { spheres, type GameState, type Quest } from '../game';
import { initialList, isPresets, type SmartList } from '../smartTasks';
import { useDeviceSetting } from './useDeviceSetting';
import './SmartFilters.css';

export default function SmartFilters({ ownerId, state, shown, value, change }: {
  ownerId: string; state: GameState; shown: Quest[]; value: SmartList; change: (next: SmartList) => void;
}) {
  const [stored, save] = useDeviceSetting('pyl-smart-lists-v1:' + ownerId, [], isPresets);
  const presets = stored.map(p => ({ ...p, filters: { ...initialList, ...p.filters } }));
  const [editing, setEditing] = useState('');
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  const active = (Object.keys(initialList) as (keyof SmartList)[]).filter(key => value[key] !== initialList[key]);
  const pending = shown.filter(q => !q.done && !q.wontDo);
  const total = pending.reduce((sum, q) => sum + (q.estimateMinutes || 0), 0);
  const unknown = pending.filter(q => !q.estimateMinutes).length;
  const patch = (p: Partial<SmartList>) => change({ ...value, ...p });
  const clean = name.trim();
  const exists = presets.some(p => p.name !== editing && p.name.toLowerCase() === clean.toLowerCase());
  const select = (key: keyof SmartList, label: string, choices: string[][]) =>
    <label>{label}<select aria-label={label} value={String(value[key])} onChange={event => {
      const next = event.target.value;
      patch({ [key]: next, ...(key === 'project' ? { stage: '' } : key === 'period' ? { from: '', to: '' } : {}) });
    }}>
      {choices.map(([id, title]) => <option value={id} key={id}>{title}</option>)}
      {!choices.some(([id]) => id === value[key]) && <option value={String(value[key])}>Больше недоступно</option>}
    </select></label>;
  return <section className="smart-list" aria-label="Умные списки">
    <div className="smart-bar">
      <input aria-label="Поиск по задачам и чек-листам" type="search" maxLength={100} placeholder="Задача, проект или пункт" value={value.query} onChange={e => patch({ query: e.target.value })} />
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Фильтры{active.length ? ' · ' + active.length : ''}</button>
    </div>
    {!!presets.length && <div className="smart-tags">{presets.map(p =>
      <div key={p.name}><button type="button" aria-pressed={JSON.stringify(p.filters) === JSON.stringify(value)} onClick={() => change(p.filters)}>{p.name}</button>
        {open && <button type="button" aria-label={'Изменить список «' + p.name + '»'} onClick={() => {
          change(p.filters); setEditing(p.name); setName(p.name);
        }}>✎</button>}
        {open && <button type="button" aria-label={'Удалить список «' + p.name + '»'} onClick={() => {
          if (window.confirm('Удалить список «' + p.name + '»? Задачи сохранятся.')) {
            save(presets.filter(item => item !== p));
            if (editing === p.name) { setEditing(''); setName(''); }
          }
        }}>×</button>}</div>)}</div>}
    {open && <>
      <div className="smart-grid">
        {select('period', 'Период', [['','Все даты'],['today','Сегодня'],['tomorrow','Завтра'],['week','Ближайшие 7 дней'],['custom','Свои даты'],['late','До сегодняшнего дня'],['none','Без даты']])}
        {value.period === 'custom' && <>
          <label>С даты<input type="date" value={value.from} onChange={e => patch({from:e.target.value})}/></label>
          <label>По дату<input type="date" value={value.to} onChange={e => patch({to:e.target.value})}/></label>
          {value.to && value.from > value.to && <small role="alert">Конец раньше начала.</small>}
        </>}
        {select('time', 'Время', [['','Любое'],['morning','Утро · 05–12'],['day','День · 12–18'],['evening','Вечер · 18–23'],['night','Ночь · 23–05'],['none','Без времени']])}
        {select('length', 'Оценка времени', [['','Любая'],['5','До 5 мин'],['15','До 15 мин'],['30','До 30 мин'],['60','До часа'],['-','Без оценки']])}
        {select('priority', 'Приоритет', [['','Любой'],['critical','Критичный'],['high','Высокий'],['normal','Средний'],['low','Низкий']])}
        {select('reminder', 'Напоминание', [['','Любое'],['yes','С сигналом'],['no','Без сигнала']])}
        {select('sphere', 'Сфера', [['','Все сферы'], ...spheres.map(s => [s.id,s.name])])}
        {select('project', 'Проект', [['','Все проекты'],['-','Без проекта'], ...state.goals.map(g => [g.id,g.name])])}
        {value.project && value.project !== '-' && select('stage','Этап',[['','Все этапы'], ...(state.goals.find(g => g.id === value.project)?.stages ?? []).map(s => [s.id,s.name])])}
        {select('workflow','Статус',[['','Все статусы'],['planned','Запланировано'],['ready','К выполнению'],['doing','В работе'],['waiting','Ожидает']])}
        {select('blocked','Зависимости',[['','Любые'],['yes','Заблокированы'],['no','Нет препятствий']])}
        {select('deadlineRange','Срок дедлайна',[['','Любой'],['late','Уже прошёл'],['today','Сегодня'],['week','За 7 дней']])}
        {select('label', 'Метка', [['','Все метки'],['-','Без метки'], ...(state.taskLabels ?? []).map(l => [l.id,l.name])])}
      </div>
      <div className="smart-tags">
        {([['repeating','Повторы'],['checklist','Открытые пункты'],['deadline','Есть дедлайн'],['pinned','Закреплённые'],['review','На пересмотр'],['flat','Без группировки']] as const).map(([key,title]) =>
          <button key={key} type="button" aria-pressed={value[key]} onClick={() => patch({ [key]: !value[key] })}>{title}</button>)}
      </div>
      <small>Для точной фразы используй кавычки, например "годовой отчёт". Минус исключает слово, например -черновик.</small>
      {editing && <button type="button" onClick={() => {setName(''); setEditing('');}}>Отменить правку «{editing}»</button>}
      <form className="smart-bar" onSubmit={event => {
        event.preventDefault();
        if (!clean || exists || (!editing && presets.length >= 20)) return;
        const entry = { name: clean, filters: value };
        save(editing ? presets.map(p => p.name === editing ? entry : p) : [...presets, entry]);
        setEditing('');
        setName('');
      }}>
        <input aria-label="Название умного списка" placeholder="Например, До обеда" maxLength={32} value={name} onChange={e => setName(e.target.value)} />
        <button type="submit" disabled={!clean || exists || (!editing && presets.length >= 20)}>{editing ? 'Обновить' : 'Сохранить'}</button>
      </form>
      <small>{exists ? 'Выбери другое название.' : !editing && presets.length >= 20 ? 'Сохранено 20 списков. Удали ненужный, чтобы добавить новый.' : 'Список сохранится на этом устройстве для твоего профиля.'}</small>
    </>}
    <div className="smart-info"><span role="status">Найдено {shown.length} · В плане {total} мин{unknown > 0 && ' · Без оценки ' + unknown}</span>
      {active.length > 0 && <button type="button" onClick={() => change(initialList)}>Сбросить</button>}
    </div>
  </section>;
}
