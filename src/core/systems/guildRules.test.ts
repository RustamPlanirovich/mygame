/** Правила гильдии словами: всё — из чисел сервера (bigplan 77). */
import { describe, expect, it } from 'vitest';
import type { GuildRulesDTO } from '../gameTypes.market';
import { boostPowerText, boostSlotsText, guildOffers, levelGains, perkTexts } from './guildRules';

const rules: GuildRulesDTO = {
  fee: { base: 2, member: 1.5, bulkOff: 0.5, bulkFrom: 100_000 },
  tradeXp: 5, depositXp: 2, kickHours: 24,
  levels: [
    { level: 1, experience: 0, seats: 10, opens: ['trade_fee_reduction'] },
    { level: 2, experience: 1000, seats: 15, opens: [] },
    { level: 3, experience: 4000, seats: 20, opens: ['priority_orders'] },
    { level: 4, experience: 9000, seats: 21, opens: ['second_boost'] },
    { level: 5, experience: 16000, seats: 21, opens: ['bulk_discount'] },
  ],
  boosts: {
    enabled: true, hours: 24, activeDays: 7, priceGrowth: 1.5, secondLevel: 4, thirdLevel: 8,
    kinds: { production: { perMember: 2, limit: 10 }, research: { perMember: 3, limit: 15 }, fee: { flat: 0.5 } },
  },
};
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('уровни', () => {
  it('прибавка — против прошлого уровня: места и то, что открывается', () => {
    expect(levelGains(rules, 2)).toEqual(['+5 мест']);
    expect(levelGains(rules, 3)).toEqual(['+5 мест', 'ваши заявки исполняются первыми']);
    expect(levelGains(rules, 4)).toEqual(['+1 место', 'второе усиление сразу']);
    expect(levelGains(rules, 5).map(plain)).toEqual(['комиссия на 0,5 п. п. ниже для заявок от 100 000 ₡']);
    expect(levelGains(rules, 6)).toEqual([]);
  });

  it('незнакомый бонус новой версии сервера на экран не выходит', () => {
    expect(perkTexts(['trade_fee_reduction', 'moon_base' as never], rules)).toEqual(['комиссия биржи 1,5% вместо 2%']);
  });
});

describe('усиления', () => {
  it('сколько сразу и когда станет больше', () => {
    expect(boostSlotsText(rules.boosts, 1)).toBe('Сейчас можно одно усиление сразу. Второе — с 4 уровня, третье — с 8.');
    expect(boostSlotsText(rules.boosts, 4)).toBe('Сейчас можно два усиления сразу. Третье — с 8 уровня.');
    expect(boostSlotsText(rules.boosts, 8)).toBe('Сейчас можно три усиления сразу.');
  });

  it('сила: сколько даёт каждый активный и где предел', () => {
    expect(boostPowerText(rules.boosts, 2)).toBe(
      'Сила — от числа активных за неделю: сейчас 2. Каждый даёт: выпуск +2% (предел 10%), исследования +3% (предел 15%).',
    );
    expect(boostPowerText({ ...rules.boosts, activeDays: 3 }, 1)).toContain('за 3 дн.: сейчас 1');
  });
});

it('зачем вступать: числа — из правил, а без усилений о них ни слова', () => {
  expect(guildOffers(rules)[0]).toBe('Сразу: комиссия биржи 1,5% вместо 2%.');
  expect(guildOffers(rules)[1]).toContain('усиления на сутки для всех');
  expect(guildOffers({ ...rules, boosts: { ...rules.boosts, enabled: false } })).toHaveLength(1);
});
