/** Сеть и локальный снимок сейва (аудит 12.2026, п. 17, 18). */
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeStorage } from './testing/fakeSaveServer';
import type { LocalSnapshot } from './savePolicy';
import { dropSnapshot, getLatestSave, putSave, readSnapshot, readWorking, writeSnapshot } from './saveTransport';

beforeEach(() => {
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 't' }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('тело запроса', () => {
  const capture = () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response('{"ok":true}');
    });
    return calls;
  };

  it('большой сейв уходит сжатым и распаковывается в то же самое', async () => {
    const calls = capture();
    const data = { note: 'база '.repeat(40_000) };
    await putSave({ saveType: 'auto', data, fileRun: null, writerId: 'w' });
    expect((calls[0].headers as Record<string, string>)['Content-Encoding']).toBe('gzip');
    const body = Buffer.from(calls[0].body as ArrayBuffer);
    expect(body.length).toBeLessThan(10_000);
    expect(JSON.parse(gunzipSync(body).toString('utf8')).data).toEqual(data);
  });

  it('маленький и браузер без CompressionStream — обычным текстом', async () => {
    const calls = capture();
    await putSave({ saveType: 'auto', data: { a: 1 }, fileRun: null, writerId: 'w' });
    vi.stubGlobal('CompressionStream', undefined);
    await putSave({ saveType: 'auto', data: { note: 'x'.repeat(200_000) }, fileRun: null, writerId: 'w' });
    for (const call of calls) {
      expect((call.headers as Record<string, string>)['Content-Encoding']).toBeUndefined();
      expect(typeof call.body).toBe('string');
    }
  });
});

it('за последним сейвом идём с просьбой «пусто — не ошибка»: у новичка в консоли не должно быть 404', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url);
    return new Response('{"ok":false,"error":"NO_SAVES_FOR_SLOT"}');
  });
  await getLatestSave();
  await getLatestSave(7);
  const asked = urls.map((url) => Object.fromEntries(new URL(url, 'http://game').searchParams));
  expect(asked).toEqual([{ empty: 'ok' }, { empty: 'ok', slotId: '7' }]);
});

it('зависший запрос заканчивается по сроку, а не держит запись вечно', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
  );
  const reply = getLatestSave();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await reply).toEqual({ status: 0, error: 'TIMEOUT' });
});

it('working не прислан и working = null — разные ответы', () => {
  expect(readWorking(undefined)).toBeUndefined();
  expect(readWorking(null)).toBeNull();
  expect(readWorking({ saveId: 4, revision: 2, writerId: null })).toEqual({ saveId: 4, revision: 2, fileRun: null, writerId: null, updatedAt: null, vaultSeq: null });
});

describe('локальный снимок', () => {
  const snapshot = (slotId: number, data: Record<string, unknown> = { a: 1 }): LocalSnapshot => ({
    v: 1, userId: 1, slotId, saveId: 4, revision: 10, writerId: 'w', takenAt: 1, data,
  });

  it('лежит отдельно для каждого игрока и слота', () => {
    expect(writeSnapshot(snapshot(1))).toBe(true);
    expect(readSnapshot(1, 1)).toEqual(snapshot(1));
    expect(readSnapshot(1, 2)).toBeNull();
    expect(readSnapshot(2, 1)).toBeNull();
    dropSnapshot(1, 1);
    expect(readSnapshot(1, 1)).toBeNull();
  });

  it('не помещается — уступают чужие слоты, потом история цен, но не сама база', () => {
    const storage = createFakeStorage();
    const setItem = storage.setItem;
    storage.setItem = (key, value) => {
      if (value.length > 400) throw new DOMException('квота', 'QuotaExceededError');
      setItem(key, value);
    };
    vi.stubGlobal('localStorage', storage);
    writeSnapshot(snapshot(2));
    const heavy = { grid: 'база', market: { orders: [1], history: { ore: 'x'.repeat(1000) } } };
    expect(writeSnapshot(snapshot(1, heavy))).toBe(true);
    expect(readSnapshot(1, 1)?.data).toEqual({ grid: 'база', market: { orders: [1], history: {} } });
    expect(readSnapshot(1, 2)).toBeNull();
  });
});
