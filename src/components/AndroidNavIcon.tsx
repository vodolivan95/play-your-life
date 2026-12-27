import { menuIconSrc, type MenuIconId } from '../menuIcons';

import homeIcon from '../assets/android-nav/home.webp?url';
import budgetIcon from '../assets/android-nav/budget.webp?url';
import questsIcon from '../assets/android-nav/quests.webp?url';
import spheresIcon from '../assets/android-nav/spheres.webp?url';
import treeIcon from '../assets/android-nav/tree.webp?url';
import achievementsIcon from '../assets/android-nav/achievements.webp?url';
import futureIcon from '../assets/android-nav/future.webp?url';
import shopIcon from '../assets/android-nav/shop.webp?url';
import cityIcon from '../assets/android-nav/city.webp?url';
import psychologyIcon from '../assets/android-nav/psychology.webp?url';
import statisticsIcon from '../assets/android-nav/statistics.webp?url';
import knowledgeIcon from '../assets/android-nav/knowledge.webp?url';
import notesIcon from '../assets/android-nav/notes.webp?url';
import profileIcon from '../assets/android-nav/profile.webp?url';
import tasksIcon from '../assets/android-nav/tasks.webp?url';
import calendarIcon from '../assets/android-nav/calendar.webp?url';
import goalsIcon from '../assets/android-nav/goals.webp?url';
import focusIcon from '../assets/android-nav/focus.webp?url';
import moreIcon from '../assets/android-nav/more.webp?url';
import themeIcon from '../assets/android-nav/theme.webp?url';

export type AndroidSection = MenuIconId | 'calendar' | 'focus';

/**
 * The Android build has a dedicated Liquid Glass asset set.  The web menu
 * intentionally keeps its lighter data-URI icons, while Android must use the
 * full-size, shaded assets from the approved mobile mockup.
 */
const androidIcons: Partial<Record<AndroidSection | 'theme', string>> = {
  home: homeIcon,
  budget: budgetIcon,
  quests: questsIcon,
  spheres: spheresIcon,
  tree: treeIcon,
  achievements: achievementsIcon,
  future: futureIcon,
  shop: shopIcon,
  city: cityIcon,
  psychology: psychologyIcon,
  statistics: statisticsIcon,
  knowledge: knowledgeIcon,
  notes: notesIcon,
  profile: profileIcon,
  tasks: tasksIcon,
  calendar: calendarIcon,
  goals: goalsIcon,
  focus: focusIcon,
  more: moreIcon,
  theme: themeIcon,
};

function androidNavIconSrc(id: AndroidSection | 'theme'): string {
  return androidIcons[id] ?? menuIconSrc(id, true);
}

export default function AndroidNavIcon({ id, day }: { id: AndroidSection | 'theme'; day: number }) {
  return (
    <span className="pyl-crystal-icon" aria-hidden="true">
      <img src={androidNavIconSrc(id)} width="25" height="25" alt="" />
      {id === 'calendar' && <span>{day}</span>}
    </span>
  );
}
