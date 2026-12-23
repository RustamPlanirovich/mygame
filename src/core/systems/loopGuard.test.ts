import { describe, expect, it, vi } from 'vitest';
import { createLoopErrorGate, runGuardedFrame } from './loopGuard';

describe('runGuardedFrame', () => {
  it('ошибка в кадре не отменяет следующий кадр', () => {
    const schedule = vi.fn();
    const onError = vi.fn();
    const boom = new Error('тик сломан');
    for (let i = 0; i < 3; i++) {
      runGuardedFrame(schedule, () => { throw boom; }, onError);
    }
    expect(schedule).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledWith(boom);
  });

  it('целый кадр об ошибках не сообщает', () => {
    const onError = vi.fn();
    const frame = vi.fn();
    runGuardedFrame(() => undefined, frame, onError);
    expect(frame).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('createLoopErrorGate', () => {
  it('минута сломанного тика — одна запись, а не 1200', () => {
    const gate = createLoopErrorGate(60_000);
    let logs = 0;
    for (let i = 0; i < 1200; i++) if (gate('tick', new Error('x is undefined'), i * 50).log) logs++;
    expect(logs).toBe(1);
  });

  it('через минуту напоминает и говорит, сколько промолчал', () => {
    const gate = createLoopErrorGate(1000);
    gate('tick', new Error('сбой'), 0);
    gate('tick', new Error('сбой'), 100);
    gate('tick', new Error('сбой'), 200);
    expect(gate('tick', new Error('сбой'), 1000)).toMatchObject({ log: true, suppressed: 2 });
    // Счётчик начинается заново, а не копится за весь сеанс.
    expect(gate('tick', new Error('сбой'), 2000)).toMatchObject({ log: true, suppressed: 0 });
  });

  it('другая ошибка и другое место пишутся отдельно, а число в тексте новой ошибки не делает', () => {
    const gate = createLoopErrorGate(1000);
    expect(gate('tick', new Error('клетка 3,4'), 0).log).toBe(true);
    expect(gate('tick', new Error('клетка 7,1'), 10).log).toBe(false);
    expect(gate('tick', new Error('другая'), 20).log).toBe(true);
    expect(gate('rules', new Error('другая'), 30).log).toBe(true);
  });

  it('игроку говорит один раз за сеанс, какой бы ни была ошибка', () => {
    const gate = createLoopErrorGate(1000);
    expect(gate('tick', new Error('а'), 0).notifyPlayer).toBe(true);
    expect(gate('tick', new Error('б'), 5000).notifyPlayer).toBe(false);
    expect(gate('rules', new Error('в'), 90_000).notifyPlayer).toBe(false);
  });

  it('помнит ограниченное число разных ошибок', () => {
    const gate = createLoopErrorGate(1e9);
    const name = (i: number) => 'ошибка ' + 'я'.repeat(i + 1);
    for (let i = 0; i < 51; i++) gate('tick', new Error(name(i)), 0);
    expect(gate('tick', new Error(name(50)), 1).log).toBe(false);
    expect(gate('tick', new Error(name(0)), 1).log).toBe(true);
  });
});
