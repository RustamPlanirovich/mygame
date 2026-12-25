/**
 * «Перевести в сейф 101.82K ₡» — рядом с нехваткой, готовой суммой (bigplan 77).
 *
 * Такая кнопка была только у «Погасить», а под «Взять» с нехваткой залога её не было: сумму считали в уме и ошибались на
 * копейки. Теперь она одна на возврат, залог и выдачу.
 */
import type Decimal from 'break_eternity.js';
import { shortBy } from '../../../core/math/amountDraft';
import { formatNumber } from '../../../core/math/format';
import type { TransferPreset } from './TransferModal';

export function ToVaultButton({ need, have, onTransfer }: { need: Decimal; have: Decimal; onTransfer: (preset: TransferPreset) => void }) {
  const missing = shortBy(need, have);
  if (missing.lte(0)) return null;
  return (
    <button
      type="button"
      className="btn hud-touch text-xs"
      onClick={() => onTransfer({ from: 'cash', to: 'vault', amount: missing.toString() })}
    >
      Перевести в сейф {formatNumber(missing)} ₡
    </button>
  );
}
