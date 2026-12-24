/**
 * ЧТО УЖЕ СТОИТ В ФОРМЕ КАРАВАНА (bigplan 73).
 *
 * «Куда» было пустым и при единственной платформе, а топливо на неё возят одним и тем же рейсом раз за разом —
 * каждый раз набирая его заново. Форма подставляет получателя, а прошлый рейс можно повторить.
 */

import type { CaravanTrip, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';
import { caravanRoute } from '../systems/caravanBattle';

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
}

/** Сколько видов груза назвать на кнопке. */
const NAMED = 2;

/** Прошлый рейс, если оба конца ещё стоят. Груз — как был: чего не хватит на складе, форма покажет сама. */
export function repeatOffer({ platforms, lastTrip }: CaravanFormState): RepeatOffer | null {
  if (!lastTrip || !standing(lastTrip.fromId, platforms) || !standing(lastTrip.toId, platforms)) return null;
  const cargo = (Object.entries(lastTrip.cargo) as [ResourceType, NonNullable<CaravanTrip['cargo'][ResourceType]>][]).filter(([, amount]) =>
    amount.gt(0),
  );
  if (cargo.length === 0) return null;
  const named = cargo.slice(0, NAMED).map(([id, amount]) => `${resourceLabel(id)} ${formatNumber(amount)}`);
  const rest = cargo.length - named.length;
  return {
    fromId: lastTrip.fromId,
    toId: lastTrip.toId,
    input: Object.fromEntries(cargo.map(([id, amount]) => [id, amount.toString()])),
    label: `${named.join(', ')}${rest > 0 ? ` и ещё ${rest}` : ''} · ${caravanRoute(lastTrip, platforms)}`,
  };
}
