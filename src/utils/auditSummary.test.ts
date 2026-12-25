import { describe, expect, it } from 'vitest';
import { auditSummary } from './auditSummary';
import '../core/systems/construction';
import { actionLabel, AUDIT_ACTIONS } from './adminFormat';

const serverFiles = import.meta.glob<string>('../../server/*.js', { query: '?raw', import: 'default', eager: true });

describe('журнал словами', () => {
  it('у каждого действия, которое пишет сервер, есть русское название', () => {
    const written = new Set<string>();
    for (const [file, code] of Object.entries(serverFiles)) {
      if (file.includes('.test.')) continue;
      for (const [, action] of code.matchAll(/audit\(req, '([a-z_.]+)'/g)) written.add(action);
      // Две записи идут прямо в таблицу, мимо общей функции.
      for (const [, action] of code.matchAll(/'(tiles\.update|player\.grant_applied)'/g)) written.add(action);
    }
    expect(written.size).toBeGreaterThan(20);
    expect([...written].filter((action) => actionLabel(action) === action)).toEqual([]);
    expect(AUDIT_ACTIONS.map((a) => a.value)).toEqual(expect.arrayContaining([...written]));
  });

  it('правка игры — что было и что стало', () => {
    const changes = { total: 1, list: [{ area: 'tuning' as const, key: 'construction.build_credit_multiplier', from: null, to: 2 }] };
    expect(auditSummary({ action: 'tiles.update', details: { changes } })).toBe('Цена всех зданий в кредитах: 1 → 2');
  });

  it('выдача в очередь — валюта, ресурс и причина', () => {
    const text = auditSummary({
      action: 'player.grant',
      details: { requested: { 'currency.credits': '1000', 'resources.steel': '-50' }, note: 'за найденную ошибку' },
    });
    expect(text).toMatch(/^Отправлено игроку/);
    expect(text).toContain('Причина: за найденную ошибку');
    expect(text.toLowerCase()).toContain('сталь');
    expect(text).not.toContain('steel');
  });

  it('смена роли и почты; о неизвестном действии молчит', () => {
    expect(auditSummary({ action: 'player.update', details: { role: { from: 'player', to: 'moderator' } } })).toMatch(/→ [Мм]одератор/);
    expect(auditSummary({ action: 'что-то.новое', details: { a: 1 } })).toBe('');
    expect(auditSummary({ action: 'player.ban', details: null })).toBe('');
  });
});
