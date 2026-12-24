/**
 * АПГРЕЙДЫ ЯДРА (вкладка «Производство» панели «Ядро ИКАРа», Scens/17, §4.5).
 *
 * Жили в «Исследованиях» под деревом технологий — то есть там, куда игрок ходит за
 * технологиями, а не за «+5 % скорости». Механика не менялась.
 */

import { useMemo } from 'react';
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../../features/gameStore';
import { runGridSize } from '../../../core/systems/baseGrid';
import { formatNumber } from '../../../core/math/format';
import type { ResourceType, UpgradeId } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import {
  UPGRADE_DEFS,
  computeBandwidth,
  computeCapsMultiplier,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
  upgradeCost,
} from '../../../core/constants/progression';
import { IconText } from '../../ui/icons';

const ORDER: UpgradeId[] = [
  'kernel_speed',
  'logistics_bandwidth',
  'storage_caps',
  'trade_margin',
  'combat_protocols',
  'sector_expansion',
];

const plus = (multiplier: number) => `+${formatNumber(Math.round((multiplier - 1) * 1000) / 10)}%`;

/**
 * Что даёт уровень — словами и посчитанным числом. Прибавка за уровень правится в «Редакторе игры», а
 * подпись «+5 %/ур.» была написана от руки и после правки врала бы. У поля свои числа — размеры ниже.
 */
const EFFECT: Record<Exclude<UpgradeId, 'sector_expansion'>, { text: string; at: (levels: Record<UpgradeId, number>) => string }> = {
  kernel_speed: { text: 'к скорости всех зданий', at: (l) => plus(computeSpeedMultiplier(l, false)) },
  logistics_bandwidth: {
    text: 'единиц в секунду у автопродажи и закупки',
    at: (l) => formatNumber(computeBandwidth(l)),
  },
  storage_caps: { text: 'к вместимости склада', at: (l) => plus(computeCapsMultiplier(l).toNumber()) },
  trade_margin: { text: 'к выручке от продаж', at: (l) => plus(computeTradeMultiplier(l)) },
  combat_protocols: { text: 'к турелям и ремонту щита', at: (l) => plus(computeCombatMultiplier(l).toNumber()) },
};

export function CoreUpgradesSection() {
  const research = useGameStore((s) => s.research);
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

  const items = ORDER.map((id) => {
    const def = UPGRADE_DEFS[id];
    const level = research.levels[id] ?? 0;
    const cost = Object.entries(upgradeCost(id, level)) as [ResourceType, Decimal][];
    const name = (res: ResourceType) => (res === 'energy' ? '⚡' : RESOURCE_LABEL[res]);
    const missing = cost.filter(([res, amount]) => resources[res].amount.lt(amount));
    return {
      id,
      name: def.name,
      level,
      maxLevel: def.maxLevel,
      atMax: level >= def.maxLevel,
      price: cost.map(([res, amount]) => `${formatNumber(amount)} ${name(res)}`).join(' + '),
      // Чего не хватает и сколько: серая кнопка с ценой заставляла сверять её со складом самому.
      missing: missing
        .map(([res, amount]) => `${formatNumber(amount.sub(resources[res].amount))} ${name(res)}`)
        .join(' и '),
    };
  });

  return (
    <div className="space-y-1.5">
      {items.map(({ id, name, level, maxLevel, atMax, price, missing }) => (
        <div key={id} className="flex items-center gap-3 rounded-md border border-edge bg-surface-2 p-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 text-xs font-semibold text-content-primary">{name}</span>
              <span className="shrink-0 text-2xs text-content-faint">
                ур. {level} из {maxLevel}
              </span>
            </div>
            <div className="mt-0.5 text-2xs text-content-secondary">
              {id === 'sector_expansion' ? (
                <>
                  Поле <Change from={`${gridWidth}×${gridHeight}`} to={atMax ? null : `${sectorNext.width}×${sectorNext.height}`} />
                  {!atMax &&
                    (sectorNext.width === gridWidth && sectorNext.height === gridHeight ? (
                      <span className="text-warning"> · поле уже больше этого уровня</span>
                    ) : (
                      <span className="text-content-faint"> · новые клетки справа и снизу</span>
                    ))}
                </>
              ) : (
                <>
                  <Change
                    from={EFFECT[id].at(research.levels)}
                    to={atMax ? null : EFFECT[id].at({ ...research.levels, [id]: level + 1 })}
                  />{' '}
                  {EFFECT[id].text}
                </>
              )}
            </div>
            {!atMax && missing && (
              <div className="mt-0.5 text-2xs text-warning">
                <IconText>{`Не хватает ${missing}`}</IconText>
              </div>
            )}
          </div>
          {atMax ? (
            <span className="shrink-0 text-2xs text-content-faint">предел</span>
          ) : (
            <button
              type="button"
              className="cyber-button min-w-[104px] shrink-0 px-3 py-1.5 text-xs"
              disabled={missing !== ''}
              onClick={() => buyUpgrade(id)}
            >
              <span className="block">Улучшить</span>
              <span className="block text-2xs opacity-80">
                <IconText>{price}</IconText>
              </span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Change({ from, to }: { from: string; to: string | null }) {
  return (
    <span className="font-mono tabular-nums">
      {from}
      {to !== null && to !== from && (
        <>
          {' → '}
          <span className="text-accent">{to}</span>
        </>
      )}
    </span>
  );
}
