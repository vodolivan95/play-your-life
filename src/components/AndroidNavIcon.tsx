import { menuIconSrc, type MenuIconId } from '../menuIcons';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

export default function AndroidNavIcon({ id, day }: { id: AndroidSection | 'theme'; day: number }) {
  return (
    <span className="pyl-crystal-icon" aria-hidden="true">
      <img src={menuIconSrc(id, true)} width="25" height="25" alt="" />
      {id === 'calendar' && <span>{day}</span>}
    </span>
  );
}
