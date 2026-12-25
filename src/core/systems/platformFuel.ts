/**
 * ТОПЛИВО ЭЛЕКТРОСТАНЦИЙ НА ПЛАТФОРМЕ — чем они живут и что сказать, когда бак пуст (bigplan 73).
 *
 * До этого станция на платформе работала и без топлива, поэтому о нём не говорилось нигде: в «Топливе
 * перевозок» речь о караванах. Теперь пустой бак гасит платформу вместе с турелями, а значит о нём
 * обязаны сказать карточка, инспектор и ИКАР — и одними словами.
 *
 * ВЫХОД ЕСТЬ ВСЕГДА, И ЕГО НАЗЫВАЮТ. Платформа, которая сама качает нефть и сама её жжёт, без энергии
 * не запустится: стоит станция → стоит добыча → нет топлива. Караван с базы и солнечная панель от её
 * энергии не зависят (стройматериалы берутся со склада базы), поэтому в совете всегда оба.
 */

import type Decimal from 'break_eternity.js';
import type { Building, PlatformFuel, ResourceType, SpacePlatform } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { formatNumber, formatPercent } from '../math/format';
import { balanceNumber } from '../tuning/balance';
import { formatRemaining } from './jobs';

const FUEL_GRACE_MINUTES = balanceNumber({
  key: 'platform.fuel_grace_minutes',
  group: 'Платформы',
  section: 'Топливо станций',
  label: 'Отсрочка платформам из старых сохранений',
  hint: 'Сколько минут их станции проработают без топлива — один раз, чтобы успеть его привезти',
  unit: 'мин',
  default: 15,
  min: 0,
  max: 1440,
  step: 1,
});

/** Отсрочка платформы, про которую сейв ещё не знает, что ей нужно топливо. */
export const oldPlatformFuelGrace = (): number => FUEL_GRACE_MINUTES.get() * 60;

/** Меньше этой доли — уже не «вполсилы», а стоит. */
const STOPPED_SHARE = 0.01;
/** Когда запаса мало: столько примерно и нужно, чтобы снарядить караван и дождаться его. */
const LOW_SECONDS = 10 * 60;
/**
 * И при этом бак пустеет: полного бака базового размера хватает станции меньше чем на десять минут, и «привезите
 * бензин» висело на карточке сразу после того, как его привезли (bigplan 77).
 */
const LOW_FILL = 1 / 3;

export type FuelTone = 'ok' | 'warning' | 'danger';

export const isFuelOut = (fuel: PlatformFuel): boolean => fuel.grace || fuel.share < STOPPED_SHARE;

/** Строка о топливе для карточки и инспектора. */
export function platformFuelLine(fuel: PlatformFuel): { text: string; tone: FuelTone } {
  const name = resourceLabel(fuel.resource);
  if (fuel.grace) {
    return { tone: 'danger', text: `Нет топлива: ${name}. Станции доработают на остатках ${formatRemaining((fuel.left ?? 0) * 1000)} и встанут.` };
  }
  if (isFuelOut(fuel)) return { tone: 'danger', text: `Нет топлива: ${name}. Станции стоят.` };
  if (fuel.share < 1) return { tone: 'warning', text: `Топлива не хватает: ${name}. Станции работают на ${formatPercent(fuel.share, 0)}.` };
  if (fuel.left === null) return { tone: 'ok', text: `Топливо: ${name}, запас не убывает.` };
  return {
    tone: fuel.left < LOW_SECONDS && (fuel.fill ?? 0) < LOW_FILL ? 'warning' : 'ok',
    text: `Топливо: ${name}, хватит на ${formatRemaining(fuel.left * 1000)}.`,
  };
}

/**
 * Станция в каталоге платформы: сколько жжёт и надолго ли хватит полного бака (bigplan 77). О том, что бензиновой
 * нужен рейс каждые десять минут, а солнечной — ничего, узнавали, когда турели уже молчали. null — не станция.
 */
export function stationFuelOffer(building: Pick<Building, 'production' | 'consumption'>, cap: (r: ResourceType) => Decimal | undefined): string | null {
  if (!building.production?.energy?.gt(0)) return null;
  const burns = (Object.entries(building.consumption ?? {}) as [ResourceType, Decimal][]).filter(([r, perSecond]) => r !== 'energy' && perSecond.gt(0));
  if (burns.length === 0) return 'Топливо не нужно';
  const lasts = Math.min(...burns.map(([r, perSecond]) => (cap(r) ?? perSecond.mul(0)).div(perSecond).toNumber()));
  return `Жжёт: ${burns.map(([r, perSecond]) => `${resourceLabel(r)} ${formatNumber(perSecond)}/с`).join(', ')} · полного бака хватит на ${formatRemaining(lasts * 1000)}`;
}

const lower = (fuel: readonly PlatformFuel[]): string => fuel.map((f) => resourceLabel(f.resource).toLowerCase()).join(' и ');

/** Что сделать — одинаково на карточке, в плашке и у ИКАРа. */
export const fuelAdvice = (fuel: readonly PlatformFuel[]): string =>
  `Привезите ${lower(fuel)} караваном или поставьте на платформе солнечную панель: ей топливо не нужно.`;

/** Платформа, у которой станции встали или вот-вот встанут; первой — та, что уже стоит. */
export function platformOutOfFuel(platforms: readonly SpacePlatform[]): { platform: SpacePlatform; fuel: PlatformFuel[] } | null {
  const dry = platforms
    .map((platform) => ({ platform, fuel: (platform.status?.fuel ?? []).filter(isFuelOut) }))
    .filter((row) => row.fuel.length > 0);
  return dry.find((row) => row.fuel.some((f) => !f.grace)) ?? dry[0] ?? null;
}

/** Реплика ИКАРа: называет платформу, топливо и что будет, если его не привезти. */
export function outOfFuelLine(platforms: readonly SpacePlatform[]): string | null {
  const found = platformOutOfFuel(platforms);
  if (!found) return null;
  const { platform, fuel } = found;
  const grace = fuel.find((f) => f.grace);
  const start = grace
    ? `На «${platform.name}» кончилось топливо. Станции доработают на остатках ${formatRemaining((grace.left ?? 0) * 1000)}, потом встанут, а с ними и турели.`
    : `«${platform.name}» осталась без топлива: станции встали, и турели замолчат вместе с ними.`;
  return `${start} ${fuelAdvice(fuel)}`;
}
