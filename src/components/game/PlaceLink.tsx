/**
 * ССЫЛКА НА МЕСТО В ИГРЕ (bigplan 73): названо здание, технология или раздел — значит, нажимается.
 *
 * Советы называли место словами, и искать его приходилось через меню. Куда вести, решает то же правило, что
 * у карточки цели (core/systems/goalLinks.ts). Раздел ещё закрыт — остаётся просто текст: ссылка в закрытое
 * обещала бы то, чего нет.
 */
import type { ReactNode } from 'react';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { targetSection, type GoalTarget } from '../../core/systems/goalLinks';
import { followGoalLink } from '../../features/goalNavigation';
import { useGameStore } from '../../features/gameStore';

export function PlaceLink({
  target,
  children,
  onGo,
  stayOnGrid,
  className = '',
}: {
  target: GoalTarget;
  children: ReactNode;
  /** Перед переходом: закрыть окно, из которого уходим. */
  onGo?: () => void;
  /** Каталог той сетки, на которой игрок сейчас, — для ссылок с платформы. */
  stayOnGrid?: boolean;
  className?: string;
}) {
  const section = targetSection(target);
  const open = useGameStore((s) => section === null || canOpenSection(s, section));
  if (!open) return <>{children}</>;
  return (
    <button
      type="button"
      className={`place-link ${className}`}
      onClick={() => {
        onGo?.();
        followGoalLink({ target, stayOnGrid });
      }}
    >
      {children}
      <span aria-hidden="true"> ▸</span>
    </button>
  );
}
