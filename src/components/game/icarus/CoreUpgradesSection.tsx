/**
 * АПГРЕЙДЫ ЯДРА (вкладка «Производство» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жили в «Исследованиях» под деревом технологий — то есть там, куда игрок ходит за
 * технологиями, а не за «+5 % скорости». Механика не менялась.
 */

import { useGameStore } from '../../../features/gameStore';
import { runGridSize } from '../../../core/systems/baseGrid';
import { formatNumber } from '../../../core/math/format';
import type { UpgradeId } from '../../../core/gameTypes';
import {
  UPGRADE_DEFS,
  computeBandwidth,
  computeCapsMultiplier,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
  upgradeCost,
} from '../../../core/constants/progression';
import { Change, UpgradeRow, percentUp, useUpgradePrice } from './UpgradeRow';

const ORDER: UpgradeId[] = [
  'kernel_speed',
  'logistics_bandwidth',
  'storage_caps',
  'trade_margin',
  'sector_expansion',
];

type Levels = Record<UpgradeId, number>;

/**
 * Что даёт уровень — словами и посчитанным числом. Прибавка за уровень правится в «Редакторе игры», а
 * подпись «+5 %/ур.» была написана от руки и после правки врала бы. У поля свои числа — FieldSize.
 */
const EFFECT: Record<Exclude<UpgradeId, 'sector_expansion'>, { text: string; at: (levels: Levels) => string }> = {
  kernel_speed: { text: 'к скорости всех зданий', at: (l) => percentUp(computeSpeedMultiplier(l, false)) },
  logistics_bandwidth: {
    text: 'единиц в секунду у автопродажи и закупки',
    at: (l) => formatNumber(computeBandwidth(l)),
  },
  storage_caps: { text: 'к вместимости склада', at: (l) => percentUp(computeCapsMultiplier(l).toNumber()) },
  trade_margin: { text: 'к выручке от продаж', at: (l) => percentUp(computeTradeMultiplier(l)) },
  combat_protocols: { text: 'к турелям и ремонту щита', at: (l) => percentUp(computeCombatMultiplier(l).toNumber()) },
};

export function CoreUpgradesSection() {
  return (
    <div className="space-y-1.5">
      {ORDER.map((id) => (
        <CoreUpgradeRow key={id} id={id} />
      ))}
    </div>
  );
}

/** Одна строка улучшения «Ядра». «Протоколы Обороны» показывает вкладка «Оборона»: они про турели и щит (bigplan 77). */
export function CoreUpgradeRow({ id }: { id: UpgradeId }) {
  const levels = useGameStore((s) => s.research.levels);
  const buyUpgrade = useGameStore((s) => s.buyUpgrade);
  const { name, maxLevel } = UPGRADE_DEFS[id];
  const level = levels[id] ?? 0;
  const atMax = level >= maxLevel;
  const next = { ...levels, [id]: level + 1 };
  const { price, missing } = useUpgradePrice(upgradeCost(id, level));
  return (
    <UpgradeRow name={name} level={level} maxLevel={maxLevel} price={price} missing={missing} onBuy={() => buyUpgrade(id)}>
      {id === 'sector_expansion' ? (
        <FieldSize next={atMax ? null : next} />
      ) : (
        <>
          <Change from={EFFECT[id].at(levels)} to={atMax ? null : EFFECT[id].at(next)} /> {EFFECT[id].text}
        </>
      )}
    </UpgradeRow>
  );
}

/*
 * Размер поля до и после следующего уровня. Расширение — единственный способ изменить поле
 * (раньше ещё был «+» у края карты и самопроизвольный рост при загрузке), поэтому цифры
 * стоят прямо у кнопки: игрок видит, что именно покупает. Поле, выращенное старыми сейвами
 * сверх формулы, не уменьшается — тогда ближайшие уровни честно ничего не добавляют.
 */
function FieldSize({ next }: { next: Levels | null }) {
  const width = useGameStore((s) => s.grid.width);
  const height = useGameStore((s) => s.grid.height);
  const mapId = useGameStore((s) => s.maps.currentMapId);
  const target = next && runGridSize(mapId, next);
  const grows = target !== null && (target.width > width || target.height > height);
  return (
    <>
      Поле{' '}
      <Change
        from={`${width}×${height}`}
        to={target && `${Math.max(width, target.width)}×${Math.max(height, target.height)}`}
      />
      {target &&
        (grows ? (
          <span className="text-content-faint"> · новые клетки справа и снизу</span>
        ) : (
          <span className="text-warning"> · поле уже больше этого уровня</span>
        ))}
    </>
  );
}
