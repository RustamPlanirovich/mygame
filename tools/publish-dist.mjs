#!/usr/bin/env node
/**
 * ПОДМЕНЯЕТ РАБОЧУЮ СБОРКУ ОДНИМ ПЕРЕИМЕНОВАНИЕМ (dist.next -> dist).
 *
 * ЗАЧЕМ
 * `npm run deploy:pm2` — это «собрать, потом перезапустить», и всё время сборки старый процесс
 * продолжает раздавать dist/. А vite ЧИСТИТ выходную папку в самом начале, поэтому на десятки
 * секунд сборки dist/ пустеет под живым сервером. Наблюдалось живьём 07.08.2026:
 *
 *   [server] необработанная ошибка GET /: ENOENT: no such file or directory,
 *            stat '/root/mygame/dist/index.html'
 *
 * — игрок в этот момент получал ошибку на любой перезагрузке страницы, а в логе это выглядело
 * как поломка сервера. Хуже того, сборка ест CPU целиком: запросы, которые в это время шли,
 * упирались в 30-секундный таймаут (см. requestTimeout в server/http-middleware.js).
 *
 * ПОЧЕМУ ИМЕННО ПЕРЕИМЕНОВАНИЕ
 * rename в пределах одной ФС — операция ядра, а не копирование: окно, в котором dist/ не на
 * месте, сокращается с «вся сборка» до пары системных вызовов. Полностью атомарно поменять две
 * ПАПКИ местами POSIX не даёт (renameat2/RENAME_EXCHANGE из Node недоступен), поэтому на этот
 * остаток окна в SPA-fallback стоит честный 503 с Retry-After вместо ENOENT-стектрейса.
 *
 * Битую сборку не публикуем: если в dist.next нет index.html, выходим с ошибкой и оставляем
 * рабочую версию на месте — пусть деплой упадёт на этом шаге, а не наполовину.
 *
 * ФАЙЛЫ ПРОШЛЫХ СБОРОК ПЕРЕЕЗЖАЮТ В НОВУЮ (аудит 12.2026, п. 8)
 * Вкладка, открытая до выкатки, подгружает окна по именам СВОЕЙ сборки. Раньше этих файлов уже не
 * было, и игра падала целиком на первом же открытом окне. Теперь они лежат рядом с новыми ещё
 * RETIRED_DAYS дней — имена с хешем содержимого, столкнуться не могут. Когда файл выбыл, помнит
 * .retired-assets.json: по дате самого файла этого не узнать.
 *
 * Рядом пишется build.json — коммит и время сборки: по нему /api/health и tools/check-deploy.mjs
 * отличают удачную выкатку от старой версии (п. 176).
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, а не .pathname: тот отдаёт путь закодированным, и в папке с кириллицей или пробелом скрипт её не находит.
// Аргументом можно передать другую папку — так подмену проверяет тест.
const ROOT = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
const STAGING = join(ROOT, 'dist.next');
const LIVE = join(ROOT, 'dist');
const PREVIOUS = join(ROOT, 'dist.prev');
const RETIRED_LIST = '.retired-assets.json';
const RETIRED_DAYS = 7;

if (!existsSync(join(STAGING, 'index.html'))) {
  console.error(
    `publish-dist: в ${STAGING} нет index.html — публиковать нечего, dist/ оставлен без изменений`,
  );
  process.exit(1);
}

/** Переносит в новую сборку файлы прежних, которых в ней нет. Возвращает, сколько перенесено. */
function keepRetiredAssets() {
  const from = join(LIVE, 'assets');
  const to = join(STAGING, 'assets');
  if (!existsSync(from) || !existsSync(to)) return 0;

  let since = {};
  try {
    since = JSON.parse(readFileSync(join(LIVE, RETIRED_LIST), 'utf8'));
  } catch {
    /* первая публикация со списком или он повреждён: выбывшими считаем файлы с этой минуты */
  }

  const now = Date.now();
  const retired = {};
  for (const file of readdirSync(from)) {
    const target = join(to, file);
    if (existsSync(target)) continue; // файл не изменился и остался в сборке
    const retiredAt = since[file] ?? now;
    if (now - retiredAt > RETIRED_DAYS * 24 * 60 * 60 * 1000) continue;
    try {
      linkSync(join(from, file), target); // жёсткая ссылка: без копирования мегабайтов
    } catch {
      copyFileSync(join(from, file), target);
    }
    retired[file] = retiredAt;
  }
  writeFileSync(join(STAGING, RETIRED_LIST), JSON.stringify(retired));
  return Object.keys(retired).length;
}

function currentCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null; // сборка вне git — не повод её не публиковать
  }
}

writeFileSync(join(STAGING, 'build.json'), JSON.stringify({ commit: currentCommit(), builtAt: new Date().toISOString() }));
const kept = keepRetiredAssets();

// Остаток от прерванного деплоя: dist.prev мог не удалиться, и тогда rename ниже упадёт.
rmSync(PREVIOUS, { recursive: true, force: true });

if (existsSync(LIVE)) renameSync(LIVE, PREVIOUS);
renameSync(STAGING, LIVE);
rmSync(PREVIOUS, { recursive: true, force: true });

console.log(`publish-dist: dist.next -> dist (сборка опубликована, файлов прошлых сборок сохранено: ${kept})`);
