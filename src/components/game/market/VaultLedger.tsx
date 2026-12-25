/** Журнал сейфа: каждое движение с причиной. Нужен при споре «куда делось», поэтому свёрнут (bigplan 73). */
import { useEffect } from 'react';
import { D } from '../../../core/math/format';
import { formatAmount } from '../../../features/marketEscrow';
import { useMarketStore } from '../../../features/marketStore';
import { Fold } from '../../ui';
import { ledgerReasonLabel } from './ledgerReasons';
import { vaultResourceName } from './resourceLabels';
import { shortDateTime } from './shortDate';

export function VaultLedger() {
  const ledger = useMarketStore((s) => s.vaultLedger);
  const fetchVaultLedger = useMarketStore((s) => s.fetchVaultLedger);
  useEffect(() => void fetchVaultLedger(), [fetchVaultLedger]);

  return (
    <Fold title="Журнал сейфа" note={ledger.length || undefined}>
      {ledger.length === 0 && <p className="text-xs text-content-muted">Здесь появится каждое движение по сейфу.</p>}
      <ul className="max-h-80 overflow-auto">
        {ledger.map((entry) => {
          const delta = D(entry.delta);
          const zero = delta.eq(0);
          // Заморозка итога сейфа не меняет; сколько заморожено, сервер пишет отдельно, а знак уже назван словом.
          const frozen = D(entry.lockedDelta ?? 0).abs();
          return (
            <li key={entry.id} className="border-b border-edge py-1.5 text-xs text-content-muted last:border-0">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 text-content-primary">{ledgerReasonLabel(entry.reason)}</span>
                <span className={`shrink-0 font-mono tabular-nums ${zero ? '' : delta.gt(0) ? 'text-accent' : 'text-danger'}`}>
                  {zero ? (frozen.gt(0) ? formatAmount(frozen) : '') : `${delta.gt(0) ? '+' : '−'}${formatAmount(delta.abs())}`}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="min-w-0">
                  {vaultResourceName(entry.resource)} · {shortDateTime(entry.createdAt)}
                </span>
                <span className="shrink-0 font-mono tabular-nums">стало {formatAmount(entry.balanceAfter)}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}
