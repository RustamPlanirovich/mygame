/** Последнее действие игрока в этой вкладке: по нему спор двух вкладок решают за секунду (bigplan 77). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lastActionAt, watchPlayerActivity } from './playerActivity';

class FakeElement {
  private readonly inGuard: boolean;
  constructor(inGuard: boolean) {
    this.inGuard = inGuard;
  }
  closest = (selector: string) => (selector === '[data-save-guard]' && this.inGuard ? this : null);
}

let handlers: Map<string, (event: Event) => void>;
const target = {
  addEventListener: (name: string, handler: (event: Event) => void) => void handlers.set(name, handler),
  removeEventListener: (name: string) => void handlers.delete(name),
} as unknown as Window;
const press = (inGuard: boolean) => handlers.get('pointerdown')!({ target: new FakeElement(inGuard) } as unknown as Event);

beforeEach(() => {
  handlers = new Map();
  vi.stubGlobal('Element', FakeElement);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('нажатие в игре считается, ответ на сам вопрос — нет: иначе «здесь» всегда было бы «только что»', () => {
  const stop = watchPlayerActivity(target);
  vi.setSystemTime(1000);
  press(true);
  expect(lastActionAt()).toBeNull();
  press(false);
  expect(lastActionAt()).toBe(1000);
  vi.setSystemTime(9000);
  press(true);
  expect(lastActionAt()).toBe(1000);
  stop();
  expect(handlers.size).toBe(0);
});
