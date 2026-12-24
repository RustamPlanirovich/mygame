/**
 * ПОЛИТИКА «УМНОЕ ПРОИЗВОДСТВО»: КАКИЕ ЗДАНИЯ ОСТАНОВИТЬ (аудит 12.2026, п. 156).
 *
 * ЧТО ЛОМАЛОСЬ. Политика глушила 40 из 47 перерабатывающих зданий, причём все сразу:
 * - энергия считалась по 1 ₡ за ⚡, хотя в кредиты она не превращается; завод с расходом 7 ⚡/с
 *   «терял» больше, чем стоит вся его продукция;
 * - 22 рецепта и правда были убыточны (п. 105) — теперь выпуск дороже сырья;
 * - здание без выпуска (лаборатория, охлаждение) выглядело чистым убытком и вставало;
 * - завод микросхем останавливался, даже когда его микросхемы ждала своя же сборка компьютеров:
 *   одно просевшее звено гасило всю цепочку.
 *
 * ПРАВИЛО. Убыток — это когда выпуск стоит дешевле сырья и энергии по ценам рынка. Не трогаем
 * здания без выпуска, здания с выпуском без цены и тех, чью продукцию берёт другое работающее
 * здание базы: убыточна тогда не ступень, а вся цепочка, и решает её последнее звено.
 */

import type Decimal from 'break_eternity.js';
import type { Building } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';

/*
 * Час работы солнечной панели: ~700 ₡ за 3,5 ⚡/с — порядка 0,06 ₡ за ⚡. Берём с запасом: своя
 * энергия стоит ещё и клеток на карте.
 */
export const AUTO_STOP_ENERGY_PRICE = balanceNumber({
  key: 'policies.auto_stop_energy_price',
  group: 'Политики',
  section: 'Умное производство',
  label: 'Во сколько ₡ оценивать 1 ⚡ при расчёте убытка',
  hint: 'Чем выше, тем охотнее политика останавливает энергоёмкие заводы',
  default: 0.1,
  min: 0,
  max: 100,
  step: 0.05,
});

type Prices = Partial<Record<string, Decimal>>;

/**
 * Прибыль здания в ₡/с по ценам рынка. null — оценить нечем: выпуска нет или у него нет цены
 * (омега-материя, кристаллы времени — по ценам это был бы чистый убыток).
 */
export function marketMargin(building: Building, prices: Prices): number | null {
  const outputs = Object.entries(building.production ?? {}).filter(([, rate]) => rate && rate.gt(0));
  if (outputs.length === 0) return null;
  const energyPrice = AUTO_STOP_ENERGY_PRICE.get();
  let net = 0;
  for (const [res, rate] of outputs) {
    if (res === 'energy') {
      net += rate.toNumber() * energyPrice;
      continue;
    }
    const price = prices[res];
    if (!price) return null;
    net += price.mul(rate).toNumber();
  }
  for (const [res, rate] of Object.entries(building.consumption ?? {})) {
    if (!rate) continue;
    net -= res === 'energy' ? rate.toNumber() * energyPrice : (prices[res]?.mul(rate).toNumber() ?? 0);
  }
  return net - (building.energyConsumption?.toNumber() ?? 0) * energyPrice;
}

/**
 * Кого остановить на этот шаг. `standing` — здания, которые стоят на базе, `canStop` — отключаемые
 * (энергетику, склады и оборону останавливать нельзя). null — никого.
 */
export function autoStoppedBuildings(
  standing: readonly Building[],
  prices: Prices,
  canStop: (buildingId: string) => boolean,
): Set<string> | null {
  const stopped = new Set<string>();
  for (const b of standing) {
    if (!b.consumption || !canStop(b.id)) continue;
    const margin = marketMargin(b, prices);
    // Строго меньше нуля: здание в нуле не глушим — это не убыток, а ровный размен.
    if (margin !== null && margin < 0) stopped.add(b.id);
  }
  if (stopped.size === 0) return null;

  /*
   * Работающий потребитель удерживает своего поставщика, тот — своего. Повторяем, пока набор
   * меняется: длина цепочки — единицы звеньев, а убыточных зданий при здоровых ценах нет вовсе.
   */
  for (let changed = true; changed; ) {
    changed = false;
    for (const supplier of standing) {
      if (!stopped.has(supplier.id)) continue;
      const needed = standing.some(
        (user) =>
          user.id !== supplier.id &&
          !stopped.has(user.id) &&
          Object.keys(user.consumption ?? {}).some(
            (res) => res !== 'energy' && supplier.production[res as keyof Building['production']]?.gt(0),
          ),
      );
      if (needed) {
        stopped.delete(supplier.id);
        changed = true;
      }
    }
  }
  return stopped.size > 0 ? stopped : null;
}
