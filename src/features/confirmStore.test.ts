import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../core/gameTypes.settings';

const settings = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../utils/settingsApi', () => ({ getCachedSettings: () => settings.current }));

import { askConfirm, askDestruction, useConfirmStore } from './confirmStore';

const request = { title: 'Снести?', message: 'Пропадёт', confirmText: 'Снести' };
const withFlag = (confirmDestruction: boolean | undefined) => ({
  ...DEFAULT_SETTINGS,
  gameplay: { ...DEFAULT_SETTINGS.gameplay, confirmDestruction },
});

afterEach(() => useConfirmStore.getState().answer(false));

describe('askConfirm', () => {
  it('ждёт ответа и считает только первый', async () => {
    const asked = askConfirm(request);
    expect(useConfirmStore.getState().request).toEqual(request);
    // ConfirmDialog зовёт согласие и закрытие подряд.
    useConfirmStore.getState().answer(true);
    useConfirmStore.getState().answer(false);
    await expect(asked).resolves.toBe(true);
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it('новый вопрос отвечает на прежний «нет», а не оставляет его висеть', async () => {
    const first = askConfirm(request);
    const second = askConfirm({ ...request, title: 'Другое' });
    await expect(first).resolves.toBe(false);
    useConfirmStore.getState().answer(true);
    await expect(second).resolves.toBe(true);
  });
});

describe('askDestruction: настройка «Подтверждение сноса»', () => {
  it('включена — спрашивает', () => {
    settings.current = withFlag(true);
    void askDestruction(request);
    expect(useConfirmStore.getState().request).toEqual(request);
  });

  it('выключена — действует сразу', async () => {
    settings.current = withFlag(false);
    await expect(askDestruction(request)).resolves.toBe(true);
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it('поля нет в старых настройках — спрашивает', () => {
    settings.current = withFlag(undefined);
    void askDestruction(request);
    expect(useConfirmStore.getState().request).toEqual(request);
  });
});
