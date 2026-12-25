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
import { formatHave, formatPrice } from '../../../core/math/format';
import { PlaceLink } from '../PlaceLink';
import { Change, UpgradeRow } from './UpgradeRow';

const percent = (share: number) => `${Math.round(share * 100)}%`;

const EFFECT: Record<ProductionMatrixUpgradeId, { text: string; at: (level: number) => string }> = {
  cold_fusion: { text: 'к расходу энергии зданиями', at: (l) => `−${percent(1 - computeColdFusionEnergyMultiplier(l))}` },
  molecular_stability: { text: '— шанс удвоить выпуск', at: (l) => percent(computeMolecularStabilityDoubleChance(l)) },
  auto_sort: {
    text: '— чистит склад лишнего продукта, из-за которого встал завод',
    // Нулевой уровень ничего не чистит: «чистка при 98 %» обещала бы работу, которой нет.
    at: (l) => (l > 0 ? `с ${percent(computeAutoSortStartRatio(l))} до ${percent(computeAutoSortTargetRatio(l))}` : 'выключено'),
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
        <span className="text-xs text-content-muted">
          деталей: <span className="font-mono text-content-primary">{formatHave(blueprints)}</span> ·{' '}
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
            price={`детали ${formatPrice(cost)}`}
            missing={blueprints.lt(cost) ? `детали ${formatPrice(blueprints.sub(cost).neg())}` : ''}
            onBuy={() => buy(id)}
          >
            <Change from={EFFECT[id].at(level)} to={atMax ? null : EFFECT[id].at(level + 1)} /> {EFFECT[id].text}
          </UpgradeRow>
        );
      })}
    </section>
  );
}
