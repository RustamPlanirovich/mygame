/**
 * ЦЕНА КОРАБЛЯ, УЛУЧШЕНИЯ И РЕМОНТА (bigplan 71, Б19). «Улучшить» и ремонт цены не называли совсем, а ремонт
 * при нехватке молча ничего не делал. Чего не хватает и где это взять — shortage.ts.
 */

import type Decimal from 'break_eternity.js';
import { SHIP_DEFINITIONS, calculateShipStats } from '../constants/ships';
import type { Ship } from '../gameTypes';
import { D } from '../math/format';
import { balanceNumber } from '../tuning/balance';
import { scalePrice, type Price } from './baseStock';

/**
 * Ремонт за ресурсы — доля цены постройки, и только за недостающую прочность (bigplan 73). Царапина в
 * одиннадцать единиц стоила столько же, сколько корабль на грани гибели, а в доке она заживает даром.
 */
export const SHIP_REPAIR_SHARE = balanceNumber({
  key: 'fleet.repair_share',
  group: 'Флот',
  section: 'Ремонт',
  label: 'Цена мгновенного ремонта корабля без единицы прочности',
  hint: 'Доля цены постройки. За половину урона — половина этой цены; в доке ремонт бесплатный',
  default: 0.2,
  min: 0,
  max: 1,
  step: 0.05,
});

/** Цена ремонта этого корабля сейчас. Её же списывает `repairShip`. */
export function shipRepairCost({ type, hp, maxHp }: Pick<Ship, 'type' | 'hp' | 'maxHp'>): Price {
  const damage = maxHp.gt(0) ? Math.min(1, Math.max(0, 1 - hp.div(maxHp).toNumber())) : 0;
  return scalePrice(SHIP_DEFINITIONS[type].buildCost as Price, SHIP_REPAIR_SHARE.get() * damage);
}

export interface CostLine {
  id: string;
  need: Decimal;
  have: Decimal;
  short: boolean;
}

/** Строки цены с тем, что есть. Кредиты — из кошелька, остальное — со склада базы. */
export function costLines(price: Price, have: (id: string) => Decimal | undefined): CostLine[] {
  return Object.entries(price).map(([id, raw]) => {
    const need = D(raw);
    const held = D(have(id) ?? 0);
    return { id, need, have: held, short: held.lt(need) };
  });
}

export const canPay = (lines: readonly CostLine[]): boolean => lines.every((line) => !line.short);

export interface StatChange {
  from: Decimal;
  to: Decimal;
}

/** Что даст улучшение: теми же числами, какими его посчитает `upgradeShip`. */
export function shipUpgradeGain(ship: Pick<Ship, 'type' | 'level' | 'upgradeLevel' | 'maxHp' | 'dps' | 'armor'>): Record<'maxHp' | 'dps' | 'armor', StatChange> {
  const next = calculateShipStats(ship.type, ship.level, ship.upgradeLevel + 1);
  return {
    maxHp: { from: ship.maxHp, to: next.maxHp },
    dps: { from: ship.dps, to: next.dps },
    armor: { from: ship.armor, to: next.armor },
  };
}
