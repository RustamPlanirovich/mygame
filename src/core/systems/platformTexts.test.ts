import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { PLATFORM_CREDIT_COST, platformRepairCost, platformUpgradeCost, repairOffers } from './platformCost';
import {
  autoTransportRule,
  newPlatformMessage,
  nextPlatformName,
  platformLossMessage,
  platformTrophyText,
  rememberLostPlatforms,
  removePlatformMessage,
  type NewPlatformFacts,
} from './platformTexts';
import type { LostPlatform } from '../gameTypes';

const facts = (patch: Partial<NewPlatformFacts['turret']> = {}): NewPlatformFacts => ({
  credits: 50_000,
  influence: 1000,
  firstWaveSeconds: 120,
  waveIntervalSeconds: 180,
  turret: {
    missing: {},
    missingCredits: D(0),
    buildSeconds: 45,
    ...patch,
  },
  turretsNeeded: 1,
});

const loss = (patch: Partial<LostPlatform> = {}): LostPlatform => ({
  id: 'p1',
  name: 'Платформа 1',
  galaxyId: 'galaxy_1_nebula_beginning',
  at: 1,
  turrets: 0,
  powered: true,
  ...patch,
});

describe('вопрос перед постройкой платформы (bigplan 71, А8)', () => {
  it('называет цену, срок первой волны и турель', () => {
    const text = newPlatformMessage(facts());
    expect(text).toContain('50.00K ₡ и 1.00K влияния');
    expect(text).toContain('через 2м 00с, дальше — каждые 3м 00с');
    expect(text).toContain('«Защитную Турель»');
    expect(text).toContain('На турель сейчас хватает');
    // Двенадцать строк никто не читал (bigplan 77).
    expect(text.split('\n')).toHaveLength(3);
  });

  it('сколько турелей понадобится, сказано до оплаты (bigplan 77)', () => {
    expect(newPlatformMessage(facts())).toContain('Одной турели с энергией здесь хватает');
    expect(newPlatformMessage({ ...facts(), turretsNeeded: 8 })).toContain('нужно турелей: 8');
    expect(newPlatformMessage({ ...facts(), turretsNeeded: null })).toContain('щиты и бронепластины');
  });

  it('говорит, чего не хватит на турель, и не обещает обратного', () => {
    const text = newPlatformMessage(facts({ missing: { computer: D(4) }, missingCredits: D(3000) }));
    expect(text).toContain('На турель не хватит: Компьютер 4, 3.00K ₡.');
    expect(text).not.toContain('сейчас хватает');
  });

  it('про резерв флота — прилетит ли он сам (bigplan 73)', () => {
    expect(newPlatformMessage({ ...facts(), reserve: { ships: 2, autoDefend: true } })).toContain('кораблей: 2 — к первой волне они вылетят сами');
    expect(newPlatformMessage({ ...facts(), reserve: { ships: 2, autoDefend: false } })).toContain('пришлите их на платформу сами');
    expect(newPlatformMessage({ ...facts(), reserve: { ships: 0, autoDefend: true } })).not.toContain('резерв');
  });
});

describe('имя новой платформы', () => {
  it('номер не повторяется ни у стоящих, ни у погибших', () => {
    const named = (...names: string[]) => names.map((name) => ({ name }));
    expect(nextPlatformName([], [])).toBe('Платформа 1');
    expect(nextPlatformName(named('Платформа 2'), [])).toBe('Платформа 3');
    expect(nextPlatformName(named('Платформа 1'), named('Платформа 4', 'Верфь'))).toBe('Платформа 5');
  });
});

describe('трофеи (bigplan 77)', () => {
  it('названа платформа и чем кончилась волна', () => {
    expect(platformTrophyText([{ name: 'Платформа 1', cleared: true }], 'Сталь +29').title).toContain('Платформа 1');
    expect(platformTrophyText([{ name: 'Платформа 1', cleared: true }], 'Сталь +29').title).toContain('волна отбита');
    expect(platformTrophyText([{ name: 'Платформа 1', cleared: false }], 'Сталь +29').title).not.toContain('отбита');
    expect(platformTrophyText([{ name: 'А', cleared: true }, { name: 'Б', cleared: true }], 'x').title).toContain('Платформы');
  });
});

describe('гибель платформы', () => {
  it('причина своя: нет турелей, нет энергии, не справились', () => {
    expect(platformLossMessage(loss())).toContain('Турелей на ней не было');
    expect(platformLossMessage(loss({ turrets: 2, powered: false }))).toContain('без энергии');
    expect(platformLossMessage(loss({ turrets: 2 }))).toContain('не хватило');
  });

  it('помнит пять последних, новые впереди', () => {
    const old = [1, 2, 3, 4, 5].map((n) => loss({ id: `old${n}` }));
    const kept = rememberLostPlatforms(old, [loss({ id: 'new' })]);
    expect(kept.map((l) => l.id)).toEqual(['new', 'old1', 'old2', 'old3', 'old4']);
  });
});

describe('цена ремонта платформы (bigplan 71, Б31)', () => {
  const damaged = {
    hp: D(58), maxHp: D(1000),
    armor: D(0), maxArmor: D(200),
    shieldHp: D(500), shieldMaxHp: D(500),
  };

  it('каждая часть — своя сумма, «всё» — их сложение', () => {
    expect(platformRepairCost(damaged, 'hull').toNumber()).toBe(9420);
    expect(platformRepairCost(damaged, 'armor').toNumber()).toBe(1000);
    expect(platformRepairCost(damaged, 'shield').toNumber()).toBe(0);
    expect(platformRepairCost(damaged, 'all').toNumber()).toBe(10_420);
  });

  it('щит больше запаса ремонт не удешевляет', () => {
    expect(platformRepairCost({ ...damaged, shieldHp: D(900) }, 'all').toNumber()).toBe(10_420);
  });
});

describe('что предложить на карточке (bigplan 73)', () => {
  const whole = { hp: D(1000), maxHp: D(1000), armor: D(200), maxArmor: D(200), shieldHp: D(500), shieldMaxHp: D(500) };

  it('цело — ничего, повреждена одна часть — одна кнопка, несколько — ещё и по частям', () => {
    expect(repairOffers(whole)).toBeNull();
    expect(repairOffers({ ...whole, hp: D(900) })).toMatchObject({ all: { type: 'all' }, parts: [] });
    const both = repairOffers({ ...whole, hp: D(900), armor: D(100) })!;
    expect(both.parts.map((p) => p.type)).toEqual(['hull', 'armor']);
    expect(both.all.cost.toNumber()).toBe(1500);
  });

  it('улучшение дорожает в полтора раза за уровень', () => {
    expect([0, 1, 2].map((level) => platformUpgradeCost('defense', level))).toEqual([10_000, 15_000, 22_500]);
    expect(platformUpgradeCost('mining', 0)).toBe(15_000);
    expect(platformUpgradeCost('storage', 0)).toBe(8000);
  });
});

describe('остальные тексты', () => {
  it('удаление называет, сколько зданий пропадёт', () => {
    expect(removePlatformMessage(7)).toContain('зданий — 7');
    expect(removePlatformMessage(0)).not.toContain('зданий');
  });

  it('правило вывоза пересказывает числа из параметров', () => {
    const text = autoTransportRule(0.1, 0.5);
    expect(text).toContain('сверх 50%');
    expect(text).toContain('0.1');
    expect(PLATFORM_CREDIT_COST.get()).toBe(50_000);
  });
});
