/**
 * ПРАВКИ КАТАЛОГА ЗДАНИЙ: ЧИСТЫЙ СЛОЙ.
 *
 * ЗАЧЕМ. У 125 зданий по десятку чисел — цена, множитель цены, выработка, потребление,
 * радиусы, урон — плюс название и описание. Объявлять каждое через defineNumber значило бы
 * переписать весь INITIAL_BUILDINGS. Вместо этого каталог остаётся как есть, а правки
 * накладываются на него ОДНОЙ функцией `applyBuildingTuning` — её зовут стор (при приходе
 * конфигурации) и сейв (при восстановлении зданий), поэтому игра, сейв и редактор видят
 * один и тот же каталог.
 *
 * КЛЮЧ ПРАВКИ — `building.<id>.<поле>` или `building.<id>.<карта>.<ресурс>`:
 *   building.miner_mk1.creditCost            — цена в кредитах
 *   building.miner_mk1.production.ore        — выработка руды в секунду
 *   building.miner_mk1.consumption.energy    — потребление энергии
 *   building.miner_mk1.name                  — название
 * Ресурс в карте можно и ДОБАВИТЬ (правка по ключу, которого в каталоге нет), и УБРАТЬ
 * (значение 0): иначе «пусть шахта ещё и лёд копает» снова требовало бы программиста.
 *
 * ПОЧЕМУ 0 УБИРАЕТ ЗАПИСЬ, А НЕ ОСТАВЛЯЕТ НОЛЬ. Нулевое потребление всё равно считается входом
 * здания: витрина и полоса эффективности решают «пусто на входе» по наличию ключа, и здание с
 * `consumption.steel = 0` краснело бы без причины.
 */

import type { Building } from '../gameTypes';
import { D } from '../math/format';
import { resourceLabel } from '../i18n/label';
import { registerTuningResolver, type TuningParam, type TuningValue } from './tuning';

/** Скалярные числовые поля здания, которые можно править. */
const SCALAR_FIELDS = {
  creditCost: { label: 'Цена в кредитах', min: 0, kind: 'number' as const },
  costFactor: { label: 'Рост цены за каждое следующее', min: 1, max: 10, step: 0.01, kind: 'number' as const },
  energyConsumption: { label: 'Пассивное потребление энергии, /с', min: 0, kind: 'number' as const },
  powerGridRadius: { label: 'Радиус энергосети, клеток', min: 0, max: 50, kind: 'int' as const },
  logisticsRadius: { label: 'Радиус логистики, клеток', min: 0, max: 50, kind: 'int' as const },
} as const;

type ScalarField = keyof typeof SCALAR_FIELDS;

/** Карты «ресурс → число». */
const MAP_FIELDS = {
  baseCost: 'Цена в ресурсах',
  production: 'Выработка, /с',
  consumption: 'Потребление, /с',
  productionMultipliers: 'Бонус к складу',
} as const;

type MapField = keyof typeof MAP_FIELDS;

/** Вложенные объекты с числами: бой и защита. */
const NESTED_FIELDS = {
  combat: {
    dps: 'Урон в секунду',
    energyPerSecond: 'Энергия на выстрелы, /с',
  },
  defense: {
    shieldMaxHp: 'Прочность щита',
    shieldRegenPerSecond: 'Восстановление щита, /с',
    energyPerSecond: 'Энергия на щит, /с',
  },
} as const;

type NestedField = keyof typeof NESTED_FIELDS;

const TEXT_FIELDS = {
  name: { label: 'Название', kind: 'text' as const },
  description: { label: 'Описание', kind: 'longtext' as const },
} as const;

type TextField = keyof typeof TEXT_FIELDS;

export const BUILDING_TUNING_PREFIX = 'building.';

/** Разобранный ключ правки здания. */
export type BuildingTuningKey =
  | { buildingId: string; field: ScalarField; kind: 'scalar' }
  | { buildingId: string; field: TextField; kind: 'text' }
  | { buildingId: string; field: MapField; resource: string; kind: 'map' }
  | { buildingId: string; field: NestedField; sub: string; kind: 'nested' };

const ID_RE = /^[a-z0-9_]{1,64}$/;

export function buildingTuningKey(buildingId: string, field: string, sub?: string): string {
  return sub ? `${BUILDING_TUNING_PREFIX}${buildingId}.${field}.${sub}` : `${BUILDING_TUNING_PREFIX}${buildingId}.${field}`;
}

export function parseBuildingTuningKey(key: string): BuildingTuningKey | null {
  if (!key.startsWith(BUILDING_TUNING_PREFIX)) return null;
  const parts = key.slice(BUILDING_TUNING_PREFIX.length).split('.');
  const [buildingId, field, sub] = parts;
  if (!buildingId || !ID_RE.test(buildingId) || !field) return null;
  if (parts.length === 2) {
    if (field in SCALAR_FIELDS) return { buildingId, field: field as ScalarField, kind: 'scalar' };
    if (field in TEXT_FIELDS) return { buildingId, field: field as TextField, kind: 'text' };
    return null;
  }
  if (parts.length !== 3 || !sub) return null;
  if (field in MAP_FIELDS) return ID_RE.test(sub) ? { buildingId, field: field as MapField, resource: sub, kind: 'map' } : null;
  // Имена полей боя — с заглавной внутри (`shieldMaxHp`): проверка «как у id ресурса» их не пускала, и щит с расходом
  // энергии в форме здания просто не появлялись (bigplan 77).
  if (field in NESTED_FIELDS && sub in NESTED_FIELDS[field as NestedField]) {
    return { buildingId, field: field as NestedField, sub, kind: 'nested' };
  }
  return null;
}

// ============================================================================
// Базовый каталог
// ============================================================================

let baseCatalog: readonly Building[] = [];
let baseById = new Map<string, Building>();

/**
 * Каталог «как в коде», без правок. Его передаёт gameStore при загрузке модуля: из него
 * берутся значения по умолчанию для редактора и на него накладываются правки.
 */
export function setBaseBuildingCatalog(catalog: readonly Building[]): void {
  baseCatalog = catalog;
  baseById = new Map(catalog.map((b) => [b.id, b]));
}

export function getBaseBuildingCatalog(): readonly Building[] {
  return baseCatalog;
}

const toNum = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (v && typeof (v as { toNumber?: unknown }).toNumber === 'function') {
    return (v as { toNumber: () => number }).toNumber();
  }
  return 0;
};

/** Значение поля здания «как в коде». Для ресурса, которого в карте нет, — 0. */
export function defaultBuildingValue(building: Building, parsed: BuildingTuningKey): TuningValue {
  switch (parsed.kind) {
    case 'scalar':
      return toNum(building[parsed.field]);
    case 'text':
      return building[parsed.field] ?? '';
    case 'map': {
      const map = building[parsed.field] as Record<string, unknown> | undefined;
      return toNum(map?.[parsed.resource]);
    }
    case 'nested': {
      const obj = building[parsed.field] as Record<string, unknown> | undefined;
      return toNum(obj?.[parsed.sub]);
    }
  }
}

/** Описание параметра по ключу — для редактора и нормализации таблицы. */
export function describeBuildingTuningKey(key: string): TuningParam | null {
  const parsed = parseBuildingTuningKey(key);
  if (!parsed) return null;
  const building = baseById.get(parsed.buildingId);
  // Правка здания, которого в этой сборке нет, — не повод её терять (см. normalizeTuningTable).
  if (!building) return null;
  const def = defaultBuildingValue(building, parsed);
  const group = 'Здания';
  const section = building.name;
  switch (parsed.kind) {
    case 'scalar': {
      const spec = SCALAR_FIELDS[parsed.field];
      return {
        key,
        kind: spec.kind,
        group,
        section,
        label: spec.label,
        default: def,
        min: spec.min,
        ...('max' in spec ? { max: spec.max } : {}),
        ...('step' in spec ? { step: spec.step } : {}),
      };
    }
    case 'text': {
      const spec = TEXT_FIELDS[parsed.field];
      return { key, kind: spec.kind, group, section, label: spec.label, default: def };
    }
    case 'map':
      return {
        key,
        kind: 'number',
        group,
        section,
        label: `${MAP_FIELDS[parsed.field]}: ${resourceLabel(parsed.resource)}`,
        hint: '0 — убрать ресурс из списка',
        default: def,
        min: 0,
      };
    case 'nested': {
      const labels = NESTED_FIELDS[parsed.field] as Record<string, string>;
      return { key, kind: 'number', group, section, label: labels[parsed.sub] ?? parsed.sub, default: def, min: 0 };
    }
  }
}

registerTuningResolver(describeBuildingTuningKey);

/**
 * Поля здания для формы редактора: всё, что у него есть в каталоге, плюс пустые слоты боя и
 * защиты, если их нет (у обычного цеха нет урона, но дать его можно). Ресурсы карты — только
 * те, что уже есть: добавление нового идёт отдельной кнопкой.
 */
export function buildingTuningFields(building: Building): {
  scalars: string[];
  texts: string[];
  maps: Record<MapField, string[]>;
  nested: Record<NestedField, string[]>;
} {
  const id = building.id;
  const mapKeys = (field: MapField) =>
    Object.keys((building[field] as Record<string, unknown> | undefined) ?? {}).map((res) =>
      buildingTuningKey(id, field, res),
    );
  return {
    texts: (Object.keys(TEXT_FIELDS) as TextField[]).map((f) => buildingTuningKey(id, f)),
    scalars: (Object.keys(SCALAR_FIELDS) as ScalarField[]).map((f) => buildingTuningKey(id, f)),
    maps: {
      baseCost: mapKeys('baseCost'),
      production: mapKeys('production'),
      consumption: mapKeys('consumption'),
      productionMultipliers: mapKeys('productionMultipliers'),
    },
    nested: {
      combat: Object.keys(NESTED_FIELDS.combat).map((s) => buildingTuningKey(id, 'combat', s)),
      defense: Object.keys(NESTED_FIELDS.defense).map((s) => buildingTuningKey(id, 'defense', s)),
    },
  };
}

export const BUILDING_MAP_FIELD_LABELS: Readonly<Record<MapField, string>> = MAP_FIELDS;
export type BuildingMapField = MapField;

// ============================================================================
// Наложение правок
// ============================================================================

/**
 * Каталог с правками. Зданиям без правок возвращается ТОТ ЖЕ объект: стор сравнивает здания
 * по ссылке, и пересоздание всех 125 на каждый сдвиг ползунка перерисовывало бы всё подряд.
 * Счётчики (`count`) и прочие поля состояния берутся из `building` как есть.
 */
export function applyBuildingTuning<B extends Building>(
  catalog: readonly B[],
  overrides: Readonly<Record<string, TuningValue>>,
): B[] {
  // Правки сгруппированы по зданию один раз, а не перебором всей таблицы на каждое здание.
  const byBuilding = new Map<string, Array<[BuildingTuningKey, TuningValue]>>();
  for (const [key, value] of Object.entries(overrides)) {
    const parsed = parseBuildingTuningKey(key);
    if (!parsed) continue;
    let list = byBuilding.get(parsed.buildingId);
    if (!list) byBuilding.set(parsed.buildingId, (list = []));
    list.push([parsed, value]);
  }
  if (byBuilding.size === 0) return catalog.slice();

  return catalog.map((b) => {
    const edits = byBuilding.get(b.id);
    return edits ? applyEdits(b, edits) : b;
  });
}

function applyEdits<B extends Building>(building: B, edits: Array<[BuildingTuningKey, TuningValue]>): B {
  const next: B = { ...building };
  const copied = new Set<string>();
  // Вложенный объект копируем перед первой правкой: исходный каталог общий и мутировать его нельзя.
  const own = (field: MapField | NestedField): Record<string, unknown> => {
    if (!copied.has(field)) {
      copied.add(field);
      (next as Record<string, unknown>)[field] = { ...((building as Record<string, unknown>)[field] ?? {}) };
    }
    return (next as Record<string, unknown>)[field] as Record<string, unknown>;
  };

  for (const [parsed, value] of edits) {
    switch (parsed.kind) {
      case 'text':
        if (typeof value === 'string' && value.trim() !== '') next[parsed.field] = value;
        break;
      case 'scalar': {
        if (typeof value !== 'number' || !Number.isFinite(value)) break;
        const spec = SCALAR_FIELDS[parsed.field];
        const v = Math.max(spec.min, 'max' in spec ? Math.min(spec.max, value) : value);
        if (parsed.field === 'creditCost' || parsed.field === 'energyConsumption') {
          (next as Record<string, unknown>)[parsed.field] = D(v);
        } else {
          (next as Record<string, unknown>)[parsed.field] = spec.kind === 'int' ? Math.round(v) : v;
        }
        break;
      }
      case 'map': {
        if (typeof value !== 'number' || !Number.isFinite(value)) break;
        const map = own(parsed.field);
        if (value <= 0) delete map[parsed.resource];
        else map[parsed.resource] = D(value);
        break;
      }
      case 'nested': {
        if (typeof value !== 'number' || !Number.isFinite(value)) break;
        const obj = own(parsed.field);
        // Нет боя у здания — заводим его с нулями, иначе поле «урон» у цеха было бы бутафорией.
        for (const sub of Object.keys(NESTED_FIELDS[parsed.field])) {
          if (!(sub in obj)) obj[sub] = D(0);
        }
        obj[parsed.sub] = D(Math.max(0, value));
        break;
      }
    }
  }
  return next;
}
