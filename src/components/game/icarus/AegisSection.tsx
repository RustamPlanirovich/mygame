/**
 * ЭГИДА (вкладка «Оборона» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жила в разделе «Бой» ниже Нано-роя. Вынесена без изменений механики — см. NanoSwarmSection.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import {
  AEGIS_UPGRADE_DEFS,
  aegisUpgradeCost,
  computeAegisInterference,
  computeAegisInterferenceMultiplier,
  computeAegisSmartTargetingEnabled,
  computeAegisShieldBoostMultiplier,
  computeAegisTurretOverdriveMultiplier,
  computeAegisAutoRepairPerSecond,
} from '../../../core/constants/aegis';
import { GameIcon, IconText } from '../../ui/icons';

export function AegisSection() {
  const combat = useGameStore((s) => s.combat);
  const aegis = useGameStore((s) => s.aegis);
  const buyAegisUpgrade = useGameStore((s) => s.buyAegisUpgrade);
  const resources = useGameStore((s) => s.resources);

  const aegisUi = useMemo(() => {
    const waveActive = combat.waveEndsAt > Date.now();
    const enemyCount = combat.enemies.length;
    const raw = computeAegisInterference(enemyCount);
    const mult = computeAegisInterferenceMultiplier(enemyCount, aegis.levels.encryption ?? 0, waveActive);
    const effective = waveActive ? 1 - mult : 0;
    const targeting = computeAegisSmartTargetingEnabled(aegis.levels);

    const smartLevel = aegis.levels.smart_targeting ?? 0;
    const encLevel = aegis.levels.encryption ?? 0;
    const shieldBoostLevel = aegis.levels.shield_boost ?? 0;
    const turretOverdriveLevel = aegis.levels.turret_overdrive ?? 0;
    const autoRepairLevel = aegis.levels.auto_repair ?? 0;

    const smartCost = aegisUpgradeCost('smart_targeting', smartLevel);
    const encCost = aegisUpgradeCost('encryption', encLevel);
    const shieldBoostCost = aegisUpgradeCost('shield_boost', shieldBoostLevel);
    const turretOverdriveCost = aegisUpgradeCost('turret_overdrive', turretOverdriveLevel);
    const autoRepairCost = aegisUpgradeCost('auto_repair', autoRepairLevel);

    const canBuy = (cost: ReturnType<typeof aegisUpgradeCost>) =>
      Object.entries(cost).every(([res, amt]) => !amt || resources[res as keyof typeof resources].amount.gte(amt));

    // Calculate current bonuses
    const shieldBoostMult = computeAegisShieldBoostMultiplier(shieldBoostLevel);
    const turretOverdriveMult = computeAegisTurretOverdriveMultiplier(turretOverdriveLevel);
    const autoRepairPerSec = computeAegisAutoRepairPerSecond(autoRepairLevel);

    return {
      waveActive,
      rawPct: Math.round(raw * 100),
      effectivePct: Math.round(effective * 100),
      targeting,
      smart: {
        level: smartLevel,
        def: AEGIS_UPGRADE_DEFS.smart_targeting,
        atMax: smartLevel >= AEGIS_UPGRADE_DEFS.smart_targeting.maxLevel,
        cost: smartCost,
        canBuy: canBuy(smartCost),
      },
      encryption: {
        level: encLevel,
        def: AEGIS_UPGRADE_DEFS.encryption,
        atMax: encLevel >= AEGIS_UPGRADE_DEFS.encryption.maxLevel,
        cost: encCost,
        canBuy: canBuy(encCost),
      },
      shieldBoost: {
        level: shieldBoostLevel,
        def: AEGIS_UPGRADE_DEFS.shield_boost,
        atMax: shieldBoostLevel >= AEGIS_UPGRADE_DEFS.shield_boost.maxLevel,
        cost: shieldBoostCost,
        canBuy: canBuy(shieldBoostCost),
        bonus: Math.round((shieldBoostMult - 1) * 100),
      },
      turretOverdrive: {
        level: turretOverdriveLevel,
        def: AEGIS_UPGRADE_DEFS.turret_overdrive,
        atMax: turretOverdriveLevel >= AEGIS_UPGRADE_DEFS.turret_overdrive.maxLevel,
        cost: turretOverdriveCost,
        canBuy: canBuy(turretOverdriveCost),
        bonus: Math.round((turretOverdriveMult - 1) * 100),
      },
      autoRepair: {
        level: autoRepairLevel,
        def: AEGIS_UPGRADE_DEFS.auto_repair,
        atMax: autoRepairLevel >= AEGIS_UPGRADE_DEFS.auto_repair.maxLevel,
        cost: autoRepairCost,
        canBuy: canBuy(autoRepairCost),
        bonus: autoRepairPerSec,
      },
    };
  }, [combat.waveEndsAt, combat.enemies.length, aegis.levels, resources]);

  return (
    <div className="cyber-panel p-2">
      <div className="flex items-center justify-between text-[10px] text-cyber-text-dim mb-1.5">
        <div className="text-cyber-text-dim"><GameIcon icon="🛡️" /> Эгида</div>
        <div className="text-cyber-gray-light">
          Интерф.: {aegisUi.waveActive ? (
            <>
              -{aegisUi.rawPct}% <GameIcon icon="→" /> -{aegisUi.effectivePct}%
            </>
          ) : (
            '—'
          )}
        </div>
      </div>

      <div className="mt-1.5 grid gap-1.5">
        <div className="cyber-panel p-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-cyber-blue font-semibold truncate">{aegisUi.smart.def.name}</div>
              <div className="text-[9px] text-cyber-text-dim mt-0.5">
                Ур.: {aegisUi.smart.level}/{aegisUi.smart.def.maxLevel}
                <span className="text-cyber-gray-light"> · {aegisUi.targeting ? '✓' : '×'}</span>
              </div>
            </div>
            <button
              className="cyber-button text-[10px] py-1 px-2 shrink-0"
              disabled={aegisUi.smart.atMax || !aegisUi.smart.canBuy}
              onClick={() => buyAegisUpgrade('smart_targeting')}
            >
              <IconText>{aegisUi.smart.atMax ? 'МАКС' : '↑'}</IconText>
            </button>
          </div>
        </div>

        <div className="cyber-panel p-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-cyber-blue font-semibold truncate">{aegisUi.encryption.def.name}</div>
              <div className="text-[9px] text-cyber-text-dim mt-0.5">
                Ур.: {aegisUi.encryption.level}/{aegisUi.encryption.def.maxLevel}
              </div>
            </div>
            <button
              className="cyber-button text-[10px] py-1 px-2 shrink-0"
              disabled={aegisUi.encryption.atMax || !aegisUi.encryption.canBuy}
              onClick={() => buyAegisUpgrade('encryption')}
            >
              <IconText>{aegisUi.encryption.atMax ? 'МАКС' : '↑'}</IconText>
            </button>
          </div>
        </div>

        <div className="cyber-panel p-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-cyber-blue font-semibold truncate">{aegisUi.shieldBoost.def.name}</div>
              <div className="text-[9px] text-cyber-text-dim mt-0.5">
                Ур.: {aegisUi.shieldBoost.level}/{aegisUi.shieldBoost.def.maxLevel}
                {aegisUi.shieldBoost.bonus > 0 && (
                  <span className="text-cyber-green"> · +{aegisUi.shieldBoost.bonus}% реген</span>
                )}
              </div>
            </div>
            <button
              className="cyber-button text-[10px] py-1 px-2 shrink-0"
              disabled={aegisUi.shieldBoost.atMax || !aegisUi.shieldBoost.canBuy}
              onClick={() => buyAegisUpgrade('shield_boost')}
            >
              <IconText>{aegisUi.shieldBoost.atMax ? 'МАКС' : '↑'}</IconText>
            </button>
          </div>
        </div>

        <div className="cyber-panel p-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-cyber-blue font-semibold truncate">{aegisUi.turretOverdrive.def.name}</div>
              <div className="text-[9px] text-cyber-text-dim mt-0.5">
                Ур.: {aegisUi.turretOverdrive.level}/{aegisUi.turretOverdrive.def.maxLevel}
                {aegisUi.turretOverdrive.bonus > 0 && (
                  <span className="text-cyber-green"> · +{aegisUi.turretOverdrive.bonus}% урон</span>
                )}
              </div>
            </div>
            <button
              className="cyber-button text-[10px] py-1 px-2 shrink-0"
              disabled={aegisUi.turretOverdrive.atMax || !aegisUi.turretOverdrive.canBuy}
              onClick={() => buyAegisUpgrade('turret_overdrive')}
            >
              <IconText>{aegisUi.turretOverdrive.atMax ? 'МАКС' : '↑'}</IconText>
            </button>
          </div>
        </div>

        <div className="cyber-panel p-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-cyber-blue font-semibold truncate">{aegisUi.autoRepair.def.name}</div>
              <div className="text-[9px] text-cyber-text-dim mt-0.5">
                Ур.: {aegisUi.autoRepair.level}/{aegisUi.autoRepair.def.maxLevel}
                {aegisUi.autoRepair.bonus > 0 && (
                  <span className="text-cyber-green"> · +{aegisUi.autoRepair.bonus.toFixed(1)} HP/с</span>
                )}
              </div>
            </div>
            <button
              className="cyber-button text-[10px] py-1 px-2 shrink-0"
              disabled={aegisUi.autoRepair.atMax || !aegisUi.autoRepair.canBuy}
              onClick={() => buyAegisUpgrade('auto_repair')}
            >
              <IconText>{aegisUi.autoRepair.atMax ? 'МАКС' : '↑'}</IconText>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
