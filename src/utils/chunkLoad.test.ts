import { describe, expect, it, vi } from 'vitest';
import {
  isChunkLoadError,
  isOfflineChunkError,
  loadAhead,
  loadChunk,
  loadWithRetry,
  markPreloadError,
  registerFailedChunk,
  retryFailedChunks,
} from './chunkLoad';

const noSleep = () => Promise.resolve();

describe('loadWithRetry', () => {
  it('короткий обрыв связи переживает сам: вторая попытка отдаёт раздел', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('обрыв')).mockResolvedValue('раздел');
    await expect(loadWithRetry(load, [1, 1], noSleep)).resolves.toBe('раздел');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('ждёт перед каждым повтором указанную паузу', async () => {
    const slept: number[] = [];
    const load = vi.fn().mockRejectedValue(new Error('нет файла'));
    await loadWithRetry(load, [400, 1200], async (ms) => void slept.push(ms)).catch(() => undefined);
    expect(slept).toEqual([400, 1200]);
  });

  it('файла нет — попытки кончаются и ошибка доходит до границы', async () => {
    const load = vi.fn().mockRejectedValue(new Error('нет файла'));
    await expect(loadWithRetry(load, [1, 1], noSleep)).rejects.toThrow('нет файла');
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/PrestigePanel-abc.js',
    'error loading dynamically imported module: https://x/assets/PrestigePanel-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/MapSelector-abc.css',
  ])('узнаёт пропавший файл: %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
  });

  it('ошибку самого раздела и упавший запрос к серверу за пропавший файл не принимает', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkLoadError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('верит событию vite:preloadError, даже если текст незнакомый', () => {
    const error = new Error('нечто новое');
    expect(isChunkLoadError(error)).toBe(false);
    markPreloadError(error);
    expect(isChunkLoadError(error)).toBe(true);
  });
});

describe('retryFailedChunks', () => {
  it('сбрасывает упавшие по одному разу', () => {
    const renew = vi.fn();
    registerFailedChunk(renew);
    retryFailedChunks();
    retryFailedChunks();
    expect(renew).toHaveBeenCalledTimes(1);
  });
});

describe('обрыв связи (bigplan 77)', () => {
  const connection = (doubtful: boolean, answers: boolean) => ({ doubtful: () => doubtful, answers: async () => answers });
  const missing = () => new TypeError('Failed to fetch dynamically imported module: https://x/assets/PoliticsPanel-abc.js');
  const once = <T,>(load: () => Promise<T>) => load();

  it('связи нет — файл не спрашиваем вовсе: браузер запомнил бы отказ до перезагрузки', async () => {
    const load = vi.fn().mockResolvedValue('раздел');
    const error = await loadChunk(load, connection(true, false), once).catch((e: unknown) => e);
    expect(isOfflineChunkError(error)).toBe(true);
    expect(isChunkLoadError(error)).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it('подозрение не подтвердилось — раздел открывается', async () => {
    await expect(loadChunk(async () => 'раздел', connection(true, true), once)).resolves.toBe('раздел');
  });

  it('связь пропала прямо сейчас — это обрыв; файла нет при живой связи — это новая версия', async () => {
    const load = () => Promise.reject(missing());
    expect(isOfflineChunkError(await loadChunk(load, connection(false, false), once).catch((e: unknown) => e))).toBe(true);
    expect(isOfflineChunkError(await loadChunk(load, connection(false, true), once).catch((e: unknown) => e))).toBe(false);
  });

  it('ошибку внутри раздела обрывом не называет, даже если связи нет', async () => {
    const broken = new TypeError("Cannot read properties of undefined (reading 'x')");
    await expect(loadChunk(() => Promise.reject(broken), connection(false, false), once)).rejects.toBe(broken);
  });
});

describe('loadAhead', () => {
  const go = async () => true;

  it('подтягивает все разделы по одному, вместе с теми, что объявил загруженный раздел', async () => {
    const order: string[] = [];
    let running = 0;
    const file = (name: string, then?: () => void) => async () => {
      expect(++running).toBe(1);
      await Promise.resolve();
      running--;
      order.push(name);
      then?.();
    };
    const queue: (() => Promise<unknown>)[] = [];
    queue.push(file('Престиж', () => queue.push(file('Выбор планеты'))), file('Рынок'));
    await loadAhead(go, { doubtful: () => false }, queue);
    expect(order).toEqual(['Престиж', 'Рынок', 'Выбор планеты']);
  });

  it('пока связи нет — ждёт, а не портит адреса; отказ одного файла остальным не мешает', async () => {
    let lost = 3;
    const good = vi.fn().mockResolvedValue(null);
    // Проверка внутри самой загрузки не видна: её отказ глотают так же, как любой другой.
    let lostWhenAsked = -1;
    const bad = vi.fn().mockImplementation(async () => {
      lostWhenAsked = lost;
      throw new Error('нет файла');
    });
    await loadAhead(go, { doubtful: () => lost > 0 && lost-- > 0 }, [bad, good]);
    expect(lostWhenAsked).toBe(0);
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('останавливается, когда просят', async () => {
    const load = vi.fn();
    await loadAhead(async () => false, { doubtful: () => false }, [load]);
    expect(load).not.toHaveBeenCalled();
  });
});
