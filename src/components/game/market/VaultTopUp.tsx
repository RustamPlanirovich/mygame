/**
 * «Внести в сейф N» прямо у сделки (bigplan 73).
 *
 * Биржа торгует только тем, что лежит в сейфе, и чтобы продать сталь со склада, игрок уходил на другую вкладку,
 * искал там товар, вносил, возвращался и собирал заявку заново — десять нажатий. Теперь недостающее довозит одна
 * кнопка. Это та же операция сейфа вместе с сейвом: заёмное и «Творческий режим» она не пропускает.
 */
import { useEffect, useReducer, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { VAULT_CREDITS, type TradeResourceType } from '../../../core/gameTypes.market';
import { transferRefusal } from '../../../core/systems/moneyTransfer';
import { formatAmount } from '../../../features/marketEscrow';
import { useMarketStore } from '../../../features/marketStore';
import { moneyFacts } from '../../../features/moneyTransfer';
import { ceilToDepositable } from '../../../features/vaultBridge';
import { depositGoodsRefusal } from '../../../features/vaultGoods';
import { useSaveSession } from '../../../features/saveRevision';
import { ActionButton } from '../../ui';
import { vaultResourceName } from './resourceLabels';

export function VaultTopUp({ resource, shortfall }: { resource: TradeResourceType | typeof VAULT_CREDITS; shortfall: Decimal }) {
  const depositToVault = useMarketStore((s) => s.depositToVault);
  const busy = useMarketStore((s) => s.vaultBusy);
  const waiting = useSaveSession((s) => Boolean(s.vaultOp?.lost));
  const [failure, setFailure] = useState<string | null>(null);
  // Склад и касса меняются каждый шаг, поэтому причину отказа пересчитываем по часам, а не подпиской.
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const credits = resource === VAULT_CREDITS;
  const amount = `${formatAmount(shortfall)}${credits ? ' ₡' : ''}`;
  const reason = busy
    ? 'Вносим…'
    : waiting
      ? 'Ждём ответа сервера по прошлой операции.'
      : credits
        ? transferRefusal('cash', 'vault', shortfall, moneyFacts())
        : depositGoodsRefusal(resource, shortfall);

  const run = async () => {
    setFailure(null);
    const result = await depositToVault(resource, ceilToDepositable(shortfall));
    if (!result.ok) setFailure(result.message ?? 'Сейф не принял.');
  };

  return (
    <div className="space-y-1 rounded-md border border-edge p-2">
      <p className="text-xs text-warning">
        В сейфе биржи не хватает: {credits ? amount : `${vaultResourceName(resource)}, ${amount}`}.
      </p>
      <ActionButton tone="primary" reason={reason} onClick={() => void run()}>
        Внести {amount} {credits ? 'из кассы базы' : 'со склада базы'}
      </ActionButton>
      {failure && <p className="text-xs text-danger">{failure}</p>}
    </div>
  );
}
