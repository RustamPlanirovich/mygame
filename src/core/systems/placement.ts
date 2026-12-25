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
import type { Building, DepositType, GridCoord, GridState, ResourceType } from '../gameTypes';
import { depositLabel, resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';
import { canPlaceOnGrid } from './defensePlacement';
import { isDepositExhausted, requiredDepositForBuilding } from './deposits';

type Amounts = Partial<Record<ResourceType, Decimal>>;

/** Чего не хватает на цену здания. */
export interface Shortage {
  /** Сколько ещё нужно каждого ресурса на складе базы; пусто — хватает. */
  missing: Amounts;
  /**
   * Цена больше самого склада: копить бесполезно, нужно место. Отказ «не хватает энергии 150» при полном
   * накопителе звал ждать того, что не наступит никогда (bigplan 71).
   */
  tooSmall?: Partial<Record<ResourceType, { need: Decimal; cap: Decimal }>>;
  /** Сколько ещё нужно кредитов; нет или ноль — хватает. */
  missingCredits?: Decimal;
}

/** Одна сверка цены со складом — для отказа на карте и для строки каталога. */
export function shortageOf(
  cost: Amounts,
  creditCost: Decimal,
  stockOf: (resource: ResourceType) => { held: Decimal; cap: Decimal },
  credits: Decimal,
): Shortage {
  const missing: Amounts = {};
  const tooSmall: NonNullable<Shortage['tooSmall']> = {};
  for (const [res, need] of Object.entries(cost) as Array<[ResourceType, Decimal]>) {
    const { held, cap } = stockOf(res);
    if (held.gte(need)) continue;
    missing[res] = need.sub(held);
    if (need.gt(cap)) tooSmall[res] = { need, cap };
  }
  return { missing, tooSmall, missingCredits: creditCost.sub(credits) };
}

const listAmounts = (amounts: Amounts) =>
  (Object.entries(amounts) as Array<[ResourceType, Decimal]>).map(([res, n]) => `${resourceLabel(res)} ${formatNumber(n)}`);

/** Нехватка одной строкой для каталога: «Руда 30, 200 ₡»; '' — хватает всего. */
export function shortageLine({ missing, missingCredits }: Shortage): string {
  const parts = listAmounts(missing);
  if (missingCredits?.gt(0)) parts.push(`${formatNumber(missingCredits)} ₡`);
  return parts.join(', ');
}

/** Чего не хватает, фразами; пусто — хватает всего. */
export function describeShortage({ missing, tooSmall = {}, missingCredits }: Shortage): string[] {
  const out: string[] = [];
  for (const [res, { need, cap }] of Object.entries(tooSmall) as Array<[ResourceType, { need: Decimal; cap: Decimal }]>) {
    out.push(
      res === 'energy'
        ? `Накопитель мал: нужно ${formatNumber(need)} энергии, а помещается ${formatNumber(cap)}. Сначала поставьте конденсатор.`
        : `Склад мал: «${resourceLabel(res)}» — нужно ${formatNumber(need)}, а помещается ${formatNumber(cap)}. Сначала постройте склад.`,
    );
  }
  const waiting = listAmounts(Object.fromEntries(Object.entries(missing).filter(([res]) => !(res in tooSmall))));
  if (waiting.length > 0) out.push(`Не хватает на складе базы: ${waiting.join(', ')}.`);
  if (missingCredits?.gt(0)) out.push(`Не хватает кредитов: ${formatNumber(missingCredits)} ₡.`);
  return out;
}

export interface PlacementInput extends Shortage {
  kind: 'base' | 'platform';
  grid: Pick<GridState, 'width' | 'height' | 'tiles' | 'deposits' | 'depositReserves'>;
  pos: GridCoord;
  /** Центральная клетка: на базе там ядро, на платформе — стыковочный узел. */
  basePos: GridCoord;
  building: Pick<Building, 'id' | 'name'>;
  /** Есть выполненные поручения с незабранной наградой: в первой главе это главный доход. */
  rewardWaiting?: boolean;
  blueprintOwned: boolean;
  cultureOpen: boolean;
}

/** Живая жила, которую здание закроет собой: добытчика на неё уже не поставить. null — закрывать нечего (bigplan 77). */
export function veinUnder(
  grid: Pick<GridState, 'deposits' | 'depositReserves'>,
  pos: GridCoord,
  buildingId: string,
): DepositType | null {
  const key = `${pos.x},${pos.y}`;
  const deposit = grid.deposits?.[key];
  if (!deposit || requiredDepositForBuilding(buildingId) || isDepositExhausted(grid.depositReserves, key)) return null;
  return deposit;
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
  if (grid.tiles[key]) return `Клетка уже занята: «${building.name}» ставят на свободную.`;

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

  if (!input.blueprintOwned) return `${building.name}: нужен квантовый чертёж — их покупают в «Престиже», на вкладке «Чертежи».`;
  if (!input.cultureOpen) return `${building.name}: нужен более высокий уровень культуры.`;

  const lack = describeShortage(input);
  if (input.missingCredits?.gt(0) && input.rewardWaiting) lack.push('Заберите награду за выполненное поручение.');
  return lack.length > 0 ? lack.join(' ') : null;
}
