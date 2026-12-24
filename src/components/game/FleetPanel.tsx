import { useGameStore } from '../../features/gameStore';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { SHIP_DEFINITIONS, calculateShipUpgradeCost, getExperienceForLevel } from '../../core/constants/ships';
import { D, formatNumber, formatPercent } from '../../core/math/format';
import type { ResourceType, Ship, ShipType } from '../../core/gameTypes';
import { Anchor, Award, Heart, LifeBuoy, Shield, Sword, Settings, Trash2, Wrench } from 'lucide-react';
import { GameIcon, IconText, hasGlyph } from '../ui/icons';
import { costIcon, costLabel } from '../../core/i18n/costLabel';
import { formatRemaining, progressOf, remainingMs } from '../../core/systems/jobs';
import { useNowTicker } from '../../hooks/useNowTicker';
import { askDestruction } from '../../features/confirmStore';
import { SHIP_SCRAP_REFUND_RATE, scrapShipMessage } from '../../core/systems/confirmTexts';
import type { Price } from '../../core/systems/baseStock';
import { SHIP_REPAIR_SHARE, canPay, costLines, shipRepairCost, shipUpgradeGain, shortageLines, type CostLine } from '../../core/systems/shipCost';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import {
  FLEET_BASE_SHARE,
  FLEET_DOCK_REPAIR_PER_MINUTE,
  FLEET_FIRE_SHARE,
  FLEET_FLAGSHIP_BONUS,
  FLEET_RETREAT_SHARE,
  SHIP_MAX_LEVEL,
  isDamaged,
} from '../../core/systems/fleetBattle';
import { baseGuardLine, fleetPosts, shipStatus, type FleetPost, type ShipStatusLine } from '../../core/systems/fleetStatus';

const STATUS_CLASS: Record<ShipStatusLine['tone'], string> = {
  reserve: 'text-gray-400',
  post: 'text-green-400',
  called: 'text-cyan-300',
  dock: 'text-blue-400',
};

export function FleetPanel() {
  const ships = useGameStore((s) => s.fleet.ships);
  const autoDefend = useGameStore((s) => s.fleet.autoDefend);
  const autoRetreat = useGameStore((s) => s.fleet.autoRetreat !== false);
  const credits = useGameStore((s) => s.currency.credits);
  const resources = useGameStore((s) => s.resources);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const caravans = useGameStore((s) => s.intergalacticLogistics.caravans);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);

  const buildQueue = useGameStore((s) => s.fleet.buildQueue);
  const buildShip = useGameStore((s) => s.buildShip);
  const cancelShipJob = useGameStore((s) => s.cancelShipJob);

  /*
   * Прогресс очереди вычисляется из startedAt + duration (bigplan.md, пункт 25), то есть
   * состояние во время ожидания не меняется. Без своего источника «сейчас» полоса стояла
   * бы на месте до самого конца. Раз в секунду — постройка идёт десятками секунд.
   */
  const now = useNowTicker(1000);
  const upgradeShip = useGameStore((s) => s.upgradeShip);
  const assignShip = useGameStore((s) => s.assignShip);
  const repairShip = useGameStore((s) => s.repairShip);
  const scrapShip = useGameStore((s) => s.scrapShip);
  const toggleAutoDefend = useGameStore((s) => s.toggleAutoDefend);
  const toggleAutoRetreat = useGameStore((s) => s.toggleAutoRetreat);
  const retreatShip = useGameStore((s) => s.retreatShip);

  const galaxyFleet = useGameStore((s) => galaxyEffectsOf(s.proceduralGalaxies.galaxies).fleet);
  const posts = fleetPosts(platforms, caravans);
  const guardLine = baseGuardLine(ships, autoDefend, aggregatePolicyEffects(activePolicies).specials.damage * galaxyFleet);

  // Утилизация стоит рядом с ремонтом и возвращает 30%: промах стоил корабля (аудит 12.2026, п. 102).
  const confirmScrap = async (ship: Ship) => {
    const agreed = await askDestruction({
      title: `Утилизировать «${ship.name}»?`,
      message: scrapShipMessage(SHIP_DEFINITIONS[ship.type].buildCost, ship.level + ship.upgradeLevel),
      confirmText: 'Утилизировать',
      type: 'alert',
    });
    if (agreed) scrapShip(ship.id);
  };

  /*
   * Цена с тем, что есть на складе, — одна на постройку, улучшение и ремонт: серая карточка без
   * объяснений отправляла игрока искать нехватку по складу самому (bigplan 71, Б19).
   */
  const buildings = useGameStore((s) => s.buildings);
  const researched = useGameStore((s) => s.research.technologies);
  const linesOf = (price: Price): CostLine[] =>
    costLines(price, (id) => (id === 'credits' ? credits : resources[id as ResourceType]?.amount));
  const shortageOf = (lines: readonly CostLine[]) => shortageLines(lines, { buildings, researched });

  const shipsByType = ships.reduce((acc, ship) => {
    if (!acc[ship.type]) acc[ship.type] = [];
    acc[ship.type].push(ship);
    return acc;
  }, {} as Record<ShipType, Ship[]>);

  const totalFleetStats = ships.reduce((acc, ship) => ({
    dps: acc.dps.add(ship.dps),
    hp: acc.hp.add(ship.hp),
    maxHp: acc.maxHp.add(ship.maxHp),
  }), { dps: D(0), hp: D(0), maxHp: D(0) });

  return (
    <div className="p-3 space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white"><GameIcon icon="🚀" /> Флот</h2>
          <p className="text-[10px] text-gray-400">Управление кораблями</p>
        </div>
        <div className="text-right">
          <div className="text-gray-400 text-[10px]">Кораблей:</div>
          <div className="text-base font-bold text-cyan-400">{ships.length}</div>
        </div>
      </div>

      {/* Fleet Stats */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-gradient-to-br from-red-900/30 to-red-800/20 rounded-lg p-2.5 border border-red-700/50">
          <div className="flex items-center gap-1.5 text-red-400 mb-1">
            <Sword size={14} />
            <span className="text-[10px] font-semibold">Общий DPS</span>
          </div>
          <div className="text-lg font-bold text-white">{formatNumber(totalFleetStats.dps)}</div>
        </div>
        <div className="bg-gradient-to-br from-green-900/30 to-green-800/20 rounded-lg p-2.5 border border-green-700/50">
          <div className="flex items-center gap-1.5 text-green-400 mb-1">
            <Heart size={14} />
            <span className="text-[10px] font-semibold">HP</span>
          </div>
          <div className="text-lg font-bold text-white truncate" title={`${formatNumber(totalFleetStats.hp)} / ${formatNumber(totalFleetStats.maxHp)}`}>{formatNumber(totalFleetStats.hp)}</div>
        </div>
        <div className="bg-gradient-to-br from-blue-900/30 to-blue-800/20 rounded-lg p-2.5 border border-blue-700/50">
          <div className="flex items-center gap-1.5 text-blue-400 mb-1">
            <Shield size={14} />
            <span className="text-[10px] font-semibold">Автозащита</span>
          </div>
          <button
            onClick={toggleAutoDefend}
            className={`text-[11px] font-bold px-2 py-0.5 rounded ${
              autoDefend
                ? 'bg-green-600 text-white'
                : 'bg-gray-600 text-gray-300'
            }`}
          >
            {autoDefend ? 'ВКЛ' : 'ВЫКЛ'}
          </button>
        </div>
      </div>

      {/* Что флот делает прямо сейчас: раньше об этом говорила только зелёная кнопка (п. 147). */}
      <div className="rounded-lg border border-gray-700 bg-gray-800/50 p-2.5 text-[11px] text-gray-300">
        <div>
          {guardLine}
        </div>
        <label className="mt-1.5 flex cursor-pointer items-start gap-2">
          <input type="checkbox" checked={autoRetreat} onChange={toggleAutoRetreat} className="mt-0.5" />
          <span>
            Отступать на ремонт при {formatPercent(FLEET_RETREAT_SHARE.get(), 0)} прочности.
            {!autoRetreat && (
              <span className="text-red-300"> Выключено: корабли сражаются до гибели, погибший корабль не вернуть.</span>
            )}
          </span>
        </label>
      </div>

      {/* Build Ships */}
      <div className="bg-gray-800/50 rounded-lg p-3 border border-gray-700">
        <h3 className="text-base font-bold text-white mb-2 flex items-center gap-1.5">
          <Settings size={14} className="text-cyan-400" />
          Постройка кораблей
        </h3>
        <div className="space-y-1.5">
          {(Object.keys(SHIP_DEFINITIONS) as ShipType[]).map((type) => {
            const def = SHIP_DEFINITIONS[type];
            const lines = linesOf(def.buildCost as Price);
            const canAfford = canPay(lines);
            const count = shipsByType[type]?.length || 0;
            
            return (
              <button
                key={type}
                onClick={() => buildShip(type)}
                disabled={!canAfford}
                className={`
                  w-full p-2 rounded-lg border transition-all flex items-center gap-2
                  ${canAfford
                    ? 'border-cyan-600/50 hover:border-cyan-400 bg-cyan-900/20 hover:bg-cyan-800/30'
                    : 'border-gray-700 bg-gray-800/30 cursor-not-allowed'
                  }
                `}
              >
                <span className="text-xl flex-shrink-0"><GameIcon icon={def.icon} /></span>
                <div className="flex-1 text-left min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-sm font-semibold text-white truncate">{def.name}</span>
                    <span className="text-[10px] text-gray-400 flex-shrink-0">×{count}</span>
                  </div>
                  <div className="text-[10px] text-gray-400 truncate"><IconText>{def.description}</IconText></div>
                  <div className="flex gap-2 mt-1 text-[10px] text-gray-300 flex-wrap">
                    <CostRow lines={lines} />
                    {/* Время постройки видно ДО клика: раньше buildTime вообще не работал. */}
                    <span className="whitespace-nowrap text-cyan-300">
                      ⏱ {formatRemaining(def.buildTime)}
                    </span>
                  </div>
                  {!canAfford && <Shortage lines={shortageOf(lines)} />}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Очередь постройки (bigplan.md, пункт 25) */}
      {buildQueue.length > 0 && (
        <div className="bg-gray-800/50 rounded-lg p-3 border border-cyan-800/50">
          <h3 className="text-base font-bold text-white mb-2 flex items-center gap-1.5">
            <Settings size={14} className="text-cyan-400" />
            Строится ({buildQueue.length})
          </h3>
          <div className="space-y-1.5">
            {buildQueue.map((job) => {
              const def = SHIP_DEFINITIONS[job.target as ShipType];
              if (!def) return null;
              const pct = progressOf(job, now) * 100;
              return (
                <div key={job.id} className="rounded-lg border border-gray-700 bg-gray-900/40 p-2">
                  <div className="flex items-center gap-2">
                    <span className="text-lg flex-shrink-0"><GameIcon icon={def.icon} /></span>
                    <span className="flex-1 text-sm font-semibold text-white truncate">{def.name}</span>
                    <span className="text-[10px] text-cyan-300 flex-shrink-0">
                      {formatRemaining(remainingMs(job, now))}
                    </span>
                    <button
                      onClick={() => cancelShipJob(job.id)}
                      title="Отменить постройку с возвратом ресурсов"
                      className="flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-900/40"
                    >
                      Отменить
                    </button>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-gray-700">
                    <div
                      className="h-1.5 rounded-full bg-gradient-to-r from-cyan-500 to-cyan-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ships List */}
      {/* Первый корабль уже на верфи — «Флот пуст, постройте корабль» рядом с его полосой сбивало с толку. */}
      {ships.length === 0 && buildQueue.length === 0 && (
        <div className="bg-gray-800/30 rounded-lg p-6 text-center border border-gray-700">
          <div className="text-3xl mb-2"><GameIcon icon="🛸" /></div>
          <div className="text-gray-400 text-sm mb-1">Флот пуст</div>
          <div className="text-[11px] text-gray-500">
            Постройте первый корабль: он прикроет базу, платформу или караван
          </div>
        </div>
      )}
      {ships.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-base font-bold text-white flex items-center gap-1.5">
            <Anchor size={14} className="text-cyan-400" />
            Корабли ({ships.length})
          </h3>
          {ships.map((ship) => (
            <ShipCard
              key={ship.id}
              ship={ship}
              upgradeLines={linesOf(calculateShipUpgradeCost(ship.type, ship.upgradeLevel) as Price)}
              repairLines={linesOf(shipRepairCost(ship))}
              shortageOf={shortageOf}
              onUpgrade={() => upgradeShip(ship.id)}
              onAssign={(targetId) => assignShip(ship.id, targetId)}
              onRepair={() => repairShip(ship.id)}
              onRetreat={() => retreatShip(ship.id)}
              onScrap={() => void confirmScrap(ship)}
              posts={posts}
              status={shipStatus(ship, posts, autoDefend)}
            />
          ))}
        </div>
      )}

      {/* Info */}
      <div className="bg-blue-900/20 border border-blue-700/50 rounded-lg p-2.5">
        <div className="text-sm text-blue-300">
          <div className="font-semibold mb-1.5 text-[11px]"><GameIcon icon="ℹ️" /> Информация о флоте</div>
          <ul className="space-y-0.5 text-[10px] text-blue-200/80">
            <li>• Корабль всегда в одном месте и защищает только его: базу, платформу или караван</li>
            <li>• Без назначения — резерв: при включённой «Автозащите» летит туда, где идёт бой, и возвращается</li>
            <li>• У базы флот берёт на себя до {formatPercent(FLEET_BASE_SHARE.get(), 0)} волны, у платформы и каравана принимает до {formatPercent(FLEET_FIRE_SHARE.get(), 0)} огня — турели и щиты нужны всегда</li>
            <li>• В бою корабли теряют прочность и получают опыт. Вне боя чинятся сами: {formatPercent(FLEET_DOCK_REPAIR_PER_MINUTE.get(), 0)} в минуту</li>
            <li>• Мгновенный ремонт платный и берёт за недостающую прочность: корабль на грани гибели — {formatPercent(SHIP_REPAIR_SHARE.get(), 0)} цены постройки. Утилизация возвращает {formatPercent(SHIP_SCRAP_REFUND_RATE, 0)} ресурсов</li>
            <li>• С караваном корабль уходит на один рейс, а потом возвращается на прежний пост</li>
            <li>• Флагман даёт кораблям на своём посту +{formatPercent(FLEET_FLAGSHIP_BONUS.get(), 0)} урона; два флагмана не складываются</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Строки цены: чего не хватает — красным и с тем, сколько есть. */
function CostRow({ lines }: { lines: readonly CostLine[] }) {
  return (
    <>
      {lines.map(({ id, need, have, short }) => {
        const icon = costIcon(id);
        return (
          <span key={id} className={`whitespace-nowrap ${short ? 'text-red-400' : ''}`}>
            {hasGlyph(icon) ? (
              <>
                <GameIcon icon={icon} />{' '}
              </>
            ) : null}
            {costLabel(id)}: {short ? `${formatNumber(have)} из ` : ''}{formatNumber(need)}
          </span>
        );
      })}
    </>
  );
}

function Shortage({ lines }: { lines: readonly string[] }) {
  return (
    <div className="mt-1 text-[10px] leading-snug text-amber-300">
      <div>Не хватает:</div>
      {lines.map((line) => (
        <div key={line}>• {line}</div>
      ))}
    </div>
  );
}

interface ShipCardProps {
  ship: Ship;
  upgradeLines: CostLine[];
  repairLines: CostLine[];
  shortageOf: (lines: readonly CostLine[]) => string[];
  onUpgrade: () => void;
  onAssign: (targetId: string) => void;
  onRepair: () => void;
  onRetreat: () => void;
  onScrap: () => void;
  posts: FleetPost[];
  status: ShipStatusLine;
}

function ShipCard({ ship, upgradeLines, repairLines, shortageOf, onUpgrade, onAssign, onRepair, onRetreat, onScrap, posts, status }: ShipCardProps) {
  const def = SHIP_DEFINITIONS[ship.type];
  const hpPercent = ship.hp.div(ship.maxHp).mul(100).toNumber();
  const damaged = isDamaged(ship);
  const maxed = ship.level >= SHIP_MAX_LEVEL;
  const nextLevel = getExperienceForLevel(ship.level);
  const canAffordUpgrade = canPay(upgradeLines);
  const canAffordRepair = canPay(repairLines);
  const gain = shipUpgradeGain(ship);

  return (
    <div className="bg-gradient-to-br from-gray-800/80 to-gray-900/80 rounded-lg p-2.5 border border-gray-700 hover:border-gray-600 transition-all">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-xl flex-shrink-0"><GameIcon icon={def.icon} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-white truncate">{ship.name}</h4>
              <span className="text-[10px] text-gray-400 flex-shrink-0">Ур.{ship.level}{ship.upgradeLevel > 0 && <span className="text-cyan-400">+{ship.upgradeLevel}</span>}</span>
            </div>
            <div className={`text-[10px] ${STATUS_CLASS[status.tone]} font-semibold`}>{status.text}</div>
          </div>
        </div>
        <div className="flex gap-1 flex-shrink-0">
          {damaged && ship.status !== 'repairing' && (
            <button
              onClick={onRetreat}
              className="p-1.5 bg-blue-700 hover:bg-blue-600 text-white rounded transition-all"
              title="Отвести в док: бесплатный ремонт, потом корабль вернётся на свой пост"
            >
              <LifeBuoy size={12} />
            </button>
          )}
          <button
            onClick={onScrap}
            className="p-1.5 bg-red-700 hover:bg-red-600 text-white rounded transition-all"
            title="Утилизировать"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {/* HP Bar */}
      <div className="mb-2">
        <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all ${
              hpPercent > 75
                ? 'bg-green-500'
                : hpPercent > 40
                ? 'bg-yellow-500'
                : 'bg-red-500'
            }`}
            style={{ width: `${hpPercent}%` }}
          />
        </div>
      </div>

      {/* Опыт: он копится только в бою и раньше не менялся никогда */}
      <div className="mb-2" title={maxed ? undefined : 'Опыт дают убитые враги; уровень поднимает урон, прочность и броню'}>
        <div className="mb-0.5 flex justify-between text-[9px] text-gray-400">
          <span>Опыт</span>
          <span>{maxed ? 'предельный уровень' : `${Math.floor(ship.experience)} / ${nextLevel}`}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-gray-700">
          <div
            className="h-full bg-purple-400 transition-all"
            style={{ width: `${maxed ? 100 : Math.min(100, (ship.experience / nextLevel) * 100)}%` }}
          />
        </div>
      </div>

      {/* Stats - inline badges */}
      <div className="flex gap-1.5 mb-2 text-[10px] flex-wrap">
        <span className="bg-gray-700/50 rounded px-1.5 py-0.5 text-white">
          <GameIcon icon="❤️" /> {formatNumber(ship.hp)}/{formatNumber(ship.maxHp)}
        </span>
        <span className="bg-gray-700/50 rounded px-1.5 py-0.5 text-red-400">
          <GameIcon icon="⚔️" /> {formatNumber(ship.dps)}
        </span>
        <span className="bg-gray-700/50 rounded px-1.5 py-0.5 text-orange-400">
          <GameIcon icon="🛡️" /> {formatNumber(ship.armor)}
        </span>
        <span className="bg-gray-700/50 rounded px-1.5 py-0.5 text-cyan-400">
          <GameIcon icon="⚡" /> {(ship.speed * 100).toFixed(0)}%
        </span>
      </div>

      {/* Actions */}
      <div className="flex gap-1.5">
        <button
          onClick={onUpgrade}
          disabled={!canAffordUpgrade}
          className={`
            flex-1 py-1.5 px-2 rounded font-semibold text-[11px] transition-all
            ${canAffordUpgrade
              ? 'bg-cyan-700 hover:bg-cyan-600 text-white'
              : 'bg-gray-700 text-gray-500 cursor-not-allowed'
            }
          `}
        >
          <Award className="inline mr-0.5" size={11} />
          Улучшить
        </button>
        <select
          // Вызванный «Автозащитой» приписан на время боя, а не игроком: в списке он остаётся резервом.
          value={ship.onCall ? '' : ship.assignedTo || ''}
          onChange={(e) => onAssign(e.target.value)}
          className="flex-1 py-1.5 px-2 bg-gray-700 text-white rounded text-[11px]"
        >
          <option value="">Резерв</option>
          {posts.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      {/* Цена и «было → станет» — до нажатия, а не после (bigplan 71, Б19). */}
      <div className="mt-1.5 text-[10px] text-gray-300">
        <div className="text-gray-400">
          Улучшение: прочность {formatNumber(gain.maxHp.from)} → {formatNumber(gain.maxHp.to)}, урон{' '}
          {formatNumber(gain.dps.from)} → {formatNumber(gain.dps.to)}, броня {formatNumber(gain.armor.from)} →{' '}
          {formatNumber(gain.armor.to)}
        </div>
        <div className="flex flex-wrap gap-x-2"><CostRow lines={upgradeLines} /></div>
        {!canAffordUpgrade && <Shortage lines={shortageOf(upgradeLines)} />}
      </div>

      {damaged && (
        <div className="mt-2 border-t border-gray-700 pt-1.5 text-[10px] text-gray-300">
          <div className="flex items-center justify-between gap-2">
            <span className="text-gray-400">
              Ремонт сразу: прочность {formatNumber(ship.hp)} → {formatNumber(ship.maxHp)}
            </span>
            <button
              onClick={onRepair}
              disabled={!canAffordRepair}
              className="flex-shrink-0 rounded bg-green-700 px-2 py-1 text-[11px] font-semibold text-white transition-all hover:bg-green-600 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500"
            >
              <Wrench className="inline mr-0.5" size={11} />
              Отремонтировать
            </button>
          </div>
          <div className="flex flex-wrap gap-x-2"><CostRow lines={repairLines} /></div>
          {!canAffordRepair && <Shortage lines={shortageOf(repairLines)} />}
        </div>
      )}
    </div>
  );
}
