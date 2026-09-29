/**
 * Подпрограммы за мастерство (Scens/19, этап 5): открываются счётчиками ручных действий,
 * старый сейв без счётчиков ничего не открывает и ничего не ломает.
 */
import { describe, expect, it } from 'vitest';
import { DEMON_MASTERY, EMPTY_MASTERY, bumpMastery, demonMasteryProgress, isDemonMastered } from './demonMastery';
import { DEMON_DEFS } from '../constants/progression';

const stats = (over: Partial<typeof EMPTY_MASTERY> = {}, sessionsCount = 1) => ({
  sessionsCount,
  mastery: { ...EMPTY_MASTERY, ...over },
});

describe('мастерство подпрограмм', () => {
  it('у каждой подпрограммы есть требование', () => {
    for (const id of Object.keys(DEMON_DEFS)) expect(DEMON_MASTERY[id as keyof typeof DEMON_MASTERY]).toBeDefined();
  });

  it('две продажи — Брокер закрыт, три — открыт', () => {
    expect(isDemonMastered('smart_broker', stats({ manualSales: 2 }))).toBe(false);
    expect(demonMasteryProgress('smart_broker', stats({ manualSales: 2 }))).toMatchObject({ have: 2, need: 3, done: false });
    expect(isDemonMastered('smart_broker', stats({ manualSales: 3 }))).toBe(true);
  });

  it('Ночная смена — по числу сессий, а не по ручным действиям', () => {
    expect(isDemonMastered('night_shift', stats({}, 1))).toBe(false);
    expect(isDemonMastered('night_shift', stats({}, 2))).toBe(true);
  });

  it('старый сейв без счётчиков: всё закрыто, ничего не падает', () => {
    expect(isDemonMastered('geologist', { sessionsCount: 5 })).toBe(false);
    expect(demonMasteryProgress('geologist', { sessionsCount: 5 }).have).toBe(0);
  });

  it('bumpMastery считает и не трогает объект без изменения', () => {
    const s = stats();
    expect(bumpMastery(s, 'minersPlaced', 0)).toBe(s);
    const next = bumpMastery(bumpMastery(s, 'minersPlaced'), 'minersPlaced', 2);
    expect(next.mastery.minersPlaced).toBe(3);
    expect(s.mastery.minersPlaced).toBe(0);
  });
});
