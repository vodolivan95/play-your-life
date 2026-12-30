import { useEffect, useId, useRef, useState } from 'react';
import type { InputHTMLAttributes, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { dialPoint, dialValue, localToday, twoDigits, validClock } from '../timeDial';
import './TimeField.css';

type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'type'|'value'|'defaultValue'|'onChange'> & {
  type?: 'time'|'datetime-local'; value?: string; defaultValue?:string;
  onValueChange?: (value:string)=>void; pickerTitle?:string;
};
type DialMode='hours'|'minutes';

/** One picker for controlled and FormData fields; native inputs remain accessible for keyboard/autofill. */
export default function TimeField({type='time',value,defaultValue='',onValueChange,pickerTitle,disabled,readOnly,required,name,...rest}:Props) {
  const [uncontrolled,setUncontrolled]=useState(defaultValue);
  const current=value??uncontrolled;
  const [opened,setOpened]=useState(false);
  const inputRef=useRef<HTMLInputElement>(null);
  const headingId=useId();
  const dialogRef=useRef<HTMLDialogElement>(null);
  const hoursRef=useRef<HTMLButtonElement>(null);
  const [day,setDay]=useState('');
  const [hours,setHours]=useState('00');
  const [minutes,setMinutes]=useState('00');
  const [mode,setMode]=useState<DialMode>('hours');
  const [keyboard,setKeyboard]=useState(false);
  const pointer=useRef<number|null>(null);
  const withDate=type==='datetime-local';
  const commit=(next:string)=>{if(value===undefined)setUncontrolled(next);onValueChange?.(next);};
  function show() {
    if(disabled||readOnly||opened)return;
    const time=withDate?current.slice(11,16):current.slice(0,5);
    const match=/^(\d{2}):(\d{2})$/.exec(time);
    setHours(match?.[1]??'00');setMinutes(match?.[2]??'00');
    setDay(withDate?(current.slice(0,10)||localToday()):'');
    setMode('hours');setKeyboard(false);setOpened(true);
  }
  useEffect(()=>{
    if(!opened)return;
    const dialog=dialogRef.current;
    if(!dialog)return;
    const input=inputRef.current;
    dialog.showModal();
    hoursRef.current?.focus();
    const back=(event:Event)=>{
      event.preventDefault();event.stopImmediatePropagation();setOpened(false);
    };
    window.addEventListener('pyl-android-back',back,true);
    return ()=>{
      window.removeEventListener('pyl-android-back',back,true);
      if(dialog.open)dialog.close();
      input?.focus({preventScroll:true});
    };
  },[opened]);
  const valid=validClock(hours,minutes)&&(!withDate||(/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))));
  function finish() {
    if(!valid)return;
    const clock=twoDigits(Number(hours))+':'+twoDigits(Number(minutes));
    commit(withDate?day+'T'+clock:clock);setOpened(false);
  }
  function select(n:number,advance:boolean) {
    if(mode==='hours'){setHours(twoDigits(n));if(advance)setMode('minutes');}
    else setMinutes(twoDigits(n));
  }
  function pickPointer(e:PointerEvent<HTMLDivElement>,advance:boolean) {
    const rect=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-rect.left-rect.width/2)/rect.width;
    const y=(e.clientY-rect.top-rect.height/2)/rect.height;
    if(Math.hypot(x,y)<.08)return;
    select(dialValue(x,y,mode),advance);
  }
  const numbers=mode==='hours'?[...Array.from({length:12},(_,i)=>i+1),0,...Array.from({length:11},(_,i)=>i+13)]:Array.from({length:12},(_,i)=>i*5);
  const selected=Number(mode==='hours'?hours:minutes);
  const clockPoint=(n:number)=>dialPoint(n,mode==='hours'?12:60,mode==='hours'&&n>=1&&n<=12?29:42);
  const pos=clockPoint(selected);
  const caption=pickerTitle??rest['aria-label']??(withDate?'Дата и время':'Время выполнения');
  return <span className="pyl-time-field" data-time-type={type}>
    <input {...rest} ref={inputRef} type={type} name={name} value={current} disabled={disabled} readOnly={readOnly} required={required}
      onChange={e=>commit(e.currentTarget.value)}
      onPointerDown={e=>{if(!disabled&&!readOnly&&e.button===0){e.preventDefault();show();}}}
      onClick={e=>{if(!disabled&&!readOnly){e.preventDefault();show();}}}
      onKeyDown={e=>{if(!disabled&&!readOnly&&(e.key==='Enter'||e.key===' '||(e.altKey&&e.key==='ArrowDown'))){e.preventDefault();e.stopPropagation();show();}}}
      aria-haspopup="dialog" aria-expanded={opened}/>
    {opened&&createPortal(<dialog className="pyl-time-dialog" ref={dialogRef} aria-labelledby={headingId}
      onCancel={e=>{e.preventDefault();e.stopPropagation();setOpened(false);}}
      onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)setOpened(false);}} onKeyDown={e=>e.stopPropagation()}>
      <div className="pyl-time-card">
        <header className="pyl-time-title"><span className="pyl-time-icon" aria-hidden="true">◷</span><h2 id={headingId}>{caption}</h2>
          {!required&&current&&<button type="button" className="pyl-time-clear" onClick={()=>{commit('');setOpened(false);}}>Очистить</button>}</header>
        {withDate&&<label className="pyl-time-date">Дата<input type="date" aria-label="Дата выбора времени" value={day} onChange={e=>setDay(e.target.value)}/></label>}
        {keyboard?<div className="pyl-time-digits pyl-time-keyboard">
          <label><input type="text" inputMode="numeric" pattern="[0-9]{1,2}" maxLength={2} aria-label="Часы вручную" value={hours} onChange={e=>setHours(e.target.value.replace(/\D/g,''))}/><span>Часы</span></label>
          <b aria-hidden="true">:</b>
          <label><input type="text" inputMode="numeric" pattern="[0-9]{1,2}" maxLength={2} aria-label="Минуты вручную" value={minutes} onChange={e=>setMinutes(e.target.value.replace(/\D/g,''))}/><span>Минуты</span></label>
        </div>:<>
          <div className="pyl-time-digits">
            <label><button ref={hoursRef} type="button" aria-label="Выбрать часы" aria-pressed={mode==='hours'} onClick={()=>setMode('hours')}>{twoDigits(Number(hours)||0)}</button><span>Часы</span></label>
            <b aria-hidden="true">:</b>
            <label><button type="button" aria-label="Выбрать минуты" aria-pressed={mode==='minutes'} onClick={()=>setMode('minutes')}>{twoDigits(Number(minutes)||0)}</button><span>Минуты</span></label>
          </div>
          <div className={'pyl-time-dial is-'+mode} aria-label={mode==='hours'?'Циферблат часов':'Циферблат минут'}
            onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);pointer.current=e.pointerId;pickPointer(e,false);}}
            onPointerMove={e=>{if(pointer.current===e.pointerId)pickPointer(e,false);}}
            onPointerUp={e=>{if(pointer.current!==e.pointerId)return;pointer.current=null;pickPointer(e,true);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
            onPointerCancel={()=>{pointer.current=null;}}>
            <span className="pyl-time-inner" aria-hidden="true"/>
            {Array.from({length:60},(_,i)=>{const tick=dialPoint(i,60,35);return <i aria-hidden="true" key={i} className={i%5===0?'major':''} style={{left:tick.x+'%',top:tick.y+'%',transform:`translate(-50%,-50%) rotate(${i*6}deg)`}}/>;})}
            <span className="pyl-time-hand" aria-hidden="true" style={{width:Math.hypot(pos.x-50,pos.y-50)+'%',transform:`rotate(${Math.atan2(pos.y-50,pos.x-50)*180/Math.PI}deg)`}}/>
            <span className="pyl-time-hub" aria-hidden="true"/>
            {numbers.map(n=>{const p=clockPoint(n);return <button key={n} type="button" tabIndex={0} aria-label={mode==='hours'?twoDigits(n)+' часов':twoDigits(n)+' минут'} aria-pressed={selected===n} style={{left:p.x+'%',top:p.y+'%'}} onClick={()=>select(n,mode==='hours')}>{mode==='minutes'||n===0?twoDigits(n):n}</button>;})}
            {mode==='minutes'&&selected%5!==0&&<span className="pyl-time-exact" style={{left:pos.x+'%',top:pos.y+'%'}}>{twoDigits(selected)}</span>}
          </div>
        </>}
        {!valid&&<p role="alert" className="pyl-time-error">Укажите часы 00–23 и минуты 00–59{withDate?' и дату':''}.</p>}
        <footer className="pyl-time-actions">
          <button type="button" className="pyl-time-key" onClick={()=>{if(keyboard){if(!validClock(hours,minutes)){setHours('00');setMinutes('00');}}setKeyboard(!keyboard);}}><span aria-hidden="true">{keyboard?'◷':'⌨'}</span> {keyboard?'Циферблат':'Ввод'}</button>
          <button type="button" className="pyl-time-cancel" onClick={()=>setOpened(false)}>Отмена</button>
          <button type="button" className="pyl-time-confirm" disabled={!valid} onClick={finish}>Готово</button>
        </footer>
      </div>
    </dialog>,document.body)}
  </span>;
}
