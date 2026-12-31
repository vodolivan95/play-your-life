import type { Quest } from '../game';
import type { RepeatRule } from '../recurrence';
import './RepeatOptions.css';

const names=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
export default function RepeatOptions({task, disabled, onChange}: {task: Quest; disabled: boolean; onChange: (rule: RepeatRule)=>void}) {
  const rule: RepeatRule=task.repeatRule??{every:1};
  const day=task.startsAt??task.dueAt;
  const weekday=day ? new Date(day.length===10 ? day+'T12:00:00' : day).getDay() : new Date().getDay();
  const selected=rule.weekdays??[weekday];
  const end=rule.until?'date':rule.count!==undefined?'count':'never';
  function change(patch: Partial<RepeatRule>) {
    const next={...rule,...patch};
    onChange(Object.fromEntries(Object.entries(next).filter(([,v])=>v!==undefined)) as RepeatRule);
  }
  return <fieldset className="twin-reminders pyl-repeat-options" disabled={disabled}>
    <legend>Настройки повтора</legend>
    {task.repeatParentId && <small>Изменение правила создаёт новую серию с этого экземпляра.</small>}
    <label>Интервал
      <div className="pyl-repeat-interval"><input aria-label="Интервал повторения" type="number" min={1} max={365} value={rule.every} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=365)change({every:n});}}/>
        <span>{task.repeat==='monthly'?'мес.':task.repeat==='weekly'||task.repeat==='weekdays'?'нед.':'дн.'}</span></div>
    </label>
    {task.repeat==='weekly'&&<div className="pyl-repeat-weekdays" aria-label="Дни повторения">{[1,2,3,4,5,6,0].map(n=><button key={n} type="button" aria-pressed={selected.includes(n)} disabled={disabled||selected.length===1&&selected.includes(n)} onClick={()=>change({weekdays:selected.includes(n)?selected.filter(v=>v!==n):[...selected,n]})}>{names[n]}</button>)}</div>}
    <label>Окончание повтора
      <select aria-label="Окончание повтора" value={end} onChange={e=>{
        if(e.target.value==='date')change({until:day?.slice(0,10)??new Date().toISOString().slice(0,10),count:undefined});
        else if(e.target.value==='count')change({count:10,until:undefined});
        else change({count:undefined,until:undefined});
      }}>
        <option value="never">Без ограничения</option><option value="date">До даты включительно</option><option value="count">После числа выполнений</option>
      </select>
    </label>
    {end==='date'&&<label>Повторять до <input aria-label="Повторять до" type="date" min={day?.slice(0,10)} value={rule.until} onChange={e=>{if(e.target.value)change({until:e.target.value});}}/></label>}
    {end==='count'&&<label>Количество экземпляров (включая первый)<input aria-label="Количество повторов" type="number" min={1} max={10000} value={rule.count} onChange={e=>{const n=Number(e.target.value); if(Number.isInteger(n)&&n>=1&&n<=10000)change({count:n});}}/></label>}
    <small>Следующий экземпляр создаётся после выполнения текущего; перенос одной задачи не меняет график серии.</small>
  </fieldset>;
}
