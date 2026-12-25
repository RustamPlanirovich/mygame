/**
 * Советы финансового советника (bigplan 77): что купить, как это называется в каталоге и на сколько — на самой кнопке.
 *
 * «Выполнить» у «Купить фонд STABLE_INDEX» не говорило ни суммы, ни почему нельзя, а число справа стояло без подписи.
 */
import { adviceFacts, useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { useGameStore } from '../../../features/gameStore';
import type { AdvisorRecommendation } from '../../../core/gameTypes.ai';
import { formatNumber } from '../../../core/math/format';
import { advicePurchase, adviceTarget, isAdviceUseful } from '../../../core/systems/advisorAdvice';
import { notify } from '../../../utils/notifications';
import { ActionButton, EmptyState, Panel } from '../../ui';
import { GameIcon } from '../../ui/icons';

const KIND: Record<AdvisorRecommendation['type'], { icon: string; text: string }> = {
  buy_stock: { icon: '📈', text: 'Купить акции' },
  sell_stock: { icon: '📉', text: 'Продать акции' },
  buy_fund: { icon: '📈', text: 'Вложить в фонд' },
  sell_fund: { icon: '📉', text: 'Забрать из фонда' },
  take_loan: { icon: '💳', text: 'Взять кредит' },
  pay_loan: { icon: '✅', text: 'Погасить кредит' },
  lend_credits: { icon: '🏦', text: 'Дать в долг' },
};
const SHOWN = 5;

export function AdvisorAdvice() {
  const recommendations = useAdvisorStore((s) => s.recommendations);
  const loaded = useAdvisorStore((s) => s.adviceLoaded);
  const execute = useAdvisorStore((s) => s.executeRecommendation);
  const stocks = useFinanceStore((s) => s.stocks);
  // Подписки ради `adviceFacts`: сумма и причина отказа меняются вместе с деньгами и портфелем.
  useFinanceStore((s) => s.bank.balance);
  useFinanceStore((s) => s.positions);
  useFinanceStore((s) => s.fundInvestments);
  // Касса меняется каждый шаг, а перерисовка нужна, только когда изменилось написанное.
  useGameStore((s) => formatNumber(s.currency.credits));
  const facts = adviceFacts();

  // Выполненный остаётся до следующих советов с отметкой, а не пропадает из-под пальца.
  const shown = recommendations.filter((rec) => rec.executed || isAdviceUseful(rec, facts)).slice(0, SHOWN);

  const run = async (rec: AdvisorRecommendation) => {
    const { success, message, error } = await execute(rec.id);
    if (success) notify.success(message ?? 'Совет выполнен');
    else notify.error(`Совет не выполнен. ${error}`);
  };

  return (
    <Panel title="Советы">
      {shown.length === 0 ? (
        loaded ? (
          <EmptyState title="Сейчас покупать и продавать нечего" hint="Советник смотрит рынок раз в минуту: появится выгодная сделка — она встанет сюда." />
        ) : (
          <EmptyState title="Советник смотрит рынок…" icon={<span className="animate-spin text-lg"><GameIcon icon="⏳" /></span>} />
        )
      ) : (
        <ul className="space-y-2">
          {shown.map((rec) => {
            const kind = KIND[rec.type];
            const target = adviceTarget(rec, stocks);
            const purchase = advicePurchase(rec, facts);
            const label = purchase
              ? purchase.refusal ? 'Купить' : `Купить на ${formatNumber(purchase.cost)} ₡`
              : rec.type === 'sell_stock' || rec.type === 'sell_fund' ? 'Продать всё' : kind.text;
            return (
              <li key={rec.id} className={`card space-y-1.5 ${rec.executed ? 'opacity-60' : ''}`}>
                <div className="flex items-start gap-2">
                  <span className="shrink-0"><GameIcon icon={kind.icon} /></span>
                  <span className="min-w-0 flex-1 text-sm">
                    {kind.text}
                    {target && <span className="font-semibold text-content-primary"> {target}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-content-muted">
                    уверенность <span className="font-mono tabular-nums text-content-secondary">{Math.floor(rec.confidence * 100)} %</span>
                  </span>
                </div>
                <p className="text-xs text-content-muted">{rec.reasoning}</p>
                {rec.executed ? (
                  <span className="text-xs text-accent"><GameIcon icon="✓" /> Выполнено</span>
                ) : (
                  <ActionButton block tone={purchase ? 'primary' : 'default'} reason={purchase?.refusal} onClick={() => void run(rec)}>
                    {label}
                  </ActionButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
