/**
 * applyGrantToSaveData — выдача ресурсов из админки (bigplan.md, пункт 9).
 *
 * Функция патчит JSON сохранения игрока. Тонкость, которую легко потерять при правках:
 * при загрузке игры `grid.buffers.base` ПЕРЕТИРАЕТ `resources[*].amount`, поэтому патчить
 * только `resources` бессмысленно — выдача исчезнет после первой же загрузки.
 */

import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { applyGrantToSaveData, buildGrantDeltas, queuedGrantMessage, readGrantReport } from './admin.js';

const D = (v) => new Decimal(v);

/** Минимальный сейв нужной формы. */
function makeSave(overrides = {}) {
  return {
    currency: { credits: '1000', researchPoints: '50', influence: '10' },
    resources: {
      ore: { amount: '100', max: '5000' },
      steel: { amount: '0', max: '1000' },
    },
    grid: {
      buffers: {
        base: { ore: '100', steel: '0' },
      },
    },
    ...overrides,
  };
}

describe('applyGrantToSaveData: валюта', () => {
  it('прибавляет к currency и сообщает before/after', () => {
    const r = applyGrantToSaveData(makeSave(), { deltas: { credits: D(500) } });
    expect(r.error).toBeUndefined();
    expect(r.data.currency.credits).toBe('1500');
    expect(r.applied['currency.credits']).toMatchObject({ before: '1000', after: '1500' });
  });

  it('не уводит валюту в минус', () => {
    const r = applyGrantToSaveData(makeSave(), { deltas: { credits: D(-99999) } });
    expect(r.data.currency.credits).toBe('0');
  });

  it('не мутирует переданный сейв', () => {
    const save = makeSave();
    applyGrantToSaveData(save, { deltas: { credits: D(500) } });
    expect(save.currency.credits).toBe('1000');
  });
});

describe('applyGrantToSaveData: ресурсы', () => {
  it('патчит И grid.buffers.base, И resources — иначе выдача не выживет загрузку', () => {
    const r = applyGrantToSaveData(makeSave(), { resourceDeltas: { ore: D(400) } });
    expect(r.data.grid.buffers.base.ore).toBe('500');
    expect(r.data.resources.ore.amount).toBe('500');
  });

  it('обрезает по вместимости склада и говорит об этом', () => {
    const r = applyGrantToSaveData(makeSave(), { resourceDeltas: { steel: D(999999) } });
    expect(r.data.grid.buffers.base.steel).toBe('1000');
    expect(r.clamped).toContain('steel');
  });

  it('излишек над уменьшенным лимитом выдача не срезает (аудит 12.2026, п. 122)', () => {
    const save = makeSave();
    save.grid.buffers.base.steel = '7000';
    const more = applyGrantToSaveData(save, { resourceDeltas: { steel: D(50) } });
    expect(more.data.grid.buffers.base.steel).toBe('7000');
    expect(more.clamped).toContain('steel');
    const less = applyGrantToSaveData(save, { resourceDeltas: { steel: D(-500) } });
    expect(less.data.grid.buffers.base.steel).toBe('6500');
    expect(less.clamped).toEqual([]);
  });

  it('честно отказывается, если в сейве нет grid.buffers.base', () => {
    const save = makeSave({ grid: {} });
    const r = applyGrantToSaveData(save, { resourceDeltas: { ore: D(100) } });
    expect(Object.keys(r.applied)).toHaveLength(0);
    expect(r.skipped[0].reason).toContain('grid.buffers.base');
  });

  it('пропускает неизвестный ресурс, а не создаёт его', () => {
    const r = applyGrantToSaveData(makeSave(), { resourceDeltas: { нетакого: D(100) } });
    expect(r.skipped.some((s) => s.field === 'resources.нетакого')).toBe(true);
  });
});

describe('applyGrantToSaveData: битые данные', () => {
  it('на не-объекте возвращает ошибку, а не падает', () => {
    expect(applyGrantToSaveData(null, { deltas: { credits: D(1) } }).error).toBe('SAVE_SHAPE_UNRECOGNIZED');
    expect(applyGrantToSaveData('строка', {}).error).toBe('SAVE_SHAPE_UNRECOGNIZED');
  });

  it('нераспознанное значение попадает в skipped, остальное применяется', () => {
    const save = makeSave();
    save.currency.credits = { что: 'то' };
    const r = applyGrantToSaveData(save, {
      deltas: { credits: D(100), influence: D(5) },
      resourceDeltas: {},
    });
    expect(r.skipped.some((s) => s.field === 'currency.credits')).toBe(true);
    expect(r.data.currency.influence).toBe('15');
  });
});

/**
 * ОЧЕРЕДЬ ВЫДАЧ (player_grants) — формат дельт.
 *
 * Клиент применяет их той же функцией, что и события realtime-канала
 * (src/core/systems/adminGrant.ts), а она понимает ТОЛЬКО плоские ключи с точкой. Разъедься
 * формат — выдача из очереди тихо попадёт в `unknown` и не начислится.
 */
describe('buildGrantDeltas', () => {
  it('складывает валюты и ресурсы в плоский словарь с точкой', () => {
    expect(buildGrantDeltas({ credits: D(500), influence: D(-5) }, { ore: D(100) })).toEqual({
      'currency.credits': '500',
      'currency.influence': '-5',
      'resources.ore': '100',
    });
  });

  it('на пустом запросе даёт пустой словарь, а не мусор', () => {
    expect(buildGrantDeltas({}, {})).toEqual({});
  });

  it('величины остаются строками break_eternity, а не числами', () => {
    const out = buildGrantDeltas({ credits: D('1e100') }, {});
    expect(typeof out['currency.credits']).toBe('string');
    expect(out['currency.credits']).toBe(D('1e100').toString());
  });
});

/** Аудит 12.2026, п. 138: в журнал попадает то, что начислилось, а не то, что просили. */
describe('readGrantReport', () => {
  const deltas = { 'currency.credits': '500', 'resources.ore': '10000' };
  const read = (outcome) => readGrantReport({ applied: ['7'], grants: { 7: outcome } }, '7', deltas);

  it('берёт фактические прибавки по полям самой выдачи', () => {
    expect(read({ applied: { 'currency.credits': '500', 'resources.ore': '200' }, clamped: ['ore'] })).toEqual({
      applied: { 'currency.credits': '500', 'resources.ore': '200' },
      clamped: ['ore'],
    });
  });

  it('посторонние поля и не числа в журнал не пускает', () => {
    const report = read({
      applied: { 'resources.ore': '<b>много</b>', 'currency.influence': '1e9', 'currency.credits': 5 },
      clamped: ['ore', 'ore', 'steel', { x: 1 }],
    });
    expect(report).toEqual({ applied: { 'currency.credits': null, 'resources.ore': null }, clamped: ['ore'] });
  });

  it('старая вкладка без отчёта — «неизвестно», а не «ноль»', () => {
    for (const report of [undefined, null, 'x', { applied: ['7'] }, { grants: { 8: { applied: {} } } }]) {
      expect(readGrantReport(report, '7', deltas)).toEqual({ applied: null, clamped: [] });
    }
  });
});

describe('queuedGrantMessage', () => {
  it('другая партия: «несколько секунд» не обещаем, даже если игрок в сети', () => {
    const text = queuedGrantMessage({ otherSlot: true, streamConnected: true });
    expect(text).toContain('другой партии');
    expect(text).not.toContain('секунд');
  });

  it('та же партия: в сети — сразу, не в сети — при входе', () => {
    expect(queuedGrantMessage({ otherSlot: false, streamConnected: true })).toContain('секунд');
    expect(queuedGrantMessage({ otherSlot: false, streamConnected: false })).toContain('откроет игру');
  });
});
