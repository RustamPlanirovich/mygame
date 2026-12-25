/** Копия партии перед вознесением: есть всегда, а без неё игру не сбрасывают молча (bigplan 73). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ascendWithCopy, ascensionCopyName } from './ascend';
import { useConfirmStore } from './confirmStore';
import { useGameStore } from './gameStore';

const original = useGameStore.getState();
const calls: string[] = [];
const stub = (copy: { ok: boolean; error?: string }) =>
  useGameStore.setState({
    saveGameManual: async (name: string) => {
      calls.push(name);
      return copy;
    },
    saveGame: async () => {
      calls.push('запись');
      return { ok: true };
    },
    performAscension: () => void calls.push('вознесение'),
  });

beforeEach(() => {
  calls.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  useGameStore.setState({
    saveGameManual: original.saveGameManual,
    saveGame: original.saveGame,
    performAscension: original.performAscension,
  });
  vi.restoreAllMocks();
});

describe('вознесение с копией', () => {
  it('сначала копия, потом сброс — и без лишнего вопроса; запись до сброса и сразу после — версия «назад» (bigplan 77)', async () => {
    stub({ ok: true });
    await expect(ascendWithCopy()).resolves.toBe(true);
    expect(calls[0]).toMatch(/^Перед вознесением 1 · /);
    expect(calls.slice(1)).toEqual(['запись', 'вознесение', 'запись']);
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it('копия не сохранилась — причина названа, а отказ оставляет партию как есть', async () => {
    stub({ ok: false, error: 'NETWORK' });
    const done = ascendWithCopy();
    await vi.waitFor(() => expect(useConfirmStore.getState().request).not.toBeNull());
    expect(useConfirmStore.getState().request!.message).toContain('Нет связи с сервером');
    expect(calls).not.toContain('вознесение');
    useConfirmStore.getState().answer(false);
    await expect(done).resolves.toBe(false);
    expect(calls).not.toContain('вознесение');
  });

  it('копия не сохранилась, но игрок согласен — вознесение проходит', async () => {
    stub({ ok: false, error: 'TIMEOUT' });
    const done = ascendWithCopy();
    await vi.waitFor(() => expect(useConfirmStore.getState().request).not.toBeNull());
    useConfirmStore.getState().answer(true);
    await expect(done).resolves.toBe(true);
    expect(calls).toContain('вознесение');
  });

  it('имена двух копий подряд разные: одинаковые сервер не принимает', () => {
    const at = (seconds: number) => ascensionCopyName(2, new Date(2026, 11, 24, 9, 5, seconds));
    expect(at(1)).toBe('Перед вознесением 2 · 24.12 09:05:01');
    expect(at(1)).not.toBe(at(2));
  });
});
