/**
 * ПОРЯДОК ДЕЙСТВИЙ НА КАРТОЧКЕ ЦЕЛИ (bigplan 77).
 *
 * Чего не хватает и с чего начать, стояло внутри абзаца прозы: игрок перечитывал его, чтобы понять, что нажать первым, а
 * названное место не нажималось. Каждое дело — своей строкой и ссылкой; то, что копится или строится само, — серым.
 */
import { useRef } from 'react';
import { goalSteps } from '../../core/systems/goalLinks';
import type { PlanStep } from '../../core/systems/goalPlan';
import type { ScenarioGoal } from '../../core/systems/scenarioGoal';
import { useGameStore } from '../../features/gameStore';
import { BuyMissing } from './BuyMissing';
import { PlaceLink } from './PlaceLink';

/** Список собирается заново каждый шаг игры: карточка перерисовывается, только когда поменялись слова. */
export function useGoalSteps(goal: ScenarioGoal | null): readonly PlanStep[] {
  const held = useRef<{ key: string; steps: readonly PlanStep[] }>({ key: '[]', steps: [] });
  return useGameStore((s) => {
    const steps = goal ? goalSteps(s, goal) : [];
    const key = JSON.stringify(steps);
    if (key !== held.current.key) held.current = { key, steps };
    return held.current.steps;
  });
}

export function GoalSteps({ steps }: { steps: readonly PlanStep[] }) {
  return (
    <ol className="mt-1.5 space-y-0.5 text-[12px] leading-snug">
      {steps.map(({ kind, text, target, offer }, index) => (
        <li key={text} className={`hud-goal-step flex items-baseline gap-1.5 ${kind === 'wait' ? 'text-cyber-text-dim' : 'text-cyber-text'}`}>
          <span className="w-3 shrink-0 text-right font-mono tabular-nums text-cyber-text-dim">{index + 1}</span>
          <span className="min-w-0 flex-1">
            {target ? <PlaceLink target={target}>{text}</PlaceLink> : text}
            {offer && (
              <>
                {target ? ' или ' : '. '}
                <BuyMissing offer={offer} />
              </>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
