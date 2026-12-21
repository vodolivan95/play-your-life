import { menuIconSrc, type MenuIconId } from '../menuIcons';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

const images: Record<string, string> = import.meta.env.VITE_ANDROID_APP === 'true'
  ? import.meta.glob<string>('../assets/android-nav/*.svg', { eager: true, import: 'default' })
  : {};

export default function AndroidNavIcon({ id, day }: { id: AndroidSection | 'theme'; day: number }) {
  const src = images[`../assets/android-nav/${id}.svg`] ?? menuIconSrc(id as MenuIconId);
  return (
    <span className="pyl-crystal-icon" aria-hidden="true">
      <img src={src} width="25" height="25" alt="" />
      {id === 'calendar' && <span>{day}</span>}
    </span>
  );
}
