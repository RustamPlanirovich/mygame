/**
 * ПРОИЗВОДСТВЕННАЯ МАТРИЦА (вкладка «Производство» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Тратит чертежи экспедиций; жила в «Исследованиях». Механика не менялась.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import {
  PRODUCTION_MATRIX_UPGRADE_DEFS,
  computeColdFusionEnergyMultiplier,
  computeMolecularStabilityDoubleChance,
  computeAutoSortStartRatio,
  computeAutoSortTargetRatio,
  productionMatrixUpgradeCost,
} from '../../../core/constants/productionMatrix';
import { GameIcon } from '../../ui/icons';

export function ProductionMatrixSection() {
  const productionMatrix = useGameStore((s) => s.productionMatrix);
  const buyProductionMatrixUpgrade = useGameStore((s) => s.buyProductionMatrixUpgrade);
  const meta = useGameStore((s) => s.meta);

  const matrixItems = useMemo(() => {
    return (['cold_fusion', 'molecular_stability', 'auto_sort'] as const).map((id) => {
      const def = PRODUCTION_MATRIX_UPGRADE_DEFS[id];
      const level = productionMatrix.levels[id] ?? 0;
      const cost = productionMatrixUpgradeCost(id, level);
      const canAfford = meta.blueprints.gte(cost);
      const atMax = level >= def.maxLevel;

      const hint = id === 'cold_fusion'
        ? `Сейчас: x${computeColdFusionEnergyMultiplier(level).toFixed(2)} к ⚡-расходу`
        : id === 'molecular_stability'
          ? `Сейчас: ${Math.round(computeMolecularStabilityDoubleChance(level) * 100)}% шанс`
          : `Сейчас: чистка при ≥${Math.round(computeAutoSortStartRatio(level) * 100)}% → до ${Math.round(computeAutoSortTargetRatio(level) * 100)}%`;

      return { id, def, level, cost, canAfford, atMax, hint };
    });
  }, [productionMatrix.levels, meta.blueprints]);

  return (
    <div className="cyber-panel p-2">
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[10px] text-cyber-text-dim"><GameIcon icon="🔷" /> Произв. матрица</div>
        <div className="text-[9px] text-cyber-gray-light">тратит чертежи</div>
      </div>

      <div className="space-y-1.5">
        {matrixItems.map(({ id, def, level, cost, canAfford, atMax, hint }) => (
          <div key={id} className="cyber-panel p-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:border-cyber-blue transition-colors">
            <div className="flex-1 min-w-0">
              <div className="text-sm text-cyber-blue font-semibold truncate">{def.name}</div>
              <div className="text-[10px] text-cyber-text-dim mt-0.5">
                Ур.: {level}/{def.maxLevel}
                <span className="text-cyber-gray-light"> · {hint}</span>
              </div>
            </div>

            <button
              className="cyber-button text-[11px] py-1.5 px-3 w-full sm:w-auto sm:min-w-[120px] shrink-0"
              disabled={atMax || !canAfford}
              onClick={() => buyProductionMatrixUpgrade(id)}
            >
              <div>{atMax ? 'МАКС' : 'КУПИТЬ'}</div>
              <div className="text-[9px] mt-0.5">
                {atMax ? '—' : `${cost} черт.`}
              </div>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
