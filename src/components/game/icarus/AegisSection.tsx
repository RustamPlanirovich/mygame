/**
 * ЭГИДА (вкладка «Оборона» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жила в разделе «Бой» ниже Нано-роя. Вынесена без изменений механики — см. NanoSwarmSection.
 */

import { useGameStore } from '../../../features/gameStore';
import type { AegisUpgradeId } from '../../../core/gameTypes';
import {
  AEGIS_UPGRADE_DEFS,
  aegisUpgradeCost,
  computeAegisInterference,
  computeAegisInterferenceMultiplier,
  computeAegisShieldBoostMultiplier,
  computeAegisTurretOverdriveMultiplier,
  computeAegisAutoRepairPerSecond,
} from '../../../core/constants/aegis';
import { CoreUpgradeRow } from './CoreUpgradesSection';
import { Change, UpgradeRow, percentUp, useUpgradePrice } from './UpgradeRow';

const ORDER: AegisUpgradeId[] = ['turret_overdrive', 'shield_boost', 'auto_repair', 'encryption', 'smart_targeting'];

/** Сколько помех снимает «Шифрование»: доля одинакова при любом числе врагов, берём полсотни. */
const mitigation = (level: number) =>
  1 - (1 - computeAegisInterferenceMultiplier(50, level, true)) / computeAegisInterference(50);

const EFFECT: Record<AegisUpgradeId, { text: string; at: ((level: number) => string) | null }> = {
  turret_overdrive: { text: 'к урону турелей', at: (l) => percentUp(computeAegisTurretOverdriveMultiplier(l)) },
  shield_boost: { text: 'к восстановлению щита', at: (l) => percentUp(computeAegisShieldBoostMultiplier(l)) },
  auto_repair: {
    text: 'корпуса в секунду, даже в бою',
    at: (l) => `+${Math.round(computeAegisAutoRepairPerSecond(l) * 10) / 10}`,
  },
  encryption: { text: 'помех, которыми волна замедляет заводы', at: (l) => `−${Math.round(mitigation(l) * 100)}%` },
  smart_targeting: { text: 'Турели и рой бьют самого крепкого врага: меньше выстрелов впустую.', at: null },
};

export function AegisSection() {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold text-content-primary">Эгида</h3>
      <Interference />
      {/* Лежали в «Производстве» среди скорости и склада, и усиливая оборону их не находили (bigplan 77). */}
      <CoreUpgradeRow id="combat_protocols" />
      {ORDER.map((id) => (
        <Row key={id} id={id} />
      ))}
    </section>
  );
}

function Row({ id }: { id: AegisUpgradeId }) {
  const level = useGameStore((s) => s.aegis.levels[id] ?? 0);
  const buy = useGameStore((s) => s.buyAegisUpgrade);
  const { name, maxLevel } = AEGIS_UPGRADE_DEFS[id];
  const { price, missing } = useUpgradePrice(aegisUpgradeCost(id, level));
  const { text, at } = EFFECT[id];
  return (
    // «Эгида: …» в каждом имени повторяла заголовок блока.
    <UpgradeRow name={name.replace(/^Эгида: /, '')} level={level} maxLevel={maxLevel} price={price} missing={missing} onBuy={() => buy(id)}>
      {at && <Change from={at(level)} to={level >= maxLevel ? null : at(level + 1)} />} {text}
    </UpgradeRow>
  );
}

/** Помехи есть только во время волны — вне боя строка с прочерком ничего не сообщала. */
function Interference() {
  const enemies = useGameStore((s) => (s.combat.waveEndsAt > Date.now() ? s.combat.enemies.length : 0));
  const level = useGameStore((s) => s.aegis.levels.encryption ?? 0);
  if (enemies === 0) return null;
  const slowdown = Math.round((1 - computeAegisInterferenceMultiplier(enemies, level, true)) * 100);
  return <div className="text-xs text-warning">Идёт волна: помехи замедляют заводы на {slowdown}%.</div>;
}
