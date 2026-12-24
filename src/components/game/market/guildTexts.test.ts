/** Деньги гильдии словами: взнос спрашивает и называет сумму, роспуск — всё, что пропадёт (bigplan 73). */
import { describe, expect, it } from 'vitest';
import type { GuildBoostsDTO } from '../../../core/gameTypes.market';
import { checkDeposit, depositQuestion, disbandMessage, freeVaultCredits, leaveMessage, treasuryShortage } from './guildTexts';

const HOUR = 3_600_000;
const NOW = 1_000_000;

const boosts = (active: Partial<GuildBoostsDTO['active'][number]>[]): GuildBoostsDTO => ({
  serverNow: NOW, slots: 2, activeMembers: 2, hours: 24, maxHours: 72, offers: [], log: [],
  active: active.map((b) => ({ kind: 'production', strength: 4, startsAt: 0, endsAt: NOW + 5 * HOUR, forMe: true, ...b })),
});

describe('Взнос в казну', () => {
  it('сумма больше сейфа не проходит и сказано, сколько не хватает', () => {
    expect(checkDeposit('500', '465')).toEqual({ amount: null, problem: 'В сейфе биржи не хватает 35 ₡.' });
    expect(checkDeposit('465', '465')).toEqual({ amount: '465', problem: null });
    expect(checkDeposit('12,5', '465').amount).toBe('12.5');
  });

  it('пустое поле — не ошибка, буквы и ноль — ошибка', () => {
    expect(checkDeposit('  ', '465')).toEqual({ amount: null, problem: null });
    for (const bad of ['abc', '0', '-5', '1e9']) {
      const check = checkDeposit(bad, '465');
      expect([bad, check.amount, !!check.problem]).toEqual([bad, null, true]);
    }
  });

  it('пока сейф не загружен, форма не говорит «не хватает»: решит сервер', () => {
    const credits = { resource: '__credits__', available: '0', locked: '0' } as never;
    expect(checkDeposit('500', freeVaultCredits(credits, 0))).toEqual({ amount: '500', problem: null });
    expect(checkDeposit('500', freeVaultCredits(credits, 5)).amount).toBeNull();
  });

  it('вопрос называет точную сумму, гильдию и то, что деньги не вернуть', () => {
    const question = depositQuestion('100000', 'Дальняя связь');
    expect(question.title.replace(/\s/g, ' ')).toBe('Внести 100 000 ₡ в казну «Дальняя связь»?');
    expect(question.message).toContain('Вернуть взнос нельзя');
  });
});

describe('Что пропадёт', () => {
  it('роспуск называет казну и действующие усиления с остатком срока', () => {
    const text = disbandMessage('150000', boosts([{}, { endsAt: NOW + 29 * HOUR }, { kind: 'fee', forMe: false }, { kind: 'research', endsAt: NOW }]), NOW);
    expect(text).toContain('150');
    expect(text).toContain('«Общая смена» (ещё 1 д 5 ч), «Торговая сеть» (ещё 5 ч 0 мин)');
    expect(text).not.toContain('Общий архив');
  });

  it('без усилений о них не говорится', () => {
    expect(disbandMessage('0', boosts([]), NOW)).not.toContain('усиления');
    expect(disbandMessage('0', null, NOW)).toContain('Отменить это нельзя');
  });

  it('уходящий теряет только то, что действовало на него', () => {
    expect(leaveMessage(boosts([{}, { kind: 'fee', forMe: false }]), NOW)).toContain('кончатся усиления: «Общая смена» (ещё 5 ч 0 мин).');
    expect(leaveMessage(boosts([{ forMe: false }]), NOW)).not.toContain('усиления');
  });
});

it('казна: сколько есть, сколько нужно и сколько не хватает', () => {
  expect(treasuryShortage('50', '100')).toBe('В казне 50 из 100 ₡ — не хватает 50 ₡');
  expect(treasuryShortage('100', '100')).toBeNull();
});
