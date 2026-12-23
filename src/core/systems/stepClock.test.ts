/**
 * Часы игрового шага (аудит 12.2026, п. 77).
 *
 * Настоящее время здесь ненастоящее: шаг и отрисовка «стоят» столько миллисекунд, сколько скажет
 * тест. Так видно и то, что слабая машина успевает, и то, что безнадёжная не уходит в лавину.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { setTuningOverrides } from '../tuning/tuning';
import { createStepClock, runDueSteps, stepLengthMs } from './stepClock';

afterEach(() => setTuningOverrides({}));

/** Игра на машине, где отрисовка кадра стоит `renderMs`, а шаг — `stepCostMs`. */
function machine(renderMs: number, stepCostMs: number) {
  const clock = createStepClock();
  let time = 0;
  let previous = 0;
  const m = {
    clock,
    frames: 0,
    gameMs: 0,
    longestFrame: 0,
    mostSteps: 0,
    get time() {
      return time;
    },
    /** Вкладка промолчала. */
    freeze(ms: number) {
      time += ms;
    },
    frame() {
      const startedAt = time;
      const elapsedMs = time - previous;
      previous = time;
      const steps = runDueSteps(clock, {
        elapsedMs,
        stepMs: stepLengthMs(60),
        now: () => time,
        step: (dt) => {
          time += stepCostMs;
          m.gameMs += dt * 1000;
        },
      });
      time += renderMs;
      m.frames++;
      m.mostSteps = Math.max(m.mostSteps, steps);
      m.longestFrame = Math.max(m.longestFrame, time - startedAt);
    },
    run(ms: number) {
      const until = time + ms;
      while (time < until) m.frame();
    },
  };
  return m;
}

describe('скорость игры', () => {
  it('на обычной машине — ровно десять шагов в секунду', () => {
    const m = machine(16, 1);
    m.run(10_000);
    expect(m.gameMs / m.time).toBeCloseTo(1, 1);
    expect(m.mostSteps).toBe(1);
  });

  it('на слабой, где кадр длиннее шага, время не теряется', () => {
    // Отрисовка 170 мс и шаг 30 мс — база на 400 зданий при процессоре ×4 медленнее.
    const m = machine(170, 30);
    m.run(30_000);
    expect(m.gameMs / m.time).toBeGreaterThan(0.98);
    expect(m.longestFrame).toBeLessThanOrEqual(170 + 30 * 4);
  });

  it('когда кадр почти весь уходит на отрисовку, время тоже не теряется', () => {
    // Почти секунда на отрисовку: постоянный предел в сто миллисекунд оставлял здесь ×0,39.
    const m = machine(900, 30);
    m.run(60_000);
    expect(m.gameMs / m.time).toBeGreaterThan(0.95);
    // Рисовать дольше, чем рисовалось бы без шагов, — самое большее вдвое.
    expect(m.longestFrame).toBeLessThan(900 * 2);
  });

  it('частота шагов — из админки, скорость игры от неё не зависит', () => {
    for (const perSecond of [5, 20]) {
      setTuningOverrides({ 'loop.steps_per_second': perSecond });
      expect(stepLengthMs(60)).toBe(1000 / perSecond);
      const m = machine(16, 2);
      m.run(10_000);
      expect(m.gameMs / m.time).toBeCloseTo(1, 1);
    }
  });
});

describe('лавины нет', () => {
  it('шаг дороже времени, которое он считает: игра замедляется, а кадр не растёт', () => {
    const m = machine(50, 250);
    m.run(60_000);
    expect(m.mostSteps).toBe(1);
    expect(m.longestFrame).toBe(300);
    expect(m.clock.backlogMs).toBeLessThanOrEqual(3000);
  });

  it('кадр не растёт сам от себя: на шаги уходит не больше половины', () => {
    // Секунда игры стоит 1,1 секунды процессора: отставание вечное, а кадр обязан стоять на месте.
    const m = machine(400, 110);
    m.run(60_000);
    expect(m.longestFrame).toBeLessThanOrEqual(400 * 2 + 110);
    expect(m.gameMs / m.time).toBeGreaterThan(0.4);
  });

  it('после заминки догоняет всё, но не держит экран дольше полусекунды', () => {
    const m = machine(16, 7);
    m.run(2000);
    m.freeze(2500);
    m.run(3000);
    expect(m.time - m.gameMs).toBeLessThan(200);
    expect(m.longestFrame).toBeLessThanOrEqual(500 + 7 + 16);

    const slow = machine(170, 60);
    slow.freeze(60_000);
    slow.run(5000);
    expect(slow.longestFrame).toBeLessThanOrEqual(500 + 60 + 170);
  });

  it('длинный провал не превращается в минуту шагов подряд', () => {
    const m = machine(16, 7);
    m.freeze(40_000);
    m.run(1000);
    // Три секунды запаса и секунда, которая прошла после.
    expect(m.gameMs).toBeLessThanOrEqual(4000);
    expect(m.gameMs).toBeGreaterThan(3500);

    setTuningOverrides({ 'loop.catch_up_seconds': 1 });
    const less = machine(16, 7);
    less.freeze(40_000);
    less.run(1000);
    expect(less.gameMs).toBeLessThanOrEqual(2000);
  });
});

describe('время считается один раз', () => {
  it('сломанный шаг не остаётся в запасе и не считается снова', () => {
    const clock = createStepClock();
    const broken = () => {
      throw new Error('шаг сломан');
    };
    expect(() => runDueSteps(clock, { elapsedMs: 250, stepMs: 100, now: () => 0, step: broken })).toThrow();
    expect(clock.backlogMs).toBe(150);
  });

  it('часы, прыгнувшие назад, не крадут запас', () => {
    const clock = createStepClock();
    const step = () => {};
    runDueSteps(clock, { elapsedMs: 90, stepMs: 100, now: () => 0, step });
    for (const elapsedMs of [-5000, Number.NaN]) runDueSteps(clock, { elapsedMs, stepMs: 100, now: () => 0, step });
    expect(clock.backlogMs).toBe(90);
    // И накопленный шаг они не задерживают.
    for (const elapsedMs of [-5000, Number.NaN]) {
      clock.backlogMs = 150;
      expect(runDueSteps(clock, { elapsedMs, stepMs: 100, now: () => 0, step })).toBe(1);
    }
  });
});
