/**
 * ЧТО ДЕЛАТЬ С ПУНКТОМ СПИСКА ПРЯМО СЕЙЧАС (bigplan 77): поставить, изучить, купить — и почему не «поставить».
 *
 * Полоса над картой, строка списка и расшифровка решали это порознь: молоток открывал каталог, полоса вела туда же, а
 * шахту без жилы все трое предлагали строить. Ответ один на всех.
 */
import type { Building, GameState, ResourceType } from '../core/gameTypes';
import type { CultureBuildingType } from '../core/gameTypes.culture';
import { getCultureBuilding, isCultureBuilding } from '../core/constants/cultureBuildings';
import { resourceLabel } from '../core/i18n/label';
import { D } from '../core/math/format';
import { buildingGateOf, buildingKey, isBuildingOpen, isInCatalog } from '../core/systems/buildingAccess';
import { canPlaceOnGrid } from '../core/systems/defensePlacement';
import { requiredDepositForBuilding } from '../core/systems/deposits';
import { findDepositSpot } from '../core/systems/depositSpot';
import { freeVeins, noVeinText, veinPlaceOf } from '../core/systems/freeVeins';
import type { GoalTarget } from '../core/systems/goalLinks';
import { missingOffer } from '../core/systems/missingGoods';
import { supplyAdvice } from '../core/systems/supplyAdvice';
import { useGameStore } from './gameStore';
import { takeBuilding } from './placement';
import { supplyGoalLink } from './supplyLinks';
import { useUiStore } from './uiStore';

export interface PlanStep {
  /** Как назвать пункт: здание — своим именем, ресурс, которого здесь не добыть, — покупкой. */
  title: string;
  /** Что мешает; null — ничего. */
  obstacle: string | null;
  /** Кнопка: взять здание в руку или перейти туда, где препятствие снимают. null — нажимать нечего. */
  action: { label: string; build: string } | { label: string; target: GoalTarget } | null;
  /** Ресурса уже столько, сколько просил список: осталось отметить. */
  reached?: boolean;
}

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
type Way = Omit<PlanStep, 'title'>;

/** Встанет ли здание на базе: оборона платформы здесь не работает, добытчику нужна свободная жила. */
export function baseFits(state: Pick<GameState, 'grid'>): (building: Building) => boolean {
  const free = freeVeins(state.grid);
  return ({ id }) => canPlaceOnGrid(id, 'base') && (veinPlaceOf(id, free, state.grid.deposits)?.state ?? 'free') === 'free';
}

/** Чем закрыто здание — и дорога к тому, что его откроет. */
function lockStep(building: Building, state: GameState): Way | null {
  const gate = buildingGateOf(state);
  if (isBuildingOpen(building, gate)) return null;
  const key = buildingKey(building, gate);
  if (key?.technologyId) {
    return { obstacle: `Нужна технология «${key.name}»`, action: { label: 'Изучить', target: { to: 'technology', technologyId: key.technologyId } } };
  }
  if (key) {
    return { obstacle: `Нужен квантовый чертёж «${key.name}»`, action: { label: 'Чертежи', target: { to: 'prestige', tab: 'blueprints' } } };
  }
  if (isInCatalog(building, gate) && isCultureBuilding(building.id)) {
    const level = getCultureBuilding(building.id as CultureBuildingType)?.requiredCultureLevel ?? 1;
    return { obstacle: `Нужна культура уровня ${level}`, action: { label: 'Культура', target: { to: 'section', section: 'culture' } } };
  }
  return { obstacle: 'Откроется позже, вместе со своей главой', action: null };
}

/** Где взять ресурс: рынок с готовым числом, а не продаёт — то, что советуют и остальные экраны. */
function resourceWay(resource: ResourceType, target: number | null, state: GameState): Way {
  const advice = supplyAdvice(resource, state);
  const obstacle = advice.short ? `Здесь не добыть: ${advice.short}` : null;
  const have = state.resources[resource]?.amount ?? D(0);
  if (target !== null && have.gte(target)) return { obstacle, action: null, reached: true };
  // Цели нет — спрашиваем про одну штуку сверх запаса: ответ тот же, а числа в ссылке не будет.
  const offer = missingOffer(resource, target === null ? have.add(1) : D(target), have, state);
  if (offer) {
    const amount = target === null ? undefined : offer.amount.toString();
    return { obstacle, action: { label: 'Купить', target: { to: 'market', tab: 'spot', good: offer.good, amount } } };
  }
  return { obstacle, action: supplyGoalLink(advice) };
}

export function planStep(item: { kind: string; refId: string | null; targetCount?: number | null }, state: GameState): PlanStep | null {
  if (!item.refId) return null;
  if (item.kind === 'resource') {
    const way = resourceWay(item.refId as ResourceType, item.targetCount ?? null, state);
    const label = resourceLabel(item.refId);
    return { ...way, title: way.obstacle ? `${way.action?.label === 'Купить' ? 'Купить на рынке' : 'Достать'}: ${label}` : label };
  }
  const building = item.kind === 'building' ? state.buildings.find((b) => b.id === item.refId) : undefined;
  if (!building) return null;
  const title = building.name;
  const locked = lockStep(building, state);
  if (locked) return { ...locked, title };
  const noVein = noVeinText(veinPlaceOf(building.id, freeVeins(state.grid), state.grid.deposits), 'base');
  if (noVein) {
    // Ставить некуда — нужна не шахта, а то, что она добывает.
    const goods = Object.keys(building.production)[0] as ResourceType;
    return { title, obstacle: capital(noVein), action: resourceWay(goods, null, state).action };
  }
  return { title, obstacle: null, action: { label: 'Поставить', build: building.id } };
}

/**
 * Взять здание из списка в руку, как молоток каталога. Списки — про базу: с платформы сначала туда. Добытчику сразу
 * показываем жилу: на большом поле её ещё надо найти.
 */
export function takeFromPlan(buildingId: string): void {
  if (useGameStore.getState().galaxies.activePlatformId) useGameStore.getState().setActivePlatform(null);
  takeBuilding(buildingId);
  const { grid, buildings } = useGameStore.getState();
  const deposit = requiredDepositForBuilding(buildingId);
  const spot = deposit && findDepositSpot(grid, deposit, buildings);
  if (spot) useUiStore.getState().showTile(spot);
}
