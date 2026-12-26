/**
 * СНОС ЗДАНИЙ, В ТОМ ЧИСЛЕ МАССОВЫЙ (bigplan.md, пункты 10 и 28).
 *
 * Раньше сноса пачкой не было вовсе: только `removeBuildingAt` на одну клетку. Наивное
 * решение — вызвать его N раз — означало бы N вызовов `set()` и N полных пересчётов
 * вместимости складов (`recomputeCaps`) на одно действие игрока. Поэтому расчёт вынесен в
 * чистую функцию: стор один раз считает план и один раз применяет его.
 *
 * Заодно это единственное место, где живут правила возврата, — их видно и можно проверить
 * тестом, а не выводить из тела экшена.
 */

import Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';
import { DOWNGRADE_REFUND_RATE, UPGRADE_COST_GROWTH, getUpgradeCostMult, type TileJobs } from './construction';
import { rollRuinRefundRate } from './deposits';
import { balanceNumber } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';

const DEMOLITION_REFUND_RATE_PARAM = balanceNumber({
  key: 'demolition.refund_rate',
  group: 'Стройка',
  section: 'Снос',
  label: 'Возврат при сносе исправного здания',
  hint: 'Доля цены постройки: 0.75 — три четверти',
  default: 0.75,
  min: 0,
  max: 1,
  step: 0.01,
});

/**
 * Доля стоимости, возвращаемая при сносе.
 *
 * `let` с подпиской, а не `const`: живая привязка ESM доносит правку администратора до
 * читателей. Сам план сноса читает параметр напрямую, а панель массового сноса — `plan.rate`:
 * при глубоких скидках фактическая ставка ниже объявленной.
 */
export let DEMOLITION_REFUND_RATE = DEMOLITION_REFUND_RATE_PARAM.get();
subscribeTuning(() => {
  DEMOLITION_REFUND_RATE = DEMOLITION_REFUND_RATE_PARAM.get();
});

/*
 * Ставка за руину, если вызывающий не бросил кубик, — самая скромная из объявленных.
 * Функцией, а не константой модуля: копия нижней границы, снятая при импорте, не увидела бы
 * правку «Возврат за снос разрушенного здания: от».
 */
const defaultRuinRefundRate = (): number => rollRuinRefundRate(0);

export interface DemolitionPlan {
  /** Клетки, которые действительно будут снесены. */
  keys: string[];
  /** Сколько зданий каждого типа убрать из счётчика каталога. */
  countByBuilding: Record<string, number>;
  /** Сколько ресурсов вернуть (уже с учётом ставки возврата). */
  refund: Partial<Record<ResourceType, Decimal>>;
  /** Кредиты к возврату: доли уплаченного за постройку и улучшения и всё за незавершённые работы. */
  refundCredits: Decimal;
  /** Клетки, которые пропущены, и почему — чтобы UI не врал «снесено N». */
  skipped: Array<{ key: string; reason: 'empty' | 'unknown-building' | 'base' }>;
  /** Разобранные руины: сколько клеток и по какой ставке — для текста уведомления. */
  ruined: { keys: string[]; rate: number };
  /** Доля цены постройки, по которой посчитан обычный снос: её и называет панель. */
  rate: number;
  /** Целые здания выше первого уровня: сколько их и какая доля улучшений за них возвращается. */
  upgraded: { count: number; rate: number };
}

/**
 * ВЛОЖЕНО В КЛЕТКУ: постройка плюс все оплаченные улучшения (bigplan.md, пункт 38).
 *
 * Улучшение стоит `baseCost × 1.15^уровень` за каждый шаг (см. upgradeBuildingAt), поэтому
 * сумма шагов с 1-го по (L−1)-й — геометрическая прогрессия: `(1.15^L − 1.15) / 0.15`.
 * Считаем формулой, а не ведём отдельную бухгалтерию по клетке: журнал вложений пришлось бы
 * поддерживать в постройке, отмене, улучшении, сносе и загрузке сейва, и он молча разошёлся
 * бы с реальностью на первом же пропущенном месте. Старые сейвы формула тоже покрывает —
 * ей достаточно уровня клетки.
 */
export function investedMultiplier(level: number): number {
  const l = Math.max(1, Math.floor(level));
  if (l <= 1) return 0;
  // Тот же рост, что берёт улучшение (параметр «Рост цены улучшения за уровень»).
  const g = UPGRADE_COST_GROWTH.get();
  // Без правки — буквально прежняя формула: `1.15 − 1` в double даёт 0.1499…9, а не 0.15.
  if (g === UPGRADE_COST_GROWTH.default) return (Math.pow(1.15, l) - 1.15) / 0.15;
  // g = 1: каждый шаг стоит одинаково, и формула прогрессии вырождается в 0/0.
  if (Math.abs(g - 1) < 1e-12) return l - 1;
  return (Math.pow(g, l) - g) / (g - 1);
}

/** Сколько копий каждого здания ещё строится — на всех сетках сразу: счётчик каталога у них общий. */
export function countUnfinished(allTileJobs: ReadonlyArray<TileJobs | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const jobs of allTileJobs) {
    for (const job of Object.values(jobs ?? {})) {
      if (job.kind === 'build') out[job.buildingId] = (out[job.buildingId] ?? 0) + 1;
    }
  }
  return out;
}

/**
 * Что именно произойдёт при сносе набора клеток.
 *
 * Функция ничего не мутирует и не знает про стор — только считает.
 *
 * ПРАВИЛО ВОЗВРАТА (аудит 12.2026, п. 128 и 29). Цена копии растёт со счётчиком, а возврат
 * брался от цены СЛЕДУЮЩЕЙ копии, причём одинаково за каждую в пачке: у зданий с крутым
 * ростом цены и под политикой «×2 к стоимости» снос возвращал больше, чем стройка взяла.
 * Теперь снимаются верхние копии — N последних цен по убывающему счётчику, — и их сумма
 * делится поровну между одинаковыми зданиями, поэтому порядок клеток на итог не влияет.
 * Недостроенные копии в этот счёт не входят: за них возвращается ровно уплаченное.
 * Улучшения — отдельно: их цена от счётчика не зависит, а доля та же, что у понижения (bigplan 72).
 *
 * @param calculateCost цена копии при заданном `building.count`. Передаётся снаружи, потому что
 *        живёт в gameStore вместе с прогрессией. Политики сюда входить не должны: включённая
 *        в момент сноса политика не меняет того, что уже заплачено.
 */
export function planDemolition(
  keys: string[],
  tiles: Record<string, string>,
  buildings: Building[],
  calculateCost: (building: Building) => Partial<Record<ResourceType, Decimal>>,
  options: {
    /** Ключ клетки базы: её снести нельзя, и молчать об этом нельзя. */
    baseKey?: string;
    tileJobs?: TileJobs;
    /**
     * Работы ВСЕХ сеток. Счётчик здания общий на базу и платформы, поэтому недостроенная копия
     * на платформе тоже занимает в нём место. Не передали — считается, что сетка одна.
     */
    allTileJobs?: ReadonlyArray<TileJobs | undefined>;
    /**
     * Клетка с РАЗРУШЕННЫМ зданием: месторождение под ним выработано.
     * Такие сносятся по другой ставке — см. `ruinRefundRate`.
     */
    isRuined?: (key: string) => boolean;
    /** Уровни клеток: без них не посчитать вложенное в улучшения. */
    tileLevels?: Record<string, number>;
    /**
     * Сколько кредитов заплачено за постройку на клетке. Не цена из каталога: старые здания
     * кредитов не стоили, а множитель цены и скидки с тех пор могли измениться (аудит, п. 72).
     */
    tilePaidCredits?: Record<string, string>;
    /** Сколько кредитов заплачено за улучшения клетки: возврат — доля только от них (bigplan 71, А1). */
    tileUpgradeCredits?: Record<string, string>;
    /**
     * Доля возврата за руину, 0.25–0.5 (rollRuinRefundRate). Бросок делает вызывающий:
     * план обязан оставаться чистой функцией, иначе его нельзя проверить тестом.
     */
    ruinRefundRate?: number;
    /**
     * Наименьшая доля обычной цены, за которую здание вообще можно было купить (самая большая
     * скидка политик). Ставка выше неё означала бы «купил со скидкой, снёс — заработал».
     */
    maxRate?: number;
  } = {},
): DemolitionPlan {
  const maxRate = options.maxRate ?? 1;
  const rate = Math.min(DEMOLITION_REFUND_RATE_PARAM.get(), maxRate);
  const ruinRate = Math.min(options.ruinRefundRate ?? defaultRuinRefundRate(), maxRate);

  const plan: DemolitionPlan = {
    keys: [],
    countByBuilding: {},
    refund: {},
    refundCredits: new Decimal(0),
    skipped: [],
    ruined: { keys: [], rate: options.ruinRefundRate === undefined ? 0 : ruinRate },
    rate,
    upgraded: { count: 0, rate: DOWNGRADE_REFUND_RATE.get() },
  };
  const addRefund = (res: string, amount: Decimal) => {
    const rType = res as ResourceType;
    plan.refund[rType] = (plan.refund[rType] ?? new Decimal(0)).add(amount);
  };

  const byId = new Map(buildings.map((b) => [b.id, b]));
  const seen = new Set<string>();
  /** Достроенные копии одного здания в пачке: сколько целых и сколько руин. */
  const finished = new Map<string, { building: Building; intact: number; ruins: number }>();

  for (const key of keys) {
    // Один и тот же ключ мог прийти дважды (рамка + Shift-клик) — считать его двумя
    // зданиями значит вернуть двойную стоимость.
    if (seen.has(key)) continue;
    seen.add(key);

    if (options.baseKey && key === options.baseKey) {
      plan.skipped.push({ key, reason: 'base' });
      continue;
    }

    const buildingId = tiles[key];
    if (!buildingId) {
      plan.skipped.push({ key, reason: 'empty' });
      continue;
    }

    const building = byId.get(buildingId);
    if (!building) {
      plan.skipped.push({ key, reason: 'unknown-building' });
      continue;
    }

    plan.keys.push(key);
    plan.countByBuilding[buildingId] = (plan.countByBuilding[buildingId] ?? 0) + 1;

    /*
     * Незавершённая работа на клетке: возвращаем ПОЛНУЮ стоимость, как при отмене
     * (cancelTileJob), — игрок ничего не успел получить. Для недостроенного здания это и есть
     * весь возврат: раньше сверху добавлялись ещё 75% цены постройки (п. 29).
     */
    const job = options.tileJobs?.[key];
    if (job) {
      for (const [res, amount] of Object.entries(job.paidCost ?? {})) addRefund(res, new Decimal(amount));
      if (job.paidCredits) plan.refundCredits = plan.refundCredits.add(new Decimal(job.paidCredits));
      if (job.kind === 'build') continue;
    }

    const group = finished.get(buildingId) ?? { building, intact: 0, ruins: 0 };
    finished.set(buildingId, group);

    const isRuin = options.isRuined?.(key) ?? false;
    const paidCredits = options.tilePaidCredits?.[key];
    if (paidCredits) {
      plan.refundCredits = plan.refundCredits.add(new Decimal(paidCredits).mul(isRuin ? ruinRate : rate));
    }

    /*
     * Разбор руины (bigplan.md, пункт 38) считается иначе, чем обычный снос: доля меньше
     * (25–50% против 75%), зато одна на постройку и улучшения.
     *
     * Улучшения целого здания — по ставке понижения (bigplan 72). Раньше снос отдавал только долю
     * постройки, а «Понизить» до первого уровня и снести — ещё и долю улучшений: знающий о двух
     * кнопках получал за то же здание больше. Теперь путь не важен, сторожит gameStore.demolishUpgrades.
     */
    if (isRuin) {
      group.ruins++;
      plan.ruined.keys.push(key);
    } else {
      group.intact++;
    }
    // Скидка галактик на улучшения — и здесь, иначе снос отдавал бы долю от несписанной цены (bigplan 73).
    const upgrades = investedMultiplier(options.tileLevels?.[key] ?? 1) * getUpgradeCostMult();
    if (upgrades <= 0) continue;
    if (!isRuin) plan.upgraded.count++;
    const upgradeRate = isRuin ? ruinRate : plan.upgraded.rate;
    for (const [res, amount] of Object.entries(building.baseCost ?? {})) {
      if (amount) addRefund(res, amount.mul(upgrades).mul(upgradeRate));
    }
    /*
     * Кредиты за улучшения — тоже вложенное, но только уплаченное по записи: уровни старых партий
     * поднимали по другим ценам, и доля сегодняшней цены на уровне 174 печатала миллиарды. У целого
     * здания — ещё и не больше сегодняшней цены этих уровней: так считает понижение (downgradeRefund).
     */
    const paidUpgrades = options.tileUpgradeCredits?.[key];
    if (!paidUpgrades) continue;
    const paid = new Decimal(paidUpgrades);
    const counted = isRuin ? paid : paid.min((building.creditCost ?? new Decimal(0)).mul(upgrades));
    plan.refundCredits = plan.refundCredits.add(counted.mul(upgradeRate));
  }

  const unfinished = countUnfinished(options.allTileJobs ?? [options.tileJobs]);
  for (const [id, { building, intact, ruins }] of finished) {
    const copies = intact + ruins;
    const top = building.count - (unfinished[id] ?? 0);
    // Доля на копию: сумма делится поровну, целым — обычная ставка, руинам — своя.
    const share = (intact * rate + ruins * ruinRate) / copies;
    for (let i = 1; i <= copies; i++) {
      // Счётчик меньше числа зданий на поле бывает у старых сейвов — ниже первой цены не идём.
      const cost = calculateCost({ ...building, count: Math.max(0, top - i) });
      for (const [res, amount] of Object.entries(cost)) {
        if (amount) addRefund(res, amount.mul(share));
      }
    }
  }

  return plan;
}

/**
 * Вычесть снятые здания из счётчиков каталога.
 *
 * Пока хоть одна копия стоит на какой-нибудь сетке, счётчик не опускается до нуля: тик здания с
 * нулевым счётчиком пропускает, и оставшиеся встали бы. Вверх счётчик не пересчитывается
 * намеренно — он же задаёт цену сноса, и подъём вернул бы больше, чем уплачено.
 */
export function uncountBuildings(
  buildings: Building[],
  removed: Record<string, number>,
  remainingGrids: ReadonlyArray<Record<string, string>>,
): Building[] {
  if (Object.keys(removed).length === 0) return buildings;
  const left = new Set(remainingGrids.flatMap((tiles) => Object.values(tiles)));
  return buildings.map((b) => {
    const gone = removed[b.id];
    return gone ? { ...b, count: Math.max(b.count - gone, left.has(b.id) ? 1 : 0) } : b;
  });
}

/** Сколько зданий каждого типа стоит на сетках: столько снимает гибель или удаление платформы. */
export function countBuildings(grids: ReadonlyArray<Record<string, string>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const tiles of grids) {
    for (const id of Object.values(tiles)) out[id] = (out[id] ?? 0) + 1;
  }
  return out;
}

/** Пустой ли план — стору незачем создавать новое состояние. */
export function isEmptyPlan(plan: DemolitionPlan): boolean {
  return plan.keys.length === 0;
}
