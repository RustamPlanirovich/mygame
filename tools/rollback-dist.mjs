#!/usr/bin/env node
/**
 * ОТКАТ НЕУДАЧНОЙ ВЫКАТКИ (аудит 12.2026, п. 177): `npm run deploy:rollback`.
 *
 * Меняет местами dist и dist.prev, перезапускает сервер, ждёт, пока он ответит, и подсказывает, как
 * вернуть код самого сервера. Пересборки нет: это секунды. Повторный запуск возвращает всё обратно.
 *
 * ПОЧЕМУ ОТКАТ МОЖЕТ ОСТАНОВИТЬСЯ И ПОПРОСИТЬ --force
 * Партии, сохранённые новой игрой, открывает теперь старая. Подняли SAVE_VERSION — сервер откажет ей
 * в записи (SAVE_VERSION_OLDER): партия цела, но и не сохраняется. Поля добавили, а номер не подняли —
 * сервер разницы не видит, и старая игра запишет партию без них: то, что в них лежало, пропадёт.
 * Поэтому без вопросов откат идёт, только если формат сейва в обеих сборках один и тот же.
 *
 *   node tools/rollback-dist.mjs [--force] [--files-only] [--root=папка]
 *   --files-only — только подменить файлы, без перезапуска
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { carryAssets, isBuild, readBuild, restoreInterrupted, swapWithPrevious } from './dist-store.mjs';

const args = process.argv.slice(2);
const ROOT = args.find((a) => a.startsWith('--root='))?.slice('--root='.length) ?? fileURLToPath(new URL('..', import.meta.url));
const LIVE = join(ROOT, 'dist');
const PREVIOUS = join(ROOT, 'dist.prev');

/** По чему видно, что в сейве появилось новое: запись, образец всех полей и финансы. */
const SAVE_FILES = ['src/features/gameSave.ts', 'src/features/saveRoundtrip.fixture.ts', 'src/features/financeStore.ts'];

/** Вывод git или null: нет git, нет такого коммита или файла. */
function git(...command) {
  try {
    return execFileSync('git', command, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).toString();
  } catch {
    return null;
  }
}

const versionAt = (commit) => {
  const source = commit && git('show', `${commit}:${SAVE_FILES[0]}`);
  return Number(source?.match(/export const SAVE_VERSION = (\d+)/)?.[1]) || null;
};
const isSame = (from, to, ...files) => git('diff', '--name-only', from, to, '--', ...files) === '';
const title = (build) => `${build.commit ?? 'без коммита'} от ${build.builtAt ?? 'неизвестного времени'}`;

/** Чем откат опасен для сохранений. null — формат тот же. */
function saveRisk(from, to) {
  const [current, target] = [versionAt(from.commit), versionAt(to.commit)];
  if (current === null || target === null) {
    return 'Сравнить формат сохранений не вышло: коммита одной из сборок нет в этой папке. Если он менялся, старая игра может записать партии без новых полей.';
  }
  if (target < current) {
    return `Версия сохранений в старой сборке меньше (${target} против ${current}). Кто играл после выкатки, сохраняться не сможет: сервер ответит «Игра обновилась» (SAVE_VERSION_OLDER). Партии останутся целы, играть дальше можно будет только после возврата новой сборки.`;
  }
  if (target === current && !isSame(to.commit, from.commit, ...SAVE_FILES)) {
    return `Формат сохранений менялся, а номер версии (${current}) — нет, и сервер старую игру не остановит. Она запишет партию без новых полей: то, что игроки получили в них после выкатки, пропадёт.`;
  }
  return null;
}

restoreInterrupted(ROOT);
if (!isBuild(PREVIOUS)) {
  console.error('rollback: прошлой сборки нет (dist.prev пуста). Вернуть игру можно только сборкой старого кода: git switch --detach <коммит> && npm run deploy:pm2');
  process.exit(1);
}

const [from, to] = [readBuild(LIVE), readBuild(PREVIOUS)];
console.log(`rollback: сейчас ${title(from)}\nrollback: вернётся ${title(to)}`);

const risk = saveRisk(from, to);
if (risk) {
  console.warn(`\nВНИМАНИЕ. ${risk}`);
  if (!args.includes('--force')) {
    console.error('\nОткат остановлен, ничего не изменено. Сначала снимите копию базы (pg_dump), затем повторите:\n  npm run deploy:rollback -- --force');
    process.exit(2);
  }
}

// Вкладки, открытые с отменяемой сборкой, ещё подгружают её файлы.
carryAssets(LIVE, PREVIOUS);
swapWithPrevious(ROOT);
console.log('\nrollback: прошлая сборка на месте, отменённая лежит в dist.prev. Передумали — запустите команду ещё раз.');

let failed = false;
if (!args.includes('--files-only')) {
  failed = spawnSync('npm', ['run', 'deploy:restart'], { cwd: ROOT, stdio: 'inherit' }).status !== 0;
}

console.log('\nВернулась только страница игры. Код сервера остался новым; если дело в нём:');
if (to.commit) {
  console.log(`  git switch --detach ${to.commit}`);
  if (!from.commit || !isSame(to.commit, from.commit, 'package-lock.json')) console.log('  npm ci');
  console.log('  pm2 restart mygame && npm run deploy:check');
  console.log('  git switch -        — вернуться к новому коду, когда он исправлен');
} else {
  console.log('  коммит прошлой сборки неизвестен — найдите его в git log по дате');
}
console.log('Базу откат не трогает.');
process.exit(failed ? 1 : 0);
