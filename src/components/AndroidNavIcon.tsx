import { menuIconSrc, type MenuIconId } from '../menuIcons';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

/**
 * The Android build has a dedicated Liquid Glass asset set.  The web menu
 * intentionally keeps its lighter data-URI icons, while Android must use the
 * full-size, shaded assets from the approved mobile mockup.
 */
function androidNavIconSrc(id: AndroidSection | 'theme'): string {
  return menuIconSrc(id, true);
}

export default function AndroidNavIcon({ id, day }: { id: AndroidSection | 'theme'; day: number }) {
  return (
    <span className="pyl-crystal-icon" aria-hidden="true">
      <img src={androidNavIconSrc(id)} width="25" height="25" alt="" />
      {id === 'calendar' && <span>{day}</span>}
    </span>
  );
}