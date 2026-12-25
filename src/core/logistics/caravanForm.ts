/**
 * ЧТО УЖЕ СТОИТ В ФОРМЕ КАРАВАНА (bigplan 73).
 *
 * «Куда» было пустым и при единственной платформе, а топливо на неё возят одним и тем же рейсом раз за разом —
 * каждый раз набирая его заново. Форма подставляет получателя, а прошлый рейс можно повторить. По ссылке
 * «нет топлива» приезжает уже заполненной (bigplan 77).
 */

import type Decimal from 'break_eternity.js';
import type { Building, CaravanTrip, IntergalacticLogisticsState, ResourceState, ResourceType, SpacePlatform } from '../gameTypes';
import { platformTitle, resourceLabel } from '../i18n/label';
import { D, formatNumber } from '../math/format';
import { caravanRoute } from '../systems/caravanBattle';
import { platformFlows } from '../systems/platformExport';
import { destinationRoom, type Incoming } from './cargoInput';

export const BASE_ID = 'main_base';

interface Place {
  id: string;
  name: string;
}

export interface CaravanFormState {
  platforms: readonly Place[];
  /** Платформа, на которую игрок сейчас смотрит. */
  activePlatformId?: string | null;
  lastTrip?: CaravanTrip;
  /** Последние рейсы к другим получателям: свёз бензин домой — рейс «бензин на платформу» не забыт (bigplan 77). */
  olderTrips?: readonly CaravanTrip[];
}

type Stock = Partial<Record<ResourceType, ResourceState>>;

/** Столько получателей помним: больше платформ обычно и не держат. */
const TRIPS_KEPT = 8;

/** Запомнить рейс: по одному на получателя, новый — первым. */
export function rememberTrip(
  { lastTrip, olderTrips = [] }: Pick<IntergalacticLogisticsState, 'lastTrip' | 'olderTrips'>,
  trip: CaravanTrip,
): Pick<IntergalacticLogisticsState, 'lastTrip' | 'olderTrips'> {
  const rest = [...(lastTrip ? [lastTrip] : []), ...olderTrips].filter((old) => old.toId !== trip.toId);
  return { lastTrip: trip, olderTrips: rest.slice(0, TRIPS_KEPT - 1) };
}

const standing = (id: string, platforms: readonly Place[]): boolean => id === BASE_ID || platforms.some((p) => p.id === id);

/**
 * Получатель по умолчанию. С платформы груз почти всегда везут домой; с базы — на единственную платформу, на ту,
 * где сейчас игрок, или туда же, куда в прошлый раз. Пусто — выбирать действительно игроку.
 */
export function defaultDestination(fromId: string, { platforms, activePlatformId, lastTrip }: CaravanFormState): string {
  if (fromId !== BASE_ID) return BASE_ID;
  if (platforms.length === 1) return platforms[0].id;
  const guess = [activePlatformId, lastTrip?.toId].find((id) => id && id !== BASE_ID && standing(id, platforms));
  return guess ?? '';
}

export interface RepeatOffer {
  fromId: string;
  toId: string;
  /** Поля формы: строки, как их набрал бы игрок. */
  input: Partial<Record<ResourceType, string>>;
  /** «Бензин 300 → «Платформа 1»». */
  label: string;
  /** Почему повторить нечем; null — груз на складе есть. */
  reason: string | null;
}

/** Сколько видов груза назвать на кнопке. */
const NAMED = 2;

/**
 * Прошлый рейс к выбранному получателю, а не было такого — просто прошлый; оба конца ещё должны стоять. Груз — как
 * был: чего не хватит, форма покажет сама. Нет ничего из него — причина на кнопке, а не пустая форма (bigplan 77).
 */
export function repeatOffer(
  { platforms, lastTrip, olderTrips = [] }: CaravanFormState,
  toId = '',
  stockOf?: (id: string) => Stock,
): RepeatOffer | null {
  const cargoOf = (trip: CaravanTrip) => (Object.entries(trip.cargo) as [ResourceType, Decimal][]).filter(([, amount]) => amount.gt(0));
  const trips = [...(lastTrip ? [lastTrip] : []), ...olderTrips].filter(
    (trip) => standing(trip.fromId, platforms) && standing(trip.toId, platforms) && cargoOf(trip).length > 0,
  );
  const trip = trips.find((t) => t.toId === toId) ?? trips[0];
  if (!trip) return null;
  const cargo = cargoOf(trip);
  const named = cargo.slice(0, NAMED).map(([id, amount]) => `${resourceLabel(id)} ${formatNumber(amount)}`);
  const rest = cargo.length - named.length;
  const stock = stockOf?.(trip.fromId);
  const nothing = stock !== undefined && cargo.every(([id]) => !stock[id]?.amount.gt(0));
  const from = platforms.find((p) => p.id === trip.fromId);
  return {
    fromId: trip.fromId,
    toId: trip.toId,
    input: Object.fromEntries(cargo.map(([id, amount]) => [id, amount.toString()])),
    label: `${named.join(', ')}${rest > 0 ? ` и ещё ${rest}` : ''} · ${caravanRoute(trip, platforms)}`,
    reason: nothing ? `Везти нечего. На складе ${from ? `«${platformTitle(from.name)}»` : 'базы'} нет: ${cargo.map(([id]) => resourceLabel(id)).join(', ')}` : null,
  };
}

/** Чего ждёт платформа: топливо её станций — первым, потом сырьё её заводов. */
export function platformNeeds(platform: Pick<SpacePlatform, 'grid' | 'status'>, buildingsById: ReadonlyMap<string, Building>): ResourceType[] {
  const fuel = (platform.status?.fuel ?? []).map((f) => f.resource);
  return [...new Set([...fuel, ...platformFlows(platform.grid.tiles, buildingsById).uses])];
}

/**
 * Груз по ссылке «нет бензина — Караваны» (bigplan 77): каждого — сколько есть, сколько влезет и сколько увезёт один
 * караван, целыми. Раньше ссылка открывала пустую форму, а до гибели платформы оставалось полминуты.
 */
export function draftCargo(input: {
  wanted: readonly ResourceType[];
  stock: Stock;
  destStock: Stock;
  incoming: Incoming;
  capacity: Decimal;
}): Partial<Record<ResourceType, string>> {
  const out: Partial<Record<ResourceType, string>> = {};
  let left = input.capacity;
  for (const id of input.wanted) {
    const have = input.stock[id]?.amount ?? D(0);
    const room = destinationRoom(input.destStock, id, input.incoming);
    const amount = have.min(left).min(room ?? have).floor();
    if (amount.lt(1)) continue;
    out[id] = amount.toString();
    left = left.sub(amount);
  }
  return out;
}

/** Сколько строк груза помещается на телефон вместе с полями и кнопкой. */
const FIRST_ROWS = 5;

/**
 * Что показать на телефоне первым (bigplan 77): нужное получателю, уже набранное и самые полные склады — с них и возят.
 * Весь список лежал в окошке со своей прокруткой, и палец застревал в нём посреди формы.
 */
export function firstCargoRows(
  ids: readonly ResourceType[],
  { stock, keep }: { stock: Stock; keep: (id: ResourceType) => boolean },
): Set<ResourceType> {
  const fullness = (id: ResourceType): number => {
    const { amount, max } = stock[id] ?? {};
    return amount && max?.gt(0) ? amount.div(max).toNumber() : 0;
  };
  const rest = ids.filter((id) => !keep(id)).sort((a, b) => fullness(b) - fullness(a));
  return new Set([...ids.filter(keep), ...rest.slice(0, FIRST_ROWS)]);
}

/** Меньше этой доли бака останется станциям — о грузе предупреждаем. */
const FUEL_LEFT = 1 / 3;

/** Груз — топливо станций той же платформы: «Всё» увозило бак целиком, и турели вставали во время волны (bigplan 77). */
export function takesStationFuel(
  platform: Pick<SpacePlatform, 'resources' | 'status'>,
  cargo: ReadonlyArray<readonly [ResourceType, Decimal]>,
): ResourceType[] {
  const burnt = new Set((platform.status?.fuel ?? []).map((f) => f.resource));
  return cargo
    .filter(([id, amount]) => {
      const tank = platform.resources[id];
      return burnt.has(id) && tank && tank.amount.sub(amount).lt(tank.max.mul(FUEL_LEFT));
    })
    .map(([id]) => id);
}
