import { describe, expect, it, vi } from 'vitest';
import { trySave } from './reloadPage';

const noSleep = () => Promise.resolve();

describe('trySave: запись перед обновлением страницы', () => {
  it('успех — только по прямому ok от сервера', async () => {
    await expect(trySave(async () => ({ ok: true }), 1000, noSleep)).resolves.toBe(true);
    await expect(trySave(async () => ({ ok: false, error: 'HTTP 500' }), 1000, noSleep)).resolves.toBe(false);
    // Игрок не авторизован: saveGame возвращает undefined, и сейва нет.
    await expect(trySave(async () => undefined, 1000, noSleep)).resolves.toBe(false);
    await expect(trySave(async () => Promise.reject(new Error('обрыв')), 1000, noSleep)).resolves.toBe(false);
  });

  it('идущее автосохранение дожидается и пишет ещё раз', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'SAVE_IN_FLIGHT' })
      .mockResolvedValue({ ok: true });
    await expect(trySave(save, 1000, noSleep)).resolves.toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('зависшая запись не держит игрока дольше срока', async () => {
    await expect(trySave(() => new Promise(() => undefined), 20, noSleep)).resolves.toBe(false);
  });
});
