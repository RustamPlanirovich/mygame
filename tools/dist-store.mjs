/**
 * Сборки игры на диске: рабочая, прошлая и готовящаяся (аудит 12.2026, пп. 8 и 177).
 *
 *   dist       sourcemaps        — раздаётся игрокам
 *   dist.prev  sourcemaps.prev   — прошлая, для `npm run deploy:rollback`
 *   dist.next  sourcemaps.next   — собирается (tools/build.mjs)
 *
 * Прошлая хранится одна: сборка с картами — около 20 МБ, а места на сервере мало. Файлы, которые
 * держатся ради открытых вкладок, лежат в обеих папках жёсткими ссылками и второй раз места не
 * занимают.
 *
 * Папки подменяются переименованием: в пределах одного диска это операция ядра, и окно, когда dist
 * нет на месте, — доли миллисекунды. Обрыв ровно в нём исправляет restoreInterrupted.
 */
import { copyFileSync, existsSync, linkSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RETIRED_LIST = '.retired-assets.json';
const RETIRED_DAYS = 7;

export const isBuild = (dir) => existsSync(join(dir, 'index.html'));
const remove = (dir) => rmSync(dir, { recursive: true, force: true });

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** build.json: коммит и время сборки. Папки или файла нет — пустой объект. */
export const readBuild = (dir) => readJson(join(dir, 'build.json'));

/**
 * Кладёт в сборку `to` файлы сборки `from`, которых в ней нет: вкладка, открытая с `from`,
 * подгружает окна по именам своей сборки. Возвращает, сколько файлов держится таким образом.
 */
export function carryAssets(from, to, now = Date.now()) {
  const source = join(from, 'assets');
  const target = join(to, 'assets');
  if (!existsSync(source) || !existsSync(target)) return 0;

  const since = readJson(join(from, RETIRED_LIST));
  const retired = readJson(join(to, RETIRED_LIST));
  for (const file of readdirSync(source)) {
    if (existsSync(join(target, file))) continue; // файл есть и в этой сборке
    // Нет в списке — выбыл сейчас. По дате самого файла этого не узнать.
    const retiredAt = since[file] ?? now;
    if (now - retiredAt > RETIRED_DAYS * 24 * 60 * 60 * 1000) continue;
    try {
      linkSync(join(source, file), join(target, file)); // жёсткая ссылка: без копирования мегабайтов
    } catch {
      copyFileSync(join(source, file), join(target, file));
    }
    retired[file] = retiredAt;
  }
  writeFileSync(join(to, RETIRED_LIST), JSON.stringify(retired));
  return Object.keys(retired).length;
}

/** Прошлый запуск оборвался между двумя переименованиями: возвращает папку на место. */
export function restoreInterrupted(root) {
  for (const name of ['dist', 'sourcemaps']) {
    const live = join(root, name);
    const parked = join(root, `${name}.old`);
    if (existsSync(live)) remove(parked);
    else if (existsSync(parked)) renameSync(parked, live);
  }
}

/**
 * next → рабочая, рабочая → прошлая.
 *
 * keepPrevious: рабочая сборка в прошлые не идёт. Нужно, когда пересобирают тот же коммит: иначе
 * повторная попытка неудачной выкатки вытеснила бы последнюю исправную сборку точно такой же.
 */
export function promoteNext(root, { keepPrevious = false } = {}) {
  for (const name of ['dist', 'sourcemaps']) {
    const [live, next, previous, parked] = ['', '.next', '.prev', '.old'].map((suffix) => join(root, name + suffix));
    if (existsSync(live)) renameSync(live, parked);
    if (existsSync(next)) renameSync(next, live);
    if (!existsSync(parked)) continue;
    if (keepPrevious) {
      remove(parked);
    } else {
      remove(previous);
      renameSync(parked, previous);
    }
  }
}

/** Меняет рабочую и прошлую сборки местами: повторный вызов возвращает всё обратно. */
export function swapWithPrevious(root) {
  for (const name of ['dist', 'sourcemaps']) {
    const [live, previous, parked] = ['', '.prev', '.old'].map((suffix) => join(root, name + suffix));
    if (existsSync(live)) renameSync(live, parked);
    if (existsSync(previous)) renameSync(previous, live);
    if (existsSync(parked)) renameSync(parked, previous);
  }
}

/** Убирает недособранное. */
export function discardNext(root) {
  for (const name of ['dist.next', 'sourcemaps.next']) remove(join(root, name));
}
