/**
 * Инспектор центральной базы. Особая клетка: здания на ней нет, вкладки «Ресурсы / Соседство
 * / Настройки» ей не о чем показывать, поэтому она остаётся одной короткой страницей — что
 * такое база, склады, содержимое склада, итоговые множители и оборона.
 *
 * Перенесено из TileInspector без изменений.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import { baseCapsMultiplier } from '../../../core/systems/baseStorage';
import type { GridCoord, ResourceType } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import {
  computeBandwidth,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
} from '../../../core/constants/progression';
import { getMapDefinition } from '../../../core/constants/maps';
import { describeMapBonus } from '../../../core/systems/mapBonuses';
import { plural } from '../../../core/i18n/plural';
import { GameIcon, IconText } from '../../ui/icons';
import type { ActiveGrid } from './useActiveGrid';

interface BaseTileViewProps {
  grid: ActiveGrid;
  basePos: GridCoord;
}

export function BaseTileView({ grid, basePos }: BaseTileViewProps) {
  const buildings = useGameStore((s) => s.buildings);
  // Get resources from active platform or main base
  const resources = useGameStore((s) => {
    const platformId = s.galaxies.activePlatformId;
    if (platformId) {
      const platform = s.galaxies.platforms.find(p => p.id === platformId);
      return platform?.resources || s.resources;
    }
    return s.resources;
  });
  const combat = useGameStore((s) => s.combat);
  // У платформы своё производство, бонусы планеты на неё не действуют.
  const planet = useGameStore((s) => (s.galaxies.activePlatformId ? undefined : getMapDefinition(s.maps.currentMapId ?? '')));
  const researchLevels = useGameStore((s) => s.research.levels);
  const meta = useGameStore((s) => s.meta);
  const demons = useGameStore((s) => s.demons);
  const storedKinds = Object.keys(resources).filter((r) => D(grid.buffers.base?.[r as ResourceType] ?? 0).gt(0)).length;

  const defenseUi = useMemo(() => {
    const turretNeed = combat.defenseEnergyNeedPerSecond;
    const turretUsed = combat.defenseEnergyUsedPerSecond;
    const turretPct = Math.max(0, Math.min(1, Number(combat.defenseFireRatio.toString())));

    const shieldNeed = combat.shieldEnergyNeedPerSecond;
    const shieldUsed = combat.shieldEnergyUsedPerSecond;
    const shieldHp = combat.shieldHp;
    const shieldMax = combat.shieldMaxHp;
    const shieldRegen = combat.shieldRegenPerSecond;
    const shieldAbsorb = combat.shieldAbsorbedPerSecond;

    const pressure = combat.enemyPressurePerSecond;
    const pressurePotential = combat.enemyPressurePotentialPerSecond;
    const baseDmg = combat.baseDamageTakenPerSecond;

    return {
      turretNeed,
      turretUsed,
      turretPct,
      shieldNeed,
      shieldUsed,
      shieldHp,
      shieldMax,
      shieldRegen,
      shieldAbsorb,
      pressure,
      pressurePotential,
      baseDmg,
    };
  }, [
    combat.baseDamageTakenPerSecond,
    combat.defenseEnergyNeedPerSecond,
    combat.defenseEnergyUsedPerSecond,
    combat.defenseFireRatio,
    combat.enemyPressurePerSecond,
    combat.enemyPressurePotentialPerSecond,
    combat.shieldAbsorbedPerSecond,
    combat.shieldEnergyNeedPerSecond,
    combat.shieldEnergyUsedPerSecond,
    combat.shieldHp,
    combat.shieldMaxHp,
    combat.shieldRegenPerSecond,
  ]);

  const capsMultiplier = useGameStore((s) => baseCapsMultiplier(s).toNumber());
  const progressionUi = useMemo(() => {
    const overclockerPaid = Boolean(demons.active.overclocker && demons.rentPaid?.overclocker);
    const speedMult = computeSpeedMultiplier(researchLevels, overclockerPaid);
    const bandwidth = computeBandwidth(researchLevels);
    // С процедурными галактиками, как считает шаг (bigplan 73).
    const capsMult = D(capsMultiplier);
    const tradeMult = computeTradeMultiplier(researchLevels);
    const combatMult = computeCombatMultiplier(researchLevels);
    return { overclockerPaid, speedMult, bandwidth, capsMult, tradeMult, combatMult };
  }, [demons.active.overclocker, demons.rentPaid, researchLevels, capsMultiplier]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="text-2xl"><GameIcon icon="🏠" /></div>
        <div>
          <div className="text-sm font-bold text-cyber-text">Центральная База</div>
          <div className="text-[10px] text-cyber-gray-light">Координаты: {basePos.x}, {basePos.y}</div>
        </div>
      </div>

      <div className="bg-cyber-dark/60 p-2 rounded border border-cyber-blue/30">
        <div className="text-xs text-cyber-text-dim mb-1"><GameIcon icon="ℹ️" /> Что это такое?</div>
        <div className="text-[10px] text-cyber-gray-light leading-relaxed">
          <strong className="text-cyber-text">База</strong> — центральное хранилище всех ресурсов.<br/>
          • Сюда стекается выпуск всех зданий, которым база ближе складских модулей<br/>
          • Отсюда берутся ресурсы для строительства и торговли<br/>
          • Энергия распределяется централизованно из базы<br/>
          • <span className="text-cyber-blue">Складские модули</span> — часть того же склада: добавляют вместимость
          и принимают груз зданий в своей зоне, запас у базы и складов общий
        </div>
      </div>

      {(() => {
        // Подсчитываем складские модули и их вклад
        const warehouseBuildings = buildings.filter(b =>
          b.productionMultipliers && Object.keys(b.productionMultipliers).length > 0
        );
        const totalWarehouseCount = warehouseBuildings.reduce((sum, b) => sum + b.count, 0);

        if (totalWarehouseCount > 0) {
          return (
            <div className="bg-cyber-dark/40 p-2 rounded border border-green-500/30 mt-2">
              <div className="text-xs text-green-400 mb-1.5 flex items-center gap-1">
                <GameIcon icon="📦" /> Складские модули ({totalWarehouseCount})
              </div>
              <div className="space-y-1">
                {warehouseBuildings.filter(b => b.count > 0).map(b => (
                  <div key={b.id} className="text-[10px] text-cyber-gray-light flex items-center justify-between">
                    <span>{b.name}</span>
                    <span className="text-cyber-text font-mono">×{b.count}</span>
                  </div>
                ))}
              </div>
              <div className="text-[9px] text-green-300/70 mt-1.5 pt-1.5 border-t border-green-500/20">
                <GameIcon icon="💡" /> Каждый склад увеличивает вместимость базы за каждый уровень
              </div>
            </div>
          );
        }
        return null;
      })()}

      <div className="pt-2 border-t border-cyber-gray/50">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs text-cyber-text-dim"><GameIcon icon="📦" /> Содержимое склада</div>
          <div className="text-[10px] text-cyber-gray-light">
            {storedKinds} {plural(storedKinds, 'ресурс', 'ресурса', 'ресурсов')}
          </div>
        </div>
        <div className="max-h-48 overflow-y-auto space-y-1">
          {(Object.keys(resources) as ResourceType[])
            .filter((r) => resources[r].max.gt(0)) // Показываем только ресурсы с ненулевой вместимостью
            .map((r) => {
              const raw = grid.buffers.base?.[r];
              const amt = raw ? D(raw) : D(0);
              const max = resources[r].max;
              const full = max.gt(0) && amt.gte(max);
              const fillPercent = max.gt(0) ? amt.div(max).mul(100).toNumber() : 0;

              // Пропускаем ресурсы с нулевым количеством для компактности
              if (amt.lte(0)) return null;

              return (
                <div key={r} className="bg-cyber-dark/40 p-1.5 rounded border border-cyber-gray/20 hover:border-cyber-blue/30 transition-colors">
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-cyber-text-dim">{RESOURCE_LABEL[r]}</span>
                    <span className={`font-mono ${full ? 'text-cyber-red font-bold' : fillPercent > 80 ? 'text-orange-400' : 'text-cyber-text'}`}>
                      {formatNumber(amt)} / {formatNumber(max)}
                      {full && <span className="ml-1"><GameIcon icon="⚠️" /></span>}
                    </span>
                  </div>
                  <div className="h-1.5 bg-cyber-gray/20 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${full ? 'bg-cyber-red' : fillPercent > 80 ? 'bg-orange-400' : 'bg-cyber-blue'}`}
                      style={{ width: `${Math.min(fillPercent, 100)}%` }}
                    />
                  </div>
                  {full && (
                    <div className="text-[9px] text-cyber-red mt-0.5">
                      Переполнение! Стройте складские модули
                    </div>
                  )}
                </div>
              );
            }).filter(Boolean)}
        </div>

        <div className="mt-3 pt-2 border-t border-cyber-gray/50">
          <div className="text-xs text-cyber-text-dim mb-2">Прогресс</div>
          <div className="text-xs text-cyber-text-dim space-y-1">
            <div>
              Энергии за цикл: <span className="text-cyber-text">{formatNumber(meta.lifetimeEnergyProduced)}</span>
            </div>
            <div>
              Итоговые множители:{' '}
              <span className="text-cyber-gray-light">скорость x</span>
              <span className="text-cyber-text">{progressionUi.speedMult.toFixed(2)}</span>
              <span className="text-cyber-gray-light">{progressionUi.overclockerPaid ? ' (Разгон)' : ''}</span>
              <span className="text-cyber-gray-light"> · пропускная </span>
              <span className="text-cyber-text">{formatNumber(progressionUi.bandwidth)}</span>
              <span className="text-cyber-gray-light">/с · лимиты x</span>
              <span className="text-cyber-text">{formatNumber(progressionUi.capsMult)}</span>
              <span className="text-cyber-gray-light"> · маржа x</span>
              <span className="text-cyber-text">{progressionUi.tradeMult.toFixed(2)}</span>
              <span className="text-cyber-gray-light"> · оборона x</span>
              <span className="text-cyber-text">{formatNumber(progressionUi.combatMult)}</span>
            </div>
            {planet?.bonuses?.length ? (
              <div>
                Бонусы планеты «{planet.name}»:{' '}
                <span className="text-cyber-text">{planet.bonuses.map(describeMapBonus).join(' · ')}</span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3 pt-2 border-t border-cyber-gray/50">
          <div className="text-xs text-cyber-text-dim mb-2">Оборона</div>
          <div className="text-xs text-cyber-text-dim space-y-1">
            <div>
              Турели: <IconText>{defenseUi.turretNeed.gt(0)
                ? `${formatNumber(defenseUi.turretUsed)}⚡/с из ${formatNumber(defenseUi.turretNeed)}⚡/с · эффективность ${Math.round(defenseUi.turretPct * 100)}%`
                : '—'}</IconText>
            </div>
            <div>
              Щит: <IconText>{defenseUi.shieldMax.gt(0)
                ? `${formatNumber(defenseUi.shieldHp)} / ${formatNumber(defenseUi.shieldMax)} · реген +${formatNumber(defenseUi.shieldRegen)}/с · ${formatNumber(defenseUi.shieldUsed)}⚡/с из ${formatNumber(defenseUi.shieldNeed)}⚡/с`
                : '—'}</IconText>
            </div>
            {defenseUi.pressurePotential.gt(0) ? (
              <div>
                Давление: {formatNumber(defenseUi.pressure)}/с (макс {formatNumber(defenseUi.pressurePotential)}/с)
              </div>
            ) : null}
            {defenseUi.baseDmg.gt(0) ? (
              <div>
                Урон базе: -{formatNumber(defenseUi.baseDmg)}/с
              </div>
            ) : null}
            {defenseUi.shieldAbsorb.gt(0) ? (
              <div className="text-cyber-gray-light">
                Поглощение щитом: {formatNumber(defenseUi.shieldAbsorb)}/с
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
