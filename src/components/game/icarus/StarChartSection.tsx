/**
 * НАВИГАЦИОННАЯ КАРТА (вкладка «Разведка» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жила в «Экспедиции» между модулями корабля и кнопкой старта. Механика не менялась;
 * улучшать карту во время полёта по-прежнему нельзя.
 */

import { useGameStore } from '../../../features/gameStore';
import type { StarChartUpgradeId } from '../../../core/gameTypes';
import { expeditionChances } from '../../../core/systems/expeditionLoot';
import { calculateArtifactBonuses } from '../../../utils/artifactHelpers';
import {
  STAR_CHART_UPGRADE_DEFS,
  computeStarChartAnomalyChance,
  computeStarChartDurationMultiplier,
  starChartUpgradeCost,
} from '../../../core/constants/starChart';
import { Change, UpgradeRow, useUpgradePrice } from './UpgradeRow';

const EFFECT: Record<StarChartUpgradeId, { text: string; at: (level: number, success: number) => string }> = {
  subspace: {
    text: 'ко времени полёта',
    at: (l) => `−${Math.round((1 - computeStarChartDurationMultiplier(l)) * 100)}%`,
  },
  anomaly: {
    text: '— шанс найти аномалию с бонусной добычей',
    at: (l, success) =>
      `${Math.round(expeditionChances({ steel: 0, anomaly: computeStarChartAnomalyChance(l) }, success).anomaly * 100)}%`,
  },
};

export function StarChartSection() {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold text-content-primary">Навигационная карта</h3>
      <Row id="subspace" />
      <Row id="anomaly" />
    </section>
  );
}

function Row({ id }: { id: StarChartUpgradeId }) {
  const level = useGameStore((s) => s.starChart.levels[id] ?? 0);
  const buy = useGameStore((s) => s.buyStarChartUpgrade);
  const flying = useGameStore((s) => s.expedition.active);
  // Тот же шанс, что в «Экспедиции» и в самом вылете: с надетыми артефактами (аудит 12.2026, п. 166).
  const success = useGameStore(
    (s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).expeditionSuccess,
  );
  const { name, maxLevel } = STAR_CHART_UPGRADE_DEFS[id];
  const { price, missing } = useUpgradePrice(starChartUpgradeCost(id, level));
  const { text, at } = EFFECT[id];
  return (
    <UpgradeRow
      name={name}
      level={level}
      maxLevel={maxLevel}
      price={price}
      missing={missing}
      locked={flying ? 'Корабль в полёте — улучшить можно после возвращения' : undefined}
      onBuy={() => buy(id)}
    >
      <Change from={at(level, success)} to={level >= maxLevel ? null : at(level + 1, success)} /> {text}
    </UpgradeRow>
  );
}
