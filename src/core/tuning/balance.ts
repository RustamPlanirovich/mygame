/**
 * ЧИСЛА БАЛАНСА КАК ПАРАМЕТРЫ РЕДАКТОРА: ОБЩИЕ ПРИЁМЫ.
 *
 * ЗАЧЕМ ОТДЕЛЬНЫЙ МОДУЛЬ. `defineNumber` из ./tuning.ts закрывает одиночное число. Баланс же
 * живёт в основном ТАБЛИЦАМИ: профили жил (`DEPOSIT_PROFILES.ore.weight`), объявления врагов,
 * цены биржи по ресурсам, лимиты складов. Переписать каждого потребителя таблицы на
 * `PARAM.get()` значило бы тронуть сотни строк чужого кода, и первая же пропущенная строка
 * читала бы старую константу. Поэтому здесь поля таблицы превращаются в ГЕТТЕРЫ, которые
 * читают параметр, — потребители не меняются вовсе, а правка видна в момент чтения.
 *
 * ПОЧЕМУ БЕЗ ПРАВКИ ГЕТТЕР ОТДАЁТ ТОТ ЖЕ ОБЪЕКТ, ЧТО ЛЕЖАЛ В КОДЕ. Условие задачи — поведение
 * игры без правок не меняется ни на бит. Для Decimal это не формальность: `D('0.10')` и
 * `D(0.1)` строятся разными путями, и пересборка значения из числа могла бы сдвинуть
 * последний знак. Пока правки нет, возвращается исходный экземпляр, и арифметика тождественна
 * той, что была до редактора. Заодно это ноль аллокаций на чтение из тика.
 *
 * ПОЧЕМУ ГЕТТЕРЫ ТОЛЬКО У КОНСТАНТ, А НЕ У ОБЪЕКТОВ СОСТОЯНИЯ. Объект, который попадает в
 * стор (INITIAL_CURRENCY, INITIAL_MARKET), живёт там по ссылке: геттер вернул бы новое
 * значение на каждое чтение селектора, и React перерисовывал бы подписчика бесконечно, а
 * запись в поле-геттер в строгом режиме бросает. Для таких объектов стор строит свежую
 * копию из параметров в момент сброса (см. startingCurrency в gameStore).
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { RESOURCE_LABEL } from '../constants/labels';
import { defineInt, defineNumber, getTuningVersion, type NumberParam } from './tuning';

/** Описание поля для редактора. Ключ, группа и значение по умолчанию подставляются снаружи. */
export interface BalanceSpec {
  label: string;
  hint?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Целое значение: уровни, счётчики, клетки. */
  int?: boolean;
}

export interface BalanceDecl extends BalanceSpec {
  key: string;
  group: string;
  section?: string;
  default: number;
}

/** Параметр-число: `defineNumber` или `defineInt` по флагу `int`. */
export function balanceNumber(decl: BalanceDecl): NumberParam {
  const { int, ...rest } = decl;
  return int ? defineInt(rest) : defineNumber(rest);
}

export interface DecimalParam extends NumberParam {
  /**
   * Значение Decimal'ом. Без правки — исходный экземпляр (см. шапку), с правкой — `D(n)`,
   * построенный один раз на версию таблицы правок.
   */
  dec(): Decimal;
}

/**
 * Параметр, значение которого в коде — Decimal (`BASE_MAX_HP = D(100)`).
 *
 * Сам параметр — число: ползунок редактора и сервер работают с числами, а Decimal нужен
 * только арифметике. Значения баланса далеки от границ double, поэтому потери нет.
 */
export function balanceDecimal(decl: BalanceDecl, original?: Decimal): DecimalParam {
  const param = balanceNumber(decl);
  return { key: param.key, default: param.default, get: param.get, dec: decimalReader(param, original) };
}

/** Чтение параметра Decimal'ом с запоминанием на версию правок. */
function decimalReader(param: NumberParam, original?: Decimal): () => Decimal {
  const base = original ?? D(param.default);
  let seenVersion = -1;
  let cached = base;
  return () => {
    const version = getTuningVersion();
    if (version !== seenVersion) {
      seenVersion = version;
      const n = param.get();
      cached = n === param.default ? base : D(n);
    }
    return cached;
  };
}

const isDecimal = (v: unknown): v is Decimal =>
  !!v && typeof v === 'object' && typeof (v as { toNumber?: unknown }).toNumber === 'function' &&
  typeof (v as { mul?: unknown }).mul === 'function';

/** `baseHp` → `base_hp`, `MIN_BUILD_SECONDS` → `min_build_seconds`. */
export function snakeKey(field: string): string {
  return field.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/** Поля объекта, в которых лежит число или Decimal. */
export type NumericFieldOf<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends number | Decimal ? K : never;
}[keyof T] &
  string;

export interface TuneFieldsOptions<T> {
  /** Префикс ключа: поле `weight` с префиксом `deposits.ore` — ключ `deposits.ore.weight`. */
  prefix: string;
  group: string;
  section?: string;
  fields: Partial<Record<NumericFieldOf<T>, BalanceSpec>>;
}

/**
 * Превратить числовые поля объекта в геттеры, читающие параметры редактора.
 *
 * Значение по умолчанию берётся из самого поля — то есть из кода, и разъехаться с ним не
 * может. Поле, которого у объекта нет (необязательное `shieldPierce` у обычного врага),
 * пропускается: заводить параметр, которого игра не читает, значило бы показать админу
 * ползунок-бутафорию.
 *
 * Мутирует `target`: потребители держат ссылку на него, и подмена объекта копией до них бы
 * не дошла. Запись в такое поле потом бросит — это и нужно: константа баланса, которую
 * кто-то перезаписывает на лету, была бы вторым, невидимым редактору источником правды.
 *
 * @returns параметры по имени поля — для тестов и для мест, где удобнее `.get()`.
 */
export function tuneFields<T extends object>(target: T, opts: TuneFieldsOptions<T>): Record<string, NumberParam> {
  const out: Record<string, NumberParam> = {};
  for (const [field, spec] of Object.entries(opts.fields) as Array<[string, BalanceSpec | undefined]>) {
    if (!spec) continue;
    const current = (target as Record<string, unknown>)[field];
    const decl = {
      ...spec,
      key: `${opts.prefix}.${snakeKey(field)}`,
      group: opts.group,
      ...(opts.section !== undefined ? { section: opts.section } : {}),
    };
    if (typeof current === 'number') {
      const param = balanceNumber({ ...decl, default: current });
      Object.defineProperty(target, field, { enumerable: true, configurable: true, get: param.get });
      out[field] = param;
    } else if (isDecimal(current)) {
      const param = balanceNumber({ ...decl, default: current.toNumber() });
      Object.defineProperty(target, field, {
        enumerable: true,
        configurable: true,
        get: decimalReader(param, current),
      });
      out[field] = param;
    }
  }
  return out;
}

export interface TuneRecordOptions<K extends string> extends Omit<BalanceSpec, 'label'> {
  prefix: string;
  group: string;
  section?: string | ((key: K) => string);
  label: (key: K) => string;
  /** Ключ параметра для записи: по умолчанию `<prefix>.<ключ записи>`. */
  keyOf?: (key: K) => string;
}

/**
 * То же для таблицы «id → число»: цены биржи по ресурсам, лимиты складов, цены технологий.
 * Каждая запись становится отдельным параметром со своей подписью.
 */
export function tuneRecord<K extends string>(
  target: Partial<Record<K, number | Decimal>>,
  opts: TuneRecordOptions<K>,
): Record<string, NumberParam> {
  const out: Record<string, NumberParam> = {};
  const { prefix, group, section, label, keyOf, ...spec } = opts;
  for (const id of Object.keys(target) as K[]) {
    const current = target[id];
    const decl = {
      ...spec,
      key: keyOf ? keyOf(id) : `${prefix}.${id}`,
      group,
      label: label(id),
      ...(section !== undefined ? { section: typeof section === 'function' ? section(id) : section } : {}),
    };
    if (typeof current === 'number') {
      const param = balanceNumber({ ...decl, default: current });
      Object.defineProperty(target, id, { enumerable: true, configurable: true, get: param.get });
      out[id] = param;
    } else if (isDecimal(current)) {
      const param = balanceNumber({ ...decl, default: current.toNumber() });
      Object.defineProperty(target, id, { enumerable: true, configurable: true, get: decimalReader(param, current) });
      out[id] = param;
    }
  }
  return out;
}

/**
 * Подпись ресурса для редактора. Прямо из словаря, а не через i18n/label: тот модуль сам
 * тянет каталоги констант, и вызов на верхнем уровне модуля баланса попал бы в цикл импорта
 * раньше, чем словарь успел бы инициализироваться.
 */
export function resourceName(id: string): string {
  return (RESOURCE_LABEL as Record<string, string | undefined>)[id] ?? id;
}
