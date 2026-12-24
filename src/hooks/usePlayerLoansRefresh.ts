import { useEffect } from 'react';
import { useAdvisorStore } from '../features/advisorStore';
import { useMarketStore } from '../features/marketStore';

const REFRESH_MS = 30_000;

/** Предложения, запросы и свои займы: сервер о чужих действиях сам не сообщает. */
export function usePlayerLoansRefresh(): void {
  const fetchOffers = useAdvisorStore((s) => s.fetchP2POffers);
  const fetchMine = useAdvisorStore((s) => s.fetchMyP2PData);
  const fetchStats = useAdvisorStore((s) => s.fetchP2PStats);
  const fetchRequests = useAdvisorStore((s) => s.fetchP2PRequests);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  useEffect(() => {
    const refresh = () => {
      void fetchOffers();
      void fetchMine();
      void fetchRequests();
      void fetchVault();
    };
    refresh();
    void fetchStats();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchOffers, fetchMine, fetchStats, fetchRequests, fetchVault]);
}
