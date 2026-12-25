/**
 * Бонусы гильдии: пороги и лестница комиссии.
 *
 * Смысл этих тестов — не арифметика, а то, что список бонусов и реальные эффекты
 * считаются от ОДНИХ И ТЕХ ЖЕ порогов. Раньше расхождение и было багом: панель
 * показывала четыре бонуса, а рынок знал про два, причём один — по своему условию.
 */
import { describe, it, expect } from 'vitest';
import {
  GUILD_BONUS_LEVEL,
  GUILD_FEE,
  depositExperience,
  feePercentFor,
  getGuildBonuses,
  guildLevelExperience,
  hasGuildBonus,
  orderPriorityRank,
  GUILD_XP,
} from './guild-bonuses.js';
import { guildDepositXp } from '../src/core/systems/guildRules.ts';

it('«опыт +N» в вопросе о взносе — то же число, что начислит сервер (bigplan 77)', () => {
  for (const [before, amount] of [['0', '1000'], ['100000', '200000'], ['0', '100000'], ['999', '1'], ['1000000000', '5'], ['0.5', '12.25'], ['0', '8.5']]) {
    const after = String(Number(before) + Number(amount));
    expect([before, amount, guildDepositXp(before, amount, GUILD_XP.DEPOSIT.get())]).toEqual([before, amount, depositExperience(before, after)]);
  }
});

describe('пороги бонусов', () => {
  it('вне гильдии не действует ничего', () => {
    expect(getGuildBonuses(0)).toEqual([]);
    expect(hasGuildBonus(0, 'trade_fee_reduction')).toBe(false);
  });

  it('бонусы копятся по возрастанию уровня и не теряются', () => {
    expect(getGuildBonuses(1)).toEqual(['trade_fee_reduction']);
    expect(getGuildBonuses(4)).toEqual(['trade_fee_reduction', 'priority_orders']);
    expect(getGuildBonuses(10)).toEqual([
      'trade_fee_reduction',
      'priority_orders',
      'bulk_discount',
      'extended_order_time',
    ]);
  });

  it('каждый бонус включается ровно на своём уровне, не раньше', () => {
    for (const [bonus, level] of Object.entries(GUILD_BONUS_LEVEL)) {
      expect(hasGuildBonus(level - 1, bonus)).toBe(false);
      expect(hasGuildBonus(level, bonus)).toBe(true);
    }
  });

  it('неизвестный бонус не действует никогда', () => {
    expect(hasGuildBonus(10, 'free_credits')).toBe(false);
  });
});

describe('лестница комиссии', () => {
  it('база — 2 %, членство в гильдии — 1.5 %, VIP — 1 %', () => {
    expect(feePercentFor({})).toBe(GUILD_FEE.BASE_PERCENT);
    expect(feePercentFor({ guildLevel: 1 })).toBe(GUILD_FEE.MEMBER_PERCENT);
    expect(feePercentFor({ isVip: true })).toBe(GUILD_FEE.VIP_PERCENT);
  });

  it('VIP сильнее гильдии, но не складывается сам с собой', () => {
    expect(feePercentFor({ isVip: true, guildLevel: 10 })).toBe(GUILD_FEE.VIP_PERCENT);
  });

  it('оптовая скидка требует и объёма, и 5-го уровня', () => {
    expect(feePercentFor({ guildLevel: 4, isBulk: true })).toBe(GUILD_FEE.MEMBER_PERCENT);
    expect(feePercentFor({ guildLevel: 5, isBulk: false })).toBe(GUILD_FEE.MEMBER_PERCENT);
    expect(feePercentFor({ guildLevel: 5, isBulk: true })).toBe(1);
  });

  it('ставка не проваливается ниже минимума', () => {
    const lowest = feePercentFor({ isVip: true, guildLevel: 10, isBulk: true });
    expect(lowest).toBe(GUILD_FEE.MIN_PERCENT);
    expect(lowest).toBeGreaterThanOrEqual(GUILD_FEE.MIN_PERCENT);
  });

  it('все ставки — половинки: toUnits(percent, 2) не теряет знаков', () => {
    const cases = [
      feePercentFor({}),
      feePercentFor({ guildLevel: 1 }),
      feePercentFor({ isVip: true }),
      feePercentFor({ guildLevel: 5, isBulk: true }),
      feePercentFor({ isVip: true, guildLevel: 10, isBulk: true }),
    ];
    for (const percent of cases) {
      expect(Number(percent.toFixed(2))).toBe(percent);
    }
  });
});

describe('ранг в книге', () => {
  it('приоритет даёт только 3-й уровень и выше', () => {
    expect(orderPriorityRank(0)).toBe(0);
    expect(orderPriorityRank(2)).toBe(0);
    expect(orderPriorityRank(3)).toBe(1);
    expect(orderPriorityRank(10)).toBe(1);
  });
});

describe('опыт гильдии', () => {
  it('взнос даёт логарифм: миллиард лучше тысячи, но не в миллион раз', () => {
    const small = depositExperience('0', '1000');
    const huge = depositExperience('0', '1e9');
    expect(huge).toBeGreaterThan(small);
    expect(huge).toBeLessThan(small * 5);
  });

  it('абсурдный взнос не закрывает гильдию одним кликом', () => {
    // Именно этот сценарий ломал старую линейную шкалу: 1e30 давало 1e28 опыта.
    const absurd = depositExperience('0', '1e30');
    const toMaxLevel = guildLevelExperience(9);
    expect(absurd).toBeLessThan(toMaxLevel / 100);
  });

  it('мусор и ноль опыта не дают', () => {
    expect(depositExperience('0', '0')).toBe(0);
    expect(depositExperience('0', '-100')).toBe(0);
    expect(depositExperience('0', 'не число')).toBe(0);
    expect(depositExperience('0', undefined)).toBe(0);
    expect(depositExperience('1000', '10')).toBe(0);
  });

  it('много мелких взносов дают столько же, сколько один на ту же сумму (аудит 12.2026, п. 204)', () => {
    for (const [parts, step, start] of [[100, 10, 0], [1000, 1, 0], [7, 333.333333, 5000]]) {
      let treasury = start;
      let earned = 0;
      for (let i = 0; i < parts; i += 1) {
        earned += depositExperience(String(treasury), String(treasury + step));
        treasury += step;
      }
      expect(earned).toBe(depositExperience(String(start), String(treasury)));
    }
    expect(depositExperience('0', '1000')).toBe(6);
  });

  it('порог уровня растёт монотонно и достижим за разумное число сделок', () => {
    for (let level = 1; level < 10; level++) {
      expect(guildLevelExperience(level + 1)).toBeGreaterThan(guildLevelExperience(level));
    }
    // 10-й уровень: десяток игроков по два десятка сделок в день — месяцы, а не годы.
    expect(guildLevelExperience(9)).toBeLessThan(100_000);
  });
});
