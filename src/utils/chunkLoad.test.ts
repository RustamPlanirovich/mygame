import { describe, expect, it, vi } from 'vitest';
import {
  isChunkLoadError,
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
