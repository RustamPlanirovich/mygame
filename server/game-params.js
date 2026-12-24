/**
 * Параметры «Редактора игры», которые читает СЕРВЕР.
 *
 * Объявляет параметр клиент (src/core/constants/exchangeParams.ts): оттуда его берёт редактор.
 * Здесь — те же ключ, границы и значение по умолчанию, потому что решение принимает сервер, а код
 * из src он не загружает. Чтобы две записи не разошлись, их сверяет game-params.test.js.
 *
 * Правки лежат в tile_visuals_meta.tuning. Таблицу читает только tile-visuals.js и отдаёт сюда при
 * старте, при каждой публикации и при каждой выдаче конфигурации игрокам: внутри сделки на бирже
 * второе соединение брать нельзя (инвариант market.js), а значит, и ходить за параметром в базу.
 */

let overrides = {};
const params = new Map();

/** Новая таблица правок целиком. Не объект — правок нет. */
export function setServerTuning(tuning) {
  overrides = tuning && typeof tuning === 'object' ? tuning : {};
}

/** Число с границами: `get()` вернёт правку, прижатую к ним, или значение по умолчанию. */
export function serverNumber(key, { default: fallback, min, max }) {
  const param = {
    key,
    default: fallback,
    min,
    max,
    get() {
      const raw = overrides[key];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
      return Math.min(max, Math.max(min, raw));
    },
  };
  params.set(key, param);
  return param;
}

/** Всё, что объявлено на сервере, — для сверки с клиентом. */
export const listServerParams = () => [...params.values()];
