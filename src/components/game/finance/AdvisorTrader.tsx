/**
 * Автоторговля «Премиума» (bigplan 77): выключатель и причина простоя — сразу, настройки раскрываются под ними.
 *
 * Выключатель лежал в настройках, а те открывались под советами, за краем экрана: заплатил 500 000 ₡, нажал — и ничего
 * не изменилось. Включённая без денег на счёте или с порогом выше уверенности советов она молчала часами.
 */
import { adviceFacts, useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import type { FinancialAdvisorConfig } from '../../../core/gameTypes.ai';
import { D, formatNumber } from '../../../core/math/format';
import { isAdviceUseful, traderIdleReason, tradesLeft, TRADER_TRADES_PER_HOUR } from '../../../core/systems/advisorAdvice';
import type { MoneyPlace } from '../../../core/systems/moneyTransfer';
import { notify } from '../../../utils/notifications';
import { Field, Fold, Segmented, Stat, Switch } from '../../ui';
import { GameIcon } from '../../ui/icons';

type Trading = FinancialAdvisorConfig['autoTrading'];

const RISK = [
  { id: 'low', label: 'Низкий' },
  { id: 'medium', label: 'Средний' },
  { id: 'high', label: 'Высокий' },
] as const;

/** Результат сделок и отложенное на вклад остаются — сбрасывается только сама остановка. */
function resetStopLoss(): void {
  useAdvisorStore.setState((s) => ({
    autoTraderStats: {
      ...s.autoTraderStats,
      tradesThisHour: 0,
      lastHourReset: Date.now(),
      isPaused: false,
      pauseReason: '',
      tradingCapital: '0', // посчитает следующий заход
      accumulatedLoss: '0',
    },
  }));
  notify.success('Защита от убытков сброшена: автотрейдер возобновит работу.');
}

function Range({ label, value, min, max, suffix = ' %', sign = '', onChange }: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  sign?: string;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label} hint={<span className="font-mono tabular-nums">{sign}{value}{suffix}</span>}>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(parseInt(e.target.value))} className="w-full" />
    </Field>
  );
}

function Settings({ trading, change }: { trading: Trading; change: (patch: Partial<Trading>) => void }) {
  return (
    <div className="space-y-3">
      <Range label="Одна покупка, доля счёта (не больше 20K ₡)" min={5} max={50} value={trading.maxInvestmentPercent} onChange={(v) => change({ maxInvestmentPercent: v })} />
      <Range label="Покупать при уверенности от" min={50} max={95} value={Math.round(trading.minConfidence * 100)} onChange={(v) => change({ minConfidence: v / 100 })} />
      <div>
        <span className="stat-label">Риск</span>
        <Segmented className="mt-1" label="Риск" items={RISK} value={trading.riskTolerance} onChange={(riskTolerance) => change({ riskTolerance })} />
      </div>
      <div>
        <Switch checked={trading.allowLoans} onChange={(allowLoans) => change({ allowLoans })}>Разрешить кредиты</Switch>
        <Switch checked={trading.allowLending} onChange={(allowLending) => change({ allowLending })}>Разрешить выдачу кредитов</Switch>
      </div>
      <Range label="Продать при прибыли" sign="+" min={5} max={30} value={trading.takeProfitPercent || 10} onChange={(v) => change({ takeProfitPercent: v })} />
      <Range label="Продать при убытке" sign="−" min={2} max={15} value={trading.stopLossPercent || 5} onChange={(v) => change({ stopLossPercent: v })} />
      <p className="text-xs text-content-muted">Советник сам продаст бумаги и фонды, когда прибыль или убыток дойдут до этого процента.</p>
    </div>
  );
}

export function AdvisorTrader({ onTransfer }: { onTransfer: (from: MoneyPlace, to: MoneyPlace) => void }) {
  const trading = useAdvisorStore((s) => s.advisor.autoTrading);
  const stats = useAdvisorStore((s) => s.autoTraderStats);
  const recommendations = useAdvisorStore((s) => s.recommendations);
  const loaded = useAdvisorStore((s) => s.adviceLoaded);
  const change = useAdvisorStore((s) => s.updateAdvisorSettings);
  const account = useFinanceStore((s) => s.bank.balance);
  const pricesLive = useFinanceStore((s) => s.stockPricesLive);
  useFinanceStore((s) => s.fundInvestments);

  const facts = adviceFacts();
  const left = tradesLeft(stats, Date.now());
  // До первых советов сказать «покупать нечего» было бы неправдой.
  const idle =
    trading.enabled && !stats.isPaused && loaded
      ? traderIdleReason({
          account: D(account),
          buyPercent: trading.maxInvestmentPercent,
          minConfidence: trading.minConfidence,
          tradesLeft: left,
          pricesLive,
          advice: recommendations.filter((rec) => !rec.executed && isAdviceUseful(rec, facts)),
        })
      : null;

  const profit = D(stats.totalProfitLoss || '0');
  const capital = D(stats.tradingCapital || '0');
  const frozen = D(stats.frozenProfit || '0');
  const saved = D(stats.totalSavedToSavings || '0');
  const goal = capital.mul(3);
  const protection = stats.capitalProtectionActive && (capital.gt(0) || frozen.gt(0) || saved.gt(0));

  return (
    <div className="mt-2 space-y-2">
      <Switch
        checked={trading.enabled}
        onChange={(enabled) => change({ enabled })}
        hint={trading.enabled ? 'Покупает и продаёт сам — со счёта в банке, кассу базы не трогает.' : 'Выключена: сделки только вашими руками.'}
      >
        Автоторговля
      </Switch>

      {stats.isPaused && (
        <div className="space-y-1.5">
          <p className="text-xs text-danger"><GameIcon icon="🛑" /> {stats.pauseReason}</p>
          <button type="button" onClick={resetStopLoss} className="btn btn-block hud-touch">
            <GameIcon icon="🔄" /> Снять защиту и продолжить
          </button>
        </div>
      )}
      {idle && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-40 text-xs text-warning">{idle.text}</p>
          {idle.needsMoney && (
            <button type="button" className="btn hud-touch shrink-0 text-xs" onClick={() => onTransfer('cash', 'account')}>
              Перевести на счёт
            </button>
          )}
        </div>
      )}

      <Fold title="Настройки автоторговли">
        <Settings trading={trading} change={change} />
      </Fold>

      {trading.enabled && (
        <div className="grid grid-cols-3 gap-2">
          <div className="card">
            <Stat label="Сделки" value={`${TRADER_TRADES_PER_HOUR - left} из ${TRADER_TRADES_PER_HOUR}`} align="center" />
          </div>
          <div className="card">
            <Stat label="Прибыль" value={`${profit.gt(0) ? '+' : ''}${formatNumber(profit)}`} tone={profit.gte(0) ? 'accent' : 'danger'} align="center" />
          </div>
          <div className="card">
            <Stat label="В торговле" value={formatNumber(capital)} align="center" />
          </div>
        </div>
      )}

      {trading.enabled && protection && (
        <Fold title="Защита капитала" note={saved.gt(0) ? `отложено ${formatNumber(saved)} ₡` : undefined}>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ['Заморожено', frozen, 'text-info'],
                ['До разморозки', goal.sub(frozen).max(0), 'text-warning'],
                ['Убытки', D(stats.accumulatedLoss || '0'), 'text-danger'],
                // «На вкладе: 0.00» рядом со вкладом в миллион читалось как пропажа: это только переведённое советником.
                ['Отложено советником', saved, 'text-accent'],
              ] as const
            ).map(([label, value, tone]) => (
              <div key={label}>
                <span className="text-content-muted">{label}: </span>
                <span className={`font-mono font-medium tabular-nums ${tone}`}>{formatNumber(value)}</span>
              </div>
            ))}
          </div>
          {goal.gt(0) && (
            <div className="mt-1">
              <div className="meter">
                <div
                  className="meter-fill bg-gradient-to-r from-cyan-500 to-green-500"
                  style={{ width: `${Math.min(100, frozen.div(goal).mul(100).toNumber())}%` }}
                />
              </div>
              <div className="mt-0.5 text-right font-mono text-xs tabular-nums text-content-muted">
                {frozen.div(goal).mul(100).toFixed(1)} % до тройного запаса
              </div>
            </div>
          )}
        </Fold>
      )}
    </div>
  );
}
