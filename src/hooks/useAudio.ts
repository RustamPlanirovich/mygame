/**
 * ПОДКЛЮЧЕНИЕ АУДИО К НАСТРОЙКАМ (bigplan.md, пункты 15, 16, 35)
 *
 * Один хук на приложение: он забирает настройки с сервера, прокидывает громкости в шину,
 * включает/выключает фоновую музыку и глушит звук в неактивной вкладке.
 *
 * До этого `settings.audio` в типах был, а читать его было некому: ползунок «Музыка» в профиле
 * менял число, которое никуда не шло.
 */

import { useEffect } from 'react';
import { audioBus } from '../core/audio/AudioBus';
import { isAmbientPlaying, startAmbientMusic, stopAmbientMusic } from '../core/audio/ambientMusic';
import { getCachedSettings, loadSettingsFromServer } from '../utils/settingsApi';
import type { GameSettings } from '../core/gameTypes.settings';

/**
 * Считать, что музыка должна играть.
 * Отдельная функция, потому что условий три и они неочевидны: общий mute, нулевая громкость
 * музыки и нулевой общий уровень — каждый сам по себе означает «не играть».
 */
export function shouldPlayMusic(audio: GameSettings['audio']): boolean {
  if (audio.muteAll) return false;
  if (audio.masterVolume <= 0) return false;
  return audio.musicVolume > 0;
}

/**
 * Применить громкости и состояние музыки немедленно.
 *
 * Вынесено из хука, потому что вызывается и из панели настроек: игрок тянет ползунок и должен
 * слышать результат сразу, а не после сохранения и перезагрузки.
 */
export function applyAudioSettings(audio: GameSettings['audio']): void {
  audioBus.setLevels(audio);

  if (shouldPlayMusic(audio)) {
    void startAmbientMusic();
  } else if (isAmbientPlaying()) {
    stopAmbientMusic();
  }
}

/**
 * Будить ли звук, когда игрок вернулся на вкладку. Не то же, что «играет музыка»: при музыке на
 * нуле остаются клики, и раньше они после первого же сворачивания пропадали до перезагрузки.
 */
export function shouldWakeAudio(audio: GameSettings['audio']): boolean {
  return !audio.muteAll && audio.masterVolume > 0;
}

/** @param userId чей это звук: вошёл другой игрок — у него свои настройки. */
export function useAudio(userId: number | string): void {
  // Разблокировка по первому жесту: браузер не даст создать работающий AudioContext раньше.
  useEffect(() => {
    audioBus.bindUnlock();
  }, []);

  /*
   * Единственная загрузка настроек при входе — всех, не только звука: предел кадров карты и
   * вопрос перед сносом читают их через getCachedSettings. Нет связи — действуют прежние.
   */
  useEffect(() => {
    let cancelled = false;
    void loadSettingsFromServer().then(() => {
      if (!cancelled) applyAudioSettings(getCachedSettings().audio);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  /*
   * Неактивная вкладка: браузер и сам душит таймеры, но AudioContext продолжает играть —
   * фоновая музыка из свёрнутого окна воспринимается как «игра шумит непонятно откуда».
   *
   * Настройки берём в момент возвращения, а не те, что были при входе: звук, включённый в
   * настройках уже после, иначе не просыпался.
   */
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        audioBus.suspend();
      } else if (shouldWakeAudio(getCachedSettings().audio)) {
        void audioBus.resume();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Остановка музыки при размонтировании: иначе она продолжит играть после выхода из игры.
  useEffect(() => () => stopAmbientMusic(), []);
}
