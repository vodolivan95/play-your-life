/** Canonical, free-to-host links for sharing PYL objects from the custom domain. */
export const PYL_ORIGIN = 'https://playyourlife.ru';
export const PYL_SUPPORT_EMAIL = 'support@playyourlife.ru';
export const PYL_NOREPLY_EMAIL = 'noreply@playyourlife.ru';

function segment(value: string): string {
  const clean = value.trim();
  if (!clean || clean.length > 200) throw new Error('Ссылка требует непустой идентификатор.');
  return encodeURIComponent(clean);
}

export function pylUrl(path: string, origin = PYL_ORIGIN): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedOrigin}${normalizedPath}`;
}

export function taskShareUrl(taskId: string, origin = PYL_ORIGIN): string {
  return pylUrl(`/share/task/${segment(taskId)}`, origin);
}

export function projectShareUrl(projectId: string, origin = PYL_ORIGIN): string {
  return pylUrl(`/share/project/${segment(projectId)}`, origin);
}

export function inviteUrl(code: string, origin = PYL_ORIGIN): string {
  return pylUrl(`/invite/${segment(code)}`, origin);
}

/** Short links remain opaque and are resolved by the app, without a paid shortener. */
export function shortUrl(slug: string, origin = PYL_ORIGIN): string {
  return pylUrl(`/go/${segment(slug)}`, origin);
}

export const statusUrl = (origin = PYL_ORIGIN) => pylUrl('/status', origin);
export const healthUrl = (origin = PYL_ORIGIN) => pylUrl('/health.json', origin);

export function supportMailto(subject = ''): string {
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return `mailto:${PYL_SUPPORT_EMAIL}${query}`;
}
