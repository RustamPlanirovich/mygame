/**
 * ЦЕНА КОРАБЛЯ, УЛУЧШЕНИЯ И РЕМОНТА — с ответом «чего не хватает и где взять» (bigplan 71, Б19).
 *
 * Глава 6 зовёт построить корабль, а карточка просто была серой: ни нехватки, ни технологии, без
 * которой ресурс вообще негде сделать. «Улучшить» и ремонт цены не называли совсем, а ремонт при
 * нехватке молча ничего не делал.
 */

import type Decimal from 'break_eternity.js';
import { blueprintForTechnology } from '../constants/blueprints';
import { SHIP_DEFINITIONS, calculateShipStats } from '../constants/ships';
import { getTechnologyForBuilding, isBuildingUnlocked } from '../constants/technologies';
import type { Building, Ship, TechnologyId } from '../gameTypes';
import { costLabel } from '../i18n/costLabel';
import { technologyLabel } from '../i18n/label';
import { D, formatNumber } from '../math/format';
import { rankProducers } from '../plans/planChain';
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

export interface ProductionFacts {
  buildings: Building[];
  researched: Record<TechnologyId, boolean>;
}

/**
 * Откуда взять ресурс: чем его делают, а если ни один завод ещё не открыт — какая технология его
 * откроет. Технология без чертежа вперёд: чертёж стоит Quantum Points, и до престижа это тупик.
 */
export function sourceHint(resource: string, { buildings, researched }: ProductionFacts): string | null {
  const producers = rankProducers(resource, buildings, researched);
  if (producers.length === 0) return null;
  if (isBuildingUnlocked(producers[0].id, researched)) return `делает «${producers[0].name}»`;

  const technologies = producers.map((b) => getTechnologyForBuilding(b.id)).filter((t) => t !== null);
  const technology = technologies.find((t) => !blueprintForTechnology(t.id)) ?? technologies[0];
  if (!technology) return null;
  const blueprint = blueprintForTechnology(technology.id) ? ' (открывается чертежом)' : '';
  return `нужна технология «${technologyLabel(technology.id)}»${blueprint}`;
}

/** «Оружие 5 — нужна технология «…»» — по строке на каждую нехватку. */
export function shortageLines(lines: readonly CostLine[], facts: ProductionFacts): string[] {
  return lines
    .filter((line) => line.short)
    .map((line) => {
      const hint = line.id === 'credits' ? null : sourceHint(line.id, facts);
      return `${costLabel(line.id)} ${formatNumber(line.need.sub(line.have))}${hint ? ` — ${hint}` : ''}`;
    });
}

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
