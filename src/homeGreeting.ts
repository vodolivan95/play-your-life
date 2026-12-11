const periods = [
  { until: 5, text: 'Доброй ночи', emoji: '✨' },
  { until: 12, text: 'Доброе утро', emoji: '☀️' },
  { until: 18, text: 'Добрый день', emoji: '👋' },
  { until: 23, text: 'Добрый вечер', emoji: '🌙' },
  { until: 24, text: 'Доброй ночи', emoji: '✨' },
] as const;

function periodAt(now: Date) {
  return periods.find(period => now.getHours() < period.until) ?? periods[0];
}

export function homeGreeting(now: Date, profileName: string) {
  const { text, emoji } = periodAt(now);
  const name = profileName.trim();
  return `${text}${name ? `, ${name}` : ''}! ${emoji}`;
}

export function nextHomeUpdate(now: Date) {
  const next = new Date(now);
  next.setHours(periodAt(now).until, 0, 0, 0);
  return next;
}
