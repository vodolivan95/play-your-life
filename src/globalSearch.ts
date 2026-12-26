import { htmlToText, isAlive, kbStorageKey, parseKnowledgeBase } from './knowledgeBase.ts';
import { notesStorageKey, parseNotes } from './sphereNotes.ts';
import type { GameState } from './game.ts';
import { spheres, achievements } from './game.ts';
import { goalProgressValue } from './goalWorkspace.ts';

export type SearchResultKind = 'task' | 'goal' | 'sphere' | 'city' | 'achievement' | 'article' | 'note';

export type SearchResult = {
  kind: SearchResultKind;
  sphereId?: string;
  /** Для задачи/проекта — их id. Для сферы/города — id сферы. Для достижения — её название (у достижений нет своего id). */
  id: string;
  title: string;
  subtitle: string;
  icon: string;
};

const KIND_LABEL: Record<SearchResultKind, string> = {
  task: 'Задача',
  goal: 'Проект',
  sphere: 'Сфера',
  city: 'Город',
  achievement: 'Достижение',
  article: 'База знаний',
  note: 'Заметка',
};

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('ru');
}

/** Позиция первого совпадения (для сортировки — совпадения с начала строки выше). -1, если не найдено. */
function matchRank(haystack: string, needle: string): number {
  return normalize(haystack).indexOf(needle);
}

type DocumentHit = { result: SearchResult; text: string };

/** Индекс открытого поиска строится только по локальным документам текущего владельца. */
export function searchDocuments(storage: Pick<Storage, 'getItem'>, owner: string): DocumentHit[] {
  const kb = parseKnowledgeBase(storage.getItem(kbStorageKey(owner)), spheres);
  const { notes } = parseNotes(storage.getItem(notesStorageKey(owner)));
  const docs: DocumentHit[] = [];
  for (const article of kb.articles) {
    const space = kb.spaces.find(s => s.id === article.spaceId);
    if (!space || space.archivedAt || !isAlive(article)) continue;
    docs.push({
      result: { kind: 'article', id: article.id, title: article.title || 'Без названия',
        subtitle: KIND_LABEL.article + ' · ' + space.name, icon: article.icon },
      text: [htmlToText(article.html), ...article.tags].join(' '),
    });
  }
  for (const note of notes) {
    const sphere = spheres.find(s => s.id === note.sphereId);
    if (!sphere || note.archived || note.deletedAt) continue;
    const text = htmlToText(note.html);
    docs.push({
      result: { kind: 'note', id: note.id, sphereId: sphere.id, title: note.title || text.slice(0, 80) || 'Без названия',
        subtitle: KIND_LABEL.note + ' · ' + sphere.name, icon: '📝' },
      text,
    });
  }
  return docs;
}

/**
 * Ищет по всему приложению — задачам, проектам, сферам, зданиям в «Городе» и достижениям —
 * простым сравнением подстроки без учёта регистра. Возвращает отсортированный и ограниченный список.
 */
export function searchEverything(state: GameState, rawQuery: string, limit = 8, docs: DocumentHit[] = []): SearchResult[] {
  const query = normalize(rawQuery);
  if (!query) return [];
  const results: { result: SearchResult; rank: number; order: number }[] = [];
  let order = 0;

  function push(result: SearchResult, rank: number) {
    results.push({ result, rank, order: order++ });
  }

  for (const { result, text } of docs) {
    const title = matchRank(result.title, query);
    const body = matchRank(text, query);
    if (title >= 0 || body >= 0) push(result, title >= 0 ? title : 100 + body);
  }

  for (const sphere of spheres) {
    const rank = matchRank(sphere.name, query);
    if (rank >= 0) {
      push(
        {
          kind: 'sphere',
          id: sphere.id,
          title: sphere.name,
          subtitle: `${KIND_LABEL.sphere} · уровень ${sphere.score ?? 0}`,
          icon: sphere.icon,
        },
        rank,
      );
      push(
        {
          kind: 'city',
          id: sphere.id,
          title: `Здание «${sphere.name}» в Городе`,
          subtitle: KIND_LABEL.city,
          icon: '🏙️',
        },
        rank,
      );
    }
  }
  if (matchRank('город', query) >= 0 || matchRank('city', query) >= 0) {
    push({ kind: 'city', id: '', title: 'Открыть «Город»', subtitle: KIND_LABEL.city, icon: '🏙️' }, 0);
  }

  for (const goal of state.goals) {
    const rank = matchRank(goal.name, query);
    if (rank < 0) continue;
    const sphere = spheres.find((s) => s.id === goal.sphere);
    const progress = Math.round(goalProgressValue(state, goal));
    push(
      {
        kind: 'goal',
        id: goal.id,
        title: goal.name,
        subtitle: `${KIND_LABEL.goal} · ${sphere?.name ?? goal.sphere} · ${progress}%`,
        icon: sphere?.icon ?? '🎯',
      },
      rank,
    );
  }

  for (const quest of state.quests) {
    const sphere = spheres.find((s) => s.id === quest.sphere);
    const project = state.goals.find(goal => goal.id === quest.goalId)?.name;
    const planned = (quest.dueAt || quest.startsAt)?.slice(0, 10).split('-').reverse().join('.');
    const label = state.taskLabels?.find(item => item.id === quest.labelId)?.name;
    const noteText = [
      quest.notes,
      ...(quest.details?.notes ?? []).map(item => item.text),
    ].filter(Boolean).join(' ');
    // Search the fields users actually see while triaging a task, including
    // TickTick identity and labels, not just the visible title.
    const ranks = [quest.name, noteText, label, quest.tickTickTaskId, quest.tickTickListId, planned]
      .filter((value): value is string => !!value)
      .map(value => matchRank(value, query))
      .filter(value => value >= 0);
    const rank = ranks.length ? Math.min(...ranks) : -1;
    if (rank < 0 || !Number.isFinite(rank)) continue;
    push(
      {
        kind: 'task',
        id: quest.id,
        title: quest.name,
        subtitle: [KIND_LABEL.task, project ?? sphere?.name ?? quest.sphere, planned ?? 'Без даты', quest.done && 'Выполнена'].filter(Boolean).join(' · '),
        icon: sphere?.icon ?? '📝',
      },
      rank,
    );
  }

  for (const achievement of achievements) {
    const rank = Math.min(
      matchRank(achievement.name, query) >= 0 ? matchRank(achievement.name, query) : Infinity,
      matchRank(achievement.description, query) >= 0 ? matchRank(achievement.description, query) + 1000 : Infinity,
    );
    if (rank === Infinity) continue;
    push(
      {
        kind: 'achievement',
        id: achievement.name,
        title: achievement.name,
        subtitle: `${KIND_LABEL.achievement} · ${achievement.category}${achievement.unlocked(state) ? ' · получено' : ''}`,
        icon: achievement.icon,
      },
      rank,
    );
  }

  results.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return results.slice(0, limit).map((r) => r.result);
}
