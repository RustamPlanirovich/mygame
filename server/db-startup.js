/**
 * Старт сервера рядом с занятой или ещё не поднятой базой (аудит 12.2026, пп. 2 и 178).
 *
 * Раньше любая заминка базы в первые секунды убивала процесс: без Postgres старт умирал за
 * 0,4 с, и pm2 после 16 таких смертей (секунд через десять) переставал пробовать — игра лежала
 * до ручного запуска. Теперь процесс ждёт сам, а не через перезапуски.
 */

import { describeError } from './error-detail.js';

/**
 * Коды, при которых повтор осмыслен: база недоступна, стартует, останавливается или таблица
 * занята. Неверный пароль, отсутствующая база и ошибка в SQL сюда не входят — ожидание их не
 * вылечит, и сервер обязан упасть сразу и с понятной причиной.
 */
const TRANSIENT_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ENOTFOUND',
  '57P01', '57P02', '57P03', // база останавливается или ещё поднимается
  '08000', '08001', '08003', '08004', '08006',
  '53300', // кончились соединения
  '55P03', '57014', '40P01', // таблица занята: lock_timeout, statement_timeout, deadlock
]);

export function isTransientDbError(e) {
  if (!e || typeof e !== 'object') return false;
  if (TRANSIENT_CODES.has(e.code)) return true;
  if (Array.isArray(e.errors) && e.errors.some(isTransientDbError)) return true;
  return /timeout exceeded when trying to connect|Connection terminated/i.test(String(e.message ?? ''));
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Выполняет шаг старта, повторяя его, пока база недоступна или таблица занята.
 * Шаг обязан быть идемпотентным — таковы все init*-функции (CREATE … IF NOT EXISTS).
 */
export async function startStep(
  label,
  step,
  { timeoutMs = 10 * 60_000, delayMs = 2_000, sleep = pause, now = Date.now, log = console.warn } = {}
) {
  const deadline = now() + timeoutMs;
  for (;;) {
    try {
      return await step();
    } catch (e) {
      if (!isTransientDbError(e) || now() >= deadline) throw e;
      log(`[start] ${label}: база недоступна или занята (${describeError(e)}), повтор через ${delayMs / 1000} с`);
      await sleep(delayMs);
    }
  }
}

const ADD_COLUMNS = /ALTER TABLE\s+(\w+)\s+(ADD COLUMN IF NOT EXISTS\b[^;]*)(?:;|$)/gi;
const COLUMN_NAME = /ADD COLUMN IF NOT EXISTS\s+(\w+)/gi;
/** В том же ALTER есть что-то ещё — такой запрос не трогаем. */
const OTHER_ACTION = /,\s*(?:DROP|ALTER|ADD(?!\s+COLUMN IF NOT EXISTS))\b/i;

/**
 * Убирает из SQL те ALTER TABLE … ADD COLUMN IF NOT EXISTS, у которых все колонки уже есть.
 * @param {string} sql
 * @param {(table: string, column: string) => boolean} hasColumn
 */
export function dropExistingColumns(sql, hasColumn) {
  return sql.replace(ADD_COLUMNS, (statement, table, actions) => {
    if (OTHER_ACTION.test(actions)) return statement;
    const columns = [...actions.matchAll(COLUMN_NAME)].map((m) => m[1]);
    return columns.every((c) => hasColumn(table, c)) ? '' : statement;
  });
}

/**
 * ПУЛ ДЛЯ ШАГОВ СТАРТА: ALTER TABLE … ADD COLUMN выполняется, только если колонки нет.
 *
 * ALTER TABLE берёт ACCESS EXCLUSIVE ещё до проверки IF NOT EXISTS и потому ждёт любого читателя
 * таблицы, а новые читатели встают в очередь за ним. pg_dump держит чтение всех таблиц до конца
 * дампа — перезапуск в это время умирал по statement_timeout раз за разом (аудит 12.2026, п. 178).
 *
 * Обёртка, а не правка каждого запроса: таких ALTER четыре десятка в девяти модулях, и новый
 * легко написать по старому образцу. SQL не меняется, схема на пустой базе создаётся как раньше.
 */
export function onlyMissingColumns(pool) {
  let known = null;
  const loadColumns = async () => {
    const { rows } = await pool.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = ANY(current_schemas(false))`
    );
    return new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  };

  const query = async (sql, ...rest) => {
    if (typeof sql !== 'string' || !/ADD COLUMN IF NOT EXISTS/i.test(sql)) return pool.query(sql, ...rest);
    // Список читается один раз: колонка, добавленная позже, просто выполнит свой ALTER как раньше.
    known ??= await loadColumns();
    const left = dropExistingColumns(sql, (t, c) => known.has(`${t.toLowerCase()}.${c.toLowerCase()}`));
    return left.trim() === '' ? { rows: [], rowCount: 0 } : pool.query(left, ...rest);
  };

  // Всё, кроме query, — свойства настоящего пула: модули берут у него и connect, и счётчики.
  return new Proxy(pool, {
    get(target, key) {
      if (key === 'query') return query;
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
