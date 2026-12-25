import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings } from './gameTypes.settings';

describe('настройки с сервера', () => {
  it('запись прежней версии: своё сохраняется, лишнее отбрасывается', () => {
    const settings = normalizeSettings({
      graphics: { targetFPS: 30, quality: 'low', showGrid: false },
      gameplay: { confirmDestruction: false, gameSpeed: 4, autosaveEnabled: false },
      ui: { showMinimap: false },
      hotkeys: { quickSave: 'F5' },
      audio: { masterVolume: 0.2, musicVolume: 0, sfxVolume: 1, muteAll: true },
    });
    expect(settings).toEqual({
      graphics: { targetFPS: 30, motion: 'system' },
      gameplay: { confirmDestruction: false },
      audio: { masterVolume: 0.2, musicVolume: 0, sfxVolume: 1, muteAll: true },
    });
  });

  it('чего в секции не хватает, берётся по умолчанию, остальное не трогается', () => {
    const settings = normalizeSettings({ audio: { musicVolume: 0.1 }, gameplay: {} });
    expect(settings.audio).toEqual({ ...DEFAULT_SETTINGS.audio, musicVolume: 0.1 });
    expect(settings.gameplay).toEqual(DEFAULT_SETTINGS.gameplay);
    expect(settings.graphics).toEqual(DEFAULT_SETTINGS.graphics);
  });

  it('мусор вместо записи даёт настройки по умолчанию', () => {
    for (const raw of [null, undefined, 'x', 5, [], { audio: null, graphics: 'x', gameplay: 3 }]) {
      expect(normalizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
    expect(normalizeSettings({ graphics: { motion: 'less' } }).graphics.motion).toBe('less');
    const bad = normalizeSettings({
      graphics: { targetFPS: 1, motion: 'fast' },
      gameplay: { confirmDestruction: 'нет' },
      audio: { masterVolume: '1', musicVolume: 7, sfxVolume: -1 },
    });
    expect(bad.graphics).toEqual(DEFAULT_SETTINGS.graphics);
    expect(bad.gameplay.confirmDestruction).toBe(true);
    expect(bad.audio).toEqual({ ...DEFAULT_SETTINGS.audio, musicVolume: 1, sfxVolume: 0 });
  });
});
