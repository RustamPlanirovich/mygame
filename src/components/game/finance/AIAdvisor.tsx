/**
 * AIAdvisor - Финансовый AI-помощник
 * Рекомендации по торговле и автоматический трейдинг
 */

import { memo, useEffect } from 'react';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { formatNumber, D } from '../../../core/math/format';
import { ADVISOR_PRICES } from '../../../core/gameTypes.ai';
import { dividendHourlyRate } from '../../../core/systems/investmentIncome';
import type { MoneyPlace } from '../../../core/systems/moneyTransfer';
import type { FinancialAdvisorTier } from '../../../core/gameTypes.ai';
import { Badge, Fold, Panel, Stat } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { notify } from '../../../utils/notifications';
import { AdvisorAdvice } from './AdvisorAdvice';
import { AdvisorPayButton } from './AdvisorPayButton';
import { AdvisorTrader } from './AdvisorTrader';

// memo: родительская FinancePanel рендерится на каждый тик, а `onTransfer` у неё один на всю жизнь.
export const AIAdvisor = memo(AIAdvisorImpl);

/** Настроение — то же состояние рынка, о котором говорит текст ниже. «Бычий» игроку не объясняли (bigplan 77). */
const SENTIMENT: Record<string, { icon: string; text: string }> = {
  bullish: { icon: '📈', text: 'Рост' },
  bearish: { icon: '📉', text: 'Спад' },
  neutral: { icon: '➡️', text: 'Застой' },
};

function AIAdvisorImpl({ onTransfer }: { onTransfer: (from: MoneyPlace, to: MoneyPlace) => void }) {
  const {
    advisor,
    marketAnalysis,
    isLoadingAnalysis,
    aiEnabled,
    dividendPrediction,
    purchaseAdvisor,
    upgradeToPremiun,
    fetchMarketAnalysis,
    fetchRecommendations,
    checkAIStatus,
    fetchAIDividends,
    startAutoTrader,
  } = useAdvisorStore();

  // Точечные подписки на finance-стор: раньше `useFinanceStore()` будил советника
  // на каждое изменение банка, кредитов и портфеля.
  const stocks = useFinanceStore((s) => s.stocks);
  const payFromAccount = useFinanceStore((s) => s.payFromAccount);

  // Проверяем статус AI при загрузке
  useEffect(() => {
    checkAIStatus();
  }, [checkAIStatus]);

  // Автотрейдер запускается в advisorStore при загрузке слота
  // Здесь только проверяем что он работает и перезапускаем если нужно
  useEffect(() => {
    if (advisor.tier === 'premium' && advisor.autoTrading.enabled) {
      // Проверяем, работает ли уже автотрейдер
      const state = useAdvisorStore.getState();
      if (!state.autoTraderInterval) {
        console.log('[AIAdvisor] Autotrader not running, starting...');
        startAutoTrader();
      }
    }
  }, [advisor.tier, advisor.autoTrading.enabled, startAutoTrader]);

  // Загружаем анализ рынка и AI-дивиденды
  useEffect(() => {
    if (advisor.tier !== 'none' && stocks.length > 0) {
      const prices: Record<string, string> = {};
      stocks.forEach((s) => {
        prices[s.id] = s.currentPrice;
      });
      fetchMarketAnalysis(prices);

      // Обновляем AI-дивиденды
      const stocksData = stocks.map(s => ({
        id: s.id,
        symbol: s.symbol,
        sector: s.sector,
        dividendYield: s.dividendYield,
        currentPrice: s.currentPrice,
      }));
      fetchAIDividends(stocksData);
    }
  }, [advisor.tier, stocks, fetchMarketAnalysis, fetchAIDividends]);

  // Загружаем рекомендации
  useEffect(() => {
    if (advisor.tier !== 'none' && marketAnalysis) {
      fetchRecommendations();
    }
  }, [advisor.tier, marketAnalysis, fetchRecommendations]);

  // Платят со счёта в банке, недостающее добирается из кассы — как у фондов и акций (bigplan 73).
  let refusal = '';
  const pay = (amount: Parameters<typeof payFromAccount>[0]) => {
    const result = payFromAccount(amount);
    refusal = result.error ?? '';
    return result.success;
  };

  const handlePurchase = (tier: FinancialAdvisorTier) => {
    const success = purchaseAdvisor(tier, pay);

    if (success) {
      notify.success(`${tier === 'basic' ? 'Базовый' : 'Премиум'} советник подключён`);
    } else {
      notify.error(refusal || 'Подключить не удалось');
    }
  };

  const handleUpgrade = () => {
    const success = upgradeToPremiun(pay);

    if (success) {
      notify.success('Советник улучшен до премиум-версии');
    } else {
      notify.error(refusal || 'Улучшить не удалось');
    }
  };

  // Если советник не куплен - показываем магазин
  if (advisor.tier === 'none') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-content-secondary">
          Советник подсказывает, что купить и продать, и следит за займами. Прогноз считает модель рынка — та же, что двигает
          цены.
        </p>

        {/* Тарифы в столбик: в половине панели пункты вроде «Рекомендации по
            покупке/продаже» рассыпались на три строки */}
        <div className="grid grid-cols-1 gap-2">
          {/* Базовый */}
          <div className="rounded-md border border-edge p-2">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl"><GameIcon icon="📊" /></span>
              <h4 className="font-bold">Базовый</h4>
            </div>
            <p className="mb-2 text-xs text-content-muted"><IconText>{ADVISOR_PRICES.basic.description}</IconText></p>
            <ul className="mb-3 space-y-1 text-xs">
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Прогнозы рынка
              </li>
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Рекомендации по покупке/продаже
              </li>
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Анализ кредитных ставок
              </li>
              <li className="flex items-center gap-2 text-content-muted">
                <span><GameIcon icon="✗" /></span> Автоматическая торговля
              </li>
            </ul>
            <AdvisorPayButton verb="Подключить" price={ADVISOR_PRICES.basic.credits} onClick={() => handlePurchase('basic')} />
          </div>

          {/* Премиум */}
          <div className="rounded-md border border-edge-strong p-2">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl"><GameIcon icon="🚀" /></span>
              <h4 className="font-bold">Премиум</h4>
            </div>
            <p className="mb-2 text-xs text-content-muted"><IconText>{ADVISOR_PRICES.premium.description}</IconText></p>
            <ul className="mb-3 space-y-1 text-xs">
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Всё из базового
              </li>
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Автоматическая торговля
              </li>
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Арбитражные стратегии
              </li>
              <li className="flex items-center gap-2">
                <span className="text-accent"><GameIcon icon="✓" /></span> Управление кредитами
              </li>
            </ul>
            <AdvisorPayButton verb="Подключить" price={ADVISOR_PRICES.premium.credits} onClick={() => handlePurchase('premium')} />
          </div>
        </div>

        <p className="text-xs text-content-muted">Оплата — со счёта в банке, недостающее спишется из кассы базы.</p>
      </div>
    );
  }

  const sentiment = SENTIMENT[marketAnalysis?.overallSentiment ?? 'neutral'] ?? SENTIMENT.neutral;

  // Активный советник
  return (
    <div className="space-y-4">
      {/* Заголовок */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            Советник
            <Badge tone={advisor.tier === 'premium' ? 'accent' : 'info'}>
              {advisor.tier === 'premium' ? 'ПРЕМИУМ' : 'БАЗОВЫЙ'}
            </Badge>
          </span>
        }
        actions={
          advisor.tier === 'basic' && (
            <button type="button" onClick={handleUpgrade} className="btn hud-touch text-xs">
              Премиум за {formatNumber(D(ADVISOR_PRICES.premium.credits).sub(D(ADVISOR_PRICES.basic.credits)))} ₡
            </button>
          )
        }
      >
        {aiEnabled ? (
          <div className="text-sm text-accent flex items-center gap-1">
            <span className="w-2 h-2 bg-accent rounded-full animate-pulse" />
            Прогноз считает модель рынка, пояснения к нему пишет ИИ
          </div>
        ) : (
          <div className="text-sm text-warning flex items-center gap-1">
            <span className="w-2 h-2 bg-warning rounded-full" />
            Прогноз и пояснения — от модели рынка
          </div>
        )}

        {advisor.tier === 'premium' && <AdvisorTrader onTransfer={onTransfer} />}
      </Panel>

      <AdvisorAdvice />

      {/* Анализ рынка */}
      {marketAnalysis && (
        <Fold title="Анализ рынка" note={isLoadingAnalysis ? "обновляем…" : sentiment.text.toLowerCase()}>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            <div className="card text-center">
              <div className="mb-1 text-lg"><GameIcon icon={sentiment.icon} /></div>
              <Stat
                label="Рынок"
                value={sentiment.text}
                align="center"
              />
            </div>

            <div className="card text-center">
              <div className="mb-1 text-lg">
                <IconText>{marketAnalysis.creditRatePrediction.rateDirection === 'rising'
                  ? '📈'
                  : marketAnalysis.creditRatePrediction.rateDirection === 'falling'
                    ? '📉'
                    : '➡️'}</IconText>
              </div>
              <Stat
                label="Ставки"
                value={`${(marketAnalysis.creditRatePrediction.predictedBaseRate * 100).toFixed(1)} %`}
                align="center"
              />
            </div>

            <div className="card text-center">
              <div className="mb-1 text-lg"><GameIcon icon="🕐" /></div>
              <Stat
                label="Обновлено"
                value={new Date(marketAnalysis.generatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                align="center"
              />
            </div>
          </div>

          <p className="card text-sm text-content-secondary">{marketAnalysis.marketNarrative}</p>

          {/* Топ рекомендации */}
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div>
              <div className="text-sm text-accent font-medium mb-2"><GameIcon icon="📈" /> Купить</div>
              {marketAnalysis.topBuyRecommendations.slice(0, 3).map((rec) => (
                <div key={rec.stockId} className="flex items-center justify-between text-sm py-1">
                  <span className="font-mono">{rec.symbol}</span>
                  <span className="font-mono tabular-nums text-accent">+{rec.predictedChange.toFixed(2)} %</span>
                </div>
              ))}
            </div>
            <div>
              <div className="text-sm text-danger font-medium mb-2"><GameIcon icon="📉" /> Продать</div>
              {marketAnalysis.topSellRecommendations.slice(0, 3).map((rec) => (
                <div key={rec.stockId} className="flex items-center justify-between text-sm py-1">
                  <span className="font-mono">{rec.symbol}</span>
                  <span className="font-mono tabular-nums text-danger">{rec.predictedChange.toFixed(2)} %</span>
                </div>
              ))}
            </div>
          </div>
        </Fold>
      )}

      {/* Прогноз дивидендов */}
      {dividendPrediction && dividendPrediction.dividendUpdates.length > 0 && (
        <Fold title="Прогноз дивидендов, % в час">
          <p className="text-sm text-content-muted mb-3">{dividendPrediction.marketConditions}</p>

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {dividendPrediction.dividendUpdates
              .filter((d) => d.newYield > 0)
              .sort((a, b) => b.newYield - a.newYield)
              .map((dividend) => {
                const stock = stocks.find((s) => s.id === dividend.stockId);
                return (
                  <div
                    key={dividend.stockId}
                    className="flex items-center justify-between card py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-info">{stock?.symbol || dividend.stockId}</span>
                      {dividend.change === 'increased' && <span className="text-accent"><GameIcon icon="↑" /></span>}
                      {dividend.change === 'decreased' && <span className="text-danger"><GameIcon icon="↓" /></span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          dividend.newYield >= 0.03
                            ? 'text-accent'
                            : dividend.newYield >= 0.01
                              ? 'text-warning'
                              : 'text-content-muted'
                        }`}
                      >
                        {(dividendHourlyRate(dividend.newYield) * 100).toFixed(2)}%
                      </span>
                      <span className="text-xs text-content-muted max-w-32 truncate" title={dividend.reason}>
                        <IconText>{dividend.reason}</IconText>
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>

          <div className="text-xs text-content-muted mt-2 text-right">
            Обновлено: <span className="font-mono tabular-nums">{new Date(dividendPrediction.generatedAt).toLocaleTimeString('ru-RU')}</span>
          </div>
        </Fold>
      )}
    </div>
  );
}
