/** Кнопка тарифа советника: сколько стоит и почему не нажимается (bigplan 73). Раньше отказ был виден только после нажатия. */
import type Decimal from 'break_eternity.js';
import { useFinanceStore } from '../../../features/financeStore';
import { useGameStore } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import { ActionButton } from '../../ui';

export function AdvisorPayButton({ verb, price, onClick }: { verb: string; price: Decimal | string; onClick: () => void }) {
  const account = useFinanceStore((s) => s.bank.balance);
  // Селектор отдаёт «да/нет», а не сумму: касса меняется каждый шаг, и советник перерисовывался бы вместе с ней.
  const enough = useGameStore((s) => s.currency.credits.max(0).add(D(account)).gte(D(price)));
  const cost = formatNumber(D(price));
  return (
    <ActionButton
      block
      tone="primary"
      reason={enough ? null : `Нужно ${cost} ₡: на счёте в банке и в кассе базы вместе столько нет.`}
      onClick={onClick}
    >
      {verb} за {cost} ₡
    </ActionButton>
  );
}
