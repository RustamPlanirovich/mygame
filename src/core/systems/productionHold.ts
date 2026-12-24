/**
 * ЧТО ДЕРЖИТ ВЫПУСК — одна причина, та, что стоит дороже всех (bigplan 73).
 *
 * Шапка писала «держит: Хром», пока 95 % выпуска съедали десять полных складов: она брала первое
 * узкое место по СЫРЬЮ, а полные склады, энергия и экология туда не входили вовсе. Игрок шёл искать
 * хром, которого на планете нет, — а по этому числу ещё и считается престиж.
 *
 * Причины сравниваются в одной мере, в ₡/с по ценам пика забега (runPeak.ts): сколько прибавится,
 * если убрать её одну. Спрашивают отсюда все — шапка, «Цепочки» и «Аналитика»: двух разных ответов
 * на вопрос «что держит» быть не должно.
 */

import { BASE_RESOURCE_PRICES } from '../constants/market';
import type { GameState, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { D, formatPercent, formatRate } from '../math/format';
import { BUILDING_DEPOSIT_REQUIREMENT } from './deposits';
import { ecologyAdvice, type EcologyState } from './ecologyAdvice';
import { energyNet } from './energyBalance';
import { fieldProduction, type LiveProductionState } from './liveProduction';
import { freeDepositTypes } from './oracleAdvice';
import { activityPlan, solveActivity, stockLimits, type Activity, type ActivityPlan } from './productionActivity';
import type { ProductionGraph } from './productionGraph';
import { isStorageFull } from './storageAlarm';
import { supplyHint } from './supplyAdvice';

export type HoldState = LiveProductionState & EcologyState & Pick<GameState, 'energyEfficiency' | 'pollution'>;

export type HoldKind = 'storage' | 'resource' | 'energy' | 'ecology';

export interface ProductionHold {
  kind: HoldKind;
  /** Сколько выпуска, ₡/с, вернётся, если убрать эту причину. */
  lossPerSec: number;
  /** Главный ресурс причины: чего не хватает или чей склад полон. */
  resource?: ResourceType;
  /** Все ресурсы причины, дорогие первыми. */
  resources?: ResourceType[];
  /** Коротко, для шапки: «полные склады», «Хром», «энергия». */
  label: string;
  /** Что сделать. */
  advice: string;
}

/** Потеря меньше этой доли выпуска — дрожь ставок, а не причина. */
const NOTICEABLE = 0.01;
/** Сколько ресурсов назвать в совете поимённо. */
const NAMED = 3;

/** Поле меняется редко, а спрашивают раз в секунду: числа готовим один раз на граф. */
const plans = new WeakMap<ProductionGraph, ActivityPlan>();
function planOf(field: ProductionGraph): ActivityPlan {
  let plan = plans.get(field);
  if (!plan) plans.set(field, (plan = activityPlan(field)));
  return plan;
}

const names = (resources: readonly ResourceType[]): string => {
  const list = resources.slice(0, NAMED).map(resourceLabel).join(', ');
  return resources.length > NAMED ? `${list} и ещё ${resources.length - NAMED}` : list;
};

/**
 * Какую часть мощности выдают станции. Полный накопитель убавляет их вместе с топливом
 * (energyBalance.generation), и без этого газ на складе считался бы съеденным целиком.
 */
function generationShare(state: HoldState): number {
  const made = state.energyProduction.toNumber();
  const stock = state.resources.energy;
  if (!(made > 0) || !stock || !isStorageFull(stock)) return 1;
  const spare = energyNet(state).toNumber();
  return spare > 0 ? Math.max(0, 1 - spare / made) : 1;
}

/** Что в расчёте заменить против настоящего: склады, доля энергии, поправка выпуска. */
interface Change {
  full?: readonly boolean[];
  empty?: readonly boolean[];
  efficiency?: number;
  boost?: number;
}

interface Run {
  value: number;
  activity: Activity;
}

/** Совет, где взять ресурс, которого не хватает. */
function resourceAdvice(resource: ResourceType, lacking: number, field: ProductionGraph, state: HoldState): string {
  const maker = field.get(resource)?.producers[0];
  if (!maker) return supplyHint(resource, state);
  const perTile = maker.rate.toNumber() / Math.max(1, maker.tiles);
  const more = perTile > 0 ? Math.ceil(lacking / perTile - 1e-6) : 0;
  const deposit = BUILDING_DEPOSIT_REQUIREMENT[maker.key];
  const raise = `повысьте уровень «${maker.label}»`;
  // Добытчик без свободной жилы второй раз не поставить.
  if (deposit && !freeDepositTypes(state.grid).has(deposit)) return `Свободных жил не осталось: ${raise}.`;
  return more > 0 && more <= 1000 ? `Поставьте ещё ${more} × «${maker.label}» или ${raise}.` : `${raise[0].toUpperCase()}${raise.slice(1)}.`;
}

export function productionHold(state: HoldState): ProductionHold | null {
  const field = fieldProduction(state);
  const plan = planOf(field);
  if (plan.makers.length === 0) return null;

  const { full, empty } = stockLimits(plan, (r) => state.resources[r]);
  const none = full.map(() => false);
  const efficiency = Math.max(0, Math.min(1, state.energyEfficiency));
  const ecology = Math.max(0.01, Math.min(1, state.pollution.efficiencyMultiplier));
  const stations = new Set(state.buildings.filter((b) => b.production?.energy?.gt(0)).map((b) => b.id));
  const generation = generationShare(state);
  const price = plan.resources.map((r) => BASE_RESOURCE_PRICES[r]?.toNumber() ?? 0);

  const run = (change: Change = {}): Run => {
    const power = change.efficiency ?? efficiency;
    const solved = solveActivity(plan, {
      full: change.full ?? full,
      empty: change.empty ?? empty,
      // Станцию нехватка энергии не режет — только полный накопитель.
      power: (key) => (stations.has(key) ? generation : power),
      boost: change.boost,
    });
    let value = 0;
    // Нетто, как у пика забега: руда, ушедшая в плавильню, уже посчитана сталью.
    price.forEach((p, r) => { value += Math.max(0, solved.made[r] - solved.eaten[r]) * p; });
    return { value, activity: solved };
  };

  const now = run();
  const free = run({ full: none, empty: none, efficiency: 1, boost: 1 / ecology });
  const noise = Math.max(free.value, now.value) * NOTICEABLE;
  if (free.value - now.value <= noise) return null;

  const { activity } = now;
  /** Сколько ресурса просят здания, если сырья и места хватает. */
  const asked = plan.resources.map(() => 0);
  plan.makers.forEach((maker, i) => {
    for (const eat of maker.ins) asked[eat.res] += eat.rate * activity.cap[i];
  });
  /*
   * Сырьё, которого не хватает по-настоящему. Если его завод сам стоит — из-за хрома или полного
   * склада, — то виновата та причина, а не он: «держит: Хромовый сплав» посылало бы строить второй
   * такой же завод рядом с первым.
   */
  const starving = new Set(activity.by.filter((r, i) => r >= 0 && !activity.blocked[i] && activity.share[i] < 1 - NOTICEABLE));
  const scarce = [...starving].filter((r) => {
    let idle = 0;
    plan.makers.forEach((maker, i) => {
      if (activity.by[i] < 0) return;
      for (const out of maker.outs) if (out.res === r) idle += out.rate * activity.cap[i] * (1 - activity.share[i]);
    });
    return idle < (asked[r] - activity.made[r]) / 2;
  });

  interface Candidate {
    kind: HoldKind;
    resource?: number;
    /** Что убрать, чтобы причины не стало, и что оставить, чтобы осталась она одна. */
    without: Change;
    only: Change;
  }
  const clean: Change = { full: none, empty: none, efficiency: 1, boost: 1 / ecology };
  const candidates: Candidate[] = [];
  if (full.some(Boolean)) candidates.push({ kind: 'storage', without: { full: none }, only: { ...clean, full } });
  if (efficiency < 1) candidates.push({ kind: 'energy', without: { efficiency: 1 }, only: { ...clean, efficiency } });
  if (ecology < 1) candidates.push({ kind: 'ecology', without: { boost: 1 / ecology }, only: { ...clean, boost: 1 } });
  for (const r of scarce) {
    candidates.push({
      kind: 'resource', resource: r,
      without: { empty: empty.map((e, i) => e && i !== r) },
      only: { ...clean, empty: none.map((_, i) => i === r) },
    });
  }
  const dearest = (lossOf: (c: Candidate) => number): (Candidate & { loss: number }) | null => {
    let best: (Candidate & { loss: number }) | null = null;
    for (const c of candidates) {
      const loss = lossOf(c);
      if (loss > (best?.loss ?? noise)) best = { ...c, loss };
    }
    return best;
  };
  /*
   * Бывает, держат две причины сразу, и снимать их поодиночке бесполезно: склад полон И руды нет.
   * Тогда называем ту, что сама по себе стоила бы дороже, — после неё игра назовёт вторую.
   */
  const worst = dearest((c) => run(c.without).value - now.value) ?? dearest((c) => free.value - run(c.only).value);
  if (!worst) return null;
  const lossPerSec = worst.loss;

  if (worst.kind === 'energy') {
    // Станция без топлива — та же нехватка энергии, но чинится не новой станцией.
    const idle = plan.makers.findIndex((m, i) => stations.has(m.key) && activity.by[i] >= 0 && !activity.blocked[i]);
    const fuel = idle >= 0 ? activity.by[idle] : -1;
    return {
      kind: 'energy', lossPerSec, label: 'энергия',
      ...(fuel >= 0 ? { resource: plan.resources[fuel] } : {}),
      advice: fuel >= 0
        ? `У «${plan.makers[idle].label}» нет топлива — «${resourceLabel(plan.resources[fuel])}». ${resourceAdvice(plan.resources[fuel], asked[fuel] - activity.made[fuel], field, state)}`
        : 'Поставьте ещё электростанцию или выключите лишних потребителей.',
    };
  }
  if (worst.kind === 'ecology') {
    return {
      kind: 'ecology', lossPerSec, label: 'экология',
      advice: `Мусор оставил ${formatPercent(ecology)} выпуска. ${ecologyAdvice(state).text}`,
    };
  }
  if (worst.kind === 'storage') {
    const { room } = activity;
    const resources = plan.resources
      .map((resource, r) => ({ resource, stops: full[r] && room[r] < 1 - NOTICEABLE, lost: plan.made[r] * (1 - room[r]) * price[r] }))
      .filter((row) => row.stops)
      .sort((a, b) => b.lost - a.lost)
      .map((row) => row.resource);
    return {
      kind: 'storage', lossPerSec, resource: resources[0], resources,
      label: resources.length === 1 ? `полный склад «${resourceLabel(resources[0])}»` : 'полные склады',
      advice: `Продайте излишки, пустите их в дело или расширьте склад: ${names(resources)}.`,
    };
  }
  const r = worst.resource!;
  const resource = plan.resources[r];
  const lacking = asked[r] - activity.made[r];
  return {
    kind: 'resource', lossPerSec, resource, resources: [resource], label: resourceLabel(resource),
    advice: `Не хватает ${formatRate(D(lacking))}. ${resourceAdvice(resource, lacking, field, state)}`,
  };
}
