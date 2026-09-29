/**
 * ПИК ПРОИЗВОДСТВА ЗАБЕГА (Scens/19, этап 0.2).
 *
 * Формула QP считала «1 QP за 10 зданий» (Scens/18, §3) — и десять аварийных генераторов
 * стоили ровно стартовые 1 000 ₡ (50 ₡ × 1,15⁹ в сумме ≈ 1 015), то есть кнопка «Престиж»
 * загоралась на первой минуте без единого майнера. Считать поставленное — считать то, что
 * игрок может наштамповать; считать надо то, что база ПРОИЗВОДИТ.
 *
 * Мера — стоимость производства в секунду: нетто-ставка каждого ресурса (выпуск минус
 * потребление, как её видит панель ресурсов) × базовая цена × энергоэффективность.
 * Нетто, а не брутто: руда, ушедшая в плавильню, уже посчитана сталью, а сталь стоит
 * дороже — это добавленная стоимость экономики, а не оборот. Энергия цены не имеет и не
 * считается: генератор сам по себе стоит ноль, обесточенная база — ноль через эффективность.
 *
 * Пик, а не текущее значение: сброс — это расчёт, и игрок не должен терять очки за то, что
 * перед престижем снёс базу или у него кончилась жила. Пик живёт в `prestige.runPeakValuePerSec`
 * и обнуляется вместе с забегом.
 *
 * Корень, а не деление: поздняя база печатает миллионы в секунду, и линейная шкала давала
 * бы в сотни раз больше QP, чем слагаемое за кредиты. √14 ≈ 3 — честная первая глава
 * (4 майнера, 2 сборщика, 2 плавильни) получает те же 3 QP, что раньше давали 30 зданий.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { BASE_RESOURCE_PRICES } from '../constants/market';
import type { ResourceType } from '../gameTypes';

/** Стоимость нетто-производства в секунду при данной энергоэффективности. */
export function productionValuePerSec(
  rates: Readonly<Partial<Record<ResourceType, Decimal>>>,
  energyEfficiency: number,
): Decimal {
  if (!(energyEfficiency > 0)) return D(0);
  let total = D(0);
  for (const [res, rate] of Object.entries(rates)) {
    if (!rate || rate.lte(0)) continue;
    const price = BASE_RESOURCE_PRICES[res as ResourceType];
    if (!price) continue;
    total = total.add(rate.mul(price));
  }
  return total.mul(D(Math.min(1, energyEfficiency)));
}

/** QP за пик производства: √(₡/с), округлённый вниз. Ноль — допустимый результат. */
export function quantumPointsForPeak(peakValuePerSec: Decimal | undefined): number {
  if (!peakValuePerSec || peakValuePerSec.lte(0)) return 0;
  const qp = Math.floor(peakValuePerSec.sqrt().toNumber());
  return Number.isFinite(qp) ? Math.max(0, qp) : 0;
}
