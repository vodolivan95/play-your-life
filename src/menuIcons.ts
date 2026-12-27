/** Liquid Glass — единый оригинальный набор навигации. Согласовано в #411. */
export type MenuIconId =
  | 'home' | 'spheres' | 'tasks' | 'calendar' | 'focus' | 'quests' | 'goals' | 'plan' | 'monthly'
  | 'tree' | 'achievements' | 'future' | 'shop' | 'city' | 'statistics' | 'profile' | 'budget' | 'knowledge' | 'notes' | 'psychology'
  | 'ourChat' | 'ourCalendar' | 'ourPlaces' | 'ourMeetings' | 'more';
export type LiquidIconId = MenuIconId | 'theme';

const definitions = "<linearGradient id=\"blue\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#9ccfff\"/><stop offset=\"1\" stop-color=\"#2466d6\"/></linearGradient><linearGradient id=\"pale\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#f3f8ff\"/><stop offset=\"1\" stop-color=\"#a5bee7\"/></linearGradient><linearGradient id=\"teal\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#85e8d6\"/><stop offset=\"1\" stop-color=\"#168c9b\"/></linearGradient><linearGradient id=\"green\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#8de1a6\"/><stop offset=\"1\" stop-color=\"#188955\"/></linearGradient><linearGradient id=\"violet\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#cbb6ff\"/><stop offset=\"1\" stop-color=\"#7054c8\"/></linearGradient><linearGradient id=\"gold\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffe4a0\"/><stop offset=\"1\" stop-color=\"#b77916\"/></linearGradient><linearGradient id=\"coral\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffafbc\"/><stop offset=\"1\" stop-color=\"#c84e6d\"/></linearGradient><linearGradient id=\"pink\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#ffd0e1\"/><stop offset=\"1\" stop-color=\"#d853a3\"/></linearGradient><linearGradient id=\"sky\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#8ee8ff\"/><stop offset=\"1\" stop-color=\"#279ad7\"/></linearGradient><linearGradient id=\"indigo\" x1=\"0%\" y1=\"0%\" x2=\"65%\" y2=\"100%\"><stop stop-color=\"#a4b9ff\"/><stop offset=\"1\" stop-color=\"#3b52c1\"/></linearGradient><linearGradient id=\"tile\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop stop-color=\"#335b89\"/><stop offset=\".5\" stop-color=\"#142d50\"/><stop offset=\"1\" stop-color=\"#0a1a34\"/></linearGradient>";
// Оставляем только те SVG, до которых может дойти menuIconSrc без готового файла.
const symbols: Partial<Record<LiquidIconId, string>> & { more: string } = {
  "more": "<circle cx=\"14\" cy=\"32\" r=\"8\" fill=\"url(#sky)\"/><circle cx=\"32\" cy=\"32\" r=\"8\" fill=\"url(#gold)\"/><circle cx=\"50\" cy=\"32\" r=\"8\" fill=\"url(#violet)\"/>",
  "ourChat": "<path d=\"M8 14h48v30H29L15 54V44H8z\" fill=\"url(#teal)\" stroke=\"url(#teal)\" stroke-width=\"5\" stroke-linejoin=\"round\"/><circle cx=\"19\" cy=\"29\" r=\"3\" fill=\"#efffff\"/><circle cx=\"32\" cy=\"29\" r=\"3\" fill=\"#efffff\"/><circle cx=\"45\" cy=\"29\" r=\"3\" fill=\"#efffff\"/>",
  "ourCalendar": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"8\" fill=\"url(#pale)\"/><path d=\"M9 25V20a7 7 0 0 1 7-7h32a7 7 0 0 1 7 7v5z\" fill=\"url(#violet)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#indigo)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"m22 38 7 7 13-14\" stroke=\"url(#blue)\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>",
  "ourPlaces": "<path d=\"M32 57S10 37 10 25a22 22 0 1 1 44 0c0 12-22 32-22 32\" fill=\"url(#coral)\"/><circle cx=\"32\" cy=\"25\" r=\"9\" fill=\"url(#pale)\"/>",
  "ourMeetings": "<circle cx=\"21\" cy=\"20\" r=\"9\" fill=\"url(#blue)\"/><circle cx=\"43\" cy=\"20\" r=\"9\" fill=\"url(#teal)\"/><path d=\"M5 48a16 16 0 0 1 32 0v5H5z\" fill=\"url(#blue)\"/><path d=\"M27 48a16 16 0 0 1 32 0v5H27z\" fill=\"url(#teal)\"/>",
  "monthly": "<rect x=\"9\" y=\"13\" width=\"46\" height=\"43\" rx=\"7\" fill=\"url(#pale)\"/><path d=\"M9 25V20q0-7 7-7h32q7 0 7 7v5z\" fill=\"url(#gold)\"/><path d=\"M21 7v13m22-13v13\" stroke=\"url(#gold)\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"m18 44 10-10 8 5 11-12\" fill=\"none\" stroke=\"url(#green)\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
};
const cache = new Map<string, string>();
const volumetricAsset = (name: string) => typeof document === 'undefined'
  ? `android-nav/${name}.webp`
  : new URL(`android-nav/${name}.webp`, document.baseURI).href;
const volumetricAssets: Partial<Record<LiquidIconId, string>> = {
  home: volumetricAsset('home'), budget: volumetricAsset('budget'), quests: volumetricAsset('quests'), spheres: volumetricAsset('spheres'),
  tree: volumetricAsset('tree'), achievements: volumetricAsset('achievements'), future: volumetricAsset('future'), shop: volumetricAsset('shop'),
  city: volumetricAsset('city'), psychology: volumetricAsset('psychology'), statistics: volumetricAsset('statistics'),
  knowledge: volumetricAsset('knowledge'), notes: volumetricAsset('notes'), profile: volumetricAsset('profile'), tasks: volumetricAsset('tasks'),
  calendar: volumetricAsset('calendar'), plan: volumetricAsset('calendar'), goals: volumetricAsset('goals'), focus: volumetricAsset('focus'),
  more: volumetricAsset('more'), theme: volumetricAsset('theme'),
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
