/**
 * НАНО-РОЙ (вкладка «Оборона» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жил внутри раздела «Бой» ниже списка врагов. Вынесен без изменений механики: семь мини-систем
 * прокачки были разбросаны по четырём панелям под мифологическими названиями, и игрок не мог
 * ответить, где «вообще всё, что я прокачиваю». Теперь они в одной панели по функции.
 */

import { useGameStore } from '../../../features/gameStore';
import type { NanoSwarmChannel } from '../../../core/gameTypes';
import { formatNumber } from '../../../core/math/format';
import { computeCombatMultiplier } from '../../../core/constants/progression';
import {
  computeNanoAttackDpsPerSecond,
  computeNanoBoostMultiplier,
  computeNanoRepairHpPerSecond,
} from '../../../core/constants/nanoSwarm';
import { percentUp } from './UpgradeRow';

export function NanoSwarmSection() {
  const { total, allocation } = useGameStore((s) => s.nanoSwarm);
  const allocate = useGameStore((s) => s.setNanoSwarmAllocation);
  const levels = useGameStore((s) => s.research.levels);
  const combat = computeCombatMultiplier(levels);

  // Что даёт доля — у самого ползунка: внизу блока её приходилось искать среди трёх сокращений.
  const channels: { id: NanoSwarmChannel; label: string; gives: string }[] = [
    {
      id: 'attack',
      label: 'Атака',
      gives: `+${formatNumber(computeNanoAttackDpsPerSecond(total, allocation.attack ?? 0, combat))} урона в секунду`,
    },
    {
      id: 'repair',
      label: 'Ремонт',
      gives: `+${formatNumber(computeNanoRepairHpPerSecond(total, allocation.repair ?? 0, combat))} корпуса в секунду`,
    },
    {
      id: 'boost',
      label: 'Заводы',
      gives: `${percentUp(computeNanoBoostMultiplier(allocation.boost ?? 0))} к скорости зданий`,
    },
  ];

  return (
    <section className="space-y-1.5">
      <div>
        <h3 className="text-xs font-semibold text-content-primary">Нано-рой</h3>
        <p className="text-2xs text-content-muted">
          {formatNumber(total)} ботов на три дела. Прибавите одному — остальным достанется меньше.
        </p>
      </div>
      <div className="space-y-2 rounded-md border border-edge bg-surface-2 p-2">
        {channels.map(({ id, label, gives }) => {
          const percent = Math.round((allocation[id] ?? 0) * 100);
          return (
            <label key={id} className="block">
              <span className="flex items-baseline justify-between gap-2 text-2xs">
                <span className="font-semibold text-content-primary">
                  {label} <span className="font-mono font-normal text-content-muted">{percent}%</span>
                </span>
                <span className="text-content-secondary">{gives}</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={percent}
                onChange={(e) => allocate(id, Number(e.target.value) / 100)}
                className="hud-touch w-full"
              />
            </label>
          );
        })}
      </div>
    </section>
  );
}
