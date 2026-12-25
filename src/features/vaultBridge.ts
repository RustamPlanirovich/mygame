/**
 * МОСТ «ИГРОВОЕ СОСТОЯНИЕ <-> СЕЙФ БИРЖИ» (аудит 12.2026, п. 25, 35).
 *
 * Раньше граница держалась на порядке шагов: списать у себя, записать сейв, отдельным запросом
 * пополнить сейф — и наоборот при выводе. Любой сбой между шагами или вторая вкладка оставляли
 * ресурс и в сейве, и в сейфе либо нигде, а вывод приходил в ту игру, которая открыта сейчас.
 *
 * Теперь перекладывает СЕРВЕР: запись партии везёт операцию с собой, и сейв с сейфом меняются одной
 * транзакцией (server/vault-ops.js). Клиент отправляет партию ДО операции — ресурс ещё на складе —
 * а своё состояние меняет по ответу:
 *
 *   ВЫВОД     начисляется, только когда сервер подтвердил.
 *   ВЗНОС     на время операции отложен: с экрана он уходит сразу, иначе завод истратил бы его, пока
 *             ответ в пути, и списывать стало бы нечего. Но партия всё это время считается вместе с
 *             ним (withVaultHold): и автосейв, и снимок при закрытии вкладки. Прошло — забываем,
 *             нет — возвращаем на склад.
 *
 * Когда исход известен, решает saveWriter; здесь только само состояние.
 */

import { useGameStore } from './gameStore';
import { D, formatNumber, formatPrice } from '../core/math/format';
import { expandShortAmount } from '../core/math/amountDraft';
import { resourceLabel } from '../core/i18n/label';
import { stockCeiling } from '../core/systems/stockCeiling';
import { borrowedDepositRefusal, borrowedGoodsRefusal } from '../core/systems/borrowedDeposit';
import { isSandboxMap } from '../core/constants/maps';
import { VAULT_CREDITS, MARKET_CONSTANTS } from '../core/gameTypes.market';
import type { VaultResource } from '../core/gameTypes.market';
import type { GameState, ResourceType } from '../core/gameTypes';
import type { PendingVaultOp, VaultChange, VaultOp } from './savePolicy';
import { getSaveSession } from './saveRevision';
import { bankFacts } from './financeStore';

type Dec = ReturnType<typeof D>;

/** Максимум знаков после запятой, которые принимает сервер. */
const MAX_DP = MARKET_CONSTANTS.VAULT_MAX_DECIMALS;

/** Потолок на одну операцию (совпадает с MAX_OPERATION_UNITS на сервере). */
const MAX_OPERATION = MARKET_CONSTANTS.VAULT_MAX_OPERATION;

const MAX_OPERATION_TEXT = '1000000000000000';

/** Наименьшая различимая величина при MAX_DP знаках. */
const EPSILON_TEXT = '0.000001';

// ============================================================================
// РАЗБОР И НОРМАЛИЗАЦИЯ СУММ
// ============================================================================

/**
 * Строка пользователя -> каноничная десятичная строка для сервера.
 *
 * Сервер принимает только простую десятичную запись (regexp, до 6 знаков после
 * запятой) и режет всё больше 1e15 за операцию. Экспоненциальная форма
 * ('1e+21', которую охотно выдаёт Decimal.toString() на больших числах) была бы
 * отвергнута как INVALID_AMOUNT — поэтому нормализация живёт здесь, а не в UI.
 *
 * Возвращает null и код ошибки, чтобы форма показала внятный текст ДО запроса.
 */
export function parseAmountInput(raw: string): { amount: string } | { error: string } {
  const text = expandShortAmount(String(raw ?? ''));
  if (!text) return { error: 'Укажите количество.' };
  if (!/^\d+(\.\d+)?$/.test(text)) {
    return { error: 'Только положительное число, без пробелов и знака экспоненты.' };
  }

  const dot = text.indexOf('.');
  if (dot >= 0 && text.length - dot - 1 > MAX_DP) {
    return { error: `Не больше ${MAX_DP} знаков после запятой.` };
  }

  const value = D(text);
  if (value.lte(0)) return { error: 'Количество должно быть больше нуля.' };
  if (value.gt(MAX_OPERATION)) {
    return { error: `За одну операцию — не больше ${formatNumber(D(MAX_OPERATION))}.` };
  }

  // Убираем ведущие нули и хвостовые нули дробной части: сервер сравнивает
  // строки как NUMERIC, но в журнале приятнее видеть каноничный вид.
  const normalized = text
    .replace(/^0+(?=\d)/, '')
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  return { amount: normalized };
}

/**
 * Величина из игрового состояния -> максимальная сумма, которую можно внести:
 * округление ВНИЗ до MAX_DP знаков и обрезка по потолку операции.
 *
 * Округление вниз обязательно: округление вверх дало бы сумму больше той, что
 * реально лежит у игрока, и собственная проверка списания её бы отвергла.
 */
export function floorToDepositable(value: Dec): string {
  if (value.lte(0)) return '0';
  const capped = value.gt(MAX_OPERATION) ? D(MAX_OPERATION_TEXT) : value;

  // toFixed на Decimal округляет, поэтому результат проверяется и при
  // необходимости уменьшается на одну единицу последнего разряда.
  let candidate = capped.toFixed(MAX_DP);
  if (D(candidate).gt(capped)) {
    candidate = D(candidate).sub(D(EPSILON_TEXT)).toFixed(MAX_DP);
  }
  const parsed = parseAmountInput(candidate);
  return 'amount' in parsed ? parsed.amount : '0';
}

/**
 * Недостающее для сделки (vaultShortfall) -> строка для сервера, ровно или чуть больше. Округление вниз здесь съедало
 * последний знак: «Внести 216 ₡» оставляло нехватку в 0.000001, и форма просила внести «0.00 ₡» (bigplan 77).
 */
export function ceilToDepositable(value: Dec): string {
  if (value.lte(0)) return '0';
  if (value.gt(MAX_OPERATION)) return MAX_OPERATION_TEXT;
  const nearest = value.toFixed(MAX_DP);
  // Хвост меньше десятой доли последнего знака — двоичная погрешность, а не сумма.
  const enough = value.sub(nearest).lte(1e-7);
  const parsed = parseAmountInput(enough ? nearest : D(nearest).add(EPSILON_TEXT).toFixed(MAX_DP));
  return 'amount' in parsed ? parsed.amount : '0';
}

// ============================================================================
// ЧТЕНИЕ ИГРОВОГО СОСТОЯНИЯ
// ============================================================================

/**
 * Сколько игрок реально держит.
 *
 * Ресурсы читаются из grid.buffers.base — это источник истины;
 * resources[r].amount пересчитывается из буфера каждый тик и обрезан по складу,
 * поэтому опираться на него нельзя.
 */
export function readHeld(resource: VaultResource): Dec {
  const state = useGameStore.getState();
  if (resource === VAULT_CREDITS) return D(state.currency.credits);
  const base = state.grid?.buffers?.base;
  const raw = base ? base[resource as ResourceType] : undefined;
  return D(raw ?? '0');
}

/** Существует ли такой ресурс в игровом состоянии (иначе начислять некуда). */
export function isKnownGameResource(resource: VaultResource): boolean {
  if (resource === VAULT_CREDITS) return true;
  return !!useGameStore.getState().resources[resource as ResourceType];
}

/** Сколько ещё влезет на склад базы. null — предела нет (кредиты). */
export function withdrawRoom(resource: VaultResource): Dec | null {
  if (resource === VAULT_CREDITS) return null;
  const max = useGameStore.getState().resources[resource as ResourceType]?.max ?? D(0);
  return max.sub(readHeld(resource)).max(D(0));
}

// ============================================================================
// ИЗМЕНЕНИЕ ИГРОВОГО СОСТОЯНИЯ
// ============================================================================

/**
 * Пересчёт производного resources[r].amount из буфера — ровно как это делает
 * тик игры.
 *
 * Трогается только изменённый ресурс: пересчёт всей карты обнулил бы те
 * ресурсы, которых почему-то нет в буфере.
 */
function syncDerivedAmount(
  state: ReturnType<typeof useGameStore.getState>,
  base: Partial<Record<ResourceType, string>>,
  resource: ResourceType,
) {
  const entry = state.resources[resource];
  if (!entry) return state.resources;
  /*
   * Без обрезки по складу. Списание запаса не прибавит, а вывод ограничен свободным местом ещё до запроса
   * (withdrawRoom); пока шёл ответ, завод мог его занять. Из сейфа ресурс уже ушёл, поэтому эта малость
   * ложится сверх лимита и не сгорает: лимит не даёт копить, но не отбирает (stockCeiling; пп. 122, 206).
   */
  const amount = D(base[resource] ?? '0').max(D(0));
  return { ...state.resources, [resource]: { ...entry, amount } };
}

/**
 * Списать из игрового состояния. Проверка и списание — в одном setState,
 * поэтому между «хватает» и «списали» ничего вклиниться не может.
 *
 * @returns false, если у игрока столько нет (тогда ничего не изменено).
 */
export function debitGameState(resource: VaultResource, amount: string): boolean {
  const want = D(amount);
  if (want.lte(0)) return false;

  let applied = false;
  useGameStore.setState((state) => {
    if (resource === VAULT_CREDITS) {
      if (D(state.currency.credits).lt(want)) return {};
      applied = true;
      return { currency: { ...state.currency, credits: D(state.currency.credits).sub(want) } };
    }

    const key = resource as ResourceType;
    if (!state.resources[key]) return {};
    const buffers = { ...state.grid.buffers };
    const base = { ...(buffers.base ?? {}) };
    const have = D(base[key] ?? '0');
    if (have.lt(want)) return {};

    base[key] = have.sub(want).toString();
    buffers.base = base;
    applied = true;
    return {
      resources: syncDerivedAmount(state, base, key),
      grid: { ...state.grid, buffers },
    };
  });

  return applied;
}

/** Начислить в игровое состояние вывод из сейфа — целиком, даже если место успел занять завод. */
export function creditGameState(resource: VaultResource, amount: string): boolean {
  const delta = D(amount);
  if (delta.lte(0)) return false;

  let applied = false;
  useGameStore.setState((state) => {
    if (resource === VAULT_CREDITS) {
      applied = true;
      return { currency: { ...state.currency, credits: D(state.currency.credits).add(delta) } };
    }

    const key = resource as ResourceType;
    if (!state.resources[key]) return {};
    const buffers = { ...state.grid.buffers };
    const base = { ...(buffers.base ?? {}) };
    base[key] = D(base[key] ?? '0').add(delta).toString();
    buffers.base = base;
    applied = true;
    return {
      resources: syncDerivedAmount(state, base, key),
      grid: { ...state.grid, buffers },
    };
  });

  return applied;
}

/** Отложить взнос со склада. Возвращает, сколько лежало до этого; null — столько у игрока нет. */
export function holdForVault(op: VaultOp): string | null {
  const before = readHeld(op.resource).toString();
  if (op.kind !== 'deposit') return isKnownGameResource(op.resource) ? before : null;
  // Второй замок песочницы: объяснение игрок уже получил в depositToVault (аудит 12.2026, п. 68).
  if (isSandboxMap(useGameStore.getState().maps.currentMapId)) return null;
  // Замок чужого файла — тот же случай: словами его объяснили там же, а решает сервер (bigplan 77).
  if (getSaveSession().fileRun) return null;
  // И второй замок банка: пока вопрос шёл до этой строки, игрок мог взять кредит (bigplan 71).
  const { debt } = bankFacts();
  const borrowed =
    op.resource === VAULT_CREDITS
      ? borrowedDepositRefusal(D(before), debt, D(op.amount))
      : borrowedGoodsRefusal(readHeld(VAULT_CREDITS), debt);
  if (borrowed) return null;
  return debitGameState(op.resource, op.amount) ? before : null;
}

/** Исход операции известен: вывод начислить, проведённый взнос забыть, непроведённый — вернуть. */
export function settleVaultOp(op: PendingVaultOp, applied: boolean): void {
  if (op.kind !== 'deposit') {
    if (applied) creditGameState(op.resource, op.amount);
  } else if (!applied) {
    useGameStore.setState((state) => withReturned(state, op));
  }
}

/** Исход операции, о которой игроку уже сказали «ждём ответа сервера». */
export function vaultOutcomeNotice(op: PendingVaultOp, applied: boolean) {
  const what = `${vaultName(op.resource)}: ${formatNumber(D(op.amount))}`;
  const done = op.kind === 'deposit' ? 'внесено в сейф биржи' : 'получено из сейфа биржи';
  return applied
    ? { type: 'success' as const, title: 'Операция с сейфом прошла', message: `${what} — ${done}.` }
    : { type: 'warning' as const, title: 'Операция с сейфом не прошла', message: `${what} — всё осталось как было. Попробуйте ещё раз.` };
}

export const vaultName = (resource: VaultResource) => (resource === VAULT_CREDITS ? 'Кредиты' : resourceLabel(resource));
const lines = (items: string[]) => items.map((item) => `• ${item}`).join('\n');

/** Вопрос перед открытием старой копии: сейф вернётся к её моменту (п. 205). */
export function vaultRollbackText(changes: readonly VaultChange[]): string {
  const parts = changes.flatMap(({ resource, toVault, fromVault, fromSave }) => [
    ...(fromVault ? [`${vaultName(resource)}: из сейфа уйдёт ${formatNumber(D(fromVault))}`] : []),
    ...(fromSave ? [`${vaultName(resource)}: ${formatNumber(D(fromSave))} занято вашей заявкой или уже продано — спишется со склада этой копии`] : []),
    ...(toVault ? [`${vaultName(resource)}: в сейф вернётся ${formatNumber(D(toVault))}`] : []),
  ]);
  return (
    'После этого сохранения вы вносили ресурсы в сейф биржи или выводили их. Чтобы ничего не удвоилось и не ' +
    `пропало, сейф вернётся к тому же моменту:\n${lines(parts)}`
  );
}

/** Почему копию не открыть: внесённое после неё уже потрачено на бирже. */
export function vaultShortText(changes: readonly VaultChange[]): string {
  const missing = changes.flatMap(({ resource, short }) => (short ? [`${vaultName(resource)}: ${formatPrice(D(short))}`] : []));
  return (
    'Это сохранение пока не открыть. После него в сейф биржи внесено то, чего там уже нет: продано, отложено под ' +
    `заявки или забрано в другую игру. Не хватает:\n${lines(missing)}\n` +
    'Верните это в сейф или выберите сохранение новее.'
  );
}

/**
 * Партия, как она есть для сейва: отложенный взнос числится на складе, пока сервер его не провёл.
 */
export function withVaultHold(state: GameState, op: PendingVaultOp | null): GameState {
  return op?.kind === 'deposit' ? { ...state, ...withReturned(state, op) } : state;
}

/**
 * Состояние с возвращённым на склад взносом. Пока он был отложен, завод мог наполнить место заново:
 * потолок — то, что лежало до операции (или лимит), то есть итог тот же, как если бы её не было.
 */
function withReturned(state: GameState, op: PendingVaultOp): Pick<GameState, 'currency'> | Pick<GameState, 'resources' | 'grid'> {
  if (op.resource === VAULT_CREDITS) {
    return { currency: { ...state.currency, credits: D(state.currency.credits).add(op.amount) } };
  }
  const key = op.resource as ResourceType;
  const entry = state.resources[key];
  const now = D(state.grid.buffers.base?.[key] ?? '0');
  const amount = now.add(op.amount).min(stockCeiling(D(op.before), entry.max)).max(now);
  return {
    resources: { ...state.resources, [key]: { ...entry, amount } },
    grid: { ...state.grid, buffers: { ...state.grid.buffers, base: { ...state.grid.buffers.base, [key]: amount.toString() } } },
  };
}

/**
 * Когда клиент до 12.2026 начислил себе этот вывод (отметка в localStorage), или null.
 *
 * Он отмечал начисление сразу, а сохранял позже, поэтому отметка сама по себе ничего не доказывает:
 * сравнивать её надо со временем записи сейва (marketStore.settlePendingWithdrawals).
 */
export function legacyCreditedAt(withdrawalId: string): number | null {
  // Номера игрока в localStorage уже давно нет, и отметки почти у всех лежат под «anon».
  for (const owner of ['anon', getSaveSession().userId]) {
    try {
      const raw = localStorage.getItem(`market.vaultWithdrawals.v1.${owner}`);
      const at = raw ? (JSON.parse(raw) as Record<string, unknown> | null)?.[withdrawalId] : null;
      if (typeof at === 'number') return at;
    } catch {
      // Испорченная запись — то же, что её отсутствие.
    }
  }
  return null;
}
