/**
 * НАВИГАЦИОННАЯ КАРТА (вкладка «Разведка» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жила в «Экспедиции» между модулями корабля и кнопкой старта. Механика не менялась;
 * улучшать карту во время полёта по-прежнему нельзя.
 */

import { useGameStore } from '../../../features/gameStore';
import { formatNumber } from '../../../core/math/format';
import { expeditionChances } from '../../../core/systems/expeditionLoot';
import { calculateArtifactBonuses } from '../../../utils/artifactHelpers';
import {
  STAR_CHART_UPGRADE_DEFS,
  computeStarChartAnomalyChance,
  computeStarChartDurationMultiplier,
  starChartUpgradeCost,
} from '../../../core/constants/starChart';
import { IconText } from '../../ui/icons';
import { resourceLabel } from '../../../core/i18n/label';

export function StarChartSection() {
  const starChart = useGameStore((s) => s.starChart);
  const buyStarChartUpgrade = useGameStore((s) => s.buyStarChartUpgrade);
  const resources = useGameStore((s) => s.resources);
  const active = useGameStore((s) => s.expedition.active);
  // Тот же шанс, что в «Экспедиции» и в самом вылете: с надетыми артефактами (аудит 12.2026, п. 166).
  const success = useGameStore(
    (s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).expeditionSuccess,
  );

  const shipUi = {
    subspaceMult: computeStarChartDurationMultiplier(starChart.levels.subspace ?? 0),
    anomalyChancePct: Math.round(
      expeditionChances({ steel: 0, anomaly: computeStarChartAnomalyChance(starChart.levels.anomaly ?? 0) }, success).anomaly * 100,
    ),
  };

  return (
    <div className="cyber-panel p-2">
      <div className="text-xs text-cyber-text-dim mb-2">Навигационная карта</div>

      <div className="grid gap-2">
        {(['subspace', 'anomaly'] as const).map((id) => {
          const def = STAR_CHART_UPGRADE_DEFS[id];
          const level = starChart.levels[id] ?? 0;
          const cost = starChartUpgradeCost(id, level);
          const canBuy = Object.entries(cost).every(([res, amt]) => resources[res as keyof typeof resources].amount.gte(amt));
          const atMax = level >= def.maxLevel;

          const costText = Object.entries(cost)
            .map(([res, amt]) => `${formatNumber(amt)}${res === 'energy' ? '⚡' : ` ${resourceLabel(res)}`}`)
            .join(', ');

          const hint = id === 'subspace'
            ? `Сейчас: x${shipUi.subspaceMult.toFixed(2)} к времени`
            : `Сейчас: ${shipUi.anomalyChancePct}% шанс`;

          return (
            <div key={id} className="cyber-panel">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-cyber-blue font-bold">{def.name}</div>
                  <div className="text-xs text-cyber-text-dim"><IconText>{def.description}</IconText></div>
                  <div className="text-xs text-cyber-text-dim mt-1">
                    Уровень: <span className="text-cyber-text">{level}</span>
                    <span className="text-cyber-gray-light"> / {def.maxLevel}</span>
                    <span className="text-cyber-gray-light"> · {hint}</span>
                  </div>
                </div>

                <button
                  className="cyber-button text-xs py-2 px-3"
                  disabled={active || atMax || !canBuy}
                  onClick={() => buyStarChartUpgrade(id)}
                >
                  <div className="text-center">{atMax ? 'МАКС' : 'УЛУЧШИТЬ'}</div>
                  <div className="text-[10px] mt-1 text-cyber-text-dim"><IconText>{atMax ? '—' : costText || '—'}</IconText></div>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
