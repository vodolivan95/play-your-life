import crown from './assets/date-crown.webp';
import './datePicker.css';

const pad = (n: number) => String(n).padStart(2, '0');
function iso(date: Date) {
  return String(date.getFullYear()).padStart(4,'0') + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate());
}
function shifted(day: string, offset: number) {
  const d = new Date(day + 'T12:00');
  d.setDate(d.getDate()+offset);
  return iso(d);
}
const monthName = new Intl.DateTimeFormat('ru', { month:'long' });
const label = new Intl.DateTimeFormat('ru', { weekday:'long', day:'numeric', month:'long' });
const capital = (s:string) => s[0].toUpperCase()+s.slice(1);

export function pickButtonDate(trigger: HTMLButtonElement, value: string, commit: (day:string)=>void) {
  // Detached validation only. WebView cannot focus or activate this input.
  const field = document.createElement('input');
  field.type = 'date';
  field.value = value;
  openCalendar(field,trigger,commit);
}

function openCalendar(field: HTMLInputElement, trigger:HTMLInputElement|HTMLButtonElement=field, commit?:(day:string)=>void) {
  const today = iso(new Date());
  let selected = field.value || today;
  if (!field.value && field.min && selected < field.min) selected = field.min;
  if (!field.value && field.max && selected > field.max) selected = field.max;
  let month = selected.slice(0,7);
  const probe = field.cloneNode(false) as HTMLInputElement;
  function allowed(value: string) {
    probe.value = value;
    return !!probe.value && probe.validity.valid;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'pyl-date';
  dialog.setAttribute('aria-label','Выбор даты');
  dialog.innerHTML = `
    <header><img alt=""><strong>Выбор даты</strong><button aria-label="Закрыть">✕</button></header>
    <div class="pd-summary" aria-live="polite"><strong></strong><span>Сегодня</span></div>
    <div class="pd-quick"></div>
    <div class="pd-nav"><button aria-label="Месяц и год"></button>
      <button aria-label="Назад">‹</button><button aria-label="Вперёд">›</button></div>
    <div class="pd-grid"></div>
    <div class="pd-actions"><button aria-label="Убрать дату"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4m8-4v4M9 13h6"/></svg></button><button>Отмена</button><button class="pd-confirm">✓ Готово</button></div>`;
  dialog.querySelector('img')!.src = crown;
  const [close, heading, prev, next, clear, cancel, done] = dialog.querySelectorAll('button');
  const grid = dialog.querySelector<HTMLElement>('.pd-grid')!;
  const quick = dialog.querySelector<HTMLElement>('.pd-quick')!;
  const summary = dialog.querySelector('.pd-summary')!;
  let choosingMonth = false;
  function dismiss() {
    dialog.close();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({preventScroll:true});
  }
  function apply(value:string) {
    if (!trigger.isConnected || trigger.disabled || field.readOnly) return dismiss();
    dismiss();
    if (field.value === value) return;
    if (commit) return commit(value);
    // Use the prototype setter so React's controlled input tracker sees the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,value);
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
  }
  close.onclick = cancel.onclick = dismiss;
  clear.disabled = field.required;
  clear.onclick = () => apply('');
  done.onclick = () => apply(selected);
  dialog.oncancel = e => { e.preventDefault(); dismiss(); };
  dialog.onclick = e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dismiss();
  };
  function choose(day:string) {
    selected = day;
    month = day.slice(0,7);
    choosingMonth = false;
    render();
    grid.querySelector<HTMLButtonElement>('.pd-on')?.focus({preventScroll:true});
  }
  function button(parent:HTMLElement, title:string, active:boolean, click:()=>void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = title;
    b.setAttribute('aria-pressed',String(active));
    b.classList.toggle('pd-on',active);
    b.onclick = click;
    parent.append(b);
    return b;
  }
  function move(delta:number) {
    const d = new Date(month+'-01T12:00');
    d.setMonth(d.getMonth()+delta*(choosingMonth?12:1));
    if (d.getFullYear()<1 || d.getFullYear()>9999) return;
    month = iso(d).slice(0,7);
    render();
  }
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  heading.onclick = () => { choosingMonth = !choosingMonth; render(); };
  let touch: Touch | undefined;
  grid.ontouchstart = e => { touch = e.touches[0]; };
  grid.ontouchend = e => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX-touch.clientX;
    const dy = e.changedTouches[0].clientY-touch.clientY;
    if (Math.abs(dx)>48 && Math.abs(dx)>Math.abs(dy)*1.5) move(dx<0?1:-1);
    touch = undefined;
  };
  function render() {
    const first = new Date(month+'-01T12:00');
    const year = month.slice(0,4);
    summary.querySelector('strong')!.textContent = capital(label.format(new Date(selected+'T12:00')));
    summary.querySelector('span')!.hidden = today !== selected;
    done.disabled = !allowed(selected);
    quick.replaceChildren();
    ['Сегодня','Завтра','Через неделю'].forEach((title,i)=>{
      const day = shifted(today,[0,1,7][i]);
      button(quick,title,day===selected,()=>choose(day)).disabled = !allowed(day);
    });
    heading.textContent = (choosingMonth ? year : capital(monthName.format(first))+' '+year)+' ⌄';
    grid.replaceChildren();
    grid.classList.toggle('pd-months',choosingMonth);
    if (choosingMonth) {
      for (let i=1;i<=12;i++) {
        const key = year+'-'+pad(i);
        button(grid,capital(monthName.format(new Date(key+'-01T12:00'))),key===month,()=>{
          month = key;
          choosingMonth = false;
          render();
          heading.focus();
        });
      }
      return;
    }
    for (const day of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']) {
      const span = document.createElement('span');
      span.textContent = day;
      grid.append(span);
    }
    const offset = (first.getDay()+6)%7;
    const end = new Date(first);
    end.setMonth(end.getMonth()+1,0);
    const count = Math.ceil((offset+end.getDate())/7)*7;
    for (let i=0;i<count;i++) {
      const day = shifted(iso(first),i-offset);
      const b = button(grid,String(Number(day.slice(-2))),day===selected,()=>choose(day));
      b.setAttribute('aria-label',day);
      if (day===today) b.setAttribute('aria-current','date');
      b.disabled = day.length!==10 || !allowed(day);
      b.classList.toggle('pd-other',!day.startsWith(month));
    }
  }
  render();
  document.body.append(dialog);
  dialog.showModal();
  (grid.querySelector<HTMLButtonElement>('.pd-on:enabled') || heading).focus({preventScroll:true});
  dialog.addEventListener('pyl-dismiss',dismiss);
}

// Delegation covers dynamically mounted forms and the nested TimeField dialog.
export function installDatePicker() {
  function active() { return document.querySelector('dialog.pyl-date[open]'); }
  function editable(input: EventTarget | null): input is HTMLInputElement {
    return input instanceof HTMLInputElement && input.type==='date' && !input.matches(':disabled') &&
      !input.readOnly && typeof window.HTMLDialogElement?.prototype.showModal==='function';
  }
  function open(event:Event) {
    const input = event.target;
    if (!editable(input)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!active()) openCalendar(input);
  }
  // Suppress native focus activation before click, including late-mounted forms.
  document.addEventListener('pointerdown',event=>{
    if (event.button===0 && editable(event.target)) event.preventDefault();
  },true);
  // A tap must not also generate a WebView picker. Leave scrolling and zoom alone.
  let start: Touch | undefined;
  document.addEventListener('touchstart',event=>{
    start = editable(event.target) && event.touches.length===1 ? event.touches[0] : undefined;
  },{capture:true, passive:true});
  document.addEventListener('touchmove',event=>{
    const point = event.touches[0];
    if (start && (!point || Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)>9)) start = undefined;
  },{capture:true, passive:true});
  document.addEventListener('touchcancel',()=>{ start = undefined; },true);
  document.addEventListener('touchend',event=>{
    const point = event.changedTouches[0];
    const tap = start && start.identifier===point.identifier && !event.touches.length &&
      Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)<=9;
    start = undefined;
    if (tap && event.cancelable) open(event);
  },{capture:true, passive:false});
  document.addEventListener('click',open,true);
  window.addEventListener('keydown',e=>{
    if (active() && e.key==='Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      active()?.dispatchEvent(new Event('pyl-dismiss'));
    } else if (e.key==='F4' || (e.altKey && e.key==='ArrowDown') || e.key===' ') open(e);
  },true);
  window.addEventListener('pyl-android-back',e=>{
    if (!active()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    active()?.dispatchEvent(new Event('pyl-dismiss'));
  },true);
}
