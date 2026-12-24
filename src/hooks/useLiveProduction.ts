/**
 * Граф производства для открытой панели: раз в секунду, без подписки на каждый шаг игры.
 *
 * Шаг идёт 10 раз в секунду и каждый раз отдаёт новый объект `resources`: подписка на него
 * перерисовывала бы вкладку с той же частотой, а её цифрам хватает раза в секунду.
 */

import { useEffect, useState } from 'react';
import type { GameState } from '../core/gameTypes';
import { liveProductionGraph } from '../core/systems/liveProduction';
import type { ProductionGraph } from '../core/systems/productionGraph';
import { productionHold, type ProductionHold } from '../core/systems/productionHold';
import { useGameStore } from '../features/gameStore';

const REFRESH_MS = 1000;

export interface LiveProduction {
  graph: ProductionGraph;
  /** Что держит выпуск сильнее всего — ответ тот же, что в шапке; null — ничего. */
  hold: ProductionHold | null;
  /** Состояние, с которого снят граф: остальные числа панели обязаны быть из того же момента. */
  state: GameState;
}

function read(): LiveProduction {
  const state = useGameStore.getState();
  return { graph: liveProductionGraph(state), hold: productionHold(state), state };
}

export function useLiveProduction(): LiveProduction {
  const [snapshot, setSnapshot] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setSnapshot(read()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  return snapshot;
}
