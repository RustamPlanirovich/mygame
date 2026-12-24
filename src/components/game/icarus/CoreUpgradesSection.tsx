/**
 * АПГРЕЙДЫ ЯДРА (вкладка «Производство» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жили в «Исследованиях» под деревом технологий — то есть там, куда игрок ходит за
 * технологиями, а не за «+5 % скорости». Механика не менялась.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { runGridSize } from '../../../core/systems/baseGrid';
import { D, formatNumber } from '../../../core/math/format';
import { baseCapsMultiplier } from '../../../core/systems/baseStorage';
import type { UpgradeId } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import {
  UPGRADE_DEFS,
  computeBandwidth,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
  upgradeCost,
} from '../../../core/constants/progression';

const ORDER: UpgradeId[] = [
  'kernel_speed',
  'logistics_bandwidth',
  'storage_caps',
  'trade_margin',
  'combat_protocols',
  'sector_expansion',
];

const EFFECT_TEXT: Record<UpgradeId, string> = {
  kernel_speed: '+5% скорость зданий/ур.',
  logistics_bandwidth: '+25% пропускная линий/ур.',
  storage_caps: '+10% лимиты хранения/ур.',
  trade_margin: '+5% выручка от продаж/ур.',
  combat_protocols: '+10% турели/щит/ур.',
  sector_expansion: '+2×2 клетки сетки/ур.',
};

export function CoreUpgradesSection() {
  const research = useGameStore((s) => s.research);
  const demons = useGameStore((s) => s.demons);
  const resources = useGameStore((s) => s.resources);
  const buyUpgrade = useGameStore((s) => s.buyUpgrade);
  const gridWidth = useGameStore((s) => s.grid.width);
  const gridHeight = useGameStore((s) => s.grid.height);
  const mapId = useGameStore((s) => s.maps.currentMapId);

  /*
   * Размер поля до и после следующего уровня. Расширение — единственный способ изменить поле
   * (раньше ещё был «+» у края карты и самопроизвольный рост при загрузке), поэтому цифры
   * стоят прямо у кнопки: игрок видит, что именно покупает. Поле, выращенное старыми сейвами
   * сверх формулы, не уменьшается — тогда ближайшие уровни честно ничего не добавляют.
   */
  const sectorNext = useMemo(() => {
    const level = research.levels.sector_expansion ?? 0;
    const target = runGridSize(mapId, { ...research.levels, sector_expansion: level + 1 });
    return { width: Math.max(gridWidth, target.width), height: Math.max(gridHeight, target.height) };
  }, [research.levels, mapId, gridWidth, gridHeight]);

  const capsMultiplier = useGameStore((s) => baseCapsMultiplier(s).toNumber());
  const summary = useMemo(() => {
    const levels = research.levels;
    const overclockerPaid = Boolean(demons.active.overclocker && demons.rentPaid?.overclocker);

    const speedMult = computeSpeedMultiplier(levels, overclockerPaid);
    const bw = computeBandwidth(levels);
    // С процедурными галактиками, как считает шаг (bigplan 73).
    const capsMult = D(capsMultiplier);
    const tradeMult = computeTradeMultiplier(levels);
    const combatMult = computeCombatMultiplier(levels);

    return {
      speedMult,
      bw,
      capsMult,
      tradeMult,
      combatMult,
      overclockerPaid,
    };
  }, [research.levels, demons.active.overclocker, demons.rentPaid?.overclocker, capsMultiplier]);

  const items = useMemo(() => {
    return ORDER.map((id) => {
      const def = UPGRADE_DEFS[id];
      const level = research.levels[id] ?? 0;
      const cost = upgradeCost(id, level);
      const canAfford = Object.entries(cost).every(([res, amt]) => resources[res as keyof typeof resources].amount.gte(amt));
      const atMax = level >= def.maxLevel;

      const costText = Object.entries(cost)
        .map(([res, amt]) => `${formatNumber(amt)} ${res === 'energy' ? '⚡' : RESOURCE_LABEL[res as keyof typeof RESOURCE_LABEL]}`)
        .join(', ');

      return { id, def, level, costText, canAfford, atMax };
    });
  }, [research.levels, resources]);

  return (
    <div>
      <div className="text-[10px] text-cyber-text-dim mb-2 flex flex-wrap gap-x-2 gap-y-0.5">
        <div>Скор.: x<span className="text-cyber-text">{summary.speedMult.toFixed(2)}</span></div>
        <div>Пропуск: <span className="text-cyber-text">{formatNumber(summary.bw)}</span></div>
        <div>Лим.: x<span className="text-cyber-text">{formatNumber(summary.capsMult)}</span></div>
        <div>Маржа: x<span className="text-cyber-text">{summary.tradeMult.toFixed(2)}</span></div>
        <div>Обор.: x<span className="text-cyber-text">{formatNumber(summary.combatMult)}</span></div>
      </div>

      <div className="space-y-1.5">
        {items.map(({ id, def, level, costText, canAfford, atMax }) => (
          <div key={id} className="cyber-panel p-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:border-cyber-blue transition-colors">
            <div className="flex-1 min-w-0">
              <div className="text-sm text-cyber-blue font-semibold truncate">{def.name}</div>
              <div className="text-[10px] text-cyber-text-dim mt-0.5">
                Ур.: {level}/{def.maxLevel}
                <span className="text-cyber-gray-light"> · {EFFECT_TEXT[id]}</span>
              </div>
              {id === 'sector_expansion' && (
                <div className="text-[10px] text-cyber-text-dim mt-0.5 font-mono tabular-nums">
                  Поле {gridWidth}×{gridHeight}
                  {!atMax && (
                    <>
                      {' → '}
                      <span className="text-cyber-text">
                        {sectorNext.width}×{sectorNext.height}
                      </span>
                      {sectorNext.width === gridWidth && sectorNext.height === gridHeight && (
                        <span className="font-sans text-cyber-yellow"> · поле уже больше этого уровня</span>
                      )}
                    </>
                  )}
                  <span className="font-sans text-cyber-gray-light"> · новые клетки справа и снизу</span>
                </div>
              )}
            </div>

            <button
              className="cyber-button text-[11px] py-1.5 px-3 w-full sm:w-auto sm:min-w-[120px] shrink-0"
              disabled={atMax || !canAfford}
              onClick={() => buyUpgrade(id)}
            >
              <div>{atMax ? 'МАКС' : 'КУПИТЬ'}</div>
              <div className="text-[9px] mt-0.5">
                {atMax ? '—' : (costText || '—')}
              </div>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
