/**
 * ИСТОРИЯ АНАЛИТИКИ: мощность производства и остаток кредитов, точка раз в пять минут, сутки.
 *
 * Точки пишет игровой цикл, а не открытая панель: раньше история росла, только пока игрок на неё
 * смотрел, и через час игры график был пуст (аудит 12.2026, п. 168). Всё, что считается «сейчас» —
 * узкие места, окупаемость, оценка, — здесь не хранится: панель берёт это из живого графа.
 *
 * Живёт в localStorage, а не в сейве: сейв перезаписывается целиком каждые полминуты, и сутки
 * точек по каждому ресурсу утяжеляли бы его ради картинки. История привязана к слоту — в другой
 * партии она начинается с нуля.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GameState, ResourceType } from '../core/gameTypes';
import { ANALYTICS_CONFIG, TIME_RANGES, type DataPoint, type TimeRange } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';
import { liveProductionGraph, type LiveProductionState } from '../core/systems/liveProduction';
import { appendPoint } from '../utils/analyticsHelpers';

interface AnalyticsData {
  /** Слот, чья это история. */
  slotId: number | null;
  productionHistory: Partial<Record<ResourceType, DataPoint[]>>;
  creditsHistory: DataPoint[];
  lastCollected: number;
  timeRange: TimeRange;
  /** Графики, выбранные игроком; пусто — первые шесть. */
  selectedResources: ResourceType[];
}

interface AnalyticsStoreState extends AnalyticsData {
  /** Записать точку, если подошло время. Зовёт игровой цикл. */
  collect: (state: LiveProductionState & Pick<GameState, 'currency' | 'energyEfficiency'>, slotId: number | null, now?: number) => void;
  setTimeRange: (range: TimeRange) => void;
  toggleResource: (resource: ResourceType) => void;
  setSelectedResources: (resources: ResourceType[]) => void;
  /** Стереть историю этой партии. */
  reset: () => void;
}

const EMPTY_HISTORY = { productionHistory: {}, creditsHistory: [], lastCollected: 0 };

const initialData = (): AnalyticsData => ({
  slotId: null,
  ...EMPTY_HISTORY,
  timeRange: '24h',
  selectedResources: [],
});

/** Версия 1 считала производство другой формулой: её точки рядом с новыми дали бы ложный скачок. */
export function migrateAnalytics(stored: unknown): AnalyticsData {
  const old = (stored ?? {}) as { selectedResources?: unknown; chartSettings?: { timeRange?: unknown } };
  const range = TIME_RANGES.find((r) => r === old.chartSettings?.timeRange);
  return {
    ...initialData(),
    ...(range ? { timeRange: range } : {}),
    selectedResources: Array.isArray(old.selectedResources) ? (old.selectedResources as ResourceType[]) : [],
  };
}

export const useAnalyticsStore = create<AnalyticsStoreState>()(
  persist(
    (set, get) => ({
      ...initialData(),

      collect: (state, slotId, now = Date.now()) => {
        const current = get();
        const sameGame = current.slotId === slotId;
        const history = sameGame ? current : EMPTY_HISTORY;
        const passed = now - history.lastCollected;
        // Часы перевели назад — ждать старой отметки незачем.
        if (passed >= 0 && passed < ANALYTICS_CONFIG.COLLECTION_INTERVAL_MS) return;

        const productionHistory: AnalyticsData['productionHistory'] = { ...history.productionHistory };
        const graph = liveProductionGraph(state);
        for (const resource of new Set([...graph.keys(), ...(Object.keys(productionHistory) as ResourceType[])])) {
          const node = graph.get(resource);
          const points = productionHistory[resource];
          if (!points && !node?.capacity.gt(0)) continue;
          // Энергия в графе уже фактическая; остальным нехватка энергии режет выпуск на общую долю.
          const share = resource === 'energy' ? 1 : state.energyEfficiency;
          // Мощность, а не выпуск: иначе график повторял бы каждую заминку с сырьём.
          productionHistory[resource] = appendPoint(points ?? [], (node?.capacity ?? D(0)).mul(share), now);
        }

        set({
          slotId,
          productionHistory,
          creditsHistory: appendPoint(history.creditsHistory, state.currency.credits, now),
          lastCollected: now,
        });
      },

      setTimeRange: (timeRange) => set({ timeRange }),

      toggleResource: (resource) => {
        const { selectedResources } = get();
        set({
          selectedResources: selectedResources.includes(resource)
            ? selectedResources.filter((r) => r !== resource)
            : [...selectedResources, resource],
        });
      },

      setSelectedResources: (selectedResources) => set({ selectedResources }),

      reset: () => set({ ...EMPTY_HISTORY }),
    }),
    {
      name: 'analytics-storage',
      version: 2,
      migrate: migrateAnalytics,
      partialize: ({ slotId, productionHistory, creditsHistory, lastCollected, timeRange, selectedResources }) => ({
        slotId,
        productionHistory,
        creditsHistory,
        lastCollected,
        timeRange,
        selectedResources,
      }),
    },
  ),
);
