/**
 * Прежний объект вместо равной ему копии (аудит 12.2026, п. 173).
 *
 * Zustand будит подписчика при смене ССЫЛКИ. Шаг игры собирает демонов, бой и галактики заново,
 * и спокойная база без платформ десять раз в секунду перерисовывала шапку, раздел «Оборона» и
 * инспектор ради тех же самых чисел. Сборку оставляем как есть — она проще условий на каждое
 * поле, — а в стор отдаём прежний объект, если новый ничем от него не отличается.
 *
 * Сравнение поверхностное: массив и вложенный объект равны только самим себе. Их сохранность
 * решает место сборки — оно знает, что внутри; глубокий обход здесь стоил бы дороже перерисовки.
 */

import Decimal from 'break_eternity.js';

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (a instanceof Decimal && b instanceof Decimal && a.eq(b));

export function keepReference<T extends object>(prev: T, next: T): T {
  if (prev === next) return prev;
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  for (const key in b) if (!same(a[key], b[key])) return next;
  // Поле могло исчезнуть: без обратного прохода потерянный ключ читался бы как «ничего не изменилось».
  for (const key in a) if (!(key in b)) return next;
  return prev;
}
