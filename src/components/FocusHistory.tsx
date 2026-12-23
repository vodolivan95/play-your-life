import { memo, useState } from 'react';
import { dateKey, spheres, type GameState } from '../game';
import { focusRecords, focusSlices, focusTotals, groupFocus, formatClock, type FocusRecord } from '../focusSessions';
import Icon from './Icon';

const modeName = (r: FocusRecord) => r.mode === 'manual' ? 'Вручную' : r.mode === 'stopwatch' ? 'Секундомер' : 'Помодоро';
const clock = (n: number) => formatClock(Math.round(n)).padStart(5, '0');

export default memo(function FocusHistory({ state, today, goal }: { state: GameState; today: string; goal: number }) {
  const [filters, set] = useState({ period: '', task: '', mode: '', status: '', limit: 15 });
  const { period, task, mode, status, limit } = filters;
  const monday = new Date(today + 'T12:00:00');
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const from = period === 'week' ? dateKey(monday) : period === 'month' ? today.slice(0,8)+'01' : period === 'year' ? today.slice(0,4)+'-01-01' : period;
  const tasks = new Map(state.quests.map(q => [q.id, q.name]));
  const projects = new Map(state.goals.map(g => [g.id, g.name]));
  const taskName = (id: string) => tasks.get(id) ?? 'Удалённая задача';
  const all = focusRecords(state);
  const slices = focusSlices(state, { from, to: today, taskId: task || undefined })
    .filter(({record:r}) => (!mode || mode === modeName(r)) && (!status || r.status === status));
  const records = [...new Set(slices.map(s => s.record))];
  const totals = focusTotals(slices);
  const grouped = groupFocus(slices, s => s.record.id);
  const bySession = new Map(grouped.map(g => [g.key, g.seconds]));
  const stages = new Map(state.goals.flatMap(g => (g.stages ?? []).map(s =>
    [JSON.stringify([g.id,s.id]), g.name + ' · ' + s.name] as const)));
  const complete = records.filter(r => r.status === 'completed').length;
  function select(key: 'period'|'task'|'mode'|'status', label: string, options: string[][]) {
    return <select value={filters[key]} aria-label={label} onChange={e => set({...filters, [key]:e.target.value, limit:15})}>
      {options.map(([value,name]) => <option key={value} value={value}>{name}</option>)}
    </select>;
  }
  function distribution(title: string, key: (r: FocusRecord) => string, name = (id:string) => id) {
    return <details><summary>{title}</summary>{groupFocus(slices,s => key(s.record)).map(g =>
      <div className="gf-line" key={g.key}><span>{name(g.key)}</span><b>{clock(g.seconds)}</b></div>)}</details>;
  }
  return <div className="gf-history gf-card">
    <h3><Icon name="history" size={22}/> История сессий</h3>
    <details><summary>Фильтры истории</summary><div className="gf-fields">
      {select('period','Период',[['','Всё время'],[today,'Сегодня'],['week','Эта неделя'],['month','Этот месяц'],['year','Этот год']])}
      {select('status','Фильтр истории',[['','Все статусы'],['completed','Завершённые'],['interrupted','Прерванные']])}
      {select('task','Задача в истории',[['','Все задачи'],...[...new Set(all.map(r => r.taskId))].map(id => [id,taskName(id)])])}
      {select('mode','Режим в истории',[['','Все режимы'],...['Помодоро','Секундомер','Вручную'].map(m=>[m,m])])}
    </div></details>
    {!records.length ? <p>{all.length ? 'Нет сессий по выбранным фильтрам.' : 'Пока нет сохранённых сессий.'}</p> : <>
      <details><summary>Статистика за период</summary>
        <p>Фокус · {clock(totals.totalSeconds)} · {records.length} сессий</p>
        <p>Завершено {complete} · Прервано {records.length-complete}</p>
        <p>Среднее {clock(totals.averageSeconds)} · Максимум {clock(grouped[0].seconds)}</p>
        <p>Цель на день · {goal} мин</p>
        <details><summary>По дням</summary>{groupFocus(slices,s=>s.day).sort((a,b)=>b.key.localeCompare(a.key)).map(g=>
          <div className="gf-line" key={g.key}>{g.key}<progress max={goal*60} value={g.seconds}/>{clock(g.seconds)}</div>)}</details>
        {distribution('По задачам',r=>r.taskId,taskName)}
        {distribution('По проектам',r=>r.goalId ?? '',id=>id ? projects.get(id) ?? 'Удалённый проект' : 'Без проекта')}
        {distribution('По этапам',r=>r.stageId ? JSON.stringify([r.goalId,r.stageId]) : '',id=>id ? stages.get(id) ?? 'Удалённый этап' : 'Без этапа')}
        {distribution('По сферам',r=>r.sphere,id=>spheres.find(s=>s.id===id)?.name ?? 'Без сферы')}
        {distribution('По режимам',modeName)}
      </details>
      <div className="gf-history-list"><table><thead><tr><th>Задача</th><th>Факт / план</th><th>Статус</th></tr></thead>
        <tbody>{records.slice(0,limit).map(r=><tr key={r.id}>
          <td>{taskName(r.taskId)}<small>{new Date(r.startedAt).toLocaleDateString('ru-RU')}</small></td>
          <td>{clock(bySession.get(r.id) ?? r.seconds)} / {r.plannedSeconds ? clock(r.plannedSeconds) : '—'}<small>{modeName(r)}</small></td>
          <td><span className={r.status === 'completed' ? 'gf-done' : ''}>{r.status === 'completed' ? 'Завершена' : 'Прервана'}</span></td>
        </tr>)}</tbody></table>
        {limit < records.length && <button type="button" onClick={()=>set({...filters,limit:limit+15})}>Показать ещё</button>}
      </div>
    </>}
  </div>;
});
