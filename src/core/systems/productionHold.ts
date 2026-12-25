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
import { plural } from '../i18n/plural';
import { fieldPower, fieldProduction, idleField, type IdleField, type IdleReason, type LiveProductionState } from './liveProduction';
import { freeDepositTypes } from './oracleAdvice';
import { activityPlan, solveActivity, stockLimits, type Activity, type ActivityPlan } from './productionActivity';
import type { ProductionGraph } from './productionGraph';
import { supplyHint } from './supplyAdvice';

export type HoldState = LiveProductionState & EcologyState & Pick<GameState, 'pollution'>;

/** `offgrid` — здания вне энергосети, `ruined` — добытчики на выработанной жиле. */
export type HoldKind = 'storage' | 'resource' | 'energy' | 'ecology' | IdleReason;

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

const names = (resources: readonly ResourceType[]): string => {
  const list = resources.slice(0, NAMED).map(resourceLabel).join(', ');
  return resources.length > NAMED ? `${list} и ещё ${resources.length - NAMED}` : list;
};

const IDLE: readonly IdleReason[] = ['offgrid', 'ruined'];

/** «Авто-Майнер v1 ×8, Газовая Скважина v1 ×1 и ещё 2». */
const idleNames = ({ rows }: IdleField): string => {
  const list = rows.slice(0, NAMED).map((row) => `${row.label} ×${row.tiles}`).join(', ');
  return rows.length > NAMED ? `${list} и ещё ${rows.length - NAMED}` : list;
};

function idleHold(reason: IdleReason, idle: IdleField, lossPerSec: number, state: HoldState): ProductionHold {
  const { tiles } = idle;
  if (reason === 'offgrid') {
    return {
      kind: reason, lossPerSec,
      label: `${tiles} ${plural(tiles, 'здание', 'здания', 'зданий')} вне энергосети`,
      advice: `Поставьте рядом с ними генератор или подстанцию: ${idleNames(idle)}.`,
    };
  }
  const veins = freeDepositTypes(state.grid);
  // Свободной жилы нет — «поставьте на новую» было бы советом в никуда.
  const canMove = idle.rows.some((row) => veins.has(BUILDING_DEPOSIT_REQUIREMENT[row.key]!));
  return {
    kind: reason, lossPerSec,
    label: tiles === 1 ? 'выработанная жила' : `${tiles} ${plural(tiles, 'выработанная жила', 'выработанные жилы', 'выработанных жил')}`,
    advice: canMove
      ? `Разберите ${tiles === 1 ? 'добытчик' : 'добытчики'} и поставьте на новую жилу: ${idleNames(idle)}.`
      : `Разберите ${tiles === 1 ? 'добытчик' : 'добытчики'}, часть вложенного вернётся: ${idleNames(idle)}. Свободных жил этого вида не осталось.`,
  };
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
  const plan = activityPlan(field);
  const idle = IDLE.flatMap((reason) => {
    const found = idleField(state, reason);
    return found ? [{ reason, found, plan: activityPlan(found.field) }] : [];
  });
  if (plan.makers.length === 0 && idle.length === 0) return null;

  const stock = (r: ResourceType) => state.resources[r];
  const { full, empty } = stockLimits(plan, stock);
  const none = full.map(() => false);
  const { efficiency, stations, powerOf } = fieldPower(state);
  const ecology = Math.max(0.01, Math.min(1, state.pollution.efficiencyMultiplier));
  const pricesOf = (of: ActivityPlan) => of.resources.map((r) => BASE_RESOURCE_PRICES[r]?.toNumber() ?? 0);
  const price = pricesOf(plan);

  // Нетто, как у пика забега: руда, ушедшая в плавильню, уже посчитана сталью.
  const valueOf = (solved: Activity, prices: readonly number[]): number =>
    prices.reduce((sum, p, r) => sum + Math.max(0, solved.made[r] - solved.eaten[r]) * p, 0);
  const run = (change: Change = {}): Run => {
    const solved = solveActivity(plan, {
      full: change.full ?? full,
      empty: change.empty ?? empty,
      power: powerOf(change.efficiency ?? efficiency),
      boost: change.boost,
    });
    return { value: valueOf(solved, price), activity: solved };
  };

  const now = run();
  const free = run({ full: none, empty: none, efficiency: 1, boost: 1 / ecology });
  /*
   * Клетки, которых в поле нет вовсе: вне энергосети и на выработанной жиле. Сколько прибавится, верни их в
   * работу при нынешних складах и энергии, и сколько они стоили бы сами по себе — второе нужно, когда мешает
   * ещё и полный склад.
   */
  const idleCosts = idle.map(({ reason, found, plan: whole }) => {
    const prices = pricesOf(whole);
    const open = whole.resources.map(() => false);
    const back = valueOf(solveActivity(whole, { ...stockLimits(whole, stock), power: powerOf(efficiency) }), prices);
    const best = valueOf(solveActivity(whole, { full: open, empty: open, power: powerOf(1), boost: 1 / ecology }), prices);
    return { reason, found, gain: back - now.value, alone: best - free.value, best };
  });
  const noise = Math.max(free.value, now.value, ...idleCosts.map((c) => c.best)) * NOTICEABLE;
  if (free.value - now.value <= noise && idleCosts.every((c) => c.alone <= noise)) return null;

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
  const removing = dearest((c) => run(c.without).value - now.value);
  const idleBack = idleCosts.filter((c) => c.gain > noise).sort((a, b) => b.gain - a.gain)[0];
  if (idleBack && idleBack.gain > (removing?.loss ?? 0)) return idleHold(idleBack.reason, idleBack.found, idleBack.gain, state);
  const alone = removing ? null : dearest((c) => free.value - run(c.only).value);
  if (!removing) {
    const idleAlone = idleCosts.filter((c) => c.alone > noise).sort((a, b) => b.alone - a.alone)[0];
    if (idleAlone && idleAlone.alone > (alone?.loss ?? 0)) return idleHold(idleAlone.reason, idleAlone.found, idleAlone.alone, state);
  }
  const worst = removing ?? alone;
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
