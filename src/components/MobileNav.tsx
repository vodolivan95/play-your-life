import { useLayoutEffect, useRef, useState } from 'react';
import type { GameState } from '../game';
import { inAndroidApp } from '../androidBridge';
import { mobileQuickSections, navigation } from '../navigation';
import { menuIconSrc } from '../menuIcons';
import type { MenuIconId } from '../menuIcons';
import { useMenuTheme } from '../menuTheme';
import PlayerCard from './PlayerCard';
import ThemeSwitch from './ThemeSwitch';
import SpaceSwitch from './SpaceSwitch';
import { ourMenuIcon } from './ourIcons';
import { lifeModeOf, ourNavigation } from '../ourLife';
import type { LifeMode } from '../ourLife';
import './AppMenu.css';
import { useDeviceSetting } from './useDeviceSetting';

const moreIds: readonly MenuIconId[] = ['tasks', 'spheres', 'budget', 'city', 'tree', 'achievements', 'future', 'shop', 'statistics', 'knowledge', 'notes'];

const isPinnedList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 16 && value.every(id => typeof id === 'string');

export default function MobileNav({ page, state, todayTaskCount, onNavigate, owner = false, onMode, ownerId }: {
  page: string;
  state: GameState;
  todayTaskCount: number;
  onNavigate: (id: string) => void;
  owner?: boolean;
  ownerId: string;
  onMode: (mode: LifeMode) => void;
}) {
  const mode = lifeModeOf(page);
  const quickSections = inAndroidApp ? ['home', 'calendar', 'tasks', 'goals', 'budget'] as const : mobileQuickSections;
  const sections: MenuIconId[] = moreIds.filter(id => mode === 'our' ? id !== 'city' : !quickSections.some(quick => quick === id));
  if (inAndroidApp && mode === 'my') sections.unshift('quests');
  const [pinned, setPinned] = useDeviceSetting<string[]>(`pyl-more-pins:${ownerId}:${mode}`, [], isPinnedList);
  const [visited, setVisited] = useDeviceSetting<string[]>(`pyl-more-recent:${ownerId}:${mode}`, [], isPinnedList);
  const more: MenuIconId[] = [...sections, ...(owner ? ['psychology' as const] : []), 'profile'];
  const ordered = [...more].sort((a, b) => Number(pinned.includes(b)) - Number(pinned.includes(a)));
  const [theme] = useMenuTheme();
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const sheet = sheetRef.current;
    const trigger = moreButtonRef.current;
    const buttons = () => [...(sheet?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, a[href]') ?? [])].filter(item => item.getClientRects().length);
    buttons()?.[0]?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
      if (event.key !== 'Tab') return;
      const items = buttons();
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const focused = document.activeElement;
      if (!sheet?.contains(focused) || focused === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);
  const go = (id: string) => {
    if (more.some(section => section === id)) setVisited([id, ...visited.filter(previous => previous !== id)].slice(0, 3));
    setOpen(false);
    onNavigate(id);
  };
  return (
    <>
      {open && <div className="pyl-more-backdrop" data-theme={theme} aria-hidden="true" onClick={() => setOpen(false)} />}
      {open && (
        <section ref={sheetRef} id="pyl-mobile-more" className="pyl-more" data-theme={theme} role="dialog" aria-label="Ещё">
          <div className="pyl-more-heading">
            <h2>Ещё</h2>
            <button type="button" className="pyl-more-close" aria-label="Закрыть" onClick={() => setOpen(false)}>×</button>
          </div>
          <SpaceSwitch mode={mode} onChange={(m) => { setOpen(false); onMode(m); }} />
          <PlayerCard state={state} />
          <details className="pyl-more-pins">
            <summary>Закрепить разделы</summary>
            {more.map(id => <label key={id}><input type="checkbox" checked={pinned.includes(id)} onChange={event => setPinned(event.target.checked ? [...pinned, id] : pinned.filter(item => item !== id))} /> {navigation.find(item => item.id === id)?.label}</label>)}
          </details>
          {visited.some(id => more.some(section => section === id)) && <div className="pyl-more-recent" role="group" aria-label="Недавние разделы">
            <strong>Недавние</strong>
            {visited.filter(id => more.some(section => section === id)).map(id => {
              const label = navigation.find(item => item.id === id)?.label;
              return <button key={id} type="button" className="text-button" aria-label={`Снова открыть ${label}`} onClick={() => go(id)}>{label}</button>;
            })}
          </div>}
          <div className="pyl-more-grid">
            {ordered.map((id) => (
              <button key={id} type="button" className="pyl-more-item" aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}>
                <img src={menuIconSrc(id)} alt="" width={48} height={48} />
                <span>{navigation.find((item) => item.id === id)?.label}</span>
              </button>
            ))}
            <div className="pyl-more-theme">
              <ThemeSwitch compact />
              <span>Тема</span>
            </div>
          </div>
        </section>
      )}
      <nav className={`pyl-tabbar ${mode === 'our' ? 'pyl-tabbar-our' : 'pyl-tabbar-quick'}`} data-theme={theme} aria-label={mode === 'our' ? 'Разделы' : 'Быстрый доступ'}>
        {mode === 'our' ? ourNavigation.map((item) => (
          <button key={item.id} type="button" className="pyl-tab pyl-our-tab" aria-current={!open && page === item.id ? 'page' : undefined} onClick={() => go(item.id)}>
            <span className="pyl-tab-icon"><img className="pyl-tab-art" src={menuIconSrc(ourMenuIcon[item.id])} alt="" width={28} height={28} /></span>
            {item.short}
          </button>
        )) : quickSections.map(id => {
          const label = id === 'calendar' ? 'Календарь' : navigation.find(item => item.id === id)?.label;
          const badge = id === 'tasks' ? todayTaskCount : 0;
          return (
            <button key={id} type="button" className="pyl-tab" aria-current={!open && page === id ? 'page' : undefined} aria-label={badge > 0 ? `${label}, на сегодня запланировано ${badge}` : undefined} onClick={() => go(id)}>
              <span className="pyl-tab-icon">
                <img className="pyl-tab-art" src={menuIconSrc(id === 'calendar' ? 'plan' : id)} alt="" width={28} height={28} />
                {badge > 0 && <span className="pyl-tab-badge" aria-hidden="true">{badge}</span>}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
        <button ref={moreButtonRef} type="button" className="pyl-tab" aria-expanded={open} aria-current={mode !== 'our' && !open && more.some(id => id === page) ? 'page' : undefined} aria-controls={open ? 'pyl-mobile-more' : undefined} onClick={() => setOpen(value => !value)}>
          <span className="pyl-tab-icon">
            {mode === 'our'
              ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
              : <img className="pyl-tab-art" src={menuIconSrc('more')} alt="" width={28} height={28} />}
          </span>
          <span>Ещё</span>
        </button>
      </nav>
    </>
  );
}
