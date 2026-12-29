/** Domain-hosted release metadata and client-side APK integrity helpers.
 *
 * The manifest is static (`/updates.json`) so it works on GitHub Pages/Firebase
 * without a paid API or server. APK bytes are never trusted until the SHA-256
 * digest in the manifest matches the downloaded file.
 */
export const APP_UPDATE_MANIFEST_URL = '/updates.json';

export type AppUpdateEntry = {
  version: string;
  versionCode?: number;
  minAndroid?: number;
  apkUrl?: string;
  sha256?: string;
  sizeBytes?: number;
  releasedAt?: string;
  changelog?: string[];
};

export type AppUpdateManifest = {
  schema: 1;
  app: 'play-your-life';
  generatedAt: string;
  latest: AppUpdateEntry;
  releases: AppUpdateEntry[];
};

const VERSION = /^\d+(?:\.\d+){1,3}$/;
const SHA256 = /^[a-f0-9]{64}$/i;

export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isUpdateAvailable(current: string, candidate: AppUpdateEntry): boolean {
  return VERSION.test(current) && VERSION.test(candidate.version) && compareVersions(candidate.version, current) > 0;
}

export function validateUpdateManifest(value: unknown): AppUpdateManifest {
  if (!value || typeof value !== 'object') throw new Error('Некорректный манифест обновлений.');
  const input = value as Partial<AppUpdateManifest>;
  if (input.schema !== 1 || input.app !== 'play-your-life' || !input.latest || !Array.isArray(input.releases)) {
    throw new Error('Неподдерживаемый манифест обновлений.');
  }
  const entries = [input.latest, ...input.releases];
  for (const entry of entries) {
    if (!entry || typeof entry.version !== 'string' || !VERSION.test(entry.version)) {
      throw new Error('Манифест содержит неверный номер версии.');
    }
    if (entry.sha256 !== undefined && !SHA256.test(entry.sha256)) throw new Error(`Неверный SHA-256 для ${entry.version}.`);
    if (entry.sizeBytes !== undefined && (!Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes < 0)) {
      throw new Error(`Неверный размер APK для ${entry.version}.`);
    }
    if (entry.apkUrl !== undefined && !/^(?:https:\/\/|\/)/i.test(entry.apkUrl)) {
      throw new Error(`Небезопасный адрес APK для ${entry.version}.`);
    }
  }
  return input as AppUpdateManifest;
}

export async function loadUpdateManifest(url = APP_UPDATE_MANIFEST_URL, fetcher: typeof fetch = fetch): Promise<AppUpdateManifest> {
  const response = await fetcher(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Не удалось проверить обновления (${response.status}).`);
  return validateUpdateManifest(await response.json());
}

export async function sha256Hex(data: Blob | ArrayBuffer): Promise<string> {
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Проверка SHA-256 недоступна на этом устройстве.');
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function fetchVerifiedApk(entry: AppUpdateEntry, fetcher: typeof fetch = fetch): Promise<Blob> {
  if (!entry.apkUrl || !entry.sha256) throw new Error('Для этой версии не задан APK или SHA-256.');
  const response = await fetcher(entry.apkUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Не удалось скачать APK (${response.status}).`);
  const blob = await response.blob();
  if (entry.sizeBytes !== undefined && blob.size !== entry.sizeBytes) throw new Error('Размер APK не совпал с манифестом.');
  const actual = await sha256Hex(blob);
  if (actual.toLowerCase() !== entry.sha256.toLowerCase()) throw new Error('Проверка SHA-256 не пройдена. APK не сохранён.');
  return blob;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
