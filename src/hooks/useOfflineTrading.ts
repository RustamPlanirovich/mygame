/**
 * Торговля автотрейдера, пока игрока нет: сервер должен знать, с какими настройками и деньгами он
 * ушёл, и когда. Настройки уходят при каждом их изменении, раз в две минуты и при закрытии страницы.
 */

import { useEffect, useState } from 'react';
import { offlineTradingState, useAdvisorStore } from '../features/advisorStore';
import { getAuthToken } from '../utils/settingsApi';

const REPORT_EVERY_MS = 2 * 60 * 1000;

/** @param slotId слот загруженной партии; null — её ещё нет. */
export function useOfflineTrading(slotId: number | null): void {
  const { enabled, riskTolerance, maxInvestmentPercent } = useAdvisorStore((s) => s.advisor.autoTrading);
  const [calculated, setCalculated] = useState(false);

  useEffect(() => {
    if (!slotId || calculated) return;
    void useAdvisorStore
      .getState()
      .calculateOfflineProfit(slotId)
      .then(() => setCalculated(true));
  }, [slotId, calculated]);

  useEffect(() => {
    if (slotId) void useAdvisorStore.getState().saveOfflineState(slotId);
  }, [slotId, enabled, riskTolerance, maxInvestmentPercent]);

  useEffect(() => {
    if (!slotId) return;
    const interval = setInterval(() => {
      const { sendHeartbeat, saveOfflineState } = useAdvisorStore.getState();
      void sendHeartbeat(slotId);
      void saveOfflineState(slotId);
    }, REPORT_EVERY_MS);
    return () => clearInterval(interval);
  }, [slotId]);

  // Закрытие страницы: обычный запрос браузер оборвёт, sendBeacon — доставит. Токен — в теле:
  // заголовков у sendBeacon нет.
  useEffect(() => {
    if (!slotId) return;
    const onLeave = () => {
      const token = getAuthToken();
      if (!token) return;
      navigator.sendBeacon(
        '/api/offline-trading/beacon-save',
        new Blob([JSON.stringify({ token, slotId, ...offlineTradingState() })], { type: 'application/json' }),
      );
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [slotId]);
}
