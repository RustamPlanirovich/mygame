/**
 * БОНУСЫ ПРОЦЕДУРНЫХ ГАЛАКТИК (bigplan 73).
 *
 * Награда третьего вознесения обещала множители ресурсов и «уникальный бонус», а прочитать их было
 * некому, кроме самой карточки: галактика за миллионы кредитов не давала ничего. Здесь обещанное
 * сворачивается в множители, и отсюда же строятся подписи — карточка и шаг берут одно число.
 *
 * ПОЧЕМУ УБЫВАЮЩАЯ ОТДАЧА. Галактикам нет конца, поэтому простая сумма рано или поздно сделала бы
 * бесплатным всё. Итог каждого бонуса — `предел × сумма / (сумма + предел)`: первая галактика работает
 * почти в полную силу, каждая следующая прибавляет меньше, но всегда больше нуля, а предела не достичь
 * никогда. Пределы и величины — параметры «Редактора игры».
 *
 * ВКЛАД ГАЛАКТИКИ — прибавка к итогу в порядке открытия, а не паспортное число. Так вклады на карточках
 * складываются ровно в итог, и открытие новой не меняет числа на старых.
 *
 * ШТРАФОВ НЕТ. Прежний генератор вместе с бонусом раздавал и «−25 % угля». Он тоже ни на что не влиял, а
 * включённый превратил бы покупку в ухудшение базы, — поэтому множители меньше единицы не действуют и не
 * показываются. Галактики, открытые до этой правки, считаются из того, что уже лежит в сейве.
 *
 * ГДЕ ДЕЙСТВУЕТ. На базе, вместе с бонусом планеты (`baseEffectsOf` в mapBonuses.ts); флот и защита
 * платформ — в бою; Quantum Points — в множителе престижа.
 */

import type { ProceduralGalaxy, ResourceType, SpecialGalaxyFeature } from '../gameTypes';
import { localizeGalaxyBonus, resourceLabel } from '../i18n/label';
import { balanceNumber } from '../tuning/balance';
import { getTuningVersion, type NumberParam } from '../tuning/tuning';

export type GalaxyBonusKind =
  | 'production'
  | 'research'
  | 'energy_saving'
  | 'fleet'
  | 'platforms'
  | 'quantum_points'
  | 'upgrade_cost'
  | 'storage';

interface KindSpec {
  label: string;
  /** Бонус, который что-то удешевляет: в подписи минус. */
  lowers?: boolean;
  /** Паспортная величина одной галактики и предел суммы — доли. */
  value: number;
  cap: number;
  /** Выше этого предел не поднять: см. пояснение у «Цены улучшений». */
  capMax: number;
}

const KIND: Record<GalaxyBonusKind, KindSpec> = {
  production: { label: 'Производство базы', value: 0.05, cap: 0.5, capMax: 10 },
  research: { label: 'Скорость исследований', value: 0.1, cap: 1, capMax: 10 },
  energy_saving: { label: 'Расход энергии', lowers: true, value: 0.08, cap: 0.5, capMax: 0.9 },
  fleet: { label: 'Боевая мощь кораблей', value: 0.15, cap: 1, capMax: 10 },
  platforms: { label: 'Защита платформ', value: 0.12, cap: 1, capMax: 10 },
  quantum_points: { label: 'Прирост Quantum Points', value: 0.2, cap: 1, capMax: 10 },
  // Понижение возвращает половину нынешней цены улучшения. Опусти администратор предел — и уровень,
  // купленный со скидкой больше половины, вернул бы больше уплаченного: поэтому выше 0,5 не поднять.
  upgrade_cost: { label: 'Цена улучшения зданий', lowers: true, value: 0.1, cap: 0.5, capMax: 0.5 },
  storage: { label: 'Вместимость складов базы', value: 0.25, cap: 1, capMax: 10 },
};

export const GALAXY_BONUS_KINDS = Object.keys(KIND) as GalaxyBonusKind[];
export const isGalaxyBonusKind = (value: string): value is GalaxyBonusKind => Object.hasOwn(KIND, value);

const PERCENT_HINT = 'Доля: 0.1 — 10%';
const paramsOf = (field: 'value' | 'cap', section: string, hint: string) =>
  Object.fromEntries(
    GALAXY_BONUS_KINDS.map((kind) => [
      kind,
      balanceNumber({
        key: `galaxies.procedural.${field}.${kind}`,
        group: 'Галактики',
        section,
        label: KIND[kind].label,
        hint,
        default: KIND[kind][field],
        min: 0,
        max: field === 'cap' ? KIND[kind].capMax : 1,
        step: 0.01,
      }),
    ]),
  ) as Record<GalaxyBonusKind, NumberParam>;

const VALUE = paramsOf('value', 'Процедурные: бонус одной галактики', `${PERCENT_HINT}. Для первой галактики; каждая следующая прибавляет меньше`);
const CAP = paramsOf('cap', 'Процедурные: предел суммы', `${PERCENT_HINT}. Сколько бы галактик ни открыли, больше не выйдет. 0 выключает бонус`);

const RESOURCE_CAP = balanceNumber({
  key: 'galaxies.procedural.cap.resource',
  group: 'Галактики',
  section: 'Процедурные: предел суммы',
  label: 'Выпуск одного ресурса',
  hint: `${PERCENT_HINT}. Предел у каждого ресурса свой. 0 выключает бонусы ресурсов`,
  default: 1,
  min: 0,
  max: 10,
  step: 0.01,
});

const featureParam = (key: string, label: string, value: number) =>
  balanceNumber({
    key: `galaxies.procedural.feature.${key}`,
    group: 'Галактики',
    section: 'Процедурные: особенности',
    label,
    hint: `${PERCENT_HINT}. Складывается с бонусами ресурсов и делит с ними предел`,
    default: value,
    min: 0,
    max: 5,
    step: 0.01,
  });

/**
 * Особенность галактики прежде была только обещанием в описании («бонус к добыче газа и энергии»).
 * Считается от самой особенности, а не пишется в сейв: у открытых раньше она включается сама.
 */
const FEATURE: Record<NonNullable<SpecialGalaxyFeature>, Partial<Record<ResourceType, NumberParam>>> = {
  black_hole: { dark_matter: featureParam('black_hole_dark_matter', 'Чёрная дыра: тёмная материя', 0.5) },
  nebula: {
    natural_gas: featureParam('nebula_gas', 'Туманность: природный газ', 0.3),
    energy: featureParam('nebula_energy', 'Туманность: энергия', 0.1),
  },
  quasar: { energy: featureParam('quasar_energy', 'Квазар: энергия', 0.3) },
  // Руины дают артефакт при исследовании — это делает само действие, а не множитель.
  ruins: {},
};

/** Строки прежнего генератора: по ним бонус узнают галактики, открытые до этой правки. */
const SAVED_TEXT: Record<string, GalaxyBonusKind> = {
  'Общее производство +5%': 'production',
  'Скорость исследований +10%': 'research',
  'Энергоэффективность +8%': 'energy_saving',
  'Боевая мощь кораблей +15%': 'fleet',
  'Защита платформ +12%': 'platforms',
  'Прирост квантовых очков +20%': 'quantum_points',
  'Стоимость улучшений −10%': 'upgrade_cost',
  'Ёмкость складов +25%': 'storage',
};

/** Вид бонуса по записи в сейве; незнакомая строка ничего не даёт — и ничего не обещает. */
export function galaxyBonusKind(saved: string | undefined): GalaxyBonusKind | null {
  if (!saved) return null;
  return isGalaxyBonusKind(saved) ? saved : (SAVED_TEXT[localizeGalaxyBonus(saved)] ?? null);
}

/** Итог суммы с убывающей отдачей. */
export function withCap(sum: number, cap: number): number {
  if (!(cap > 0) || !(sum > 0)) return 0;
  return Number.isFinite(sum) ? (cap * sum) / (sum + cap) : cap;
}

/** Ключ строки: вид бонуса или ресурс. */
type BonusKey = GalaxyBonusKind | `resource:${ResourceType}`;
type Amounts = Map<BonusKey, number>;
const RESOURCE_PREFIX = 'resource:';

const resourceKey = (resource: string) => (RESOURCE_PREFIX + resource) as BonusKey;
const resourceOf = (key: BonusKey): ResourceType | null =>
  key.startsWith(RESOURCE_PREFIX) ? (key.slice(RESOURCE_PREFIX.length) as ResourceType) : null;
const capOf = (key: BonusKey): number => (resourceOf(key) ? RESOURCE_CAP : CAP[key as GalaxyBonusKind]).get();

/** Паспортные бонусы галактики — до убывающей отдачи. */
function rawBonuses(galaxy: ProceduralGalaxy): Amounts {
  const out: Amounts = new Map();
  const add = (key: BonusKey, value: number) => {
    if (Number.isFinite(value) && value > 0) out.set(key, (out.get(key) ?? 0) + value);
  };
  const kind = galaxyBonusKind(galaxy.rewards?.uniqueBonus);
  if (kind) add(kind, VALUE[kind].get());
  for (const [resource, mult] of Object.entries(galaxy.generated?.resourceModifiers ?? {})) {
    add(resourceKey(resource), (mult ?? 1) - 1);
  }
  const feature = galaxy.generated?.specialFeature;
  for (const [resource, param] of Object.entries((feature && FEATURE[feature]) || {})) {
    add(resourceKey(resource), param.get());
  }
  return out;
}

/** Множители открытых галактик. Единица — бонуса нет. */
export interface GalaxyEffects {
  production: number;
  research: number;
  /** Доля расхода энергии: 0,9 — на десятую меньше. */
  energyConsumption: number;
  fleet: number;
  platforms: number;
  quantumPoints: number;
  /** Доля цены улучшения здания. */
  upgradeCost: number;
  storage: number;
  byResource: Partial<Record<ResourceType, number>>;
}

export interface GalaxyBonusLine {
  key: string;
  label: string;
  /** Прибавка к итогу — доля. */
  share: number;
  /** «Железная руда: +12%» */
  text: string;
}

export interface GalaxyBonusTotal extends GalaxyBonusLine {
  cap: number;
  /** «+38% (предел 100%)»: «из 100%» читалось как счёт, а не как потолок. */
  progress: string;
}

export interface GalaxyBonusReport {
  effects: GalaxyEffects;
  /** Вклад каждой открытой галактики — по её номеру. */
  contributions: Map<number, GalaxyBonusLine[]>;
  totals: GalaxyBonusTotal[];
}

const percent = (share: number): string => {
  const value = Math.round(share * 1000) / 10;
  // Дальние галактики прибавляют мало, но не ноль: «+0%» читалось бы как обман.
  return value === 0 && share > 0 ? 'меньше 0,1%' : `${value.toLocaleString('ru-RU')}%`;
};
const signed = (key: BonusKey, share: number): string => {
  const text = percent(share);
  if (!/^\d/.test(text)) return text;
  return `${!resourceOf(key) && KIND[key as GalaxyBonusKind].lowers ? '−' : '+'}${text}`;
};
const labelOf = (key: BonusKey): string => {
  const resource = resourceOf(key);
  return resource ? resourceLabel(resource) : KIND[key as GalaxyBonusKind].label;
};
const line = (key: BonusKey, share: number): GalaxyBonusLine => ({
  key,
  label: labelOf(key),
  share,
  text: `${labelOf(key)}: ${signed(key, share)}`,
});

/** Сначала общие бонусы в порядке таблицы, потом ресурсы. */
const order = (key: BonusKey): number => {
  const index = GALAXY_BONUS_KINDS.indexOf(key as GalaxyBonusKind);
  return index < 0 ? GALAXY_BONUS_KINDS.length : index;
};
const inOrder = <T extends { key: string }>(lines: T[]): T[] =>
  lines.sort((a, b) => order(a.key as BonusKey) - order(b.key as BonusKey));

function buildReport(galaxies: readonly ProceduralGalaxy[]): GalaxyBonusReport {
  const sums: Amounts = new Map();
  const contributions = new Map<number, GalaxyBonusLine[]>();
  for (const galaxy of galaxies) {
    if (!galaxy.discovered) continue;
    const lines: GalaxyBonusLine[] = [];
    for (const [key, value] of rawBonuses(galaxy)) {
      const cap = capOf(key);
      const before = sums.get(key) ?? 0;
      sums.set(key, before + value);
      const gain = withCap(before + value, cap) - withCap(before, cap);
      if (gain > 0) lines.push(line(key, gain));
    }
    contributions.set(galaxy.galaxyNumber, inOrder(lines));
  }

  const totals: GalaxyBonusTotal[] = [];
  const byResource: GalaxyEffects['byResource'] = {};
  const total = {} as Record<GalaxyBonusKind, number>;
  for (const kind of GALAXY_BONUS_KINDS) total[kind] = 0;
  for (const [key, sum] of sums) {
    const cap = capOf(key);
    const share = withCap(sum, cap);
    if (share <= 0) continue;
    const resource = resourceOf(key);
    if (resource) byResource[resource] = 1 + share;
    else total[key as GalaxyBonusKind] = share;
    totals.push({ ...line(key, share), cap, progress: `${signed(key, share)} (предел ${percent(cap)})` });
  }
  return {
    contributions,
    totals: inOrder(totals),
    effects: {
      production: 1 + total.production,
      research: 1 + total.research,
      energyConsumption: 1 - total.energy_saving,
      fleet: 1 + total.fleet,
      platforms: 1 + total.platforms,
      quantumPoints: 1 + total.quantum_points,
      upgradeCost: 1 - total.upgrade_cost,
      storage: 1 + total.storage,
      byResource,
    },
  };
}

const NO_GALAXIES: readonly ProceduralGalaxy[] = [];
let last: { galaxies: readonly ProceduralGalaxy[]; tuning: number; report: GalaxyBonusReport } | null = null;

/**
 * Бонусы открытых галактик: действие, вклады и итоги. Помнит последний ответ — список меняется раз в
 * часы, а спрашивает его каждый шаг. Ключ — сам список (стор не правит его на месте) и версия правок.
 */
export function galaxyBonusReport(galaxies: readonly ProceduralGalaxy[] = NO_GALAXIES): GalaxyBonusReport {
  const tuning = getTuningVersion();
  if (last?.galaxies !== galaxies || last.tuning !== tuning) {
    last = { galaxies, tuning, report: buildReport(galaxies) };
  }
  return last.report;
}

export const galaxyEffectsOf = (galaxies: readonly ProceduralGalaxy[] | undefined): GalaxyEffects =>
  galaxyBonusReport(galaxies).effects;

/** Для справки: что даёт первая галактика и где предел — из тех же параметров. */
export const galaxyBonusLimits = (): Array<{ label: string; first: string; cap: string }> => [
  ...GALAXY_BONUS_KINDS.map((kind) => ({
    label: KIND[kind].label,
    first: signed(kind, withCap(VALUE[kind].get(), CAP[kind].get())),
    cap: percent(CAP[kind].get()),
  })),
  { label: 'Выпуск ресурса (у каждой галактики свои)', first: 'по-разному', cap: percent(RESOURCE_CAP.get()) },
];

/** Описание особенности: обещает только то, что делает `FEATURE`, и гарантированный артефакт руин. */
export function specialFeatureText(feature: SpecialGalaxyFeature): string {
  if (!feature) return 'Обычная галактика без особенностей.';
  if (feature === 'ruins') return 'Руины древней цивилизации. При исследовании точно найдётся артефакт.';
  const bonuses = Object.entries(FEATURE[feature])
    .filter(([, param]) => param.get() > 0)
    .map(([resource]) => resourceLabel(resource));
  const place = { black_hole: 'Чёрная дыра в центре галактики', nebula: 'Газовая туманность', quasar: 'Квазар' };
  return bonuses.length > 0 ? `${place[feature]}. База получает больше: ${bonuses.join(', ')}.` : `${place[feature]}.`;
}
