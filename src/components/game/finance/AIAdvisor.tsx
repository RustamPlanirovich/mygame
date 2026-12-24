/**
 * AIAdvisor - Финансовый AI-помощник
 * Рекомендации по торговле и автоматический трейдинг
 */

import { memo, useState, useEffect } from 'react';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { formatNumber, D } from '../../../core/math/format';
import { ADVISOR_PRICES } from '../../../core/gameTypes.ai';
import { dividendHourlyRate } from '../../../core/systems/investmentIncome';
import type { FinancialAdvisorTier, AdvisorRecommendation } from '../../../core/gameTypes.ai';
import { Badge, EmptyState, Field, Fold, Panel, Stat } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { notify } from '../../../utils/notifications';
import { AdvisorPayButton } from './AdvisorPayButton';

// memo: родительская FinancePanel рендерится на каждый тик, пропсов у компонента нет.
export const AIAdvisor = memo(AIAdvisorImpl);

function AIAdvisorImpl() {
  const [showSettings, setShowSettings] = useState(false);

  const {
    advisor,
    marketAnalysis,
    recommendations,
    isLoadingAnalysis,
    aiEnabled,
    dividendPrediction,
    autoTraderStats,
    purchaseAdvisor,
    upgradeToPremiun,
    updateAdvisorSettings,
    fetchMarketAnalysis,
    fetchRecommendations,
    executeRecommendation,
    checkAIStatus,
    fetchAIDividends,
    startAutoTrader,
  } = useAdvisorStore();

  // Точечные подписки на finance-стор: раньше `useFinanceStore()` будил советника
  // на каждое изменение банка, кредитов и портфеля.
  const stocks = useFinanceStore((s) => s.stocks);
  const payFromAccount = useFinanceStore((s) => s.payFromAccount);

  // Функция сброса stop-loss: результат сделок и отложенное на вклад остаются
  const resetStopLoss = () => {
    useAdvisorStore.setState((s) => ({
      autoTraderStats: {
        ...s.autoTraderStats,
        tradesThisHour: 0,
        lastHourReset: Date.now(),
        isPaused: false,
        pauseReason: '',
        tradingCapital: '0', // Будет переинициализирован
        accumulatedLoss: '0',
      },
    }));
    notify.success('Защита от убытков сброшена: автотрейдер возобновит работу.');
  };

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

  const handleExecute = async (rec: AdvisorRecommendation) => {
    const { success, message, error } = await executeRecommendation(rec.id);
    if (success) notify.success(message ?? 'Совет выполнен');
    else notify.error(`Совет не выполнен. ${error}`);
  };

  const getSentimentEmoji = (sentiment: string) => {
    switch (sentiment) {
      case 'bullish':
        return '🐂';
      case 'bearish':
        return '🐻';
      default:
        return '➡️';
    }
  };

  const getSentimentText = (sentiment: string) => {
    switch (sentiment) {
      case 'bullish':
        return 'Бычий';
      case 'bearish':
        return 'Медвежий';
      default:
        return 'Нейтральный';
    }
  };

  const getRecommendationIcon = (type: string) => {
    switch (type) {
      case 'buy_stock':
      case 'buy_fund':
        return '📈';
      case 'sell_stock':
      case 'sell_fund':
        return '📉';
      case 'take_loan':
        return '💳';
      case 'pay_loan':
        return '✅';
      case 'lend_credits':
        return '🏦';
      default:
        return '💡';
    }
  };

  const getRecommendationText = (type: string) => {
    switch (type) {
      case 'buy_stock':
        return 'Купить акции';
      case 'sell_stock':
        return 'Продать акции';
      case 'buy_fund':
        return 'Купить фонд';
      case 'sell_fund':
        return 'Продать фонд';
      case 'take_loan':
        return 'Взять кредит';
      case 'pay_loan':
        return 'Погасить кредит';
      case 'lend_credits':
        return 'Выдать кредит';
      default:
        return type;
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
          <>
            {advisor.tier === 'basic' && (
              <button type="button" onClick={handleUpgrade} className="btn hud-touch text-xs">
                Премиум за {formatNumber(D(ADVISOR_PRICES.premium.credits).sub(D(ADVISOR_PRICES.basic.credits)))} ₡
              </button>
            )}
            {advisor.tier === 'premium' && (
              <button
                type="button"
                onClick={() => setShowSettings(!showSettings)}
                aria-expanded={showSettings}
                className="btn hud-touch text-xs"
              >
                <GameIcon icon="⚙️" /> Настройки
              </button>
            )}
          </>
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

        {/* Статус автотрейдера для премиум */}
        {advisor.tier === 'premium' && (
          <div className="mt-2 space-y-2">
            <div className={`text-sm flex items-center gap-2 ${autoTraderStats?.isPaused ? 'text-danger' : advisor.autoTrading.enabled ? 'text-accent' : 'text-content-muted'}`}>
              <span className={`w-2 h-2 rounded-full ${autoTraderStats?.isPaused ? 'bg-danger' : advisor.autoTrading.enabled ? 'bg-accent animate-pulse' : 'bg-content-faint'}`} />
              {autoTraderStats?.isPaused ? (
                <><GameIcon icon="🛑" /> {autoTraderStats.pauseReason}</>
              ) : advisor.autoTrading.enabled ? (
                'Автоторговля включена'
              ) : (
                'Автоторговля выключена'
              )}
            </div>

            {/* Статистика автотрейдера */}
            {advisor.autoTrading.enabled && autoTraderStats && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <div className="card">
                    <Stat
                      label="Сделок за час"
                      value={`${autoTraderStats.tradesThisHour}/10`}
                      align="center"
                    />
                  </div>
                  <div className="card">
                    <Stat
                      label="Прибыль"
                      value={`${D(autoTraderStats.totalProfitLoss || '0').gte(0) ? '+' : ''}${formatNumber(D(autoTraderStats.totalProfitLoss || '0'))}`}
                      tone={D(autoTraderStats.totalProfitLoss || '0').gte(0) ? 'accent' : 'danger'}
                      align="center"
                    />
                  </div>
                  <div className="card">
                    <Stat
                      label="В торговле"
                      value={formatNumber(D(autoTraderStats.tradingCapital || '0'))}
                      align="center"
                    />
                  </div>
                </div>

                {/* Система защиты капитала */}
                {autoTraderStats.capitalProtectionActive && (
                  <div className="card space-y-1">
                    <div className="stat-label flex items-center gap-1">
                      <GameIcon icon="🛡️" /> Защита капитала
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-content-muted">Заморожено: </span>
                        <span className="font-mono tabular-nums text-info font-medium">{formatNumber(D(autoTraderStats.frozenProfit || '0'))}</span>
                      </div>
                      <div>
                        <span className="text-content-muted">До разморозки: </span>
                        <span className="font-mono tabular-nums text-warning font-medium">
                          {formatNumber(D(autoTraderStats.tradingCapital || '0').mul(3).sub(D(autoTraderStats.frozenProfit || '0')).max(0))}
                        </span>
                      </div>
                      <div>
                        <span className="text-content-muted">Убытки: </span>
                        <span className="font-mono tabular-nums text-danger font-medium">{formatNumber(D(autoTraderStats.accumulatedLoss || '0'))}</span>
                      </div>
                      <div>
                        <span className="text-content-muted">На вкладе: </span>
                        <span className="font-mono tabular-nums text-accent font-medium">{formatNumber(D(autoTraderStats.totalSavedToSavings || '0'))}</span>
                      </div>
                    </div>
                    {/* Прогресс-бар до разморозки. Дорожка .meter, но заливка —
                        двухцветный градиент, которого нет среди тонов <Meter>. */}
                    {D(autoTraderStats.tradingCapital || '0').gt(0) && (
                      <div className="mt-1">
                        <div className="meter">
                          <div
                            className="meter-fill bg-gradient-to-r from-cyan-500 to-green-500"
                            style={{
                              width: `${Math.min(100, D(autoTraderStats.frozenProfit || '0').div(D(autoTraderStats.tradingCapital || '1').mul(3)).mul(100).toNumber())}%`
                            }}
                          />
                        </div>
                        <div className="font-mono text-xs tabular-nums text-content-muted text-right mt-0.5">
                          {D(autoTraderStats.frozenProfit || '0').div(D(autoTraderStats.tradingCapital || '1').mul(3)).mul(100).toFixed(1)}% до тройного запаса
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Кнопка сброса stop-loss */}
            {autoTraderStats?.isPaused && (
              <button type="button" onClick={resetStopLoss} className="btn btn-block">
                <GameIcon icon="🔄" /> Снять защиту и продолжить
              </button>
            )}
          </div>
        )}
      </Panel>

      {/* Рекомендации */}
      <Panel title="Советы">
        {recommendations.length === 0 ? (
          <EmptyState title="Анализируем рынок..." icon={<span className="animate-spin text-lg"><GameIcon icon="⏳" /></span>} />
        ) : (
          <div className="space-y-2">
            {recommendations.slice(0, 5).map((rec) => (
              <div
                key={rec.id}
                className={`card ${rec.executed ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span><GameIcon icon={getRecommendationIcon(rec.type)} /></span>
                    <span className="font-medium">{getRecommendationText(rec.type)}</span>
                    <span className="font-mono text-info">{rec.targetId.toUpperCase()}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-sm tabular-nums ${
                        rec.confidence >= 0.8
                          ? 'text-accent'
                          : rec.confidence >= 0.6
                            ? 'text-warning'
                            : 'text-warning'
                      }`}
                    >
                      {Math.round(rec.confidence * 100)}%
                    </span>
                    {!rec.executed && (
                      <button
                        type="button"
                        onClick={() => handleExecute(rec)}
                        className="btn btn-info hud-touch text-xs"
                      >
                        Выполнить
                      </button>
                    )}
                    {rec.executed && (
                      <span className="text-accent text-xs"><GameIcon icon="✓" /> Выполнено</span>
                    )}
                  </div>
                </div>
                <p className="text-sm text-content-muted">{rec.reasoning}</p>
                {rec.amount && (
                  <div className="text-sm text-content-secondary mt-1">
                    Сумма: <span className="font-mono tabular-nums">{formatNumber(D(rec.amount))}</span> ₡
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Настройки автотрейдинга (premium) */}
      {showSettings && advisor.tier === 'premium' && (
        <Panel title="Настройки автоторговли">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span>Автоторговля</span>
              <button
                type="button"
                onClick={() => updateAdvisorSettings({ enabled: !advisor.autoTrading.enabled })}
                aria-pressed={advisor.autoTrading.enabled}
                className={advisor.autoTrading.enabled ? 'btn btn-primary hud-touch text-xs' : 'btn hud-touch text-xs'}
              >
                {advisor.autoTrading.enabled ? 'ВКЛ' : 'ВЫКЛ'}
              </button>
            </div>

            <Field
              label="Одна покупка, % счёта (не больше 20K ₡)"
              hint={<span className="font-mono tabular-nums">{advisor.autoTrading.maxInvestmentPercent}%</span>}
            >
              <input
                type="range"
                min="5"
                max="50"
                value={advisor.autoTrading.maxInvestmentPercent}
                onChange={(e) => updateAdvisorSettings({ maxInvestmentPercent: parseInt(e.target.value) })}
                className="w-full"
              />
            </Field>

            <Field
              label="Покупать при уверенности от"
              hint={<span className="font-mono tabular-nums">{Math.round(advisor.autoTrading.minConfidence * 100)}%</span>}
            >
              <input
                type="range"
                min="50"
                max="95"
                value={advisor.autoTrading.minConfidence * 100}
                onChange={(e) => updateAdvisorSettings({ minConfidence: parseInt(e.target.value) / 100 })}
                className="w-full"
              />
            </Field>

            <div>
              <span className="stat-label">Толерантность к риску</span>
              <div className="flex gap-2 mt-1">
                {(['low', 'medium', 'high'] as const).map((risk) => (
                  <button
                    key={risk}
                    type="button"
                    onClick={() => updateAdvisorSettings({ riskTolerance: risk })}
                    aria-pressed={advisor.autoTrading.riskTolerance === risk}
                    className={`flex-1 btn hud-touch text-xs ${
                      advisor.autoTrading.riskTolerance === risk
                        ? risk === 'low'
                          ? 'btn-primary'
                          : risk === 'medium'
                            ? 'btn-info'
                            : 'btn-danger'
                        : ''
                    }`}
                  >
                    {risk === 'low' ? 'Низкий' : risk === 'medium' ? 'Средний' : 'Высокий'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={advisor.autoTrading.allowLoans}
                  onChange={(e) => updateAdvisorSettings({ allowLoans: e.target.checked })}
                  className="rounded"
                />
                <span className="text-sm">Разрешить кредиты</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={advisor.autoTrading.allowLending}
                  onChange={(e) => updateAdvisorSettings({ allowLending: e.target.checked })}
                  className="rounded"
                />
                <span className="text-sm">Разрешить выдачу кредитов</span>
              </label>
            </div>

            {/* Take-Profit и Stop-Loss */}
            <div className="divider" />
            <div>
              <h5 className="text-sm font-medium mb-2"><GameIcon icon="📈" /> Автоматическая фиксация</h5>

              <div className="grid grid-cols-1 gap-2">
                <Field label="Продать при прибыли">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="5"
                      max="30"
                      value={advisor.autoTrading.takeProfitPercent || 10}
                      onChange={(e) => updateAdvisorSettings({ takeProfitPercent: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <span className="font-mono tabular-nums text-accent font-bold w-12 text-right">+{advisor.autoTrading.takeProfitPercent || 10}%</span>
                  </div>
                </Field>

                <Field label="Продать при убытке">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="2"
                      max="15"
                      value={advisor.autoTrading.stopLossPercent || 5}
                      onChange={(e) => updateAdvisorSettings({ stopLossPercent: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <span className="font-mono tabular-nums text-danger font-bold w-12 text-right">-{advisor.autoTrading.stopLossPercent || 5}%</span>
                  </div>
                </Field>
              </div>

              <p className="text-xs text-content-muted mt-2">
                Советник сам продаст бумаги и фонды, когда прибыль или убыток дойдут до этого процента
              </p>
            </div>
          </div>
        </Panel>
      )}

      {/* Анализ рынка */}
      {marketAnalysis && (
        <Fold title="Анализ рынка" note={isLoadingAnalysis ? "обновляем…" : getSentimentText(marketAnalysis.overallSentiment).toLowerCase()}>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            <div className="card text-center">
              <div className="mb-1 text-lg"><GameIcon icon={getSentimentEmoji(marketAnalysis.overallSentiment)} /></div>
              <Stat
                label="Настроение"
                value={getSentimentText(marketAnalysis.overallSentiment)}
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
                value={`${(marketAnalysis.creditRatePrediction.predictedBaseRate * 100).toFixed(1)}%`}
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
                  <span className="font-mono tabular-nums text-accent">+{rec.predictedChange.toFixed(1)}%</span>
                </div>
              ))}
            </div>
            <div>
              <div className="text-sm text-danger font-medium mb-2"><GameIcon icon="📉" /> Продать</div>
              {marketAnalysis.topSellRecommendations.slice(0, 3).map((rec) => (
                <div key={rec.stockId} className="flex items-center justify-between text-sm py-1">
                  <span className="font-mono">{rec.symbol}</span>
                  <span className="font-mono tabular-nums text-danger">{rec.predictedChange.toFixed(1)}%</span>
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
