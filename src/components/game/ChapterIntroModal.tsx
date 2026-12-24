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
import { useUiStore } from '../../features/uiStore';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { formatPoints } from '../../core/systems/confirmTexts';
import { ascensionRewardLines } from '../../core/systems/restartSummary';
import { chapterIntro, scenarioGoal } from '../../core/systems/scenarioGoal';
import { Modal } from '../ui';
import { IconText } from '../ui/icons';

export function ChapterIntroModal() {
  const intro = useGameStore(useShallow(chapterIntro));
  // Песочница шаги главы не засчитывает, и карточка цели в ней скрыта: звать к первой цели нечестно.
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps.currentMapId));
  const goal = useGameStore(useShallow((s) => (s.scenario.introChapter && !inSandbox ? scenarioGoal(s) : null)));
  const ascension = useGameStore((s) => s.ascension);
  // Круг начинается с первой главы — других поводов показать её окно нет (scenarioAfterAscension).
  const newCycle = useGameStore((s) => s.scenario.introChapter === 1 && s.ascension.ascensionCount > 0);
  const dismiss = useGameStore((s) => s.dismissChapterIntro);
  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  const openSection = useUiStore((s) => s.open);
  if (!intro) return null;

  const showGoal = () => {
    dismiss();
    if (!goal?.section) return;
    if (goal.buildCategory) setUiPrefs({ buildPanel: { category: goal.buildCategory } });
    openSection(goal.section);
  };

  return (
    <Modal
      open
      onClose={dismiss}
      title={intro.title}
      subtitle={intro.subtitle}
      size="md"
      footer={
        <div className="flex gap-2">
          {goal?.section && (
            <button type="button" className="btn flex-1" onClick={showGoal}>
              {goal.button}
            </button>
          )}
          <button type="button" className="btn-primary flex-1" onClick={dismiss}>
            Начать
          </button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <blockquote className="border-l-2 border-cyan-500/60 pl-3 text-sm italic leading-relaxed text-cyan-100">
          <span className="mr-1 not-italic text-xs text-cyan-400">ИКАР:</span>
          <IconText>{intro.line}</IconText>
        </blockquote>
        <p className="text-sm text-content-secondary">{intro.opens}</p>
        {newCycle && (
          <div className="rounded border border-purple-400/40 p-3">
            <p className="text-sm font-bold text-purple-300">Вознесение {ascension.ascensionCount} дало:</p>
            <ul className="mt-1.5 space-y-0.5 text-xs text-content-secondary">
              {ascensionRewardLines(ascension.ascensionCount, ascension.upgrades, 'открылось').map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className="mt-1.5 text-xs text-cyber-text-dim">
              Ascension Points: {formatPoints(ascension.ascensionPoints)}. Их тратят в «Престиже», на вкладке «Вознесение».
            </p>
          </div>
        )}
        {inSandbox && <p className="text-xs text-cyber-yellow">{SANDBOX_RULES}</p>}
        {goal && (
          <div className="rounded border border-cyber-green/40 p-3">
            <p className="text-sm text-cyber-green">Первая цель: {goal.task}</p>
            <p className="mt-1.5 text-xs leading-snug text-cyber-text-dim">{goal.why}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
