/** Карточка корабля (раскладка — bigplan 73): где он, в каком состоянии, что с ним можно сделать. */
import { SHIP_DEFINITIONS, getExperienceForLevel } from '../../../core/constants/ships';
import type { Ship } from '../../../core/gameTypes';
import { formatNumber, formatPercent } from '../../../core/math/format';
import { SHIP_SCRAP_REFUND_RATE, scrapShipMessage } from '../../../core/systems/confirmTexts';
import { SHIP_MAX_LEVEL, isDamaged } from '../../../core/systems/fleetBattle';
import type { FleetPost, ShipStatusLine } from '../../../core/systems/fleetStatus';
import { canPay, shipUpgradeGain, type CostLine } from '../../../core/systems/shipCost';
import type { ShortageRow } from '../../../core/systems/shortage';
import { askDestruction } from '../../../features/confirmStore';
import { useGameStore } from '../../../features/gameStore';
import { ActionButton, Fold, Meter } from '../../ui';
import { CostText, Shortage } from './Cost';

const STATUS_CLASS: Record<ShipStatusLine['tone'], string> = {
  reserve: 'text-content-muted',
  post: 'text-accent',
  called: 'text-info',
  dock: 'text-info',
};

interface ShipCardProps {
  ship: Ship;
  posts: readonly FleetPost[];
  status: ShipStatusLine;
  upgrade: readonly CostLine[];
  repair: readonly CostLine[];
  shortageOf: (lines: readonly CostLine[]) => ShortageRow[];
}

export function ShipCard({ ship, posts, status, upgrade, repair, shortageOf }: ShipCardProps) {
  const { upgradeShip, assignShip, repairShip, retreatShip, scrapShip } = useGameStore.getState();
  const def = SHIP_DEFINITIONS[ship.type];
  const health = ship.maxHp.gt(0) ? ship.hp.div(ship.maxHp).toNumber() : 0;
  const maxed = ship.level >= SHIP_MAX_LEVEL;
  const gain = shipUpgradeGain(ship);
  const canUpgrade = canPay(upgrade);
  const canRepair = canPay(repair);

  // Утилизация возвращает 30%: промах стоил корабля (аудит 12.2026, п. 102).
  const askScrap = async () => {
    const agreed = await askDestruction({
      title: `Утилизировать «${ship.name}»?`,
      message: scrapShipMessage(def.buildCost, ship.level + ship.upgradeLevel),
      confirmText: 'Утилизировать',
      type: 'alert',
    });
    if (agreed) scrapShip(ship.id);
  };

  return (
    <article className="space-y-2 rounded border border-edge p-3">
      <header>
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="min-w-0 truncate text-sm font-bold">
            {def.name} · {ship.name}
          </h4>
          <span className="shrink-0 font-mono tabular-nums">
            {formatNumber(ship.hp)} / {formatNumber(ship.maxHp)}
          </span>
        </div>
        <p className={STATUS_CLASS[status.tone]}>{status.text}</p>
      </header>
      <Meter value={health} tone={health > 0.75 ? 'accent' : health > 0.4 ? 'warning' : 'danger'} />
      <p className="text-content-secondary">
        Урон {formatNumber(ship.dps)} · броня {formatNumber(ship.armor)} · скорость {formatPercent(ship.speed, 0)}
      </p>
      <p className="text-content-muted">
        Опыт: уровень {ship.level}
        {maxed ? ', предельный' : ` (${Math.floor(ship.experience)} из ${getExperienceForLevel(ship.level)}, копится в бою)`} · улучшений{' '}
        {ship.upgradeLevel}
      </p>

      <div className="flex flex-wrap items-end gap-1.5">
        <label className="flex min-w-[10rem] flex-1 items-center gap-2">
          <span className="text-content-muted">Пост</span>
          <select
            // Вызванный «Автозащитой» приписан на время боя, а не игроком: в списке он остаётся резервом.
            value={ship.onCall ? '' : ship.assignedTo || ''}
            onChange={(e) => assignShip(ship.id, e.target.value)}
            className="input hud-touch min-w-0 flex-1 py-1 pl-2 text-[0.75rem]"
          >
            <option value="">Резерв</option>
            {posts.map((post) => (
              <option key={post.id} value={post.id}>
                {post.name}
              </option>
            ))}
          </select>
        </label>
        {isDamaged(ship) && ship.status !== 'repairing' && (
          <button type="button" className="btn hud-touch px-2.5 py-1 text-[0.75rem]" onClick={() => retreatShip(ship.id)}>
            В док: чинить даром
          </button>
        )}
      </div>

      {isDamaged(ship) && (
        <div className="space-y-1">
          <ActionButton block onClick={() => repairShip(ship.id)} reason={canRepair ? null : 'Не хватает ресурсов на мгновенный ремонт'}>
            Починить сразу: {formatNumber(ship.hp)} → {formatNumber(ship.maxHp)}
          </ActionButton>
          <p className="text-content-muted">
            <CostText lines={repair} />
          </p>
          {!canRepair && <Shortage rows={shortageOf(repair)} />}
        </div>
      )}

      {/* Цена и «было → станет» — до нажатия, а не после (bigplan 71, Б19). */}
      <Fold
        title="Улучшить"
        note={canUpgrade ? <span className="text-accent">хватает</span> : 'не хватает ресурсов'}
      >
        <div className="space-y-1.5">
          <p className="text-content-secondary">
            Прочность {formatNumber(gain.maxHp.from)} → {formatNumber(gain.maxHp.to)}, урон {formatNumber(gain.dps.from)} →{' '}
            {formatNumber(gain.dps.to)}, броня {formatNumber(gain.armor.from)} → {formatNumber(gain.armor.to)}
          </p>
          <p className="text-content-muted">
            <CostText lines={upgrade} />
          </p>
          {canUpgrade ? (
            <ActionButton tone="primary" onClick={() => upgradeShip(ship.id)}>
              Улучшить корабль
            </ActionButton>
          ) : (
            <Shortage rows={shortageOf(upgrade)} />
          )}
        </div>
      </Fold>
      <Fold title="Ещё">
        <div className="space-y-1">
          <p className="text-content-muted">Вернётся {formatPercent(SHIP_SCRAP_REFUND_RATE, 0)} ресурсов постройки, без кредитов.</p>
          <ActionButton tone="danger" onClick={() => void askScrap()}>
            Утилизировать
          </ActionButton>
        </div>
      </Fold>
    </article>
  );
}
