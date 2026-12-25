import process from 'node:process';
import { readFileSync } from 'node:fs';

const files = {
  package: 'package.json',
  readme: 'README.md',
  index: 'index.html',
  journal: 'src/changeJournal.ts',
};

function read(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`Не удалось прочитать ${path}: ${error.message}`, { cause: error });
  }
}

function match(path, source, pattern, label) {
  const found = source.match(pattern)?.[1];
  if (!found) throw new Error(`Не найдена версия в ${label} (${path}).`);
  return found.trim();
}

const packageData = JSON.parse(read(files.package));
const versions = {
  'package.json': String(packageData.version ?? ''),
  README: match(files.readme, read(files.readme), /Текущая версия приложения\s*[—-]\s*\*\*([^*]+)\*\*/, 'README'),
  'index.html': match(files.index, read(files.index), /<meta\s+name="application-version"\s+content="([^"]+)"/, 'meta application-version'),
  'src/changeJournal.ts': match(files.journal, read(files.journal), /const releases:[\s\S]*?\[\s*['"]([^'"]+)['"]\s*,/, 'журнал релизов'),
};

const invalid = Object.entries(versions).filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version));
if (invalid.length) {
  throw new Error(`Некорректный формат версии: ${invalid.map(([source, version]) => `${source}=${JSON.stringify(version)}`).join(', ')}. Ожидается MAJOR.MINOR.PATCH.`);
}

const distinct = [...new Set(Object.values(versions))];
if (distinct.length !== 1) {
  throw new Error(`Версии проекта не согласованы: ${Object.entries(versions).map(([source, version]) => `${source}=${version}`).join(', ')}. Обновите package.json, README, index.html и первую запись src/changeJournal.ts до одной версии.`);
}

process.stdout.write(`Версии проекта согласованы: ${distinct[0]} (package.json, README, index.html, журнал релизов).\\n`);
