import { menuIconSrc, type MenuIconId } from '../menuIcons';

import homeIcon from '../assets/android-nav/home.png?url';
import budgetIcon from '../assets/android-nav/budget.png?url';
import questsIcon from '../assets/android-nav/quests.png?url';
import spheresIcon from '../assets/android-nav/spheres.png?url';
import treeIcon from '../assets/android-nav/tree.png?url';
import achievementsIcon from '../assets/android-nav/achievements.png?url';
import futureIcon from '../assets/android-nav/future.png?url';
import shopIcon from '../assets/android-nav/shop.png?url';
import cityIcon from '../assets/android-nav/city.png?url';
import psychologyIcon from '../assets/android-nav/psychology.png?url';
import statisticsIcon from '../assets/android-nav/statistics.png?url';
import knowledgeIcon from '../assets/android-nav/knowledge.png?url';
import notesIcon from '../assets/android-nav/notes.png?url';
import profileIcon from '../assets/android-nav/profile.png?url';
import tasksIcon from '../assets/android-nav/tasks.png?url';
import calendarIcon from '../assets/android-nav/calendar.png?url';
import projectsIcon from '../assets/android-nav/projects.png?url';
import focusIcon from '../assets/android-nav/focus.png?url';
import moreIcon from '../assets/android-nav/more.png?url';
import themeIcon from '../assets/android-nav/theme.png?url';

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
  goals: projectsIcon,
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