/** Вход уже упорядочен по времени. Сохраняем этот порядок внутри каждой группы. */
export function monthTasks<T extends { quest: { done?: boolean; wontDo?: boolean } }>(list: T[], hideDone: boolean) {
  const active: T[] = [], inactive: T[] = [];
  for (const item of list) {
    if (item.quest.done || item.quest.wontDo) {
      if (!hideDone) inactive.push(item);
    } else active.push(item);
  }
  return active.concat(inactive);
}

// 30 px под дату, по одному пикселю под зазор и разделитель недели.
const header = 32;
const minStep = 16;
export function monthLayout(counts: number[], available: number) {
  const weeks = Math.ceil(counts.length / 7);
  const height = Math.max(weeks * (header + minStep), Math.floor(available));
  const peaks = Array.from({ length: weeks }, (_, i) =>
    Math.max(0, ...counts.slice(i * 7, i * 7 + 7)));
  const cap = weeks === 5 && peaks.every(peak => peak >= 5) ? 4 : 5;
  const budget = height - weeks * header;
  // Сначала выделяем по одной строке каждой непустой неделе, затем по второй и т.д.
  // При нехватке места первыми получают строку недели с самым большим остатком.
  const limits = peaks.map(() => 0);
  let slots = Math.floor(budget / minStep);
  const order = peaks.map((_, i) => i).sort((a, b) => peaks[b] - peaks[a]);
  for (let level = 1; level <= cap && slots; level++) {
    for (const week of order) {
      if (!slots) break;
      if (peaks[week] >= level) { limits[week]++; slots--; }
    }
  }
  const lines = limits.reduce((a, b) => a + b, 0);
  const step = lines ? Math.min(20, Math.floor(budget / lines)) : 18;
  const free = budget - step * lines;
  let offset = 0;
  const rows = limits.map((limit, i) => {
    const size = header + limit * step + Math.floor(free / weeks) + Number(i < free % weeks);
    const top = offset;
    offset += size;
    return { top, size, limit };
  });
  return { height, rows, step };
}
