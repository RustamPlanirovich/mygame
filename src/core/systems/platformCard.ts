/**
 * ЧТО ПЛАТФОРМА ДАЁТ, ЧЕГО ЕЙ НЕ ХВАТАЕТ И ЧТО С НЕЙ СЕЙЧАС — строки карточки, шапки и плашки (bigplan 77).
 *
 * На карточке стояли корпус, топливо и турели, а ответа «что я с неё имею» не было: у платформы, чей газ некуда
 * складывать на базе, автовывоз не едет — и об этом тоже молчали.
 */
import type Decimal from 'break_eternity.js';
import type { Building, PlatformStatus, ResourceState, ResourceType, SpacePlatform } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { resourceLabel } from '../i18n/label';
import { D, formatNumber, formatPercent } from '../math/format';
import { galaxyDeposits } from './galaxyTexts';
import { formatRemaining } from './jobs';
import { AUTO_TRANSPORT_KEEP_SHARE, platformFlows } from './platformExport';
import type { PlatformView } from './platformSafety';

export interface CardLine {
  text: string;
  tone: 'ok' | 'muted' | 'warning';
}

const rate = (perSecond: number): string => `+${formatNumber(D(perSecond))}/с`;
const names = (list: readonly ResourceType[]): string => list.map((r) => resourceLabel(r)).join(', ');

export interface YieldContext {
  buildingsById: ReadonlyMap<string, Building>;
  /** Склад базы. */
  base: Partial<Record<ResourceType, Pick<ResourceState, 'amount' | 'max'>>>;
  autoTransport: boolean;
  /** Топливо перевозок: пусто — рейсов нет. */
  transportFuel: Decimal;
}

export interface PlatformYield {
  lines: CardLine[];
  /** Добытчиков и заводов нет: вместо строки о выпуске — какие здесь жилы. */
  idle: boolean;
}

/** «Даёт: Природный газ +1.50/с · на базу уезжает +0.50/с» — или почему не уезжает. */
export function platformYield(
  platform: Pick<SpacePlatform, 'galaxyId' | 'grid' | 'resources' | 'status'>,
  { buildingsById, base, autoTransport, transportFuel }: YieldContext,
): PlatformYield {
  const flows = platformFlows(platform.grid.tiles, buildingsById);
  if (flows.makes.size === 0) {
    const veins = galaxyDeposits(GALAXIES[platform.galaxyId] ?? {});
    return { idle: true, lines: [{ tone: 'muted', text: `Ничего не добывает${veins ? `: здесь жилы — ${veins}` : ''}.` }] };
  }

  const made = (Object.entries(platform.status?.made ?? {}) as [ResourceType, number][]).filter(([, perSecond]) => perSecond > 0);
  if (made.length === 0) return { idle: false, lines: [{ tone: 'warning', text: 'Сейчас ничего не даёт.' }] };
  const lines: CardLine[] = [{ tone: 'ok', text: `Даёт: ${made.map(([r, perSecond]) => `${resourceLabel(r)} ${rate(perSecond)}`).join(', ')}` }];

  if (!autoTransport) return { idle: false, lines: [...lines, { tone: 'muted', text: 'На базу не едет: автовывоз выключен.' }] };
  if (transportFuel.lte(0)) return { idle: false, lines: [...lines, { tone: 'warning', text: 'На базу не едет: нет топлива для перевозок.' }] };

  const full: ResourceType[] = [];
  const kept: ResourceType[] = [];
  const leaving: string[] = [];
  for (const [r] of made) {
    const stock = platform.resources[r];
    const home = base[r];
    const own = flows.uses.has(r);
    // Ставка склада — уже за вычетом того, что сожгли здания самой платформы.
    const spare = stock?.production.toNumber() ?? 0;
    if (home && home.max.gt(0) && home.amount.gte(home.max)) full.push(r);
    else if (own && stock && stock.amount.lt(stock.max.mul(AUTO_TRANSPORT_KEEP_SHARE.get()))) kept.push(r);
    else if (spare > 0) leaving.push(made.length > 1 ? `${resourceLabel(r)} ${rate(spare)}` : rate(spare));
  }
  if (leaving.length > 0) lines.push({ tone: 'ok', text: `На базу уезжает: ${leaving.join(', ')}` });
  if (full.length > 0) lines.push({ tone: 'warning', text: `На базу не едет, там полон склад: ${names(full)}` });
  if (kept.length > 0) {
    lines.push({ tone: 'muted', text: `Копится для своих зданий, пока не наберётся ${formatPercent(AUTO_TRANSPORT_KEEP_SHARE.get(), 0)} склада: ${names(kept)}` });
  }
  return { idle: false, lines };
}

/** Энергия: сколько даёт и нужно, чего не хватает сейчас и чего не хватит в бою. */
export function platformEnergyLines(status: PlatformStatus, stored: Decimal, battle: PlatformView['battle']): { lines: CardLine[]; short: boolean } {
  const gives = status.energyProduction;
  const needs = status.energyConsumption;
  const lack = needs - gives;
  const number = (value: number) => formatNumber(D(value));
  const lines: CardLine[] = [{ tone: 'muted', text: `Энергия: даёт ${number(gives)}, нужно ${number(needs)} ⚡/с` }];

  if (status.energyEfficiency < 1) {
    lines.push({ tone: 'warning', text: `Не хватает ${number(lack)} ⚡/с: здания и турели работают на ${formatPercent(status.energyEfficiency, 0)}` });
    return { lines, short: true };
  }
  if (lack > 0) {
    lines.push({ tone: 'warning', text: `Не хватает ${number(lack)} ⚡/с: запаса хватит на ${formatRemaining(stored.div(lack).toNumber() * 1000)}` });
    return { lines, short: true };
  }
  // В бою турели и щиты берут вдвое больше: узнавали об этом, когда они уже стреляли вполсилы.
  if (battle.forecast && battle.forecast.fire < 0.995) {
    lines.push({
      tone: 'warning',
      text: `В бою нужно ${number(battle.energy.battle)} ⚡/с: турели будут бить на ${formatPercent(battle.forecast.fire, 0)}`,
    });
    return { lines, short: true };
  }
  return { lines, short: false };
}

export interface PlatformAlarm {
  id: string;
  name: string;
  text: string;
}

/**
 * Платформа, которой прямо сейчас нужна помощь: гибнет — первой, стоит без топлива — следом. Плашка о ней жила пять
 * секунд, а две минуты до гибели экран молчал.
 */
export function platformAlarm(views: readonly PlatformView[]): PlatformAlarm | null {
  const dying = views
    .filter((v) => v.verdict.tone === 'danger')
    .sort((a, b) => (a.battle.threat.secondsToDestruction ?? 0) - (b.battle.threat.secondsToDestruction ?? 0))[0];
  if (dying) {
    const left = dying.battle.threat.secondsToDestruction;
    return { id: dying.platform.id, name: dying.platform.name, text: left === null ? 'гибнет' : `гибнет через ${formatRemaining(left * 1000)}` };
  }
  const dry = views.find((v) => v.battle.fuelOut.length > 0);
  return dry ? { id: dry.platform.id, name: dry.platform.name, text: 'нет топлива' } : null;
}
