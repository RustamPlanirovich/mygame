/**
 * ПРОИЗВОДСТВЕННАЯ МАТРИЦА (вкладка «Производство» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Тратит чертежи экспедиций; жила в «Исследованиях». Механика не менялась.
 */

import { useGameStore } from '../../../features/gameStore';
import type { ProductionMatrixUpgradeId } from '../../../core/gameTypes';
import {
  PRODUCTION_MATRIX_UPGRADE_DEFS,
  computeColdFusionEnergyMultiplier,
  computeMolecularStabilityDoubleChance,
  computeAutoSortStartRatio,
  computeAutoSortTargetRatio,
  productionMatrixUpgradeCost,
} from '../../../core/constants/productionMatrix';
import { formatNumber } from '../../../core/math/format';
import { PlaceLink } from '../PlaceLink';
import { Change, UpgradeRow } from './UpgradeRow';

const percent = (share: number) => `${Math.round(share * 100)}%`;

const EFFECT: Record<ProductionMatrixUpgradeId, { text: string; at: (level: number) => string }> = {
  cold_fusion: { text: 'к расходу энергии зданиями', at: (l) => `−${percent(1 - computeColdFusionEnergyMultiplier(l))}` },
  molecular_stability: { text: '— шанс удвоить выпуск', at: (l) => percent(computeMolecularStabilityDoubleChance(l)) },
  auto_sort: {
    text: '— лишний продукт, из-за которого встаёт завод, списывается',
    // Нулевой уровень ничего не чистит: «чистка при 98 %» обещала бы работу, которой нет.
    at: (l) => (l > 0 ? `склад ${percent(computeAutoSortStartRatio(l))} → ${percent(computeAutoSortTargetRatio(l))}` : 'выключено'),
  },
};

export function ProductionMatrixSection() {
  const levels = useGameStore((s) => s.productionMatrix.levels);
  const blueprints = useGameStore((s) => s.meta.blueprints);
  const buy = useGameStore((s) => s.buyProductionMatrixUpgrade);

  return (
    <section className="space-y-1.5 pt-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-content-primary">Производственная матрица</h3>
        <span className="text-2xs text-content-muted">
          чертежей: <span className="font-mono text-content-primary">{formatNumber(blueprints)}</span> ·{' '}
          <PlaceLink target={{ to: 'section', section: 'expedition' }}>Экспедиция</PlaceLink>
        </span>
      </div>
      {(['cold_fusion', 'molecular_stability', 'auto_sort'] as const).map((id) => {
        const def = PRODUCTION_MATRIX_UPGRADE_DEFS[id];
        const level = levels[id] ?? 0;
        const cost = productionMatrixUpgradeCost(id, level);
        const atMax = level >= def.maxLevel;
        return (
          <UpgradeRow
            key={id}
            name={def.name}
            level={level}
            maxLevel={def.maxLevel}
            price={`чертежи: ${formatNumber(cost)}`}
            missing={blueprints.lt(cost) ? `чертежи, ещё ${formatNumber(blueprints.sub(cost).neg())}` : ''}
            onBuy={() => buy(id)}
          >
            <Change from={EFFECT[id].at(level)} to={atMax ? null : EFFECT[id].at(level + 1)} /> {EFFECT[id].text}
          </UpgradeRow>
        );
      })}
    </section>
  );
}
