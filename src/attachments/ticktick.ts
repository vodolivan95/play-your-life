import type { TaskDetails } from '../taskDetails.ts';

export type RemoteFiles = { content?: string; attachments?: { id?: string; name?: string; url?: string }[] };
// Open API не гарантирует выдачу оригинала. Не загружаем URL из чужого описания автоматически.
export function importLinks(remote: RemoteFiles, details?: TaskDetails): { details?: TaskDetails } {
  const links = [...(details?.attachments ?? [])];
  const items = Array.isArray(remote.attachments) ? [...remote.attachments] : [];
  for (const match of (remote.content || '').matchAll(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g))
    items.push({ name: match[1], url: match[2] });
  for (const item of items) {
    if (links.length >= 10 || typeof item?.url !== 'string' || item.url.length > 2048) continue;
    try {
      const url = new URL(item.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
          links.some(link => link.url === url.href)) continue;
      if (links.reduce((n, a) => n + a.url.length, url.href.length) > 350000) continue;
      links.push({ id: crypto.randomUUID(), name: (typeof item.name === 'string' && item.name || url.hostname).slice(0, 200),
        type: 'link', url: url.href });
    } catch { /* Нет безопасной ссылки. */ }
  }
  return links.length === (details?.attachments?.length ?? 0) ? {} : { details: { ...details, attachments: links } };
}
