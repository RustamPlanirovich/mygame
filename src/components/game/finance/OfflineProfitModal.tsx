/**
 * Компонент отображения офлайн-прибыли
 * Показывается при входе в игру если автотрейдер работал пока пользователь отсутствовал
 */

import React from 'react';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { D, formatNumber } from '../../../core/math/format';
import { plural } from '../../../core/i18n/plural';
import { Alert, Modal } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';

interface OfflineProfitModalProps {
  onClose: () => void;
}

const OFFLINE_RISK_LABEL: Record<string, string> = {
  conservative: '🛡️ Консервативный',
  balanced: '⚖️ Сбалансированный',
  aggressive: '🚀 Агрессивный',
};

export const OfflineProfitModal: React.FC<OfflineProfitModalProps> = ({ onClose }) => {
  // Точечные подписки: окно перерисовывается только когда меняется офлайн-прибыль,
  // а не на каждое обновление advisor/finance-стора.
  const offlineProfit = useAdvisorStore((s) => s.offlineProfit);
  const clearOfflineProfit = useAdvisorStore((s) => s.clearOfflineProfit);
  const depositToBank = useFinanceStore((s) => s.depositToBank);
  const withdrawFromBank = useFinanceStore((s) => s.withdrawFromBank);

  if (!offlineProfit || !offlineProfit.hasOfflineProfit) {
    return null;
  }

  const profit = parseFloat(offlineProfit.totalProfit || '0');
  const isPositive = profit >= 0;

  // Итог применяется и по кнопке, и по крестику. Убыток раньше только показывался:
  // минус на экране был, а счёт не менялся, и агрессивный профиль торговал без риска.
  // Списываем не больше остатка — в долг офлайн-трейдер игрока не загоняет.
  const applyResult = () => {
    if (profit > 0) {
      depositToBank(D(profit));
    } else if (profit < 0) {
      const balance = D(useFinanceStore.getState().bank.balance);
      withdrawFromBank(D(-profit).min(balance));
    }
    clearOfflineProfit();
  };

  const handleClose = () => {
    applyResult();
    onClose();
  };

  const riskLabel = OFFLINE_RISK_LABEL[offlineProfit.riskTolerance ?? ''];

  return (
    <Modal
      open
      onClose={handleClose}
      size="sm"
      icon={<span className="text-lg"><IconText>{isPositive ? '📈' : '📉'}</IconText></span>}
      title="С возвращением!"
      subtitle={`Пока вас не было (${offlineProfit.offlineTimeFormatted}), ваш AI-трейдер работал`}
      footer={
        <button
          type="button"
          data-autofocus
          onClick={handleClose}
          className={`${isPositive ? 'btn-primary' : 'btn'} w-full`}
        >
          <IconText>{isPositive ? '💰 Забрать прибыль' : 'Понятно'}</IconText>
        </button>
      }
    >
      <div className="space-y-4 p-4">
        {/* Результат */}
        <div
          className={`rounded-lg border p-4 text-center ${
            isPositive ? 'border-accent/40 bg-accent/10' : 'border-danger/40 bg-danger/10'
          }`}
        >
          <div className="stat-label">Результат офлайн-торговли</div>
          <div
            className={`mt-1 font-mono text-3xl font-bold tabular-nums ${
              isPositive ? 'text-accent' : 'text-danger'
            }`}
          >
            {isPositive ? '+' : ''}
            {formatNumber(D(offlineProfit.totalProfit || '0'))} ¤
          </div>
          <div className="mt-1 text-xs text-content-faint">
            <span className="font-mono tabular-nums">{offlineProfit.tradesExecuted}</span> {plural(offlineProfit.tradesExecuted ?? 0, 'сделка', 'сделки', 'сделок')}
            выполнено
          </div>
        </div>

        {/* Детали. Строки «подпись — значение», а не <Stat>: значение слева —
            текст, и моноширинный шрифт <Stat> смотрелся бы на нём чужеродно. */}
        <div className="card">
          {riskLabel && (
            <div className="flex justify-between text-sm mb-2">
              <span className="text-content-faint">Профиль риска:</span>
              <span className="text-content-primary"><IconText>{riskLabel}</IconText></span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-content-faint">Эффективность офлайн:</span>
            <span className="font-mono tabular-nums text-warning">
              {offlineProfit.efficiencyPercent}%
            </span>
          </div>
        </div>

        {/* Список сделок (первые 5) */}
        {offlineProfit.trades && offlineProfit.trades.length > 0 && (
          <div>
            <div className="stat-label mb-2">Последние сделки:</div>
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {offlineProfit.trades.slice(0, 5).map((trade, index) => (
                <div
                  key={index}
                  className="flex justify-between rounded bg-surface-3 px-2 py-1 text-xs"
                >
                  <span className="font-mono text-content-secondary">
                    {trade.asset.toUpperCase()}
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      parseFloat(trade.profit) >= 0 ? 'text-accent' : 'text-danger'
                    }`}
                  >
                    {parseFloat(trade.profit) >= 0 ? '+' : ''}
                    {trade.profit} ¤
                  </span>
                </div>
              ))}
              {offlineProfit.trades.length > 5 && (
                <div className="text-center text-xs text-content-faint">
                  … и ещё {offlineProfit.trades.length - 5} {plural(offlineProfit.trades.length - 5, 'сделка', 'сделки', 'сделок')}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Информация */}
        <Alert tone="info">
          <GameIcon icon="💡" /> Офлайн-торговля работает с эффективностью{' '}
          <span className="font-mono tabular-nums">{offlineProfit.efficiencyPercent}</span>% от
          онлайн.
          <br />
          Играйте онлайн для максимальной прибыли!
        </Alert>
      </div>
    </Modal>
  );
};
