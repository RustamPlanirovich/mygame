/**
 * ПОДПИСЬ ВИДИМОГО: что из состояния игры действительно нарисовано на карте.
 *
 * ЧТО БЫЛО. Карта перерисовывалась на каждом шаге игры, 20 раз в секунду: шаг отдаёт новую ссылку
 * на `grid.buffers`, хотя на экране не изменилось ничего (аудит 12.2026, п. 78 и 171). На 400
 * зданиях это 40 тысяч контуров в секунду ради той же картинки.
 *
 * КАК СЕЙЧАС. Из буферов, запасов жил и множителей считается короткая строка — ровно то, что
 * попадает на экран: цвет и длина полосы, руина, насыщенность жилы. Подпись та же — рисовать
 * нечего. Отрисовка берёт значения из ЭТИХ ЖЕ функций, уже округлённые до ступени: иначе картинка
 * могла бы отличаться от подписи, и клетка осталась бы со старым видом.
 *
 * Ссылкам здесь не верим намеренно: `buffers` может и меняться каждый шаг, и не меняться.
 */

import type { DepositReserves } from './deposits';
import { depositRatio, isDepositExhausted } from './deposits';
import { isInputStarved } from './flowMap';
import { EFFICIENCY_WARN, tileEfficiency, type EfficiencyTone } from './tileEfficiency';

/** Ступеней в полосе и в насыщенности жилы. Полоса — 18 px при масштабе 1: ступень меньше пикселя. */
const STEPS = 20;

const toStep = (ratio: number) => Math.round(ratio * STEPS);

interface BuildingInput {
  production?: object;
  consumption?: object;
  powerGridRadius?: number;
}

/** Всё, что карте нужно знать о здании из каталога, разобранное один раз, а не на каждой клетке. */
export interface BuildingMapInfo {
  isSource: boolean;
  /** Есть ли у здания полоса эффективности: ничего не делает — нечего и показывать. */
  hasBar: boolean;
  energyOnly: boolean;
  /** Выпускает ресурс, который везут на склад: только такой выпуск режет дальность до базы. */
  delivers: boolean;
  /** Входы, кроме энергии: только они делают полосу красной «пусто на входе». */
  inputs: ReadonlyArray<{ resource: string; perSecond: number }>;
}

export function describeBuilding(b: BuildingInput): BuildingMapInfo {
  const produced = Object.keys(b.production ?? {});
  const consumed = Object.entries(b.consumption ?? {});
  return {
    isSource: (b.powerGridRadius ?? 0) > 0,
    hasBar: produced.length > 0 || consumed.length > 0,
    energyOnly: produced.length > 0 && produced.every((r) => r === 'energy'),
    delivers: produced.some((r) => r !== 'energy'),
    inputs: consumed
      .filter(([resource]) => resource !== 'energy')
      .map(([resource, rate]) => ({ resource, perSecond: Number(rate?.toString() ?? 0) })),
  };
}

/** Клетка с полосой эффективности. Собирается при отрисовке сцены, поэтому здесь только видимые. */
export interface BarCell {
  key: string;
  powered: boolean;
  logistics: number;
  info: BuildingMapInfo;
}

/** Клетка, вид которой зависит от запаса жилы. */
export interface DepositCell {
  key: string;
  /** На клетке добытчик: видно только «цела или выработана», насыщенность скрыта под зданием. */
  mined: boolean;
}

/** То, что меняет шаг игры. */
export interface LiveMapState {
  buffers: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
  depositReserves: DepositReserves | undefined;
  energyEfficiency: number;
  pollutionEfficiency: number;
  /** Множитель корпуса базы: он один на весь шаг, платформы тоже. */
  hull: number;
}

export interface BarView {
  tone: EfficiencyTone;
  /** Длина полосы, 0..1, с точностью до ступени. */
  length: number;
}

export function barView(cell: BarCell, live: LiveMapState): BarView {
  const buffer = live.buffers[cell.key];
  const { ratio, tone } = tileEfficiency({
    powered: cell.powered || cell.info.isSource,
    energyOnly: cell.info.energyOnly,
    energyEfficiency: live.energyEfficiency,
    pollutionEfficiency: live.pollutionEfficiency,
    logisticsEfficiency: cell.logistics,
    hull: live.hull,
    starved: cell.info.inputs.some((i) => isInputStarved(Number(buffer?.[i.resource] ?? 0), i.perSecond)),
  });
  // Пустой вход при хороших множителях — полная красная полоса, а не почти полная зелёная длина.
  const length = tone === 'bad' && ratio >= EFFICIENCY_WARN ? 1 : ratio;
  return { tone, length: toStep(length) / STEPS };
}

export interface DepositView {
  exhausted: boolean;
  /** Остаток жилы, 0..1, с точностью до ступени. */
  left: number;
}

export function depositView(reserves: DepositReserves | undefined, key: string): DepositView {
  return {
    exhausted: isDepositExhausted(reserves, key),
    left: toStep(depositRatio(reserves, key)) / STEPS,
  };
}

/** Подпись полос: сменилась — перерисовать только слой полос. */
export function barsSignature(cells: readonly BarCell[], live: LiveMapState): string {
  let out = '';
  for (const cell of cells) {
    const view = barView(cell, live);
    out += `${view.tone[0]}${toStep(view.length)},`;
  }
  return out;
}

/** Подпись жил: сменилась — здание стало руиной или жила заметно побледнела, рисовать всю сцену. */
export function depositsSignature(cells: readonly DepositCell[], reserves: DepositReserves | undefined): string {
  let out = '';
  for (const { key, mined } of cells) {
    const view = depositView(reserves, key);
    out += view.exhausted ? 'x,' : mined ? '+,' : `${toStep(view.left)},`;
  }
  return out;
}
