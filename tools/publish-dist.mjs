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
 * неделю — имена с хешем содержимого, столкнуться не могут (carryAssets в dist-store.mjs).
 *
 * ПРОШЛАЯ СБОРКА ОСТАЁТСЯ В dist.prev (п. 177): раньше она удалялась сразу, и вернуть игру после
 * неудачной выкатки было нечем, кроме новой сборки. Возвращает её `npm run deploy:rollback`.
 *
 * Рядом пишется build.json — коммит и время сборки: по нему /api/health и tools/check-deploy.mjs
 * отличают удачную выкатку от старой версии (п. 176), а откат узнаёт, к какому коду вернулся.
 */

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { carryAssets, isBuild, promoteNext, readBuild, restoreInterrupted } from './dist-store.mjs';

// fileURLToPath, а не .pathname: тот отдаёт путь закодированным, и в папке с кириллицей или пробелом скрипт её не находит.
// Аргументом можно передать другую папку — так подмену проверяет тест.
const ROOT = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
const STAGING = join(ROOT, 'dist.next');
const LIVE = join(ROOT, 'dist');

restoreInterrupted(ROOT);

if (!isBuild(STAGING)) {
  console.error(
    `publish-dist: в ${STAGING} нет index.html — публиковать нечего, dist/ оставлен без изменений`,
  );
  process.exit(1);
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

const commit = currentCommit();
const replaced = readBuild(LIVE);
writeFileSync(join(STAGING, 'build.json'), JSON.stringify({ commit, builtAt: new Date().toISOString() }));
const kept = carryAssets(LIVE, STAGING);
/*
 * Сломанную папку в прошлые не берём: возвращаться к ней незачем. Тот же коммит, собранный ещё раз
 * (повтор неудачной выкатки), тоже: он вытеснил бы последнюю исправную сборку своей копией.
 */
promoteNext(ROOT, { keepPrevious: !isBuild(LIVE) || (commit !== null && replaced.commit === commit) });

console.log(`publish-dist: dist.next -> dist (сборка опубликована, файлов прошлых сборок сохранено: ${kept})`);
const previous = readBuild(join(ROOT, 'dist.prev'));
if (previous.builtAt) {
  console.log(`publish-dist: для отката хранится сборка ${previous.commit ?? 'без коммита'} от ${previous.builtAt} — npm run deploy:rollback`);
}
