/**
 * ТОВАР МЕЖДУ СКЛАДОМ БАЗЫ И СЕЙФОМ БИРЖИ: что ответит форма до нажатия (bigplan 73).
 *
 * Сами правила проверяют `depositToVault`/`withdrawFromVault` и сервер; здесь — те же условия словами, чтобы
 * серая кнопка не молчала, а «Выставить продажу» умела сама довезти недостающее.
 */
import type Decimal from 'break_eternity.js';
import { SANDBOX_DEPOSIT_REFUSED } from '../constants/maps';
import { FILE_RUN_DEPOSIT_REFUSED } from '../i18n/saveTexts';
import { D } from '../math/format';
import { pieces } from './spotDeal';

const ASK_AMOUNT = 'Укажите количество.';

export function goodsDepositRefusal(input: {
  amount: Decimal;
  held: Decimal;
  /** Отказ «заёмное» (borrowedGoodsRefusal); null — долга нет или касса его покрывает. */
  borrowed: string | null;
  sandbox: boolean;
  /** Партия из файла другой игры: взнос закрыт до первого престижа. */
  fromFile?: boolean;
}): string | null {
  const { amount, held, borrowed, sandbox, fromFile } = input;
  if (fromFile) return FILE_RUN_DEPOSIT_REFUSED;
  if (sandbox) return SANDBOX_DEPOSIT_REFUSED;
  if (held.lt(0.01)) return 'На складе базы этого нет.';
  if (borrowed) return borrowed;
  if (amount.lte(0)) return ASK_AMOUNT;
  return amount.gt(held) ? `На складе базы только ${pieces(held)}.` : null;
}

/** `note` — кнопка нажимается, но заберёт не всё: выводится, сколько влезет, остальное ждёт в сейфе. */
export function goodsWithdrawCheck(input: { amount: Decimal; available: Decimal; room: Decimal }): {
  refusal: string | null;
  note: string | null;
} {
  const { amount, available, room } = input;
  const refuse = (refusal: string) => ({ refusal, note: null });
  if (available.lt(0.01)) return refuse('Свободного в сейфе нет.');
  if (room.lt(0.01)) return refuse('Склад полон — товар подождёт в сейфе.');
  if (amount.lte(0)) return refuse(ASK_AMOUNT);
  if (amount.gt(available)) return refuse(`В сейфе свободно ${pieces(available)}.`);
  return {
    refusal: null,
    note: amount.gt(room) ? `На склад влезет ${pieces(room)}, остальное останется в сейфе.` : null,
  };
}

/** Недостающее для сделки — вверх до знаков, которые принимает сейф: внесённого обязано хватить. */
export const vaultShortfall = (need: Decimal, available: Decimal): Decimal =>
  need.lte(available) ? D(0) : need.sub(available).mul(1e6).ceil().div(1e6);
