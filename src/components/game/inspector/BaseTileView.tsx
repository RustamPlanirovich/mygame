/**
 * Инспектор центральной базы. Особая клетка: здания на ней нет, вкладки «Обзор / Соседство
 * / Настройки» ей не о чем показывать, поэтому она остаётся одной короткой страницей — что
 * такое база, склады, содержимое склада, итоговые множители и оборона.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import { baseCapsMultiplier } from '../../../core/systems/baseStorage';
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import {
  computeBandwidth,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
} from '../../../core/constants/progression';
import { getMapDefinition } from '../../../core/constants/maps';
import { describeMapBonus } from '../../../core/systems/mapBonuses';
import { plural } from '../../../core/i18n/plural';
import { Meter } from '../../ui';
import { IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';
import type { ActiveGrid } from './useActiveGrid';

interface BaseTileViewProps {
  grid: ActiveGrid;
}

export function BaseTileView({ grid }: BaseTileViewProps) {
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

  /** Здания, которые добавляют складу место. */
  const modules = buildings.filter((b) => b.count > 0 && Object.keys(b.productionMultipliers ?? {}).length > 0);

  return (
    <div className="space-y-3 text-[12px] leading-snug text-content-secondary">
      <p>
        Общий склад базы: сюда стекается выпуск, отсюда берутся стройка, торговля и энергия. Складские модули —
        часть того же склада: добавляют место и принимают груз зданий рядом с собой.
      </p>
      {modules.length > 0 && (
        <p>
          Модулей {modules.reduce((sum, b) => sum + b.count, 0)}: {modules.map((b) => `${b.name} ×${b.count}`).join(', ')}
        </p>
      )}

      <div className="border-t border-edge-subtle pt-2">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <PlaceLink target={{ to: 'warehouse' }}>Склад</PlaceLink>
          <span className="text-content-muted">
            {storedKinds} {plural(storedKinds, 'ресурс', 'ресурса', 'ресурсов')}
          </span>
        </div>
        <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
          {(Object.keys(resources) as ResourceType[]).map((r) => {
            const max = resources[r].max;
            const amount = D(grid.buffers.base?.[r] ?? 0);
            // Пустые и те, которым на складе нет места, в список не идут.
            if (!max.gt(0) || !amount.gt(0)) return null;
            const fill = amount.div(max).toNumber();
            const tone = fill >= 1 ? 'danger' : fill > 0.8 ? 'warning' : 'info';
            return (
              <li key={r}>
                <div className="flex justify-between gap-2">
                  <span>{resourceLabel(r)}</span>
                  <span className="tabular-nums text-content-primary">
                    {formatNumber(amount)} / {formatNumber(max)}
                  </span>
                </div>
                <Meter value={fill} tone={tone} className="mt-0.5" />
                {fill >= 1 && r !== 'energy' && <p className="text-danger">Полон: излишек пропадает, поставьте склад</p>}
              </li>
            );
          })}
        </ul>

        <div className="mt-3 pt-2 border-t border-edge-subtle">
          <div className="text-[12px] font-semibold text-content-primary mb-1">Прогресс</div>
          <div className="text-[12px] text-content-muted space-y-1">
            <div>
              Энергии за цикл: <span className="text-content-primary">{formatNumber(meta.lifetimeEnergyProduced)}</span>
            </div>
            <div>
              Итоговые множители:{' '}
              <span className="text-content-muted">скорость ×</span>
              <span className="text-content-primary">{progressionUi.speedMult.toFixed(2)}</span>
              <span className="text-content-muted">{progressionUi.overclockerPaid ? ' (Разгон)' : ''}</span>
              <span className="text-content-muted"> · пропускная </span>
              <span className="text-content-primary">{formatNumber(progressionUi.bandwidth)}</span>
              <span className="text-content-muted">/с · лимиты ×</span>
              <span className="text-content-primary">{formatNumber(progressionUi.capsMult)}</span>
              <span className="text-content-muted"> · маржа ×</span>
              <span className="text-content-primary">{progressionUi.tradeMult.toFixed(2)}</span>
              <span className="text-content-muted"> · оборона ×</span>
              <span className="text-content-primary">{formatNumber(progressionUi.combatMult)}</span>
            </div>
            {planet?.bonuses?.length ? (
              <div>
                Бонусы планеты «{planet.name}»:{' '}
                <span className="text-content-primary">{planet.bonuses.map(describeMapBonus).join(' · ')}</span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3 pt-2 border-t border-edge-subtle">
          <div className="text-[12px] font-semibold text-content-primary mb-1">Оборона</div>
          <div className="text-[12px] text-content-muted space-y-1">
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
              <div className="text-content-muted">
                Поглощение щитом: {formatNumber(defenseUi.shieldAbsorb)}/с
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
