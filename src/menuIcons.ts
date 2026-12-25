/** Liquid Glass — единый оригинальный набор навигации. Согласовано в #411. */
import homeAsset from './assets/android-nav/home.svg?url';
import budgetAsset from './assets/android-nav/budget.svg?url';
import questsAsset from './assets/android-nav/quests.svg?url';
import spheresAsset from './assets/android-nav/spheres.svg?url';
import treeAsset from './assets/android-nav/tree.svg?url';
import achievementsAsset from './assets/android-nav/achievements.svg?url';
import futureAsset from './assets/android-nav/future.svg?url';
import shopAsset from './assets/android-nav/shop.svg?url';
import cityAsset from './assets/android-nav/city.svg?url';
import psychologyAsset from './assets/android-nav/psychology.svg?url';
import statisticsAsset from './assets/android-nav/statistics.svg?url';
import knowledgeAsset from './assets/android-nav/knowledge.svg?url';
import notesAsset from './assets/android-nav/notes.svg?url';
import profileAsset from './assets/android-nav/profile.svg?url';
import tasksAsset from './assets/android-nav/tasks.svg?url';
import calendarAsset from './assets/android-nav/calendar.svg?url';
import goalsAsset from './assets/android-nav/goals.svg?url';
import focusAsset from './assets/android-nav/focus.svg?url';
import moreAsset from './assets/android-nav/more.svg?url';
import themeAsset from './assets/android-nav/theme.svg?url';

export type MenuIconId =
  | 'home' | 'spheres' | 'tasks' | 'focus' | 'quests' | 'goals' | 'plan' | 'monthly'
  | 'tree' | 'achievements' | 'future' | 'shop' | 'city' | 'statistics' | 'profile' | 'budget' | 'knowledge' | 'notes' | 'psychology'
  | 'ourChat' | 'ourCalendar' | 'ourPlaces' | 'ourMeetings' | 'more';
export type LiquidIconId = MenuIconId | 'calendar' | 'theme';

const definitions = "<linearGradient id=\"blue\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#9ccfff\"/><stop offset=\"1\" stop-color=\"#2466d6\"/></linearGradient><linearGradient id=\"pale\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#f3f8ff\"/><stop offset=\"1\" stop-color=\"#a5bee7\"/></linearGradient><linearGradient id=\"teal\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#85e8d6\"/><stop offset=\"1\" stop-color=\"#168c9b\"/></linearGradient><linearGradient id=\"green\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#8de1a6\"/><stop offset=\"1\" stop-color=\"#188955\"/></linearGradient><linearGradient id=\"violet\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#cbb6ff\"/><stop offset=\"1\" stop-color=\"#7054c8\"/></linearGradient><linearGradient id=\"gold\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffe4a0\"/><stop offset=\"1\" stop-color=\"#b77916\"/></linearGradient><linearGradient id=\"coral\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffafbc\"/><stop offset=\"1\" stop-color=\"#c84e6d\"/></linearGradient><linearGradient id=\"pink\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffd0e1\"/><stop offset=\"1\" stop-color=\"#d853a3\"/></linearGradient><linearGradient id=\"sky\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#8ee8ff\"/><stop offset=\"1\" stop-color=\"#279ad7\"/></linearGradient><linearGradient id=\"indigo\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#a4b9ff\"/><stop offset=\"1\" stop-color=\"#3b52c1\"/></linearGradient><linearGradient id=\"tile\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop stop-color=\"#335b89\"/><stop offset=\".5\" stop-color=\"#142d50\"/><stop offset=\"1\" stop-color=\"#0a1a34\"/></linearGradient>";
const symbols: Record<LiquidIconId, string> = {
  "home": "<path d=\"M16 28 32 14l16 14v20a4 4 0 0 1-4 4h-8V40a4 4 0 0 0-8 0v12h-8a4 4 0 0 1-4-4z\" fill=\"url(#pale)\"/><path d=\"m11 30 21-19 21 19\" fill=\"none\" stroke=\"url(#blue)\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "budget": "<rect x=\"17\" y=\"12\" width=\"31\" height=\"22\" rx=\"6\" transform=\"rotate(-14 32 23)\" fill=\"url(#teal)\"/><rect x=\"10\" y=\"23\" width=\"44\" height=\"30\" rx=\"9\" fill=\"url(#green)\"/><path d=\"M10 31h44\" stroke=\"#effffb\" stroke-opacity=\".4\" stroke-width=\"2\"/><rect x=\"37\" y=\"32\" width=\"18\" height=\"13\" rx=\"6\" fill=\"url(#teal)\"/><circle cx=\"47\" cy=\"38.5\" r=\"2.7\" fill=\"#ecfffb\"/>",
  "quests": "<path d=\"M48 17A20 20 0 1 0 51 39M52 25a20 20 0 0 1 1 8\" fill=\"none\" stroke=\"url(#coral)\" stroke-width=\"6\" stroke-linecap=\"round\"/><path d=\"m22 32 8 8 14-16\" fill=\"none\" stroke=\"url(#pale)\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "spheres": "<path d=\"M13 38c10-20 27-27 40-16M12 39c12 11 28 11 40 1M18 33l14-9 14 10\" fill=\"none\" stroke=\"url(#pale)\" stroke-width=\"3.2\" stroke-linecap=\"round\"/><circle cx=\"17\" cy=\"38\" r=\"7\" fill=\"url(#violet)\"/><circle cx=\"32\" cy=\"23\" r=\"7\" fill=\"url(#sky)\"/><circle cx=\"47\" cy=\"39\" r=\"7\" fill=\"url(#green)\"/>",
  "tree": "<path d=\"M32 54V17M32 42Q28 33 17 31M32 42Q36 33 47 31\" fill=\"none\" stroke=\"url(#teal)\" stroke-width=\"5.5\" stroke-linecap=\"round\"/><circle cx=\"32\" cy=\"15\" r=\"9\" fill=\"url(#teal)\"/><circle cx=\"16\" cy=\"30\" r=\"8\" fill=\"url(#sky)\"/><circle cx=\"48\" cy=\"30\" r=\"8\" fill=\"url(#green)\"/>",
  "achievements": "<path d=\"M17 15H9v8c0 11 8 14 15 14M47 15h8v8c0 11-8 14-15 14\" stroke=\"url(#gold)\" stroke-width=\"5\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M17 11h30v14c0 12-6 19-12 21v5h7v4H22v-4h7v-5c-6-2-12-9-12-21z\" fill=\"url(#gold)\"/>",
  "future": "<circle cx=\"32\" cy=\"32\" r=\"23\" fill=\"url(#blue)\"/><circle cx=\"32\" cy=\"32\" r=\"17\" fill=\"#12396f\" opacity=\".55\"/><path d=\"m45 19-8 18-18 8 8-18z\" fill=\"url(#sky)\"/><circle cx=\"32\" cy=\"32\" r=\"3\" fill=\"#204879\"/>",
  "shop": "<rect x=\"13\" y=\"26\" width=\"38\" height=\"27\" rx=\"6\" fill=\"url(#coral)\"/><rect x=\"27\" y=\"38\" width=\"10\" height=\"15\" rx=\"3\" fill=\"#6c2f68\" opacity=\".65\"/><path d=\"M14 25h36l5 8c0 5-7 7-11 0-4 7-9 7-13 0-4 7-9 7-13 0-4 7-11 5-11 0z\" fill=\"url(#pink)\"/><path d=\"M20 30v5m8-5v5m8-5v5m8-5v5\" stroke=\"#fff\" stroke-opacity=\".4\" stroke-width=\"2\"/>",
  "city": "<path d=\"M8 53V29q0-4 5-5l11-3v32z\" fill=\"url(#indigo)\"/><path d=\"M40 53V30h11q5 0 5 5v18z\" fill=\"url(#blue)\"/><path d=\"M23 53V17q0-4 4-5l13-5q4-1 4 4v42z\" fill=\"url(#blue)\"/><path d=\"M29 22h9v5h-9zm0 10h9v5h-9z\" fill=\"#b6e0ff\" opacity=\".8\"/>",
  "psychology": "<path d=\"M30 14c-5-7-15-3-15 5-7 1-10 10-5 15-6 7-1 16 7 16 2 7 13 8 15 0V25c0-4-1-8-2-11zM34 14c5-7 15-3 15 5 7 1 10 10 5 15 6 7 1 16-7 16-2 7-13 8-15 0V25c0-4 1-8 2-11z\" fill=\"url(#violet)\"/><path d=\"M32 17v36M18 22q8 0 9 7M14 35q8-1 12 5M46 22q-8 0-9 7M50 35q-8-1-12 5\" fill=\"none\" stroke=\"#fff\" stroke-opacity=\".55\" stroke-width=\"2.3\" stroke-linecap=\"round\"/>",
  "statistics": "<rect x=\"9\" y=\"39\" width=\"12\" height=\"15\" rx=\"4\" fill=\"url(#teal)\"/><rect x=\"26\" y=\"31\" width=\"12\" height=\"23\" rx=\"4\" fill=\"url(#green)\"/><rect x=\"43\" y=\"22\" width=\"12\" height=\"32\" rx=\"4\" fill=\"url(#green)\"/><path d=\"M12 29q19-3 38-17m-11 0 11 0-3 10\" fill=\"none\" stroke=\"#a9e7a6\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "knowledge": "<path d=\"M31 19Q20 9 7 14v33q12-4 24 6z\" fill=\"url(#gold)\"/><path d=\"M33 19Q44 9 57 14v33q-12-4-24 6z\" fill=\"url(#blue)\"/><path d=\"M32 20v33\" stroke=\"#91acd5\" stroke-width=\"2\" opacity=\".8\"/>",
  "notes": "<path d=\"M13 9h30l9 9v37H13z\" fill=\"url(#gold)\"/><path d=\"M43 9v10h9\" fill=\"#fff0b0\" opacity=\".6\"/><path d=\"M21 29h23M21 37h18M21 45h14\" stroke=\"#fff2bf\" stroke-width=\"3.3\" stroke-linecap=\"round\"/><path d=\"m39 51 9-16 6 3-9 16-8 4z\" fill=\"url(#pale)\"/>",
  "profile": "<circle cx=\"32\" cy=\"20\" r=\"12\" fill=\"url(#blue)\"/><path d=\"M9 49c0-12 10-21 23-21s23 9 23 21q0 6-6 6H15q-6 0-6-6\" fill=\"url(#blue)\"/>",
  "theme": "<circle cx=\"26\" cy=\"30\" r=\"14\" fill=\"url(#gold)\"/><path d=\"M26 8v5M8 30H3m10-14 4 4m-4 24 4-4M26 48v5\" stroke=\"url(#gold)\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M48 12a20 20 0 1 0 10 34A21 21 0 0 1 48 12\" fill=\"url(#violet)\"/>",
  "tasks": "<rect x=\"9\" y=\"10\" width=\"46\" height=\"45\" rx=\"11\" fill=\"url(#sky)\"/><path d=\"m18 23 2 2 4-5m-4 16 2 2 4-5m-4 13 2 2 4-5M31 22h15M31 36h15M31 49h12\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "calendar": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"9\" fill=\"url(#pale)\"/><path d=\"M9 25V20a7 7 0 0 1 7-7h32a7 7 0 0 1 7 7v5z\" fill=\"url(#pink)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#coral)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"M18 33h5v5h-5zm10 0h5v5h-5zm10 0h5v5h-5zM18 43h5v5h-5zm10 0h5v5h-5z\" fill=\"#fff\" opacity=\".8\"/>",
  "goals": "<path d=\"M8 20q0-6 6-6h13l7 7h18q4 0 4 5v22q0 6-6 6H14q-6 0-6-6z\" fill=\"url(#gold)\"/><path d=\"M9 27h47M19 37h25M19 45h16\" stroke=\"#fff5c8\" stroke-width=\"3.2\" stroke-linecap=\"round\"/>",
  "focus": "<circle cx=\"32\" cy=\"36\" r=\"20\" fill=\"url(#teal)\"/><circle cx=\"32\" cy=\"36\" r=\"13\" fill=\"#0c7088\" opacity=\".45\"/><path d=\"M26 9h12M32 9v7M47 19l5-5M32 27v10l6 4\" fill=\"none\" stroke=\"#eaffff\" stroke-width=\"3.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"32\" cy=\"36\" r=\"3\" fill=\"#fff\"/>",
  "more": "<circle cx=\"14\" cy=\"32\" r=\"8\" fill=\"url(#sky)\"/><circle cx=\"32\" cy=\"32\" r=\"8\" fill=\"url(#gold)\"/><circle cx=\"50\" cy=\"32\" r=\"8\" fill=\"url(#violet)\"/>",
  "ourChat": "<path d=\"M8 14h48v30H29L15 54V44H8z\" fill=\"url(#teal)\" stroke=\"url(#teal)\" stroke-width=\"5\" stroke-linejoin=\"round\"/><circle cx=\"19\" cy=\"29\" r=\"3\" fill=\"#efffff\"/><circle cx=\"32\" cy=\"29\" r=\"3\" fill=\"#efffff\"/><circle cx=\"45\" cy=\"29\" r=\"3\" fill=\"#efffff\"/>",
  "ourCalendar": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"8\" fill=\"url(#pale)\"/><path d=\"M9 25V20a7 7 0 0 1 7-7h32a7 7 0 0 1 7 7v5z\" fill=\"url(#violet)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#indigo)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"m22 38 7 7 13-14\" stroke=\"url(#blue)\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>",
  "ourPlaces": "<path d=\"M32 57S10 37 10 25a22 22 0 1 1 44 0c0 12-22 32-22 32\" fill=\"url(#coral)\"/><circle cx=\"32\" cy=\"25\" r=\"9\" fill=\"url(#pale)\"/>",
  "ourMeetings": "<circle cx=\"21\" cy=\"20\" r=\"9\" fill=\"url(#blue)\"/><circle cx=\"43\" cy=\"20\" r=\"9\" fill=\"url(#teal)\"/><path d=\"M5 48a16 16 0 0 1 32 0v5H5z\" fill=\"url(#blue)\"/><path d=\"M27 48a16 16 0 0 1 32 0v5H27z\" fill=\"url(#teal)\"/>",
  "monthly": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"7\" fill=\"url(#pale)\"/><path d=\"M9 25V20q0-7 7-7h32q7 0 7 7v5z\" fill=\"url(#gold)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#gold)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"m18 44 10-10 8 5 11-12\" fill=\"none\" stroke=\"url(#green)\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
  "plan": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"8\" fill=\"url(#pale)\"/><path d=\"M9 25V20a7 7 0 0 1 7-7h32a7 7 0 0 1 7 7v5z\" fill=\"url(#violet)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#indigo)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"m22 38 7 7 13-14\" stroke=\"url(#blue)\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"
};
const cache = new Map<string, string>();
const volumetricAssets: Partial<Record<LiquidIconId, string>> = {
  home: homeAsset, budget: budgetAsset, quests: questsAsset, spheres: spheresAsset,
  tree: treeAsset, achievements: achievementsAsset, future: futureAsset, shop: shopAsset,
  city: cityAsset, psychology: psychologyAsset, statistics: statisticsAsset,
  knowledge: knowledgeAsset, notes: notesAsset, profile: profileAsset, tasks: tasksAsset,
  calendar: calendarAsset, plan: calendarAsset, goals: goalsAsset, focus: focusAsset,
  more: moreAsset, theme: themeAsset,
};

/** Плитка для меню или тот же знак без подложки для компактной панели. */
export function menuIconSrc(id: LiquidIconId, compact = false): string {
  const volumetric = volumetricAssets[id];
  if (volumetric) return volumetric;
  const key = `${id}:${compact}`;
  let src = cache.get(key);
  if (!src) {
    const tile = compact ? '' : '<rect x="2" y="2" width="60" height="60" rx="19" fill="url(#tile)" opacity=".94"/>';
    const symbol = symbols[id] ?? symbols.more;
    const art = compact ? symbol : `<g transform="translate(4 4) scale(.875)">${symbol}</g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${definitions}</defs>${tile}${art}</svg>`;
    src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    cache.set(key, src);
  }
  return src;
}
