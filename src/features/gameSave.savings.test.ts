/**
 * Миграция v3: сдувание сберегательного счёта, раздутого старой ставкой 2% за 5 минут.
 * Проверяем именно то, из-за чего миграция появилась: реальный сейв игрока, где вклад
 * 500 000 ₡ за 20 суток стал 2·10⁵⁵ ₡.
 */
import { describe, it, expect } from 'vitest';
import { D } from '../core/math/format';
import { migrateSave, SAVE_VERSION } from './gameSave';

const bankSave = (bank: Record<string, unknown>) => ({
  saveVersion: 2,
  finance: { bank },
});

describe('миграция сейва v2 -> v3: сберегательный счёт', () => {
  it('срезает раздутый вклад до тела вклада с запасом ×1.5', () => {
    const out = migrateSave(
      bankSave({
        savingsBalance: '2.035e55',
        stats: { totalDeposited: '500000', totalWithdrawn: '0', totalInterestEarned: '2.035e55' },
      }),
    );

    const bank = (out.finance as any).bank;
    expect(D(bank.savingsBalance).eq(D(750000))).toBe(true);
    expect(D(bank.stats.totalInterestEarned).eq(D(250000))).toBe(true);
    expect(out.saveVersion).toBe(SAVE_VERSION);
  });

  it('учитывает снятое: тело вклада — это внесено минус снято', () => {
    const out = migrateSave(
      bankSave({
        savingsBalance: '1e40',
        stats: { totalDeposited: '1000000', totalWithdrawn: '800000', totalInterestEarned: '1e40' },
      }),
    );
    expect(D((out.finance as any).bank.savingsBalance).eq(D(300000))).toBe(true);
  });

  it('нормальный вклад не трогает', () => {
    const out = migrateSave(
      bankSave({
        savingsBalance: '520000',
        stats: { totalDeposited: '500000', totalWithdrawn: '0', totalInterestEarned: '20000' },
      }),
    );
    expect((out.finance as any).bank.savingsBalance).toBe('520000');
  });

  it('без статистики взносов ничего не срезает: доказательств раздутия нет', () => {
    const out = migrateSave(
      bankSave({
        savingsBalance: '1e30',
        stats: { totalDeposited: '0', totalWithdrawn: '0', totalInterestEarned: '0' },
      }),
    );
    expect((out.finance as any).bank.savingsBalance).toBe('1e30');
  });

  it('идемпотентна: повторный прогон уже сдутого сейва не срезает ещё раз', () => {
    const once = migrateSave(
      bankSave({
        savingsBalance: '2.035e55',
        stats: { totalDeposited: '500000', totalWithdrawn: '0', totalInterestEarned: '2.035e55' },
      }),
    );
    const twice = migrateSave({ ...once, saveVersion: 2 });
    expect((twice.finance as any).bank.savingsBalance).toBe(
      (once.finance as any).bank.savingsBalance,
    );
  });

  it('сейв без секции finance проходит миграцию без падения', () => {
    expect(migrateSave({ saveVersion: 2 }).saveVersion).toBe(SAVE_VERSION);
    expect(migrateSave({ saveVersion: 2, finance: { bank: {} } }).saveVersion).toBe(SAVE_VERSION);
    expect(migrateSave({ saveVersion: 2, finance: null }).saveVersion).toBe(SAVE_VERSION);
  });
});
