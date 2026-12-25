/**
 * Одно «Внести» закрывает нехватку целиком (bigplan 77): каждая третья заявка после взноса просила внести ещё «0.00 ₡».
 * Сервер считает точно, поэтому сверяемся с целыми числами, а не с теми же двоичными дробями.
 */
import { expect, it } from 'vitest';
import { D } from '../core/math/format';
import { vaultShortfall } from '../core/systems/vaultGoods';
import { seededRng } from '../core/math/seededRng';
import { orderEscrowRequirement } from './marketEscrow';
import { ceilToDepositable } from './vaultBridge';

const SCALE = 10n ** 12n;
/** «215.619738» → целое число триллионных долей. */
const exact = (text: string): bigint => {
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(12, '0'));
};
const text = (units: bigint) => `${units / SCALE}.${String(units % SCALE).padStart(12, '0')}`;

/** Залог покупки, как на сервере: сумма точно, комиссия 2 % — вверх до шести знаков (server/market.js). */
function serverNeeds(quantity: string, price: string): bigint {
  const goods = (exact(quantity) * exact(price)) / SCALE;
  const micro = 10n ** 6n;
  const fee = (goods * 2n + 99n) / 100n;
  return goods + ((fee + micro - 1n) / micro) * micro;
}

/** Нажать «Внести» один раз и посмотреть, чего ещё не хватает. */
function depositOnce(quantity: string, price: string, inVault: string) {
  const { required } = orderEscrowRequirement('buy', 'ice', quantity, price, 2);
  const after = text(exact(inVault) + exact(ceilToDepositable(vaultShortfall(required, D(inVault)))));
  return { left: vaultShortfall(required, D(after)).toNumber(), after: exact(after) };
}

it('50 льда по 4.227838 ₡: после взноса заявку можно выставить', () => {
  expect(depositOnce('50', '4.227838', '0').left).toBe(0);
  expect(ceilToDepositable(D(215.619738))).toBe('215.619738');
  expect(ceilToDepositable(D('215.6197385'))).toBe('215.619739');
});

it('любая заявка: нехватки не остаётся, внесённого хватает серверу, лишнего не больше пары последних знаков', () => {
  const random = seededRng(77);
  for (let i = 0; i < 5000; i++) {
    const quantity = (10 + random() * 5000).toFixed(i % 3 === 0 ? 6 : 0);
    const price = (0.01 + random() * 200).toFixed(i % 2 === 0 ? 2 : 6);
    const inVault = i % 4 === 0 ? '0' : (random() * 100).toFixed(6);
    const { left, after } = depositOnce(quantity, price, inVault);
    const need = serverNeeds(quantity, price);
    expect(left, `${quantity} × ${price}`).toBe(0);
    expect(after >= need, `${quantity} × ${price}: серверу не хватает`).toBe(true);
    if (exact(inVault) < need) expect(after - need).toBeLessThan(5n * 10n ** 6n);
  }
});
