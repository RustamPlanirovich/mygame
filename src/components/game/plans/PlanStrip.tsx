/**
 * ЗАКРЕПЛЁННЫЙ СПИСОК — СТРОКОЙ НАД КАРТОЙ (bigplan 73): «Компьютер 3/6 · дальше: Завод Микросхем [Поставить]».
 *
 * Список жил в разделе, а строят на карте: чтобы вспомнить следующее здание, приходилось закрывать каталог и
 * открывать «Планы». Закрепил — и он идёт рядом с целью главы, пока не сделан.
 */

import { ClipboardList } from 'lucide-react';
import { nextPlanItem, planProgress } from '../../../core/plans/planProgress';
import { getTechnologyForBuilding, isBuildingUnlocked } from '../../../core/constants/technologies';
import { resourceLabel } from '../../../core/i18n/label';
import type { GoalTarget } from '../../../core/systems/goalLinks';
import { followGoalLink } from '../../../features/goalNavigation';
import { useGameStore } from '../../../features/gameStore';
import { usePlansStore } from '../../../features/plansStore';
import { useUiStore } from '../../../features/uiStore';
import { useSectionOpen } from '../../../hooks/useSectionOpen';
import type { PlanItem, ProductionPlan } from '../../../utils/plansApi';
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
  return (
    <div className="flex items-center gap-2 rounded border border-cyber-blue/40 bg-cyber-black/95 px-2.5 py-1 shadow-lg">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs" onClick={openPlans} title="Открыть «Планы»">
        <ClipboardList size={13} className="shrink-0 text-cyber-blue" />
        <span className="min-w-0 truncate text-cyber-text">
          {plan.title} <span className="font-mono tabular-nums text-cyber-text-dim">{done}/{total}</span>
          {next ? <NextTitle item={next} /> : <span className="text-cyber-green"> · всё готово</span>}
        </span>
      </button>
      {next ? (
        <NextButton item={next} />
      ) : (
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

function NextTitle({ item }: { item: PlanItem }) {
  const building = useGameStore((s) => (item.kind === 'building' ? s.buildings.find((b) => b.id === item.refId)?.name : undefined));
  const title = item.kind === 'note' ? item.text : item.kind === 'building' ? (building ?? item.text) : resourceLabel(item.refId ?? '');
  return <span className="text-cyber-text-dim"> · дальше: <span className="text-cyber-text">{title}</span></span>;
}

/** Здание ставят, закрытое — открывают технологией; ресурсу и заметке кнопка не нужна: строка ведёт в список. */
function NextButton({ item }: { item: PlanItem }) {
  const technologies = useGameStore((s) => s.research.technologies);
  if (item.kind !== 'building' || !item.refId) return null;
  const technology = isBuildingUnlocked(item.refId, technologies) ? null : getTechnologyForBuilding(item.refId);
  const target: GoalTarget = technology
    ? { to: 'technology', technologyId: technology.id }
    : { to: 'building', buildingId: item.refId };
  return (
    <button type="button" className="btn btn-xs hud-touch shrink-0" onClick={() => followGoalLink({ target })}>
      {technology ? 'Изучить' : 'Поставить'}
    </button>
  );
}
