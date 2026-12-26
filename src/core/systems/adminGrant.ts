/**
 * ПРИМЕНЕНИЕ АДМИНСКОЙ ВЫДАЧИ К СОСТОЯНИЮ В ПАМЯТИ (bigplan.md, пункты 9 и 24)
 *
 * Сервер патчит сохранение в БД, но у запущенного игрока состояние живёт в памяти, и его
 * автосохранение раз в 30 секунд перезаписывало патч — ровно это и означало «при выдаче ресурсы
 * не сохраняются». Теперь сервер досылает дельту через realtime-канал, а клиент прибавляет её
 * к текущему состоянию.
 *
 * ПОЧЕМУ ДЕЛЬТА, А НЕ ПЕРЕЗАГРУЗКА СЕЙВА
 * Перезагрузка стоила бы игроку всего прогресса с последнего автосохранения. Дельта не теряет
 * ничего: она прибавляется к тому, что уже есть, и уходит в следующее автосохранение.
 *
 * Формат ключей приходит с сервера как есть: `currency.credits`, `resources.ore`
 * (см. applyGrantToSaveData в server/admin.js).
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';
import { D, formatNumber } from '../math/format';

export type GrantDeltas = Record<string, string>;

export interface ParsedGrant {
  /** Валюты: только известные поля currency. */
  currency: Partial<Record<'credits' | 'researchPoints' | 'influence', string>>;
  /** Ресурсы: прибавляются в базовый буфер, он же источник правды при загрузке. */
  resources: Partial<Record<ResourceType, string>>;
  /** Ключи, которые не удалось разобрать — чтобы не молчать о расхождении с сервером. */
  unknown: string[];
}

const CURRENCY_FIELDS = new Set(['credits', 'researchPoints', 'influence']);

/**
 * Разобрать плоский словарь `{'currency.credits': '500', 'resources.ore': '100'}`.
 *
 * Чистая функция: разбор — единственное место, где формат сервера превращается во что-то
 * применимое, и именно его надо проверять тестом, а не поведение стора.
 */
export function parseGrantDeltas(deltas: GrantDeltas | null | undefined): ParsedGrant {
  const result: ParsedGrant = { currency: {}, resources: {}, unknown: [] };
  if (!deltas || typeof deltas !== 'object') return result;

  for (const [field, rawValue] of Object.entries(deltas)) {
    if (typeof rawValue !== 'string' || rawValue.length === 0) {
      result.unknown.push(field);
      continue;
    }

    const dot = field.indexOf('.');
    if (dot === -1) {
      result.unknown.push(field);
      continue;
    }

    const scope = field.slice(0, dot);
    const key = field.slice(dot + 1);

    if (scope === 'currency') {
      if (!CURRENCY_FIELDS.has(key)) {
        result.unknown.push(field);
        continue;
      }
      result.currency[key as keyof ParsedGrant['currency']] = rawValue;
    } else if (scope === 'resources') {
      result.resources[key as ResourceType] = rawValue;
    } else {
      result.unknown.push(field);
    }
  }

  return result;
}

/**
 * ПРАВИЛА РАБОТЫ С ОЧЕРЕДЬЮ ВЫДАЧ (server/admin.js, таблица player_grants).
 *
 * Вынесены сюда из стора не для красоты: это ровно те два решения, ошибка в которых
 * либо теряет начисление, либо начисляет его дважды, — и проверять их надо тестом, а не
 * прогоном интерфейса.
 */

/** Какие выдачи адресованы текущей партии. slotId === null — «в любую». */
export function selectGrantsForSlot<T extends { slotId: number | null }>(
  grants: readonly T[],
  currentSlotId: number | null,
): T[] {
  /*
   * Чужие НЕ отбрасываем, а оставляем в очереди: игрок вернётся в тот слот — тогда и начислим.
   * Прибавить их к текущей партии значило бы выдать ресурсы не в ту игру.
   */
  return grants.filter((g) => g.slotId === null || g.slotId === currentSlotId);
}

/**
 * Какие выдачи можно подтверждать серверу.
 *
 * ТОЛЬКО те, что доехали до сохранения: ack закрывает строку навсегда, и подтверждение
 * начисления, которое живёт лишь в памяти вкладки, стирает его при первой же перезагрузке.
 * Обратный порядок безопасен — сохранённое, но не подтверждённое начисление придёт в очереди
 * ещё раз и будет отсечено по тому же списку.
 */
export function selectAckableGrants<T extends { grantId: string }>(
  grants: readonly T[],
  persistedGrantIds: ReadonlySet<string>,
): string[] {
  return grants.filter((g) => persistedGrantIds.has(g.grantId)).map((g) => g.grantId);
}

/** Причина стоит первой: «Изменение от администратора» без неё читалось как сбой (bigplan 77). */
export const grantMessage = (summary: string, note: string | null | undefined, source?: string | null): string =>
  [note && source !== 'daily' && `Причина: ${note}${/[.!?…]$/.test(note) ? '' : '.'}`, summary].filter(Boolean).join(' ');

/**
 * Как назвать начисление (bigplan 80): тем же ящиком приходит и награда за карту дня, и «Изменение от администратора»
 * над ней выглядело бы чужой рукой в партии.
 */
export const grantTitle = (source: string | null | undefined): string =>
  source === 'daily' ? 'Награда за карту дня' : 'Изменение от администратора';

/** Есть ли что применять. */
export function isEmptyGrant(parsed: ParsedGrant): boolean {
  return (
    Object.keys(parsed.currency).length === 0 && Object.keys(parsed.resources).length === 0
  );
}

/** Что выдача изменила НА САМОМ ДЕЛЕ: поле -> прибавка (со знаком) строкой. */
export interface GrantOutcome {
  applied: Record<string, string>;
  /** Ресурсы, часть которых не поместилась на склад. */
  clamped: string[];
}

/** Запасы игрока, по которым считается результат: валюты и базовый буфер. */
export interface GrantStock {
  currency: Record<'credits' | 'researchPoints' | 'influence', Decimal>;
  base: Partial<Record<ResourceType, string>>;
}

/**
 * Сравнить запас до и после применения (аудит 12.2026, п. 138).
 *
 * Выдача упирается в склад, а списание — в ноль: «+10 000 руды» на полном складе не давали
 * ничего, но и игрок, и администратор читали «начислено 10 000». Поэтому результат берём не из
 * запроса, а из самого состояния.
 */
export function measureGrant(parsed: ParsedGrant, before: GrantStock, after: GrantStock): GrantOutcome {
  const outcome: GrantOutcome = { applied: {}, clamped: [] };
  const record = (field: string, want: Decimal, was: Decimal, now: Decimal) => {
    const diff = now.sub(was);
    // Округление Decimal: 1234,5 + 500 − 1234,5 бывает 499,9999999 — игроку такое не показывают.
    const exact = diff.sub(want).abs().lte(want.abs().mul(1e-9));
    outcome.applied[field] = (exact ? want : diff).toString();
    return exact;
  };

  for (const [key, value] of Object.entries(parsed.currency)) {
    const field = key as keyof GrantStock['currency'];
    record(`currency.${key}`, D(value), before.currency[field], after.currency[field]);
  }
  for (const [key, value] of Object.entries(parsed.resources)) {
    const type = key as ResourceType;
    const want = D(value);
    const exact = record(`resources.${key}`, want, D(before.base[type] ?? 0), D(after.base[type] ?? 0));
    // Незнакомый ресурс не «не поместился» — складом его не увеличить.
    if (!exact && want.gt(0) && after.base[type] !== undefined) outcome.clamped.push(key);
  }
  return outcome;
}

const CURRENCY_LABELS: Record<string, string> = {
  credits: 'кредиты',
  researchPoints: 'очки исследований',
  influence: 'влияние',
};

/**
 * Человекочитаемое описание выдачи для уведомления: что прибавилось, что списалось и что не
 * влезло. Игрок должен понимать, что изменилось, а не видеть «состояние обновлено», —
 * и отрицательная выдача не должна называться «начислено: −500».
 */
export function describeGrant(
  parsed: ParsedGrant,
  outcome: GrantOutcome,
  resourceName: (id: string) => string,
): string {
  const added: string[] = [];
  const taken: string[] = [];
  const lost: string[] = [];

  const put = (field: string, label: string, wanted: string) => {
    const got = D(outcome.applied[field] ?? 0);
    if (got.gt(0)) added.push(`${label}: ${formatNumber(got)}`);
    else if (got.lt(0)) taken.push(`${label}: ${formatNumber(got.abs())}`);
    const missing = D(wanted).sub(got);
    if (field.startsWith('resources.') && missing.gt(0) && got.gte(0)) {
      if (outcome.clamped.includes(field.slice('resources.'.length))) {
        lost.push(`${label}: ${formatNumber(missing)}`);
      }
    }
  };
  for (const [key, value] of Object.entries(parsed.currency)) {
    if (value) put(`currency.${key}`, CURRENCY_LABELS[key] ?? key, value);
  }
  for (const [key, value] of Object.entries(parsed.resources)) {
    if (value) put(`resources.${key}`, resourceName(key), value);
  }

  return [
    added.length > 0 && `Начислено: ${added.join(', ')}.`,
    taken.length > 0 && `Списано: ${taken.join(', ')}.`,
    lost.length > 0 && `Не поместилось на склад: ${lost.join(', ')}.`,
  ].filter(Boolean).join(' ');
}
