/**
 * НАСТРОЙКИ ИГРОКА — только те, которые игра действительно читает (аудит 12.2026, п. 70).
 *
 * Здесь лежало ещё двадцать с лишним полей: скорость игры, качество графики, мини-карта,
 * «пауза при потере фокуса», переназначаемые клавиши. Экран настроек их показывал и сохранял, а
 * читать было некому. Новое поле заводят вместе с местом, которое его читает.
 */
export type MotionSetting = 'system' | 'less';

export interface GameSettings {
  graphics: {
    /** Сколько раз в секунду карта самое большее обновляет картинку: `core/systems/mapFrameGate.ts`. */
    targetFPS: number;
    /** Мигание и переходы: как просит система или меньше — `utils/motion.ts` (bigplan 77). */
    motion: MotionSetting;
  };
  gameplay: {
    /** Спрашивать перед сносом: `features/confirmStore.ts`. */
    confirmDestruction: boolean;
  };
  audio: {
    masterVolume: number;
    musicVolume: number;
    sfxVolume: number;
    muteAll: boolean;
  };
}

export const MAP_FPS_OPTIONS = [30, 60, 120] as const;

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: { targetFPS: 60, motion: 'system' },
  gameplay: { confirmDestruction: true },
  audio: {
    masterVolume: 0.7,
    musicVolume: 0.5,
    sfxVolume: 0.7,
    muteAll: false,
  },
};

const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const asFlag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

const asVolume = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

/**
 * Настройки из того, что лежит на сервере. Там бывает и запись прежних версий с лишними полями, и
 * запись без новых: раньше секции сливались целиком, и недостающее внутри секции становилось
 * undefined, то есть, например, громкостью NaN.
 */
export function normalizeSettings(raw: unknown): GameSettings {
  const { graphics, gameplay, audio } = asObject(raw);
  const fps = asObject(graphics).targetFPS;
  const sound = asObject(audio);
  const base = DEFAULT_SETTINGS;
  return {
    graphics: {
      targetFPS: MAP_FPS_OPTIONS.find((option) => option === fps) ?? base.graphics.targetFPS,
      motion: asObject(graphics).motion === 'less' ? 'less' : base.graphics.motion,
    },
    gameplay: {
      confirmDestruction: asFlag(asObject(gameplay).confirmDestruction, base.gameplay.confirmDestruction),
    },
    audio: {
      masterVolume: asVolume(sound.masterVolume, base.audio.masterVolume),
      musicVolume: asVolume(sound.musicVolume, base.audio.musicVolume),
      sfxVolume: asVolume(sound.sfxVolume, base.audio.sfxVolume),
      muteAll: asFlag(sound.muteAll, base.audio.muteAll),
    },
  };
}
