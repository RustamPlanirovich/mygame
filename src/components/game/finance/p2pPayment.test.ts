import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { p2pPaidText, payP2PLoanFromVault } from './p2pPayment';
import { D } from '../../../core/math/format';

const loan = { id: 'loan-1', remainingBalance: '1050.5' };

function deps(available: string | null, success = true) {
  const calls: string[] = [];
  return {
    calls,
    refreshVault: vi.fn(async () => { calls.push('сейф'); }),
    vaultAvailable: () => available,
    pay: vi.fn(async (_id: string, amount: string) => {
      calls.push(`платёж ${amount}`);
      return success ? { success } : { success, error: 'Биржа занята.' };
    }),
  };
}

describe('Платёж по P2P-займу (аудит 12.2026, п. 33)', () => {
  it('сначала узнаёт остаток сейфа, потом платит один раз и обновляет остаток', async () => {
    const d = deps('2000');
    const result = await payP2PLoanFromVault(loan, '500', d);
    expect(result).toMatchObject({ ok: true });
    expect(d.calls).toEqual(['сейф', 'платёж 500', 'сейф']);
  });

  it('денег в сейфе нет — запрос не уходит, игроку названы обе суммы', async () => {
    const d = deps('100');
    const result = await payP2PLoanFromVault(loan, '500', d);
    expect(d.pay).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/сейфе биржи 100.*500/) });
  });

  it('сумма больше долга: проверяется и показывается остаток долга, а не введённое', async () => {
    const result = await payP2PLoanFromVault(loan, '999999', deps('1100'));
    expect(result.ok && result.paid.toString()).toBe('1050.5');
  });

  it('закрытый заём назван закрытым — с залогом и репутацией, частичный — с остатком (bigplan 73)', async () => {
    const whole = p2pPaidText({ remainingBalance: '300', collateralCredits: '200' }, D(300));
    expect(whole).toMatch(/^Заём закрыт: возвращено 300.* Залог 200.* свободен.*Репутация заёмщика выросла\.$/);
    expect(p2pPaidText({ remainingBalance: '300' }, D(300))).not.toContain('Залог');
    expect(p2pPaidText({ remainingBalance: '300', collateralCredits: '200' }, D(100))).toMatch(/осталось вернуть 200/);
    const paid = await payP2PLoanFromVault(loan, '999999', deps('1100'));
    expect(paid.ok && paid.message).toContain('Заём закрыт');
  });

  it('остаток неизвестен — решает сервер, его отказ виден игроку', async () => {
    const d = deps(null, false);
    expect(await payP2PLoanFromVault(loan, '500', d)).toEqual({ ok: false, error: 'Биржа занята.' });
    expect(d.pay).toHaveBeenCalledTimes(1);
  });

  it('пустая и отрицательная сумма не отправляются', async () => {
    for (const amount of ['', '0', '-5']) {
      const d = deps('2000');
      expect((await payP2PLoanFromVault(loan, amount, d)).ok).toBe(false);
      expect(d.calls).toEqual([]);
    }
  });

  it('карточка займа не трогает кредиты колонии', () => {
    const source = readFileSync(new URL('./LoanManager.tsx', import.meta.url), 'utf8');
    expect(source).toContain('payP2PLoanFromVault');
    expect(source).not.toMatch(/useGameStore|currency\.credits/);
  });
});
