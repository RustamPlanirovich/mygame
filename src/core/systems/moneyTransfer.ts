/**
 * «ПЕРЕВЕСТИ» — ОДНО ОКНО НА ВСЕ ДЕНЬГИ ИГРОКА (bigplan 73).
 *
 * Денег четыре места: касса базы, счёт в банке, вклад и сейф биржи. У каждого была своя форма, и с вклада на базу
 * шли двумя переводами через третью вкладку. Здесь — что откуда можно перевести, сколько и почему нельзя.
 *
 * Касса, счёт и вклад живут в сейве партии: перевод между ними — один шаг (`financeStore.transferMoney`).
 * Сейф живёт на сервере и меняется только вместе с сейвом (`vaultBridge`), поэтому он говорит только с кассой:
 * «счёт → сейф» — это сначала счёт → касса, потом касса → сейф. Отказал сервер — деньги лежат в кассе.
 */
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../math/format';
import { FILE_RUN_DEPOSIT_REFUSED } from '../i18n/saveTexts';
import { ownCredits } from './borrowedDeposit';

export type MoneyPlace = 'cash' | 'account' | 'savings' | 'vault';
/** Места, перевод между которыми не требует сервера. */
export type BankPlace = Exclude<MoneyPlace, 'vault'>;

export const MONEY_PLACES: readonly MoneyPlace[] = ['cash', 'account', 'savings', 'vault'];

/** Одно место — одно имя на всех экранах. */
export const MONEY_PLACE_LABEL: Record<MoneyPlace, string> = {
  cash: 'Касса базы',
  account: 'Счёт в банке',
  savings: 'Вклад',
  vault: 'Сейф биржи',
};

export interface MoneyFacts {
  cash: Decimal;
  account: Decimal;
  savings: Decimal;
  /** Часть вклада в залоге по кредиту: её не снять, пока кредит не закрыт. */
  pledged: Decimal;
  /** Свободные кредиты сейфа; null — сервер ещё не ответил. */
  vault: Decimal | null;
  /** Долг банку: заёмное в сейф не вносится. */
  debt: Decimal;
  /** «Творческий режим»: в сейф не вносим. */
  sandbox: boolean;
  /** Партия из файла другой игры: в сейф не вносим до первого престижа. */
  fromFile?: boolean;
  /** Прошлая операция с сейфом ждёт ответа сервера. */
  vaultWaiting: boolean;
}

export interface TransferLimit {
  max: Decimal;
  /** Почему нельзя перевести больше (или вообще); null — упираемся просто в остаток. */
  note: string | null;
}

const none = (note: string): TransferLimit => ({ max: D(0), note });

/** Сколько можно перевести и что этому мешает. */
export function transferLimit(from: MoneyPlace, to: MoneyPlace, facts: MoneyFacts): TransferLimit {
  if (from === to) return none('Выберите два разных места.');

  const throughVault = from === 'vault' || to === 'vault';
  if (throughVault && facts.vaultWaiting) return none('Прошлая операция с сейфом ещё ждёт ответа сервера.');
  if (throughVault && facts.vault === null) return none('Сейф биржи не отвечает: проверьте связь и попробуйте ещё раз.');
  if (to === 'vault' && facts.fromFile) return none(FILE_RUN_DEPOSIT_REFUSED);
  if (to === 'vault' && facts.sandbox) return none('На «Творческом режиме» внести в сейф биржи нельзя: добыча здесь ускорена.');

  let max: Decimal;
  let note: string | null = null;
  if (from === 'savings') {
    max = facts.savings.sub(facts.pledged).max(0);
    if (facts.pledged.gt(0)) note = `${formatNumber(facts.pledged)} ₡ вклада — залог по кредиту: снимется, когда его погасите.`;
  } else if (from === 'vault') {
    max = facts.vault ?? D(0);
  } else {
    max = facts[from].max(0);
  }

  if (to === 'vault' && facts.debt.gt(0)) {
    /*
     * Своё считается по кассе В МОМЕНТ взноса. Со счёта и вклада деньги сначала приходят в кассу, поэтому
     * оттуда можно либо всё (кассы хватает вернуть долг), либо ровно то, что останется сверх долга.
     */
    const debt = formatNumber(facts.debt);
    const own = from === 'cash' ? ownCredits(facts.cash, facts.debt) : facts.cash.gte(facts.debt) ? max : D(0);
    if (own.lt(max)) {
      max = own;
      note = own.gt(0)
        ? `Остальное нужно, чтобы вернуть ${debt} ₡ банку: заёмное в сейф не вносится.`
        : `Вы должны банку ${debt} ₡, а заёмное в сейф не вносится. Погасите кредит — и вносите своё.`;
    }
  }
  return { max, note };
}

/** Почему именно столько перевести нельзя; null — можно. Пустая сумма — тоже отказ, со словом «что сделать». */
export function transferRefusal(from: MoneyPlace, to: MoneyPlace, amount: Decimal, facts: MoneyFacts): string | null {
  const { max, note } = transferLimit(from, to, facts);
  if (max.lte(0)) return note ?? `${MONEY_PLACE_LABEL[from]}: пусто, переводить нечего.`;
  if (amount.lte(0)) return 'Укажите сумму.';
  if (amount.lte(max)) return null;
  return `Можно до ${formatNumber(max)} ₡.${note ? ` ${note}` : ''}`;
}

/** Остатки после перевода между кассой, счётом и вкладом. Сумма трёх мест не меняется никогда. */
export function moveBetween<T extends Record<BankPlace, Decimal>>(money: T, from: BankPlace, to: BankPlace, amount: Decimal): Record<BankPlace, Decimal> {
  const next = { cash: money.cash, account: money.account, savings: money.savings };
  next[from] = next[from].sub(amount);
  next[to] = next[to].add(amount);
  return next;
}

export interface TransferDeps {
  /** Перевод между кассой, счётом и вкладом — один шаг. */
  move: (from: BankPlace, to: BankPlace, amount: Decimal) => { success: boolean; error?: string };
  /** Операции с сейфом: вместе с сейвом, отвечает сервер. `pending` — ответа нет, исход неизвестен. */
  deposit: (amount: string) => Promise<VaultStep>;
  withdraw: (amount: string) => Promise<VaultStep>;
  /** Сейф принимает не больше шести знаков и не больше своего предела за раз. */
  vaultAmount: (amount: Decimal) => string;
}
type VaultStep = { ok: boolean; message?: string; pending?: boolean };

export interface TransferOutcome {
  /** `partial` — деньги ушли, но остановились в кассе: об этом обязана сказать строка под кнопкой. */
  state: 'done' | 'partial' | 'refused';
  message: string;
}

/**
 * Провести перевод. Из двух шагов первым всегда идёт тот, после которого деньги видны игроку: отказ на полпути
 * оставляет их в кассе базы, а не «где-то между».
 */
export async function runTransfer(from: MoneyPlace, to: MoneyPlace, amount: Decimal, deps: TransferDeps): Promise<TransferOutcome> {
  const name = (place: MoneyPlace) => MONEY_PLACE_LABEL[place];
  const done = (sum: Decimal): TransferOutcome => ({ state: 'done', message: `Переведено ${formatNumber(sum)} ₡: ${name(from)} → ${name(to)}.` });

  if (from !== 'vault' && to !== 'vault') {
    const moved = deps.move(from, to, amount);
    return moved.success ? done(amount) : { state: 'refused', message: moved.error ?? 'Перевод не прошёл.' };
  }

  const text = deps.vaultAmount(amount);
  const sum = D(text);
  if (sum.lte(0)) return { state: 'refused', message: 'Сумма слишком мала для сейфа.' };

  if (to === 'vault' && from !== 'vault') {
    if (from !== 'cash') {
      const moved = deps.move(from, 'cash', sum);
      if (!moved.success) return { state: 'refused', message: moved.error ?? 'Перевод не прошёл.' };
    }
    const put = await deps.deposit(text);
    if (put.ok) return done(sum);
    const why = put.message ?? 'Сейф не принял деньги.';
    if (from === 'cash' || put.pending) return { state: put.pending ? 'partial' : 'refused', message: why };
    return { state: 'partial', message: `${why} ${formatNumber(sum)} ₡ теперь в кассе базы.` };
  }

  const taken = await deps.withdraw(text);
  if (!taken.ok) return { state: taken.pending ? 'partial' : 'refused', message: taken.message ?? 'Сейф не отдал деньги.' };
  if (to === 'cash' || to === 'vault') return done(sum);
  const moved = deps.move('cash', to, sum);
  if (moved.success) return done(sum);
  return { state: 'partial', message: `${formatNumber(sum)} ₡ пришли из сейфа и лежат в кассе базы: ${moved.error ?? 'дальше перевод не прошёл.'}` };
}
