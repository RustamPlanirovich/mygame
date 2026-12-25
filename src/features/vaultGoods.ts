/** Можно ли внести товар в сейф биржи прямо сейчас — настоящие склад, касса и долг для правил `core/systems/vaultGoods.ts`. */
import type Decimal from 'break_eternity.js';
import { isSandboxMap } from '../core/constants/maps';
import type { TradeResourceType } from '../core/gameTypes.market';
import { D } from '../core/math/format';
import { borrowedGoodsRefusal } from '../core/systems/borrowedDeposit';
import { goodsDepositRefusal } from '../core/systems/vaultGoods';
import { bankMoneyFacts } from './financeStore';
import { useGameStore } from './gameStore';
import { getSaveSession } from './saveRevision';

export const heldOnBase = (resource: TradeResourceType): Decimal =>
  D(useGameStore.getState().grid.buffers.base?.[resource] ?? 0);

export function depositGoodsRefusal(resource: TradeResourceType, amount: Decimal): string | null {
  const state = useGameStore.getState();
  return goodsDepositRefusal({
    amount,
    held: heldOnBase(resource),
    borrowed: borrowedGoodsRefusal(state.currency.credits, bankMoneyFacts().debt),
    sandbox: isSandboxMap(state.maps.currentMapId),
    fromFile: getSaveSession().fileRun !== null,
  });
}
