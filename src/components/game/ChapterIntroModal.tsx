/**
 * ОКНО НОВОЙ ГЛАВЫ (bigplan 71).
 *
 * После перезапуска игрок оказывался на пустом поле с лишними пунктами в меню — и сам угадывал, что
 * изменилось. Окно говорит три вещи: какая глава, что она открыла и с чего начать. Показывается один
 * раз, по `scenario.introChapter`; в сейв оно не пишется, как и сцена концовки.
 *
 * Новый круг называет ещё и то, что дало вознесение (bigplan 73): после самого дорогого сброса в игре окно
 * говорило «всё заново», а прибавки и открывшееся надо было искать на вкладке престижа.
 */
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { useUiStore, type PrestigeTabId } from '../../features/uiStore';
import { goalLinks } from '../../core/systems/goalLinks';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { formatPoints } from '../../core/systems/confirmTexts';
import { ascensionRewardLines } from '../../core/systems/restartSummary';
import { chapterIntro, scenarioGoal } from '../../core/systems/scenarioGoal';
import { Modal } from '../ui';
import { IconText } from '../ui/icons';

function Spend({ have, onSpend }: { have: string; onSpend: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded border border-edge px-3 py-2">
      <span className="text-sm text-content-primary">
        У вас <b className="text-info">{have}</b>
      </span>
      <button type="button" className="btn hud-touch" onClick={onSpend}>
        Потратить ▸
      </button>
    </div>
  );
}

export function ChapterIntroModal() {
  const intro = useGameStore(useShallow(chapterIntro));
  // Песочница шаги главы не засчитывает, и карточка цели в ней скрыта: звать к первой цели нечестно.
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps.currentMapId));
  const goal = useGameStore(useShallow((s) => (s.scenario.introChapter && !inSandbox ? scenarioGoal(s) : null)));
  const ascension = useGameStore((s) => s.ascension);
  // Круг начинается с первой главы — других поводов показать её окно нет (scenarioAfterAscension).
  const newCycle = useGameStore((s) => s.scenario.introChapter === 1 && s.ascension.ascensionCount > 0);
  const quantumPoints = useGameStore((s) => s.prestige.availableQuantumPoints);
  const prestigeOpen = useGameStore((s) => canOpenSection(s, 'prestige'));
  const dismiss = useGameStore((s) => s.dismissChapterIntro);
  if (!intro) return null;

  const spend = (tab: PrestigeTabId) => {
    dismiss();
    useUiStore.getState().openPrestige(tab);
  };

  const link = goal ? goalLinks(useGameStore.getState(), goal)[0] : undefined;

  return (
    <Modal
      open
      onClose={dismiss}
      title={intro.title}
      subtitle={intro.subtitle}
      size="md"
      footer={
        <div className="flex gap-2">
          {link && (
            <button
              type="button"
              className="btn flex-1"
              onClick={() => {
                dismiss();
                followGoalLink(link);
              }}
            >
              {link.label}
            </button>
          )}
          <button type="button" className="btn-primary flex-1" onClick={dismiss}>
            Начать
          </button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <blockquote className="border-l-2 border-info/60 pl-3 text-sm italic leading-relaxed text-content-primary">
          <span className="mr-1 not-italic text-[0.75rem] text-info">ИКАР:</span>
          <IconText>{intro.line}</IconText>
        </blockquote>
        <p className="text-sm text-content-secondary">{intro.opens}</p>
        {newCycle && (
          <div className="rounded border border-purple-400/40 p-3">
            <p className="text-sm font-bold text-purple-300">Вознесение {ascension.ascensionCount} дало:</p>
            <ul className="mt-1.5 space-y-0.5 text-[0.75rem] text-content-secondary">
              {ascensionRewardLines(ascension.ascensionCount, ascension.upgrades, 'открылось').map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        {/* Очки только что пришли, а где их тратить, окно говорило словами — и о QP молчало вовсе (bigplan 73). */}
        {newCycle && ascension.ascensionPoints > 0 && (
          <Spend have={`${formatPoints(ascension.ascensionPoints)} AP`} onSpend={() => spend('ascension')} />
        )}
        {quantumPoints > 0 && prestigeOpen && (
          <Spend have={`${formatPoints(quantumPoints)} QP`} onSpend={() => spend('upgrades')} />
        )}
        {inSandbox && <p className="text-[0.75rem] text-warning">{SANDBOX_RULES}</p>}
        {goal && (
          <div className="rounded border border-cyber-green/40 p-3">
            <p className="text-sm text-cyber-green">Первая цель: {goal.task}</p>
            <p className="mt-1.5 text-[0.75rem] leading-snug text-content-secondary">{goal.why}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
