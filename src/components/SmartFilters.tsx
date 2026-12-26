import { useState, type Dispatch, type SetStateAction } from 'react';
import { spheres, type GameState, type Quest } from '../game';
import { initialList, isPresets, type SmartList } from '../smartTasks';
import { useDeviceSetting } from './useDeviceSetting';
import { accountSmartFilters, isAccountSmartLists, removeAccountSmartList, saveAccountSmartList, SMART_PRESET_LIMIT, smartListNameKey } from '../accountSmartLists';
import './SmartFilters.css';

export default function SmartFilters({ ownerId, state, shown, value, change, changeState }: {
  ownerId: string; state: GameState; shown: Quest[]; value: SmartList; change: (next: SmartList) => void;
  changeState: Dispatch<SetStateAction<GameState>>;
}) {
  const [stored, save] = useDeviceSetting('pyl-smart-lists-v1:' + ownerId, [], isPresets);
  const device = stored.map(p => ({ ...p, id: undefined, filters: { ...initialList, ...p.filters } }));
  const signedIn = ownerId !== 'local' && state.profile.mode === 'personal';
  const rows = state.accountSmartListsV1 ?? [];
  const readable = isAccountSmartLists(rows);
  const account = signedIn && readable ? rows : [];
  const [offset, setOffset] = useState(0);
  const start = Math.min(offset, Math.floor(Math.max(0, account.length - 1) / SMART_PRESET_LIMIT) * SMART_PRESET_LIMIT);
  const presets = [...device, ...account.slice(start, start + SMART_PRESET_LIMIT)];
  const names = new Map<string, string[]>();
  for (const row of account) {
    const key = smartListNameKey(row.name);
    if (!names.has(key)) names.set(key, []);
    names.get(key)!.push(row.id);
  }
  for (const ids of names.values()) ids.sort();
  const [editing, setEditing] = useState<{ id?: string; name: string }>();
  const [includeQuery, setIncludeQuery] = useState(false);
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  const active = (Object.keys(initialList) as (keyof SmartList)[]).filter(key => value[key] !== initialList[key]);
  const pending = shown.filter(q => !q.done && !q.wontDo);
  const total = pending.reduce((sum, q) => sum + (q.estimateMinutes || 0), 0);
  const unknown = pending.filter(q => !q.estimateMinutes).length;
  const patch = (p: Partial<SmartList>) => change({ ...value, ...p });
  const clean = name.trim();
  const matches = (entry: {name: string}) => smartListNameKey(entry.name) === smartListNameKey(clean);
  const deviceExists = device.some(p => p.name !== editing?.name && matches(p));
  const accountExists = !account.some(p => p.id === editing?.id && matches(p)) && account.some(matches);
  const deviceFull = !editing && device.length >= SMART_PRESET_LIMIT;
  const accountFull = !editing?.id && account.length >= SMART_PRESET_LIMIT;
  const apply = (preset: typeof presets[number]) => preset.id !== undefined ? { ...value, ...accountSmartFilters(preset.filters, true) } : preset.filters;
  const clearEditor = () => { setEditing(undefined); setName(''); setIncludeQuery(false); };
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
    {!!presets.length && <div className="smart-tags">{presets.map(p => {
      const sameName = p.id ? (names.get(smartListNameKey(p.name)) ?? []) : [];
      const label = p.id && sameName.length > 1 ? p.name + ' · ' + (sameName.indexOf(p.id) + 1) : p.name;
      return <div key={p.id ?? 'device:' + p.name}><button type="button" aria-label={p.id ? label + " · аккаунт" : undefined} aria-pressed={JSON.stringify(apply(p)) === JSON.stringify(value)} onClick={() => change(apply(p))}>{label}</button>
        {p.id && <small>Аккаунт</small>}
        {open && <button type="button" aria-label={'Изменить список «' + label + '»' + (p.id ? ' в аккаунте' : '')} onClick={() => {
          change(apply(p)); setEditing(p); setName(p.name); setIncludeQuery(!!p.id && !!p.filters.query);
        }}>✎</button>}
        {open && <button type="button" aria-label={'Удалить список «' + label + '»' + (p.id ? ' в аккаунте' : '')} onClick={() => {
          if (window.confirm('Удалить список «' + label + '»' + (p.id ? ' из аккаунта на сайте и Android' : '') + '? Задачи сохранятся.')) {
            const id = p.id;
            if (id) changeState(current => removeAccountSmartList(current, id));
            else save(device.filter(item => item !== p).map(({ name, filters }) => ({ name, filters })));
            if (editing?.id === p.id && editing?.name === p.name) clearEditor();
          }
        }}>×</button>}</div>; })}</div>}
    {signedIn && !readable && <small>Формат списков аккаунта не поддерживается. Задачи и списки устройства доступны.</small>}
    {account.length > SMART_PRESET_LIMIT && <div className="smart-tags">
      <button type="button" disabled={start === 0} onClick={() => setOffset(Math.max(0, start - SMART_PRESET_LIMIT))}>Предыдущие списки</button>
      <button type="button" disabled={start + SMART_PRESET_LIMIT >= account.length} onClick={() => setOffset(start + SMART_PRESET_LIMIT)}>Следующие списки</button>
    </div>}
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
      {editing && <button type="button" onClick={clearEditor}>Отменить правку «{editing.name}»</button>}
      {signedIn && <label className="smart-query-choice"><input type="checkbox" checked={includeQuery} onChange={event => setIncludeQuery(event.target.checked)} /> Включить поисковый запрос в список аккаунта</label>}
      <form className={signedIn ? 'smart-save' : 'smart-bar'} onSubmit={event => {
        event.preventDefault();
        if (!clean) return;
        const target = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
        if (target === 'account' || editing?.id) {
          if (!signedIn || accountExists || accountFull) return;
          const id = editing?.id ?? crypto.randomUUID();
          const entry = { id, name: clean, filters: accountSmartFilters(value, includeQuery) };
          changeState(current => saveAccountSmartList(current, entry, !!editing?.id));
        } else {
          if (deviceExists || deviceFull) return;
          const entry = { name: clean, filters: value };
          const local = device.map(({ name, filters }) => ({ name, filters }));
          save(editing ? local.map(p => p.name === editing.name ? entry : p) : [...local, entry]);
        }
        clearEditor();
      }}>
        <input aria-label="Название умного списка" placeholder="Например, До обеда" maxLength={32} value={name} onChange={e => setName(e.target.value)} />
        <div className="smart-tags">
        {!editing?.id && <button type="submit" value="device" disabled={!clean || deviceExists || deviceFull}>{editing ? 'Обновить' : 'Сохранить'}</button>}
        {signedIn && readable && <button type="submit" value="account" disabled={!clean || accountExists || accountFull}>{editing?.id ? 'Обновить в аккаунте' : editing ? 'Сохранить копию в аккаунте' : 'Сохранить в аккаунте'}</button>}
        </div>
      </form>
      {!editing?.id && (deviceExists || deviceFull) && <small>{deviceExists ? 'На устройстве уже есть список с таким названием.' : 'На устройстве уже сохранено 20 списков.'}</small>}
      {signedIn && (accountExists || accountFull) && <small>{accountExists ? 'В аккаунте уже есть список с таким названием.' : 'Лимит новых списков: 20. Уже сохранённые списки остаются доступны.'}</small>}
      <small>{signedIn ? 'Списки аккаунта доступны на сайте и Android. Сортировка и группировка остаются на устройстве.' : 'Список сохранится на этом устройстве для твоего профиля.'}</small>
    </>}
    <div className="smart-info"><span role="status">Найдено {shown.length} · В плане {total} мин{unknown > 0 && ' · Без оценки ' + unknown}</span>
      {active.length > 0 && <button type="button" onClick={() => change(initialList)}>Сбросить</button>}
    </div>
  </section>;
}
