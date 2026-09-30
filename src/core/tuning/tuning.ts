/**
 * ПАРАМЕТРЫ ИГРЫ, КОТОРЫЕ ПРАВИТ АДМИНИСТРАТОР: ЧИСТЫЙ СЛОЙ.
 *
 * ЗАЧЕМ. Числа баланса (интервал волн, запас жил, цена здания) и цвета (палитра интерфейса,
 * краски карты) были константами в коде: любая правка — программист, сборка, деплой. Здесь они
 * становятся ДАННЫМИ, как до этого внешний вид тайлов (core/tiles/tileVisual.ts): значение по
 * умолчанию объявлено в коде рядом с местом использования, отличия от него лежат на сервере в
 * той же конфигурации, что и тайлы (server/tile-visuals.js), и доезжают до открытых вкладок по SSE.
 *
 * КАК ОБЪЯВИТЬ ПАРАМЕТР. Вместо `const WAVE_INTERVAL = 120` — вызов `defineNumber({...})` на
 * верхнем уровне модуля, а в месте использования `WAVE_INTERVAL.get()`. Объявление само
 * попадает в реестр, и редактор (components/admin/AdminTiles.tsx) показывает его без
 * отдельного списка «что можно править»: список, который пишут руками, разъезжается с кодом на
 * первом же новом параметре.
 *
 * ПОЧЕМУ ЧТЕНИЕ В МОМЕНТ ИСПОЛЬЗОВАНИЯ, А НЕ ПОДСТАНОВКА ПРИ ЗАГРУЗКЕ. Правка приходит в
 * открытую вкладку посреди игры. Значение, скопированное в константу при импорте модуля, её
 * бы не увидело; `get()` — это поиск в маленькой таблице, его не жалко звать из тика.
 *
 * ПОЧЕМУ МОДУЛЬ БЕЗ ЗАВИСИМОСТЕЙ. Его импортируют gameStore, рендер карты, палитра и
 * примитивы интерфейса — слои, которые друг о друге знать не должны. Стор конфигурации
 * (features/tileVisualStore.ts) ПУБЛИКУЕТ сюда таблицу, остальные только читают.
 */

export type TuningValue = number | string;

/**
 * Вид параметра — от него зависят поле ввода в редакторе и проверка значения.
 * `number` — дробное, `int` — целое, `color` — `#rrggbb`, `text` — строка, `longtext` — абзац.
 */
export type TuningKind = 'number' | 'int' | 'color' | 'text' | 'longtext';

export interface TuningParam {
  /** Ключ в конфигурации: `combat.wave_interval`, `color.ui.ink.50`. Латиница, точки, `_`, `:`, `-`. */
  key: string;
  kind: TuningKind;
  /**
   * Раздел редактора: «Бой», «Цвета интерфейса». Первый уровень группировки; `section` — второй,
   * необязательный («Шкала ink», «Волны»).
   */
  group: string;
  section?: string;
  label: string;
  hint?: string;
  default: TuningValue;
  /** Для чисел: границы и шаг поля. Вне границ значение прижимается к ним. */
  min?: number;
  max?: number;
  step?: number;
  /** Единица для подписи: «с», «%», «клеток». */
  unit?: string;
}

/** Ключ параметра. Дублируется на сервере (server/tile-visuals.js) — там он и решает. */
export const TUNING_KEY_RE = /^[A-Za-z0-9_.:-]{1,160}$/;

/** Цвет: полная шестнадцатеричная запись — её понимают и CSS, и тинт pixi. */
export const TUNING_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Потолок длины текста. Описание здания — абзац, не роман. */
export const TUNING_TEXT_MAX = 4000;

// ============================================================================
// Реестр объявлений
// ============================================================================

const registry = new Map<string, TuningParam>();

/**
 * Внести параметр в реестр. Повторное объявление того же ключа заменяет прежнее: так ведёт
 * себя горячая перезагрузка модуля в dev, и падать на ней нельзя.
 */
export function registerTuningParam(param: TuningParam): void {
  if (!TUNING_KEY_RE.test(param.key)) {
    throw new Error(`[tuning] недопустимый ключ параметра: "${param.key}"`);
  }
  registry.set(param.key, param);
  registryVersion += 1;
}

export function registerTuningParams(params: readonly TuningParam[]): void {
  for (const p of params) registerTuningParam(p);
}

let registryVersion = 0;

/** Все объявленные параметры в порядке объявления. */
export function listTuningParams(): TuningParam[] {
  return [...registry.values()];
}

export function getTuningParam(key: string): TuningParam | null {
  return registry.get(key) ?? null;
}

/** Растёт при каждом объявлении — редактор пересобирает по нему список. */
export function getTuningRegistryVersion(): number {
  return registryVersion;
}

// ============================================================================
// Действующие правки
// ============================================================================

let overrides: Readonly<Record<string, TuningValue>> = {};
let version = 0;
const listeners = new Set<() => void>();

/**
 * Публикует новую таблицу правок. Зовёт стор конфигурации — и при загрузке с сервера, и при
 * каждом движении ползунка в редакторе (черновик виден администратору сразу, на карте).
 */
export function setTuningOverrides(next: Readonly<Record<string, TuningValue>>): void {
  if (next === overrides) return;
  overrides = next;
  version += 1;
  for (const listener of listeners) listener();
}

export function getTuningOverrides(): Readonly<Record<string, TuningValue>> {
  return overrides;
}

/** Меняется при каждой публикации — по нему перерисовываются подписчики без хуков (pixi). */
export function getTuningVersion(): number {
  return version;
}

export function subscribeTuning(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ----------------------------------------------------------------------------
// Первая загрузка
// ----------------------------------------------------------------------------

/*
 * Правки баланса обязаны доехать ДО того, как стор восстановит сейв и посчитает офлайн-прогресс:
 * иначе восемь часов отсутствия пересчитались бы по коду, а следующая секунда — по правке.
 * Стор конфигурации регистрирует здесь загрузчик и отмечает готовность; loadGame ждёт её с
 * таймаутом — сервер конфигурации недоступен, значит игра идёт по значениям из кода, как раньше.
 */
let loader: (() => Promise<unknown>) | null = null;
let ready = false;
let readyWaiters: Array<() => void> = [];

export function setTuningLoader(fn: () => Promise<unknown>): void {
  loader = fn;
}

/** Конфигурация получена (или получить её не удалось — ждать дальше бессмысленно). */
export function markTuningReady(): void {
  if (ready) return;
  ready = true;
  const waiters = readyWaiters;
  readyWaiters = [];
  for (const w of waiters) w();
}

export function isTuningReady(): boolean {
  return ready;
}

/** Дождаться первой конфигурации, но не дольше `timeoutMs`. Никогда не бросает. */
export function whenTuningReady(timeoutMs = 4000): Promise<void> {
  if (ready) return Promise.resolve();
  /*
   * Загрузчика нет — отметить готовность некому, и ожидание было бы просто потерянными
   * секундами на каждом loadGame (чистые тесты стора, сборка без стора конфигурации).
   */
  if (!loader) return Promise.resolve();
  try {
    void Promise.resolve(loader()).catch(() => markTuningReady());
  } catch {
    markTuningReady();
  }
  return new Promise((resolve) => {
    if (ready) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, timeoutMs);
    readyWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Сырое значение правки или undefined. */
export function tuningOverride(key: string): TuningValue | undefined {
  return overrides[key];
}

/** Число из правки, прижатое к границам параметра; нет правки или она не число — `def`. */
export function tuningNumber(key: string, def: number): number {
  const raw = overrides[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return def;
  const param = registry.get(key);
  if (!param) return raw;
  return clampToParam(param, raw);
}

/** Цвет `#rrggbb` из правки; нет правки или она не цвет — `def`. */
export function tuningColor(key: string, def: string): string {
  const raw = overrides[key];
  return typeof raw === 'string' && TUNING_COLOR_RE.test(raw) ? raw.toLowerCase() : def;
}

/** Тот же цвет числом для pixi (`0xrrggbb`). */
export function tuningColorNum(key: string, def: number): number {
  const raw = overrides[key];
  return typeof raw === 'string' && TUNING_COLOR_RE.test(raw) ? Number.parseInt(raw.slice(1), 16) : def;
}

/** Строка из правки; пустая строка — тоже «нет правки», иначе стёртое поле оставило бы пустую подпись. */
export function tuningText(key: string, def: string): string {
  const raw = overrides[key];
  return typeof raw === 'string' && raw.trim() !== '' ? raw : def;
}

// ============================================================================
// Объявления с доступом
// ============================================================================

export interface NumberParam {
  readonly key: string;
  readonly default: number;
  get(): number;
}

export interface ColorParam {
  readonly key: string;
  readonly default: string;
  /** `#rrggbb` */
  get(): string;
  /** `0xrrggbb` для pixi. */
  num(): number;
}

export interface TextParam {
  readonly key: string;
  readonly default: string;
  get(): string;
}

type Decl<V> = Omit<TuningParam, 'kind' | 'default'> & { default: V };

/** Дробное число. `get()` вернёт правку, прижатую к [min, max], или значение по умолчанию. */
export function defineNumber(decl: Decl<number> & { kind?: 'number' | 'int' }): NumberParam {
  const param: TuningParam = { ...decl, kind: decl.kind ?? 'number' };
  registerTuningParam(param);
  return {
    key: decl.key,
    default: decl.default,
    get: () => tuningNumber(decl.key, decl.default),
  };
}

/** Целое число. Дробная правка округляется — поле ввода целых дробь всё равно не даст. */
export function defineInt(decl: Decl<number>): NumberParam {
  const param: TuningParam = { ...decl, kind: 'int' };
  registerTuningParam(param);
  return {
    key: decl.key,
    default: decl.default,
    get: () => Math.round(tuningNumber(decl.key, decl.default)),
  };
}

export function defineColor(decl: Decl<string>): ColorParam {
  const def = decl.default.toLowerCase();
  if (!TUNING_COLOR_RE.test(def)) {
    throw new Error(`[tuning] цвет по умолчанию должен быть #rrggbb: ${decl.key} = "${decl.default}"`);
  }
  registerTuningParam({ ...decl, default: def, kind: 'color' });
  const defNum = Number.parseInt(def.slice(1), 16);
  return {
    key: decl.key,
    default: def,
    get: () => tuningColor(decl.key, def),
    num: () => tuningColorNum(decl.key, defNum),
  };
}

export function defineText(decl: Decl<string> & { kind?: 'text' | 'longtext' }): TextParam {
  registerTuningParam({ ...decl, kind: decl.kind ?? 'text' });
  return {
    key: decl.key,
    default: decl.default,
    get: () => tuningText(decl.key, decl.default),
  };
}

// ============================================================================
// Нормализация (клиентская страховка; сервер проверяет форму сам)
// ============================================================================

function clampToParam(param: Pick<TuningParam, 'min' | 'max' | 'kind'>, value: number): number {
  let v = value;
  if (param.min !== undefined && v < param.min) v = param.min;
  if (param.max !== undefined && v > param.max) v = param.max;
  if (param.kind === 'int') v = Math.round(v);
  return v;
}

/**
 * Приводит значение к виду параметра. null — значение непригодно (цвет «красный», текст вместо
 * числа): такую правку не храним вовсе, иначе админ увидит одно, а игра применит другое.
 */
export function normalizeTuningValue(
  param: Pick<TuningParam, 'kind' | 'min' | 'max'>,
  raw: unknown,
): TuningValue | null {
  switch (param.kind) {
    case 'number':
    case 'int': {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      return Number.isFinite(n) ? clampToParam(param, n) : null;
    }
    case 'color': {
      if (typeof raw !== 'string') return null;
      const s = raw.trim().toLowerCase();
      if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
      return TUNING_COLOR_RE.test(s) ? s : null;
    }
    case 'text':
    case 'longtext': {
      if (typeof raw !== 'string') return null;
      // Управляющие символы — ровно то, что здесь вырезается; перевод строки (\n) и табуляция остаются.
      // eslint-disable-next-line no-control-regex
      const s = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
      return s.trim() === '' ? null : s.slice(0, TUNING_TEXT_MAX);
    }
  }
}

/** Совпадает ли значение со значением по умолчанию — такое не храним. */
export function isDefaultTuningValue(param: Pick<TuningParam, 'kind' | 'default'>, value: TuningValue): boolean {
  if (typeof value === 'number' && typeof param.default === 'number') {
    return Math.abs(value - param.default) <= 1e-9 * Math.max(1, Math.abs(param.default));
  }
  if (param.kind === 'color' && typeof value === 'string' && typeof param.default === 'string') {
    return value.toLowerCase() === param.default.toLowerCase();
  }
  return value === param.default;
}

/**
 * Разбор таблицы, приехавшей с сервера или из истории. Известные параметры приводятся к своему
 * виду, неизвестные (объявлены в другой версии клиента) сохраняются как есть — иначе клиент
 * старой сборки, сохранив конфигурацию, молча стёр бы правки, о которых он не знает.
 */
export function normalizeTuningTable(raw: unknown): Record<string, TuningValue> {
  const out: Record<string, TuningValue> = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!TUNING_KEY_RE.test(key)) continue;
    const param = registry.get(key) ?? dynamicParam(key);
    if (param) {
      const v = normalizeTuningValue(param, value);
      if (v !== null) out[key] = v;
      continue;
    }
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string' && value.length <= TUNING_TEXT_MAX) out[key] = value;
  }
  return out;
}

/**
 * Только отличия от значений по умолчанию — ровно это уходит на сервер. Неизвестные ключи
 * пропускаются как есть (см. normalizeTuningTable).
 */
export function collectTuningOverrides(
  table: Readonly<Record<string, TuningValue>>,
): Record<string, TuningValue> {
  const out: Record<string, TuningValue> = {};
  for (const [key, value] of Object.entries(table)) {
    const param = registry.get(key) ?? dynamicParam(key);
    if (param && isDefaultTuningValue(param, value)) continue;
    out[key] = value;
  }
  return out;
}

// ============================================================================
// Динамические параметры
// ============================================================================

/**
 * Параметры, которых слишком много, чтобы объявлять каждый (у 125 зданий по десятку чисел):
 * их описание строит по ключу поставщик — см. buildingTuning.ts. Реестр спрашивает поставщиков,
 * только когда ключа нет среди объявленных.
 */
export type TuningParamResolver = (key: string) => TuningParam | null;

const resolvers: TuningParamResolver[] = [];

export function registerTuningResolver(resolver: TuningParamResolver): void {
  resolvers.push(resolver);
  registryVersion += 1;
}

function dynamicParam(key: string): TuningParam | null {
  for (const resolve of resolvers) {
    const p = resolve(key);
    if (p) return p;
  }
  return null;
}

/** Описание параметра — объявленного или построенного поставщиком. */
export function describeTuningKey(key: string): TuningParam | null {
  return registry.get(key) ?? dynamicParam(key);
}

/** Сбросить реестр и правки. Только для тестов: в игре объявления живут всю сессию. */
export function __resetTuningForTests(): void {
  registry.clear();
  resolvers.length = 0;
  overrides = {};
  version += 1;
  registryVersion += 1;
}
