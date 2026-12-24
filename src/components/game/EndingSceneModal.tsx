/**
 * СЦЕНА КОНЦОВКИ (Scens/16, §6; Scens/15, §2 — канал «сцены»).
 *
 * Единственная сюжетная модалка игры: пролог и главы идут репликами в лог, а концовка —
 * единственное место, где игра имеет право остановить игрока. (Scens/15 планировал шесть
 * сцен — пролог, первый престиж, раскрытие имени и четыре концовки; реализованы только
 * концовки.) Показывается один раз, по `endgame.pendingScene`, которое ставит achieveEnding;
 * поле не сериализуется, поэтому перезагрузка страницы сцену не повторит.
 *
 * Здесь нет кнопок «дальше в престиж»: сцена — это текст ИКАРа, а не меню. Награда названа
 * одной строкой, сама она — в панели «Престиж».
 */
import { useGameStore } from '../../features/gameStore';
import { ENDING_COUNT, GAME_ENDINGS, achievedEndingIds } from '../../core/constants/megastructures';
import { endingRewardUpgrade, qpPerEnding } from '../../core/constants/prestige';
import { Modal } from '../ui';
import { IconText } from '../ui/icons';

export function EndingSceneModal() {
  const pending = useGameStore((s) => s.endgame.pendingScene ?? null);
  const dismiss = useGameStore((s) => s.dismissEndingScene);
  // Число, а не массив: селектор с новым массивом на каждый вызов перерисовывал бы модалку без конца.
  const collected = useGameStore((s) => achievedEndingIds(s).length);
  if (!pending) return null;

  const ending = GAME_ENDINGS[pending];
  if (!ending) return null;
  const reward = endingRewardUpgrade(pending);

  return (
    <Modal
      open
      onClose={dismiss}
      title={ending.name}
      subtitle="Концовка достигнута"
      size="md"
      dismissOnBackdrop={false}
      footer={
        <button type="button" className="cyber-button w-full py-2 text-sm" onClick={dismiss}>
          Продолжить
        </button>
      }
    >
      <div className="space-y-4 p-4">
        <p className="text-sm text-content-secondary">
          <IconText>{ending.description}</IconText>
        </p>
        {ending.epilogue && (
          <blockquote className="border-l-2 border-cyan-500/60 pl-3 text-sm italic leading-relaxed text-cyan-100">
            <span className="mr-1 not-italic text-xs text-cyan-400">ИКАР:</span>
            <IconText>{ending.epilogue}</IconText>
          </blockquote>
        )}
        {/*
          Было: «Остальные три концовки требуют другого стиля игры — и другого ИКАРа». Неверно
          дважды: со второй концовки «остальных» уже не три, а ИКАР один — меняется стиль игры
          игрока, а не экземпляр персонажа (AGENT_SCENARIO_IMPLEMENTATION, §5).
        */}
        <p className="text-xs text-content-faint">
          Игра не заканчивается: концовка записана.
          {reward ? ` Награда «${reward.name}» ждёт в панели «Престиж»,` : ' Награда ждёт в панели «Престиж»,'}{' '}
          и следующий престиж даст ещё {qpPerEnding()} QP. Собрано концовок: {collected} из {ENDING_COUNT}.
          {collected < ENDING_COUNT && ' Остальные требуют другого стиля игры.'}
        </p>
      </div>
    </Modal>
  );
}
