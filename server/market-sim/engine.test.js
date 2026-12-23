/**
 * Биржа не должна печатать деньги (аудит 12.2026, п. 129).
 *
 * Стратегия — та самая из аудита: купить бумагу ниже 80% базовой цены, продать выше 110%. Она не
 * требует ни прогнозов, ни скорости, и на прежнем движке умножала капитал в 7–10 раз за 10 дней.
 */
import { describe, expect, it } from 'vitest';
import { coldStartState, stepTick, migrateState, DAY_TICKS, ENGINE_VERSION } from './engine.js';
import { STOCKS } from './universe.js';

const FEE = 0.001;
/** Дневной лимит покупок клиента (finance.stock_daily_buy_percent). */
const DAILY_LIMIT = 0.2;
const DAYS = 28;

/** Средний недельный рост капитала по правилу «ниже 80% — купить, выше 110% — продать». */
function weeklyGain(seed, dailyLimit) {
  let state = coldStartState(seed, 0, 0);
  let cash = 1;
  const shares = {};
  const price = (id) => state.stocks[id].price;
  const total = () => cash + Object.keys(shares).reduce((sum, id) => sum + shares[id] * price(id), 0);

  for (let day = 0; day < DAYS; day++) {
    let bought = 0;
    for (let i = 1; i <= DAY_TICKS; i++) {
      state = stepTick(state, day * DAY_TICKS + i, seed);
      if (i % 144 !== 0) continue;
      for (const { id, basePrice } of STOCKS) {
        const ratio = price(id) / basePrice;
        if (ratio > 1.1 && shares[id]) {
          cash += shares[id] * price(id) * (1 - FEE);
          delete shares[id];
        }
        if (ratio < 0.8) {
          const spend = Math.min(cash, total() / 3, dailyLimit * total() - bought);
          if (spend <= 0) continue;
          cash -= spend;
          bought += spend;
          shares[id] = (shares[id] ?? 0) + spend / (1 + FEE) / price(id);
        }
      }
    }
  }
  return total() ** (7 / DAYS) - 1;
}

describe('биржа: «дёшево купил — дорого продал»', () => {
  // Сиды — из аудита и сид холодного старта: на каждом старый движок давал десятки процентов.
  it.each([1169923555, 7, 1874263951])('сид %i: с дневным лимитом не больше 5% в неделю', (seed) => {
    expect(weeklyGain(seed, DAILY_LIMIT)).toBeLessThan(0.05);
  });

  it('и без лимита правило больше не печатает деньги: лимит — вторая линия, а не единственная', () => {
    expect(weeklyGain(1169923555, 1)).toBeLessThan(0.1);
  });

  it('цены при этом живые: за сутки хоть одна бумага сдвигается заметно', () => {
    let state = coldStartState(7, 0, 0);
    const before = STOCKS.map((s) => state.stocks[s.id].price);
    for (let t = 1; t <= DAY_TICKS; t++) state = stepTick(state, t, 7);
    const moves = STOCKS.map((s, i) => Math.abs(state.stocks[s.id].price / before[i] - 1));
    expect(Math.max(...moves)).toBeGreaterThan(0.005);
  });
});

describe('переход рынка со старого движка', () => {
  /** Состояние, каким его сохранил движок версии 1: отклонение цены от якоря не сжато. */
  function oldState() {
    const state = structuredClone(coldStartState(7, 1000, 0));
    state.engineVersion = 1;
    for (const { id } of STOCKS) {
      delete state.stocks[id].legacy;
      state.stocks[id].x = -0.9;
    }
    return state;
  }

  it('цены в момент перехода те же: купленные акции не дорожают и не дешевеют', () => {
    const old = oldState();
    const migrated = migrateState(structuredClone(old));
    expect(migrated.engineVersion).toBe(ENGINE_VERSION);
    for (const { id } of STOCKS) expect(migrated.stocks[id].price).toBe(old.stocks[id].price);
  });

  it('сжатие делается один раз: повторный запуск сервера состояние не трогает', () => {
    const once = migrateState(oldState());
    expect(migrateState(structuredClone(once))).toEqual(once);
  });
});
