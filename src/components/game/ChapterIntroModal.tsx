/**
 * ОКНО НОВОЙ ГЛАВЫ (bigplan 71).
 *
 * После перезапуска игрок оказывался на пустом поле с лишними пунктами в меню — и сам угадывал, что
 * изменилось. Окно говорит три вещи: какая глава, что она открыла и с чего начать. Показывается один
 * раз, по `scenario.introChapter`; в сейв оно не пишется, как и сцена концовки.
 */
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { chapterIntro, scenarioGoal } from '../../core/systems/scenarioGoal';
import { Modal } from '../ui';
import { IconText } from '../ui/icons';

export function ChapterIntroModal() {
  const intro = useGameStore(useShallow(chapterIntro));
  const goal = useGameStore(useShallow((s) => (s.scenario.introChapter ? scenarioGoal(s) : null)));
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
