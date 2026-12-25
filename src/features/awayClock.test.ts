/**
 * Сколько игрока не было — по часам сервера (bigplan 77). Часы компьютера здесь врут как хотят.
 */
import { describe, expect, it } from 'vitest';
import { askTime, awayOnLoad, canSettle, createAwayClock, noteGap, noteServerTime, noteSimulated, restartClock, settleGap, trustedNow } from './awayClock';

const HOUR = 3_600_000;
const START = 1_800_000_000_000;

/** Вкладка, у которой настоящее время и часы компьютера идут порознь. */
function world() {
  const clock = createAwayClock();
  let real = START;
  let wall = START + 40_000; // часы и так немного врут
  const ask = (lagMs = 80) => {
    const asked = askTime(clock, wall);
    real += lagMs;
    wall += lagMs;
    noteServerTime(clock, real - lagMs / 2, asked, wall);
  };
  ask();
  return {
    clock,
    ask,
    /** Ноутбук спал: время шло и там и тут. */
    sleep(ms: number) {
      real += ms;
      wall += ms;
      noteGap(clock, ms);
    },
    /** Часы перевели на ходу. */
    setClock(ms: number) {
      wall += ms;
      noteGap(clock, ms);
    },
    /** Ответить и рассчитаться. */
    settle() {
      ask();
      expect(canSettle(clock)).toBe(true);
      return settleGap(clock);
    },
  };
}

describe('разрыв в открытой вкладке', () => {
  it('ноутбук спал — оплачивается весь сон', () => {
    const w = world();
    w.sleep(8 * HOUR);
    expect(w.settle()).toBeCloseTo(8 * HOUR, -3);
  });

  it('часы перевели вперёд, назад и снова вперёд — не оплачивается ничего', () => {
    const w = world();
    for (const move of [HOUR, -HOUR, HOUR, -3 * HOUR, 5 * HOUR]) {
      w.setClock(move);
      expect(w.settle()).toBeLessThan(200);
    }
  });

  it('перевод вперёд и назад без ответа сервера между ними — тоже ничего', () => {
    const w = world();
    w.setClock(HOUR);
    w.setClock(-HOUR);
    w.setClock(2 * HOUR);
    expect(w.settle()).toBeLessThan(200);
  });

  it('во сне перевели часы: оплачивается сон, а не показания', () => {
    const w = world();
    w.setClock(-5 * HOUR);
    w.sleep(2 * HOUR);
    expect(w.settle()).toBeCloseTo(2 * HOUR, -3);
  });

  it('ответ, пришедший между переводом часов и кадром, который его заметит, лишнего часа не узаконит', () => {
    const w = world();
    const { clock } = w;
    // Часы уже на час вперёд, а вкладка об этом ещё не знает.
    const wall = START + 40_000 + 80 + HOUR;
    noteServerTime(clock, START + 80, askTime(clock, wall), wall + 40);
    noteGap(clock, HOUR);
    noteServerTime(clock, START + 200, askTime(clock, wall + 120), wall + 160);
    expect(settleGap(clock)).toBeLessThan(500);
  });

  it('пока сервер не ответил на вопрос, заданный ПОСЛЕ разрыва, долг не закрыть', () => {
    const w = world();
    const early = askTime(w.clock, START);
    w.sleep(HOUR);
    expect(canSettle(w.clock)).toBe(false);
    noteServerTime(w.clock, START + HOUR, early, START + HOUR);
    expect(canSettle(w.clock)).toBe(false);
    w.ask();
    expect(canSettle(w.clock)).toBe(true);
  });

  it('медленный ответ часов не сдвигает: запись мегабайта в пути минутами', () => {
    const w = world();
    const before = w.clock.offset;
    w.ask(90_000);
    expect(w.clock.offset).toBe(before);
  });

  it('сервер прежней сборки времени не называет — остаются часы компьютера', () => {
    const clock = createAwayClock();
    noteServerTime(clock, undefined, askTime(clock, START), START);
    noteGap(clock, HOUR);
    expect(canSettle(clock)).toBe(true);
    expect(settleGap(clock)).toBe(HOUR);
  });
});

describe('загрузка сейва', () => {
  const row = { savedAt: START, writtenAt: START, simulated: 1_000 };

  it('строка сервера: сколько пролежала там, столько и отсутствовали', () => {
    expect(awayOnLoad({ idleMs: 2 * HOUR, row, snapshot: null, now: START + 2 * HOUR + 300 })).toEqual({ awayMs: 2 * HOUR, shiftMs: 0 });
  });

  it('часы перевели на час вперёд и обновили страницу: дохода за час нет, а сроки едут за часами', () => {
    expect(awayOnLoad({ idleMs: 10_000, row, snapshot: null, now: START + HOUR + 10_000 })).toEqual({ awayMs: 10_000, shiftMs: HOUR });
    expect(awayOnLoad({ idleMs: 10_000, row, snapshot: null, now: START - HOUR + 10_000 })).toEqual({ awayMs: 10_000, shiftMs: -HOUR });
  });

  it('снимок вкладки: из времени на сервере вычитается то, что она успела прожить', () => {
    const snapshot = { savedAt: START + 25_000, writtenAt: START + 25_000, simulated: 26_000 };
    expect(awayOnLoad({ idleMs: HOUR, row, snapshot, now: START + HOUR })).toEqual({ awayMs: HOUR - 25_000, shiftMs: 0 });
    // Между записью и снимком часы перевели: по ним вышло бы «прожила час», и ночь пропала бы.
    const jumped = { savedAt: START + HOUR + 25_000, writtenAt: START + HOUR + 25_000, simulated: 26_000 };
    expect(awayOnLoad({ idleMs: 9 * HOUR, row, snapshot: jumped, now: START + 10 * HOUR }).awayMs).toBe(9 * HOUR - 25_000);
  });

  it('сейв прежней сборки: непринятая добыча ещё не оплачена, снимок сверяется по часам', () => {
    const unpaid = { savedAt: START - HOUR, writtenAt: START, simulated: null };
    expect(awayOnLoad({ idleMs: HOUR, row: unpaid, snapshot: null, now: START + HOUR }).awayMs).toBe(2 * HOUR);
    const old = { savedAt: START + 25_000, writtenAt: START + 25_000, simulated: null };
    expect(awayOnLoad({ idleMs: HOUR, row: { ...row, simulated: null }, snapshot: old, now: START + HOUR }).awayMs).toBe(HOUR - 25_000);
  });

  it('сервер давности не назвал или партии на нём ещё нет — по часам компьютера, но не в минус', () => {
    expect(awayOnLoad({ idleMs: null, row, snapshot: null, now: START + HOUR }).awayMs).toBe(HOUR);
    expect(awayOnLoad({ idleMs: null, row, snapshot: null, now: START - HOUR }).awayMs).toBe(0);
  });
});

it('календарь наград не листается переводом часов, а обычная неточность его не касается', () => {
  const w = world();
  expect(trustedNow(w.clock, START)).toBe(START);
  w.setClock(24 * HOUR);
  w.ask();
  expect(trustedNow(w.clock, START + 24 * HOUR) / HOUR).toBeCloseTo((START - 40_000) / HOUR, 3);
});

it('другая партия начинает без чужого долга', () => {
  const w = world();
  w.sleep(HOUR);
  noteSimulated(w.clock, 5_000);
  w.ask();
  restartClock(w.clock, 77);
  expect(w.clock).toMatchObject({ owedMs: 0, simulated: 77 });
  expect(settleGap(w.clock)).toBe(0);
});
