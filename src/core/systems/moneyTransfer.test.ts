import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { MONEY_PLACES, moveBetween, runTransfer, transferLimit, transferRefusal, type MoneyFacts, type MoneyPlace, type TransferDeps } from './moneyTransfer';

const facts = (patch: Partial<MoneyFacts> = {}): MoneyFacts => ({
  cash: D(1000),
  account: D(500),
  savings: D(300),
  pledged: D(0),
  vault: D(200),
  debt: D(0),
  sandbox: false,
  vaultWaiting: false,
  ...patch,
});
const max = (from: MoneyPlace, to: MoneyPlace, patch?: Partial<MoneyFacts>) => transferLimit(from, to, facts(patch)).max.toNumber();
const refusal = (from: MoneyPlace, to: MoneyPlace, amount: number, patch?: Partial<MoneyFacts>) =>
  transferRefusal(from, to, D(amount), facts(patch));

describe('окно «Перевести» (bigplan 73)', () => {
  it('из любого места в любое — весь остаток, если ничего не мешает', () => {
    const own: Record<MoneyPlace, number> = { cash: 1000, account: 500, savings: 300, vault: 200 };
    for (const from of MONEY_PLACES)
      for (const to of MONEY_PLACES) {
        expect(max(from, to)).toBe(from === to ? 0 : own[from]);
        if (from !== to) expect(refusal(from, to, own[from])).toBeNull();
        if (from !== to) expect(refusal(from, to, own[from] + 1)).toContain('Можно до');
      }
  });

  it('залог по кредиту с вклада не снимается', () => {
    expect(max('savings', 'cash', { pledged: D(250) })).toBe(50);
    expect(refusal('savings', 'cash', 100, { pledged: D(250) })).toContain('залог');
    expect(max('savings', 'cash', { pledged: D(400) })).toBe(0);
  });

  it('заёмное в сейф не вносится — ни из кассы, ни в обход через счёт и вклад', () => {
    expect(max('cash', 'vault', { debt: D(600) })).toBe(400);
    expect(refusal('cash', 'vault', 500, { debt: D(600) })).toContain('заёмное в сейф не вносится');
    // Кассы хватает вернуть долг — деньги со счёта и вклада свои.
    expect(max('account', 'vault', { debt: D(1000) })).toBe(500);
    // Не хватает: сколько ни принеси в кассу, всё нужно банку.
    expect(max('account', 'vault', { debt: D(1001) })).toBe(0);
    expect(refusal('savings', 'vault', 10, { debt: D(5000) })).toContain('Погасите кредит');
    // Забирать из сейфа долг не мешает.
    expect(max('vault', 'cash', { debt: D(5000) })).toBe(200);
  });

  it('песочница в сейф не вносит, но забрать своё можно', () => {
    for (const from of ['cash', 'account', 'savings'] as const) expect(max(from, 'vault', { sandbox: true })).toBe(0);
    expect(max('vault', 'account', { sandbox: true })).toBe(200);
    // Партия из файла другой игры — так же: внести нельзя ниоткуда, забрать своё можно (bigplan 77).
    for (const from of ['cash', 'account', 'savings'] as const) expect(refusal(from, 'vault', 1, { fromFile: true })).toContain('из файла другой игры');
    expect(max('vault', 'cash', { fromFile: true })).toBe(200);
    expect(max('cash', 'savings', { sandbox: true })).toBe(1000);
  });

  it('пока сейф молчит или ждёт ответа, перевод через него закрыт, а банк работает', () => {
    for (const patch of [{ vault: null }, { vaultWaiting: true }]) {
      expect(max('cash', 'vault', patch)).toBe(0);
      expect(max('vault', 'cash', patch)).toBe(0);
      expect(max('cash', 'account', patch)).toBe(1000);
    }
  });

  it('пустая сумма и пустое место — разные подсказки', () => {
    expect(refusal('cash', 'account', 0)).toBe('Укажите сумму.');
    expect(refusal('account', 'cash', 5, { account: D(0) })).toContain('переводить нечего');
  });

  it('сумма трёх мест не меняется', () => {
    const next = moveBetween(facts(), 'cash', 'savings', D(700));
    expect([next.cash.toNumber(), next.account.toNumber(), next.savings.toNumber()]).toEqual([300, 500, 1000]);
  });
});

describe('перевод через сейф: деньги не теряются на полпути (bigplan 73)', () => {
  /** Настоящие остатки: проверяется не порядок вызовов, а то, что сумма всех мест сходится. */
  function bench(vault: { deposit?: 'refuse' | 'pending'; withdraw?: 'refuse' | 'pending'; spendCash?: boolean } = {}) {
    const money = { cash: D(100), account: D(200), savings: D(300), vault: D(400) };
    const step = (mode: 'refuse' | 'pending' | undefined, apply: () => void) => {
      if (mode) return Promise.resolve({ ok: false, pending: mode === 'pending', message: mode === 'pending' ? 'Ждём ответа.' : 'Сервер отказал.' });
      apply();
      return Promise.resolve({ ok: true });
    };
    const deps: TransferDeps = {
      move: (from, to, amount) => {
        if (money[from].lt(amount) || (from === 'cash' && vault.spendCash === false)) return { success: false, error: 'касса отказала.' };
        Object.assign(money, moveBetween(money, from, to, amount));
        return { success: true };
      },
      deposit: (a) => step(vault.deposit, () => { money.cash = money.cash.sub(a); money.vault = money.vault.add(a); }),
      withdraw: (a) => step(vault.withdraw, () => { money.vault = money.vault.sub(a); money.cash = money.cash.add(a); }),
      vaultAmount: (a) => a.toFixed(6),
    };
    const now = () => [money.cash, money.account, money.savings, money.vault].map((v) => v.toNumber());
    return { deps, now };
  }

  it('все двенадцать путей проходят и сохраняют сумму', async () => {
    const order: MoneyPlace[] = ['cash', 'account', 'savings', 'vault'];
    for (const from of order)
      for (const to of order) {
        if (from === to) continue;
        const { deps, now } = bench();
        expect((await runTransfer(from, to, D(50), deps)).state).toBe('done');
        const want = [100, 200, 300, 400];
        want[order.indexOf(from)] -= 50;
        want[order.indexOf(to)] += 50;
        expect(now()).toEqual(want);
      }
  });

  it('сейф отказал в переводе со счёта — деньги в кассе, и об этом сказано', async () => {
    const { deps, now } = bench({ deposit: 'refuse' });
    const result = await runTransfer('account', 'vault', D(150), deps);
    expect(result.state).toBe('partial');
    expect(result.message).toContain('150 ₡ теперь в кассе базы');
    expect(now()).toEqual([250, 50, 300, 400]);
  });

  it('сейф отказал в переводе из кассы — не изменилось ничего', async () => {
    const { deps, now } = bench({ deposit: 'refuse' });
    expect((await runTransfer('cash', 'vault', D(50), deps)).state).toBe('refused');
    expect(now()).toEqual([100, 200, 300, 400]);
  });

  it('ответа нет — исход неизвестен, и «деньги в кассе» не обещаем', async () => {
    for (const from of ['cash', 'savings'] as const) {
      const { deps } = bench({ deposit: 'pending' });
      const result = await runTransfer(from, 'vault', D(50), deps);
      expect(result).toEqual({ state: 'partial', message: 'Ждём ответа.' });
    }
    const { deps, now } = bench({ withdraw: 'pending' });
    expect((await runTransfer('vault', 'savings', D(50), deps)).state).toBe('partial');
    // На вклад ничего не ушло: денег из сейфа ещё нет.
    expect(now()).toEqual([100, 200, 300, 400]);
  });

  it('из сейфа пришло, а дальше не прошло — деньги в кассе', async () => {
    const { deps, now } = bench({ spendCash: false });
    const result = await runTransfer('vault', 'account', D(50), deps);
    expect(result.state).toBe('partial');
    expect(result.message).toContain('лежат в кассе базы');
    expect(now()).toEqual([150, 200, 300, 350]);
  });
});
