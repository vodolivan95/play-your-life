import { menuIconSrc, type MenuIconId } from '../menuIcons';

import homeIcon from '../assets/android-nav/home.svg';
import budgetIcon from '../assets/android-nav/budget.svg';
import questsIcon from '../assets/android-nav/quests.svg';
import spheresIcon from '../assets/android-nav/spheres.svg';
import treeIcon from '../assets/android-nav/tree.svg';
import achievementsIcon from '../assets/android-nav/achievements.svg';
import futureIcon from '../assets/android-nav/future.svg';
import shopIcon from '../assets/android-nav/shop.svg';
import cityIcon from '../assets/android-nav/city.svg';
import psychologyIcon from '../assets/android-nav/psychology.svg';
import statisticsIcon from '../assets/android-nav/statistics.svg';
import knowledgeIcon from '../assets/android-nav/knowledge.svg';
import notesIcon from '../assets/android-nav/notes.svg';
import profileIcon from '../assets/android-nav/profile.svg';
import tasksIcon from '../assets/android-nav/tasks.svg';
import calendarIcon from '../assets/android-nav/calendar.svg';
import goalsIcon from '../assets/android-nav/goals.svg';
import focusIcon from '../assets/android-nav/focus.svg';
import moreIcon from '../assets/android-nav/more.svg';
import themeIcon from '../assets/android-nav/theme.svg';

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

export function androidNavIconSrc(id: AndroidSection | 'theme'): string {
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
