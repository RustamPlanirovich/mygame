/**
 * НАНО-РОЙ (вкладка «Оборона» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жил внутри раздела «Бой» ниже списка врагов. Вынесен без изменений механики: семь мини-систем
 * прокачки были разбросаны по четырём панелям под мифологическими названиями, и игрок не мог
 * ответить, где «вообще всё, что я прокачиваю». Теперь они в одной панели по функции.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { formatNumber } from '../../../core/math/format';
import { computeCombatMultiplier } from '../../../core/constants/progression';
import {
  computeNanoAttackDpsPerSecond,
  computeNanoBoostMultiplier,
  computeNanoRepairHpPerSecond,
} from '../../../core/constants/nanoSwarm';
import { GameIcon } from '../../ui/icons';

export function NanoSwarmSection() {
  const nanoSwarm = useGameStore((s) => s.nanoSwarm);
  const setNanoSwarmAllocation = useGameStore((s) => s.setNanoSwarmAllocation);
  const researchLevels = useGameStore((s) => s.research.levels);
  const qubits = useGameStore((s) => s.meta.qubits);

  const combatMult = useMemo(() => computeCombatMultiplier(researchLevels, qubits), [researchLevels, qubits]);

  const nanoUi = useMemo(() => {
    const attackPct = Math.round((nanoSwarm.allocation.attack ?? 0) * 100);
    const repairPct = Math.round((nanoSwarm.allocation.repair ?? 0) * 100);
    const boostPct = Math.round((nanoSwarm.allocation.boost ?? 0) * 100);

    const total = Math.max(0, nanoSwarm.total);
    const attackDps = computeNanoAttackDpsPerSecond(total, nanoSwarm.allocation.attack ?? 0, combatMult);
    const repairPerSec = computeNanoRepairHpPerSecond(total, nanoSwarm.allocation.repair ?? 0, combatMult);
    const boostMult = computeNanoBoostMultiplier(nanoSwarm.allocation.boost ?? 0);

    return { total, attackPct, repairPct, boostPct, attackDps, repairPerSec, boostMult };
  }, [nanoSwarm.total, nanoSwarm.allocation.attack, nanoSwarm.allocation.repair, nanoSwarm.allocation.boost, combatMult]);

  return (
    <div className="cyber-panel p-2">
      <div className="flex items-center justify-between text-[10px] text-cyber-text-dim mb-1.5">
        <div className="text-cyber-text-dim"><GameIcon icon="🦠" /> Нано-Рой</div>
        <div className="text-cyber-gray-light">Пул: {nanoUi.total}</div>
      </div>

      <div className="mt-1.5 grid gap-1.5">
        <div>
          <div className="flex items-center justify-between text-[10px] text-cyber-text-dim">
            <div><GameIcon icon="🔴" /> Атака</div>
            <div className="text-cyber-gray-light">{nanoUi.attackPct}%</div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={nanoUi.attackPct}
            onChange={(e) => setNanoSwarmAllocation('attack', Number(e.target.value) / 100)}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-[10px] text-cyber-text-dim">
            <div><GameIcon icon="🟢" /> Ремонт</div>
            <div className="text-cyber-gray-light">{nanoUi.repairPct}%</div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={nanoUi.repairPct}
            onChange={(e) => setNanoSwarmAllocation('repair', Number(e.target.value) / 100)}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-[10px] text-cyber-text-dim">
            <div><GameIcon icon="🔵" /> Буст</div>
            <div className="text-cyber-gray-light">{nanoUi.boostPct}%</div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={nanoUi.boostPct}
            onChange={(e) => setNanoSwarmAllocation('boost', Number(e.target.value) / 100)}
            className="w-full"
          />
        </div>
      </div>

      <div className="mt-1.5 text-[10px] text-cyber-gray-light flex gap-2">
        <div>
          Урон: <span className={nanoUi.attackDps.gt(0) ? 'text-cyber-text' : 'text-cyber-gray-light'}>+{formatNumber(nanoUi.attackDps)}</span>
        </div>
        <div>
          Рем.: <span className={nanoUi.repairPerSec.gt(0) ? 'text-cyber-text' : 'text-cyber-gray-light'}>+{formatNumber(nanoUi.repairPerSec)}</span>
        </div>
        <div>
          Буст: <span className={nanoUi.boostMult > 1.001 ? 'text-cyber-text' : 'text-cyber-gray-light'}>x{nanoUi.boostMult.toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
}
