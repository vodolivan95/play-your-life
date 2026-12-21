import type { MenuIconId } from '../menuIcons';
import Icon from './Icon';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

const icons: Partial<Record<AndroidSection, string>> = {
  focus: 'timer', achievements: 'trophy', knowledge: 'document', notes: 'note',
  psychology: 'brain', future: 'crosshair',
};

export default function AndroidNavIcon({ id, day }: { id: AndroidSection; day: number }) {
  const shape = () => {
    switch (id) {
      case 'tasks': return <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="m7.5 12 3.1 3.1 6-6.3" strokeWidth="2.3" /></>;
      case 'calendar': return <><rect x="3" y="4" width="18" height="17" rx="4" /><path d="M7.5 2v4m9-4v4M3 9h18" /><text x="12" y="18.5" fontSize="9.5" fontWeight="800" textAnchor="middle" fill="currentColor" stroke="none">{day}</text></>;
      case 'goals': return <path d="M3 18V6a2.5 2.5 0 0 1 2.5-2.5h4L12 6h6.5A2.5 2.5 0 0 1 21 8.5v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-2.5ZM3 10h18" />;
      case 'budget': return <path d="M19 8V5a1.8 1.8 0 0 0-2.2-1.8L5.2 5.5A2.8 2.8 0 0 0 3 8.2V18a3 3 0 0 0 3 3h13a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H3m18 4h-5a2.5 2.5 0 0 0 0 5h5" />;
      case 'more': return <g stroke="none" fill="currentColor">{[4, 12, 20].map(x => <circle key={x} cx={x} cy="12" r="2" />)}</g>;
    }
  };
  const path = shape();
  return path
    ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
    : <Icon name={icons[id] ?? id} size={24} />;
}
