/**
 * Сумма в поле ввода: текст ↔ Decimal (bigplan 73).
 *
 * Формы денег читали поле каждая по-своему: где-то «1 000,5» превращалось в ноль, а «Всё» оставляло на счёте
 * сотую долю кредита, потому что в поле помещаются два знака после точки, а на счёте их двенадцать.
 */
import type Decimal from 'break_eternity.js';
import { D } from './format';

/**
 * Сокращения, которыми числа пишет сама игра (utils/bigNumber.ts), и привычные русские. Русской «т» нет намеренно: на
 * глаз она та же, что латинская «T», а значат они тысячу и триллион.
 */
const SUFFIX: Readonly<Record<string, number>> = {
  k: 3, к: 3, тыс: 3, m: 6, м: 6, млн: 6, b: 9, млрд: 9, t: 12, трлн: 12, qa: 15, qi: 18,
};

/**
 * «1.5K», «1,5к», «2 млн» → «1500», «2000000». Игра пишет на складе «31.50K», а поле на то же самое отвечало «укажите
 * количество» (bigplan 77). Точка сдвигается в самой строке: деление и умножение добавили бы двоичный хвост.
 */
export function expandShortAmount(text: string): string {
  const clean = text.replace(/\s/g, '').replace(',', '.').replace(/₡$/, '');
  const [, whole, fraction = '', suffix] = /^(\d+)(?:\.(\d*))?([a-zа-я]+)\.?$/i.exec(clean) ?? [];
  const zeros = suffix ? SUFFIX[suffix.toLowerCase()] : undefined;
  if (!zeros) return clean;
  const digits = fraction.padEnd(zeros, '0');
  const rest = digits.slice(zeros);
  return `${whole}${digits.slice(0, zeros)}${rest ? `.${rest}` : ''}`;
}

function readAmount(text: string): Decimal | null {
  const clean = expandShortAmount(text);
  return /^\d+(\.\d*)?(e\+?\d+)?$/i.test(clean) ? D(clean) : null;
}

/** Что набрал игрок. Не число, пусто, минус — ноль: почему, скажет `amountProblem`. */
export const amountFromText = (text: string): Decimal => readAmount(text) ?? D(0);

/** Почему из поля не вышло суммы; null — вышла. «Укажите сумму» на набранное «12 кг» читалось как «поле пустое». */
export function amountProblem(text: string, empty = 'Укажите сумму.'): string | null {
  if (text.trim() === '') return empty;
  const amount = readAmount(text);
  if (!amount) return `Не понимаю „${text.trim().slice(0, 20)}“: введите число, например 101820 или 101.82K.`;
  return amount.gt(0) ? null : empty;
}

/** Сколько не хватает — вверх до копейки: доложив названное, игрок не должен упереться в неё ещё раз. */
export const shortBy = (need: Decimal, have: Decimal): Decimal => need.sub(have).max(0).mul(100).ceil().div(100);

/** Сумма для поля: не больше двух знаков и всегда ВНИЗ, чтобы кнопка «Всё» не просила лишнего. */
export function amountToText(value: Decimal): string {
  if (value.lte(0)) return '';
  if (value.gte(1e15)) return value.toString();
  return value.mul(100).floor().div(100).toFixed(2).replace(/\.?0+$/, '') || '0';
}

/** Игрок попросил почти всё — значит, всё: копейка, не поместившаяся в поле, не остаётся на счёте. */
export function snapToAll(amount: Decimal, max: Decimal): Decimal {
  return amount.lt(max) && max.sub(amount).lt(0.01) ? max : amount;
}
