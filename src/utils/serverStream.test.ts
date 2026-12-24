import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectServerStream, reconnectDelay } from './serverStream';

vi.mock('./settingsApi', () => ({ getAuthToken: () => 'token' }));

describe('переподключение к потоку сервера', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('пауза растёт с каждой неудачей до минуты и немного случайна', () => {
    expect([0, 1, 2, 3, 4, 5, 99].map((n) => reconnectDelay(n, 0))).toEqual([1_000, 2_000, 5_000, 10_000, 30_000, 60_000, 60_000]);
    expect(reconnectDelay(0, 1)).toBe(4_000);
    expect(reconnectDelay(99, 1)).toBe(63_000);
  });

  it('после перезапуска сервера сто вкладок возвращаются вразброс, а не в один миг', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const at: number[] = [];
    vi.stubGlobal('fetch', async () => {
      at.push(Date.now());
      throw new Error('сервер перезапускается');
    });
    const start = Date.now();
    const tabs = Array.from({ length: 100 }, () => connectServerStream(() => {}));
    await vi.advanceTimersByTimeAsync(999);
    expect(at).toHaveLength(100); // только первые подключения

    await vi.advanceTimersByTimeAsync(3_001);
    const back = at.slice(100, 200).map((t) => t - start);
    tabs.forEach((tab) => tab.close());
    expect(back).toHaveLength(100);
    const perTenth = new Map<number, number>();
    for (const t of back) perTenth.set(Math.floor(t / 100), (perTenth.get(Math.floor(t / 100)) ?? 0) + 1);
    expect(Math.max(...perTenth.values())).toBeLessThan(20);
  });
});
