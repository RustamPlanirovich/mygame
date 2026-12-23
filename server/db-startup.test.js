/**
 * Старт рядом с недоступной или занятой базой (аудит 12.2026, пп. 2 и 178).
 */
import { describe, expect, it, vi } from 'vitest';
import { dropExistingColumns, isTransientDbError, onlyMissingColumns, startStep } from './db-startup.js';

const error = (code, message = '') => Object.assign(new Error(message), { code });

describe('startStep', () => {
  const quiet = { log: () => {}, sleep: async () => {} };

  it('ждёт, пока база поднимется, вместо падения', async () => {
    const step = vi.fn()
      .mockRejectedValueOnce(error('ECONNREFUSED'))
      .mockRejectedValueOnce(error('57P03', 'the database system is starting up'))
      .mockResolvedValueOnce('готово');
    expect(await startStep('схема', step, quiet)).toBe('готово');
    expect(step).toHaveBeenCalledTimes(3);
  });

  it('ошибку настройки не повторяет: ожидание её не вылечит', async () => {
    for (const code of ['28P01', '3D000', '42601']) {
      const step = vi.fn().mockRejectedValue(error(code));
      await expect(startStep('схема', step, quiet)).rejects.toMatchObject({ code });
      expect(step).toHaveBeenCalledTimes(1);
    }
  });

  it('ждёт не бесконечно', async () => {
    let clock = 0;
    const step = vi.fn().mockRejectedValue(error('ECONNREFUSED'));
    const options = { ...quiet, now: () => clock, sleep: async (ms) => { clock += ms; }, timeoutMs: 10_000, delayMs: 2_000 };
    await expect(startStep('схема', step, options)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    expect(step).toHaveBeenCalledTimes(6);
  });

  it('узнаёт отказ подключения по всем адресам и обрыв без кода', () => {
    expect(isTransientDbError(new AggregateError([error('ECONNREFUSED'), error('ECONNREFUSED')]))).toBe(true);
    expect(isTransientDbError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isTransientDbError(new Error('syntax error'))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
  });
});

describe('ALTER только для недостающих колонок', () => {
  const has = (existing) => (table, column) => existing.includes(`${table}.${column}`);

  it('убирает готовые ALTER и оставляет остальной SQL', () => {
    const sql = `
      ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'player';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS notes TEXT;
      CREATE INDEX IF NOT EXISTS i ON users(role);`;
    const left = dropExistingColumns(sql, has(['users.role']));
    expect(left).not.toContain('role TEXT');
    expect(left).toContain('ADD COLUMN IF NOT EXISTS notes TEXT;');
    expect(left).toContain('CREATE INDEX');
  });

  it('список колонок в одном ALTER: выполняется целиком, если не хватает хоть одной', () => {
    const sql = 'ALTER TABLE t ADD COLUMN IF NOT EXISTS a NUMERIC(10, 2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS b TEXT';
    expect(dropExistingColumns(sql, has(['t.a']))).toBe(sql);
    expect(dropExistingColumns(sql, has(['t.a', 't.b']))).toBe('');
  });

  it('ALTER с другим действием не трогает', () => {
    for (const action of ['ALTER COLUMN a DROP DEFAULT', 'ADD CONSTRAINT c CHECK (a > 0)', 'DROP COLUMN b']) {
      const sql = `ALTER TABLE t ADD COLUMN IF NOT EXISTS a TEXT, ${action};`;
      expect(dropExistingColumns(sql, has(['t.a']))).toBe(sql);
    }
  });

  it('обёртка не шлёт пустой запрос и не вмешивается в остальные', async () => {
    const sent = [];
    const pool = {
      totalCount: 7,
      async query(sql, params) {
        sent.push([sql.trim(), params]);
        return { rows: sql.includes('information_schema') ? [{ table_name: 'users', column_name: 'role' }] : [], rowCount: 1 };
      },
    };
    const wrapped = onlyMissingColumns(pool);
    expect(await wrapped.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT;')).toEqual({ rows: [], rowCount: 0 });
    await wrapped.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS notes TEXT;');
    await wrapped.query('SELECT $1', [1]);
    expect(sent.slice(1)).toEqual([['ALTER TABLE users ADD COLUMN IF NOT EXISTS notes TEXT;', undefined], ['SELECT $1', [1]]]);
    expect(wrapped.totalCount).toBe(7);
  });
});
