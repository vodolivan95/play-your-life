import { useLayoutEffect, useRef, useState } from 'react';
import type { GameState } from '../game';
import { inAndroidApp } from '../androidBridge';
import { mobileQuickSections, navigation, visibleNavigation } from '../navigation';
import { menuIconSrc } from '../menuIcons';
import type { MenuIconId } from '../menuIcons';
import { useMenuTheme } from '../menuTheme';
import PlayerCard from './PlayerCard';
import ThemeSwitch from './ThemeSwitch';
import SpaceSwitch from './SpaceSwitch';
import { ourMenuIcon } from './ourIcons';
import { lifeModeOf, ourNavigation } from '../ourLife';
import type { LifeMode } from '../ourLife';
import AndroidNavIcon, { type AndroidSection } from './AndroidNavIcon';
import { useDeviceSetting } from './useDeviceSetting';
import './AppMenu.css';

if (import.meta.env.VITE_ANDROID_APP === 'true') void import('./AndroidNav.css');

const moreIds: readonly MenuIconId[] = ['tasks', 'focus', 'spheres', 'budget', 'city', 'tree', 'achievements', 'future', 'shop', 'statistics', 'knowledge', 'notes'];

const firstSections: AndroidSection[] = ['tasks', 'calendar', 'goals', 'focus', 'home', 'budget', 'quests'];
const shortLabels: Partial<Record<AndroidSection, string>> = {
  tree: 'Навыки', spheres: 'Сферы', statistics: 'Итоги', knowledge: 'Знания', future: 'Будущее',
};
const labelOf = (id: AndroidSection) => id === 'calendar' ? 'Календарь' : id === 'focus' ? 'Фокус' : navigation.find(item => item.id === id)?.label;
const isOrder = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 32 && new Set(value).size === value.length && value.every(id => typeof id === 'string');

const isPinnedList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 16 && value.every(id => typeof id === 'string');

export default function MobileNav({ page, state, today, todayTaskCount, onNavigate, owner = false, onMode, ownerId }: {
  page: string;
  state: GameState;
  today: string;
  todayTaskCount: number;
  onNavigate: (id: string) => void;
  owner?: boolean;
  ownerId: string;
  onMode: (mode: LifeMode) => void;
}) {
  const mode = lifeModeOf(page);
  const compact = inAndroidApp && mode === 'my';
  const [order, setOrder] = useDeviceSetting<string[]>(`pyl-android-menu:${ownerId}`, [], isOrder);
  // Сохранённый порядок не даёт доступа к скрытым разделам. Новые разделы добавляются в конец.
  const available = compact ? [...firstSections, ...visibleNavigation(owner).map(item => item.id).filter(id => !firstSections.includes(id))] : [];
  const rank = (id: AndroidSection) => order.includes(id) ? order.indexOf(id) : order.length;
  const android = available.sort((a, b) => rank(a) - rank(b));
  const quickSections: readonly AndroidSection[] = compact ? android.slice(0, 4) : mobileQuickSections;
  const sections = moreIds.filter(id => mode === 'our' ? id !== 'city' : !quickSections.includes(id));
  const [pinned, setPinned] = useDeviceSetting<string[]>(`pyl-more-pins:${ownerId}:${mode}`, [], isPinnedList);
  const [visited, setVisited] = useDeviceSetting<string[]>(`pyl-more-recent:${ownerId}:${mode}`, [], isPinnedList);
  const more: AndroidSection[] = compact ? android.slice(4) : [...sections, ...(owner ? ['psychology' as const] : []), 'profile'];
  const ordered = [...more].sort((a, b) => Number(pinned.includes(b)) - Number(pinned.includes(a)));
  const [theme, setTheme] = useMenuTheme();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<AndroidSection | null>(null);
  const dragStart = useRef<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    setEditing(false);
    setPicked(null);
  };
  const sheetRef = useRef<HTMLElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const sheet = sheetRef.current;
    const trigger = moreButtonRef.current;
    const buttons = () => {
      const controls = [...(sheet?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, a[href]') ?? [])];
      if (compact && navRef.current) controls.push(...navRef.current.querySelectorAll('button'));
      return controls.filter(item => item.getClientRects().length);
    };
    buttons()[0]?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
      if (event.key !== 'Tab') return;
      const items = buttons();
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const focused = document.activeElement;
      if (!items.some(item => item === focused) || focused === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      trigger?.focus({ preventScroll: true });
    };
  }, [open, compact]);
  const go = (id: AndroidSection) => {
    if (editing) {
      if (!picked) { setPicked(id); return; }
      if (picked !== id) {
        setOrder(android.map(item => item === picked ? id : item === id ? picked : item));
        // Закрепление фиксирует место в начале сетки, поэтому при обмене переносим и его.
        setPinned(pinned.map(item => item === picked ? id : item === id ? picked : item));
      }
      setPicked(null);
      return;
    }
    if (more.some(section => section === id)) setVisited([id, ...visited.filter(previous => previous !== id)].slice(0, 3));
    close();
    onNavigate(id);
  };
  const recent = visited.filter((id): id is AndroidSection => more.some(section => section === id));
  const currentTab = quickSections.findIndex(id => id === page);
  const day = Number(today.slice(-2));
  const badgeFor = (id: AndroidSection) => id === 'tasks' && todayTaskCount > 0 &&
    <span className="pyl-tab-badge" aria-hidden="true">{todayTaskCount}</span>;
  const grid = open && (
    <div className="pyl-more-grid">
      {ordered.map(id => (
        <button key={id} type="button" className="pyl-more-item" aria-pressed={editing ? picked === id : undefined}
          aria-current={!editing && page === id ? 'page' : undefined} onClick={() => go(id)}>
          {compact ? <span className="pyl-mini-icon" data-section={id}><AndroidNavIcon id={id} day={day} />{badgeFor(id)}</span>
            : <img src={menuIconSrc(id as MenuIconId)} alt="" width={48} height={48} />}
          <span>{labelOf(id)}</span>
        </button>
      ))}
      {compact ? (
        <button type="button" className="pyl-more-item" aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          <span className="pyl-mini-icon"><AndroidNavIcon id="theme" day={day} /></span>
          <span>Тема</span>
        </button>
      ) : <div className="pyl-more-theme">
        <ThemeSwitch compact />
        <span>Тема</span>
      </div>}
    </div>
  );
  return (
    <>
      {open && <div className="pyl-more-backdrop" data-theme={theme} aria-hidden="true" onClick={close} />}
      {open && (
        <section ref={sheetRef} id="pyl-mobile-more" className="pyl-more" data-compact={compact || undefined} data-theme={theme} role="dialog" aria-label="Ещё">
          <div className="pyl-more-heading"
            onPointerDown={event => {
              if (!compact || (event.target as Element).closest('button')) return;
              dragStart.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerCancel={() => { dragStart.current = null; }}
            onPointerUp={event => {
              if (dragStart.current !== null && event.clientY - dragStart.current > 44) close();
              dragStart.current = null;
            }}>
            <h2>Ещё</h2>
            {compact && <button className="pyl-edit-tabs" type="button" aria-pressed={editing} onClick={() => {
              setEditing(!editing);
              setPicked(null);
            }}>{editing ? 'Готово' : 'Изменить'}</button>}
            {editing && <small role="status">{picked ? `С чем поменять «${labelOf(picked)}»?` : 'Выберите два раздела в меню или на панели'}</small>}
            <button type="button" className="pyl-more-close" aria-label="Закрыть" onClick={close}>×</button>
          </div>
          {compact && grid}
          <SpaceSwitch mode={mode} onChange={(m) => { close(); onMode(m); }} />
          <PlayerCard state={state} />
          <details className="pyl-more-pins">
            <summary>Закрепить разделы</summary>
            {more.map(id => <label key={id}><input type="checkbox" checked={pinned.includes(id)} onChange={event => setPinned(event.target.checked ? [...pinned, id] : pinned.filter(item => item !== id))} /> {labelOf(id)}</label>)}
          </details>
          {!editing && recent.length > 0 && <div className="pyl-more-recent" role="group" aria-label="Недавние разделы">
            <strong>Недавние</strong>
            {recent.map(id => {
              const label = labelOf(id);
              return <button key={id} type="button" className="text-button" aria-label={`Снова открыть ${label}`} onClick={() => go(id)}>{label}</button>;
            })}
          </div>}
          {!compact && grid}
        </section>
      )}
      <nav ref={navRef} data-compact={compact || undefined} className={`pyl-tabbar ${mode === 'our' ? 'pyl-tabbar-our' : 'pyl-tabbar-quick'}`} data-theme={theme} aria-label={mode === 'our' ? 'Разделы' : 'Быстрый доступ'}>
        {compact && <span className="pyl-tab-lens" aria-hidden="true"
          style={{ transform: `translateX(${(open || currentTab < 0 ? 4 : currentTab) * 100}%)` }} />}
        {mode === 'our' ? ourNavigation.map((item) => (
          <button key={item.id} type="button" className="pyl-tab pyl-our-tab" aria-current={!open && page === item.id ? 'page' : undefined} onClick={() => { close(); onNavigate(item.id); }}>
            <span className="pyl-tab-icon"><img className="pyl-tab-art" src={menuIconSrc(ourMenuIcon[item.id])} alt="" width={28} height={28} /></span>
            {item.short}
          </button>
        )) : quickSections.map(id => {
          const label = labelOf(id);
          const badge = id === 'tasks' ? todayTaskCount : 0;
          return (
            <button key={id} type="button" className="pyl-tab" aria-pressed={editing ? picked === id : undefined} aria-current={!open && page === id ? 'page' : undefined} aria-label={badge > 0 ? `${label}, на сегодня запланировано ${badge}` : label} onClick={() => go(id)}>
              <span className="pyl-tab-icon">
                {compact ? <AndroidNavIcon id={id} day={day} />
                  : <img className="pyl-tab-art" src={menuIconSrc(id as MenuIconId)} alt="" width={28} height={28} />}
                {badgeFor(id)}
              </span>
              <span>{compact ? shortLabels[id] ?? label : label}</span>
            </button>
          );
        })}
        <button ref={moreButtonRef} type="button" className="pyl-tab" aria-expanded={open} aria-current={mode !== 'our' && !open && more.some(id => id === page) ? 'page' : undefined} aria-controls={open ? 'pyl-mobile-more' : undefined} onClick={() => open ? close() : setOpen(true)}>
          <span className="pyl-tab-icon">
            {mode === 'our'
              ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
              : compact ? <AndroidNavIcon id="more" day={day} /> : <img className="pyl-tab-art" src={menuIconSrc('more')} alt="" width={28} height={28} />}
          </span>
          <span>Ещё</span>
        </button>
      </nav>
    </>
  );
}
