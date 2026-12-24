/**
 * ПОЧЕМУ ЗДЕСЬ НЕЛЬЗЯ ПОСТРОИТЬ (аудит 12.2026, п. 145).
 *
 * Постройка отказывала молча по девяти причинам: клик по карте, звука нет, здания нет, и
 * понять, чего не хватило, нечем. Причина теперь считается одним местом для базы и платформы,
 * а стор превращает её в уведомление.
 *
 * Порядок проверок — от «сюда вообще нельзя» к «не хватает денег»: сообщать о нехватке стали
 * на клетке, где здание всё равно не встанет, значит послать игрока копить зря.
 */

import type Decimal from 'break_eternity.js';
import type { Building, GridCoord, GridState, ResourceType } from '../gameTypes';
import { depositLabel, resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';
import { canPlaceOnGrid } from './defensePlacement';
import { isDepositExhausted, requiredDepositForBuilding } from './deposits';

export interface PlacementInput {
  kind: 'base' | 'platform';
  grid: Pick<GridState, 'width' | 'height' | 'tiles' | 'deposits' | 'depositReserves'>;
  pos: GridCoord;
  /** Центральная клетка: на базе там ядро, на платформе — стыковочный узел. */
  basePos: GridCoord;
  building: Pick<Building, 'id' | 'name'>;
  /** Сколько ещё нужно каждого ресурса на складе базы; пусто — хватает. */
  missing: Partial<Record<ResourceType, Decimal>>;
  /** Сколько ещё нужно кредитов; нет или ноль — хватает. */
  missingCredits?: Decimal;
  /** Есть выполненные поручения с незабранной наградой: в первой главе это главный доход. */
  rewardWaiting?: boolean;
  blueprintOwned: boolean;
  cultureOpen: boolean;
}

/** Причина отказа словами для игрока или null — строить можно. */
export function placementRefusal(input: PlacementInput): string | null {
  const { kind, grid, pos, basePos, building } = input;
  const key = `${pos.x},${pos.y}`;

  if (!canPlaceOnGrid(building.id, kind)) {
    return kind === 'platform'
      ? `${building.name} защищает только главную базу — на платформе ставьте оборону платформы.`
      : `${building.name} работает только на орбитальной платформе.`;
  }
  if (pos.x < 0 || pos.y < 0 || pos.x >= grid.width || pos.y >= grid.height) {
    return 'Эта клетка за пределами поля.';
  }
  if (pos.x === basePos.x && pos.y === basePos.y) {
    return kind === 'platform' ? 'В центре платформы строить нельзя.' : 'Эту клетку занимает ядро базы.';
  }
  if (grid.tiles[key]) return 'Клетка уже занята.';

  const deposit = requiredDepositForBuilding(building.id);
  if (deposit && grid.deposits?.[key] !== deposit) {
    return `${building.name}: нужна клетка с месторождением «${depositLabel(deposit)}».`;
  }
  /*
   * На выработанной жиле новую шахту не поставить (bigplan.md, пункт 38): иначе снос руины и
   * постройка на том же месте были бы бесконечным источником возврата, а сама шахта не
   * добывала бы ничего. У платформы запасов нет — там жила не кончается.
   */
  if (deposit && isDepositExhausted(grid.depositReserves, key)) {
    return `Месторождение «${depositLabel(deposit)}» здесь выработано.`;
  }

  if (!input.blueprintOwned) return `${building.name}: нужен квантовый чертёж — он покупается в панели «Престиж».`;
  if (!input.cultureOpen) return `${building.name}: нужен более высокий уровень культуры.`;

  const missing = Object.entries(input.missing) as Array<[ResourceType, Decimal]>;
  const lack: string[] = [];
  if (missing.length > 0) {
    lack.push(`Не хватает на складе базы: ${missing.map(([res, n]) => `${resourceLabel(res)} ${formatNumber(n)}`).join(', ')}.`);
  }
  if (input.missingCredits?.gt(0)) {
    lack.push(`Не хватает кредитов: ${formatNumber(input.missingCredits)} ₡.`);
    if (input.rewardWaiting) lack.push('Заберите награду за выполненное поручение.');
  }
  return lack.length > 0 ? lack.join(' ') : null;
}
