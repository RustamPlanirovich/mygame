/**
 * СЦЕНА КОНЦОВКИ (Scens/16, §6; Scens/15, §2 — канал «сцены»).
 *
 * Одна из шести модалок за всю игру: пролог и главы идут репликами в лог, а концовка —
 * единственное место, где игра имеет право остановить игрока. Показывается один раз, по
 * `endgame.pendingScene`, которое ставит achieveEnding; поле не сериализуется, поэтому
 * перезагрузка страницы сцену не повторит.
 *
 * Здесь нет наград и кнопок «дальше в престиж»: сцена — это текст ИКАРа, а не меню.
 * Всё остальное (престиж-улучшение за концовку, QP) лежит в панели мегаструктур и престижа.
 */
import { useGameStore } from '../../features/gameStore';
import { GAME_ENDINGS } from '../../core/constants/megastructures';
import { Modal } from '../ui';
import { IconText } from '../ui/icons';

export function EndingSceneModal() {
  const pending = useGameStore((s) => s.endgame.pendingScene ?? null);
  const dismiss = useGameStore((s) => s.dismissEndingScene);
  if (!pending) return null;

  const ending = GAME_ENDINGS[pending];
  if (!ending) return null;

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
      <div className="space-y-4 p-1">
        <p className="text-sm text-content-secondary">
          <IconText>{ending.description}</IconText>
        </p>
        {ending.epilogue && (
          <blockquote className="border-l-2 border-cyan-500/60 pl-3 text-sm italic leading-relaxed text-cyan-100">
            <span className="mr-1 not-italic text-xs text-cyan-400">ИКАР:</span>
            <IconText>{ending.epilogue}</IconText>
          </blockquote>
        )}
        <p className="text-xs text-content-faint">
          Игра не заканчивается: концовка записана, награда за неё ждёт в панели «Престиж».
          Остальные три концовки требуют другого стиля игры — и другого ИКАРа.
        </p>
      </div>
    </Modal>
  );
}
