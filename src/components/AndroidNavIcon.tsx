import { menuIconSrc, type MenuIconId } from '../menuIcons';

import homeIcon from '../assets/android-nav/home.svg?url';
import budgetIcon from '../assets/android-nav/budget.svg?url';
import questsIcon from '../assets/android-nav/quests.svg?url';
import spheresIcon from '../assets/android-nav/spheres.svg?url';
import treeIcon from '../assets/android-nav/tree.svg?url';
import achievementsIcon from '../assets/android-nav/achievements.svg?url';
import futureIcon from '../assets/android-nav/future.svg?url';
import shopIcon from '../assets/android-nav/shop.svg?url';
import cityIcon from '../assets/android-nav/city.svg?url';
import psychologyIcon from '../assets/android-nav/psychology.svg?url';
import statisticsIcon from '../assets/android-nav/statistics.svg?url';
import knowledgeIcon from '../assets/android-nav/knowledge.svg?url';
import notesIcon from '../assets/android-nav/notes.svg?url';
import profileIcon from '../assets/android-nav/profile.svg?url';
import tasksIcon from '../assets/android-nav/tasks.svg?url';
import calendarIcon from '../assets/android-nav/calendar.svg?url';
import goalsIcon from '../assets/android-nav/goals.svg?url';
import focusIcon from '../assets/android-nav/focus.svg?url';
import moreIcon from '../assets/android-nav/more.svg?url';
import themeIcon from '../assets/android-nav/theme.svg?url';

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
