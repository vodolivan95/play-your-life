import { menuIconSrc, type MenuIconId } from '../menuIcons';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

/**
 * Android and web intentionally use the same public transparent SVG assets.
 * This prevents the APK from falling back to the older local icon set.
 */
function androidNavIconSrc(id: AndroidSection | 'theme'): string {
  return menuIconSrc(id, true);
}

export default function AndroidNavIcon({ id, day }: { id: AndroidSection | 'theme'; day: number }) {
  return (
    <span className="pyl-crystal-icon" aria-hidden="true">
      <img src={androidNavIconSrc(id)} width="34" height="34" alt="" />
      {id === 'calendar' && <span>{day}</span>}
    </span>
  );
}
