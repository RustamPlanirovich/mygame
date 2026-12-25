/**
 * ЧТО ИЗМЕНИЛА ПРАВКА ИГРЫ (bigplan 77).
 *
 * История и журнал хранили только счётчики: «правок: 0» после изменённого числа и `tiles.update` без единого слова, что
 * именно стало другим. Сервер не знает ни названий параметров, ни их значений в коде — их объявляет клиент, — поэтому
 * здесь остаётся список «ключ: было → стало», а словами его пишет админка. null — «как в коде».
 */

/** Полный возврат набора меняет сотни ключей: в журнал и в список они целиком не нужны. */
export const MAX_CHANGES = 200;
const MAX_TEXT = 200;

const short = (value) =>
  typeof value === 'string' && value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value ?? null;

/** Одинаковы ли два значения. Числа тайлов лежат в REAL: после базы 0.1234567891 — уже другое число. */
function same(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.fround(a) === Math.fround(b);
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key] ?? null, b[key] ?? null));
  }
  return a === b;
}

function diff(area, before, after) {
  const out = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const from = before[key] ?? null;
    const to = after[key] ?? null;
    if (!same(from, to)) out.push({ area, key, from: short(from), to: short(to) });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * @param {{entries: object, tuning: object}} before действовало
 * @param {{entries: object, tuning: object}} after сохраняют
 * @returns {{total: number, list: Array<{area: 'tuning'|'tile', key: string, from: any, to: any}>}}
 */
export function configChanges(before, after) {
  const all = [
    ...diff('tuning', before.tuning ?? {}, after.tuning ?? {}),
    ...diff('tile', before.entries ?? {}, after.entries ?? {}),
  ];
  return { total: all.length, list: all.slice(0, MAX_CHANGES) };
}
