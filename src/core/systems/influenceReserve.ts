/**
 * ВЛИЯНИЕ НА ИСХОДЕ: предупредить заранее, на нуле выключить политики (аудит 12.2026, п. 165).
 *
 * Что было. Содержание политик списывалось, пока есть с чего, а на нуле политики работали дальше
 * бесплатно: «Сверхурочная работа» давала свои +30 % сколько угодно. Справка при этом обещала и
 * предупреждение, и отключение. Решение владельца (24.12.2026): предупредить примерно за минуту,
 * на нуле отключить, включает их игрок сам.
 *
 * ПОЧЕМУ ПО ПРОГНОЗУ, А НЕ ПО ОСТАТКУ. Сто влияния — это час при содержании 1,5 в секунду и десять
 * секунд при десяти. Минута на раздумье должна быть минутой у обоих.
 *
 * ПОЧЕМУ НА НУЛЕ СМОТРИМ НА ПРИХОД. Когда центры покрывают содержание, политики оплачены и при
 * пустом запасе: отключать их не за что.
 */

import { POLICIES } from '../constants/policies';
import type { PolicyId } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';

export const INFLUENCE_WARNING_SECONDS = balanceNumber({
  key: 'policy.influence_warning_seconds',
  group: 'Политики',
  section: 'Влияние',
  label: 'За сколько секунд до нуля влияния предупреждать',
  hint: '0 — не предупреждать; на нуле политики отключаются в любом случае',
  unit: 'с',
  default: 60,
  min: 0,
  max: 3600,
  step: 10,
});

/** Содержание включённых политик, влияния в секунду. */
export function policyUpkeepPerSecond(activePolicies: readonly string[]): number {
  let upkeep = 0;
  for (const id of activePolicies) upkeep += POLICIES[id as PolicyId]?.influenceUpkeep ?? 0;
  return upkeep;
}

/** Через сколько секунд кончится влияние. `null` — прихода хватает на содержание, не кончится. */
export function secondsUntilBroke(influence: number, income: number, upkeep: number): number | null {
  const drain = upkeep - income;
  // Миллионная доля — погрешность сложения ставок, а не расход.
  if (!(drain > 1e-6)) return null;
  return Math.max(0, influence) / drain;
}

/** Предупредили ли уже об этом спаде. Живёт рядом со стором, в сейв не пишется. */
export interface InfluenceMemo {
  warned: boolean;
}

export const createInfluenceMemo = (): InfluenceMemo => ({ warned: false });

/**
 * Во сколько раз запас должен вырасти над порогом, чтобы предупредить снова. Приход качается
 * вместе с энергией, и без зазора предупреждение повторялось бы на каждом качании.
 */
const REARM_FACTOR = 2;

export interface InfluenceWatchInput {
  /** Влияние после шага. */
  influence: number;
  /** Приход и содержание, влияния в секунду. */
  income: number;
  upkeep: number;
  activePolicies: readonly string[];
}

export interface InfluenceWatchResult {
  /** Влияние кончилось, содержание не покрыто: все политики выключить. */
  disable: boolean;
  notice: { type: 'warning'; title: string; message: string; section: 'politics' } | null;
}

const NOTHING: InfluenceWatchResult = { disable: false, notice: null };

const rate = (value: number): string => String(Math.round(value * 100) / 100);

/** Один шаг наблюдения. МУТИРУЕТ `memo`. */
export function watchInfluence(memo: InfluenceMemo, input: InfluenceWatchInput): InfluenceWatchResult {
  const left = input.activePolicies.length > 0 ? secondsUntilBroke(input.influence, input.income, input.upkeep) : null;
  if (left === null) {
    memo.warned = false;
    return NOTHING;
  }

  const flow = `содержание ${rate(input.upkeep)}/с, приход ${rate(input.income)}/с`;
  if (input.influence <= 0) {
    memo.warned = false;
    const names = input.activePolicies.map((id) => `«${POLICIES[id as PolicyId]?.name ?? 'Неизвестная политика'}»`);
    return {
      disable: true,
      notice: {
        type: 'warning',
        title: names.length > 1 ? 'Политики отключены' : 'Политика отключена',
        message: `Влияние кончилось: ${flow}. Отключено: ${names.join(', ')}. Сдайте контракт или добавьте политические центры и включите снова в разделе «Политика».`,
        section: 'politics',
      },
    };
  }

  const threshold = INFLUENCE_WARNING_SECONDS.get();
  if (left > threshold * REARM_FACTOR) memo.warned = false;
  if (memo.warned || left > threshold) return NOTHING;
  memo.warned = true;
  return {
    disable: false,
    notice: {
      type: 'warning',
      title: 'Влияние заканчивается',
      message: `Хватит примерно на ${Math.max(1, Math.round(left))} с: ${flow}. На нуле все политики отключатся. Отключите лишние, сдайте контракт или добавьте политические центры.`,
      section: 'politics',
    },
  };
}
