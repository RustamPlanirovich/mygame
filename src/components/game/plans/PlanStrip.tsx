/**
 * ЗАКРЕПЛЁННЫЙ СПИСОК — НАД КАРТОЙ (bigplan 73): «Компьютер 3/6», ниже — «дальше: Завод Микросхем [Поставить]».
 *
 * Список жил в разделе, а строят на карте: чтобы вспомнить следующее здание, приходилось закрывать каталог и
 * открывать «Планы». Закрепил — и он идёт рядом с целью главы, пока не сделан.
 *
 * Строк две: в одну на телефоне помещалось «Сделать: Компьютер 0/5 · д…», и что дальше, видно не было (bigplan 77).
 */

import { ClipboardList } from 'lucide-react';
import { nextPlanItem, planProgress } from '../../../core/plans/planProgress';
import { followGoalLink } from '../../../features/goalNavigation';
import { takeFromPlan } from '../../../features/planSteps';
import { usePlansStore } from '../../../features/plansStore';
import { useUiStore } from '../../../features/uiStore';
import { useSectionOpen } from '../../../hooks/useSectionOpen';
import type { ProductionPlan } from '../../../utils/plansApi';
import { usePlanStep } from './PlanStep';
import { useBuiltCount } from './useBuiltCount';

export function PlanStrip() {
  const allowed = useSectionOpen('plans');
  // Сами списки при входе в игру читает GameApp: по ним же считается значок в меню.
  const plan = usePlansStore((s) => s.plans.find((p) => p.pinned && !p.archived && p.items.length > 0) ?? null);
  return allowed && plan ? <Strip plan={plan} /> : null;
}

function Strip({ plan }: { plan: ProductionPlan }) {
  const built = useBuiltCount(plan.items);
  const openPlans = () => useUiStore.getState().open('plans');
  const { done, total } = planProgress(plan.items, built);
  const next = nextPlanItem(plan.items, built);
  const step = usePlanStep(next);
  const action = step?.action;
  return (
    <div className="flex items-center gap-2 rounded border border-cyber-blue/40 bg-cyber-black/95 px-2.5 py-1 shadow-lg">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs" onClick={openPlans} title="Открыть «Планы»">
        <ClipboardList size={13} className="shrink-0 text-cyber-blue" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5 text-cyber-text">
            <span className="min-w-0 truncate">{plan.title}</span>
            <span className="shrink-0 font-mono tabular-nums text-cyber-text-dim">
              {done}/{total}
            </span>
          </span>
          {next ? (
            <span className="block truncate text-cyber-text-dim">
              дальше: <span className="text-cyber-text">{step?.title ?? next.text}</span>
            </span>
          ) : (
            <span className="block text-cyber-green">всё готово</span>
          )}
        </span>
      </button>
      {action && (
        <button
          type="button"
          className="btn btn-xs hud-touch shrink-0"
          title={step.obstacle ?? undefined}
          onClick={() => ('build' in action ? takeFromPlan(action.build) : followGoalLink(action))}
        >
          {action.label}
        </button>
      )}
      {next && (next.kind === 'note' || step?.reached) && (
        // Заметку и накопленное отмечает только игрок: без кнопки здесь полоса ждала бы его в «Планах».
        <button
          type="button"
          className="btn btn-xs hud-touch shrink-0"
          onClick={() => void usePlansStore.getState().patchItem(plan.id, next.id, { done: true })}
        >
          Готово
        </button>
      )}
      {!next && (
        // Сделанный список сам над картой не нужен, но снять его может только тот, кто закрепил.
        <button
          type="button"
          className="btn btn-xs hud-touch shrink-0"
          onClick={() => void usePlansStore.getState().setPlanPinned(plan.id, false)}
        >
          Убрать
        </button>
      )}
    </div>
  );
}
