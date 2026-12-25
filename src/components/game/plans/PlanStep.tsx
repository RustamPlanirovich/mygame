/**
 * Что делать с пунктом сейчас — для строки списка, расшифровки и полосы над картой: ответ один (features/planSteps.ts,
 * bigplan 77).
 */
import { Hammer, Lock } from 'lucide-react';
import { planStep, takeFromPlan, type PlanStep } from '../../../features/planSteps';
import { useGameStore } from '../../../features/gameStore';
import { useNowTicker } from '../../../hooks/useNowTicker';
import { PlaceLink } from '../PlaceLink';

/** Раз в секунду, а не на каждом шаге игры: технологию изучают и жилу занимают реже. */
export function usePlanStep(item: { kind: string; refId: string | null; targetCount?: number | null } | null): PlanStep | null {
  useNowTicker(1000);
  return item && planStep(item, useGameStore.getState());
}

/** «Нужна технология «…» · Изучить ▸»; ничего не мешает — ничего и не пишем. */
export function StepObstacle({ step }: { step: PlanStep }) {
  if (!step.obstacle) return null;
  return (
    <span className="text-warning">
      <Lock size={9} className="inline -translate-y-px" /> {step.obstacle}
      {step.action && 'target' in step.action && (
        <>
          {' · '}
          <PlaceLink target={step.action.target}>{step.action.label}</PlaceLink>
        </>
      )}
    </span>
  );
}

/** Молоток: здание сразу в руку. Закрытому и тому, чему негде встать, молотка нет. */
export function TakeButton({ step, size = 12, className = 'h-6 w-6' }: { step: PlanStep | null; size?: number; className?: string }) {
  const action = step?.action;
  if (!action || !('build' in action)) return null;
  return (
    <button
      type="button"
      onClick={() => takeFromPlan(action.build)}
      title="Взять здание в руку и поставить на карте"
      aria-label="Взять здание в руку и поставить на карте"
      className={`icon-btn shrink-0 ${className}`}
    >
      <Hammer size={size} />
    </button>
  );
}
