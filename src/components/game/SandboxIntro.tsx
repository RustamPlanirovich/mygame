/**
 * ОКНО «ЭТО ПЕСОЧНИЦА» (bigplan 73) — при входе на «Творческий режим» вместо окна главы.
 *
 * Правила были написаны на карточке карты и на экране престижа, а на входе игрока встречали глава и её
 * первая цель — шаги, которых песочница не засчитывает. Как отсюда уйти, не говорилось нигде.
 *
 * Показывается, пока на поле пусто, и один раз за забег: помнит его начало, а не «да/нет». В сейв не пишется.
 */
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { isRunEmpty, isSandboxGame } from '../../core/systems/runStart';
import { chapterIntro } from '../../core/systems/scenarioGoal';
import { useGameStore } from '../../features/gameStore';
import { Modal } from '../ui';
import { PlaceLink } from './PlaceLink';

export function SandboxIntro() {
  const startedAt = useGameStore((s) => s.maps.activeMapData?.startedAt ?? 0);
  const fresh = useGameStore((s) => isSandboxMap(s.maps.currentMapId) && isRunEmpty(s));
  const ownGame = useGameStore(isSandboxGame);
  // Сюда улетают и с новой главой: её окно здесь не покажут, а следующий перезапуск его не повторит.
  const chapter = useGameStore(useShallow(chapterIntro));
  const dismissChapter = useGameStore((s) => s.dismissChapterIntro);
  const [seen, setSeen] = useState<number | null>(null);
  if (!fresh || seen === startedAt) return null;
  const close = () => {
    setSeen(startedAt);
    dismissChapter();
  };

  return (
    <Modal
      open
      onClose={close}
      title="Это песочница"
      size="sm"
      footer={
        <button type="button" className="btn-primary btn-block hud-touch" onClick={close} data-autofocus>
          Понятно
        </button>
      }
    >
      <div className="space-y-3 p-4 text-sm text-content-secondary">
        <p>Стройте и пробуйте что угодно: выпуск ускорен, а стройка почти бесплатна.</p>
        <p>{SANDBOX_RULES}</p>
        {ownGame ? (
          <p className="text-content-primary">
            Это отдельная игра, прежняя не тронута. Вернуться к ней:{' '}
            <PlaceLink target={{ to: 'window', window: 'saves' }} onGo={close}>
              «Сохранения»
            </PlaceLink>
          </p>
        ) : (
          <p className="text-content-primary">
            Выйти: нажмите плашку «ПЕСОЧНИЦА» вверху экрана и выберите обычную планету. Построенное здесь с вами не уйдёт.
          </p>
        )}
        {chapter && (
          <p className="text-content-muted">
            {chapter.title}. {chapter.opens} Её шаги ждут на обычной планете.
          </p>
        )}
      </div>
    </Modal>
  );
}
