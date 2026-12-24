import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { PLATFORM_CREDIT_COST, platformRepairCost } from './platformCost';
import {
  autoTransportRule,
  newPlatformMessage,
  platformLossMessage,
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
    cost: { steel: D(400), computer: D(4) },
    credits: D(8000),
    missing: {},
    missingCredits: D(0),
    buildSeconds: 45,
    ...patch,
  },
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
    expect(text).toContain('Сталь 400');
    expect(text).toContain('На турель сейчас хватает');
  });

  it('говорит, чего не хватит на турель, и не обещает обратного', () => {
    const text = newPlatformMessage(facts({ missing: { computer: D(4) }, missingCredits: D(3000) }));
    expect(text).toContain('На турель не хватит: Компьютер');
    expect(text).toContain('кредиты 3');
    expect(text).not.toContain('сейчас хватает');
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
