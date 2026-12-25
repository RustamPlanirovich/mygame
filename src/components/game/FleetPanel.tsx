/**
 * РАЗДЕЛ «ФЛОТ» (раскладка — bigplan 73).
 *
 * Свои корабли — раньше верфи: список из пяти чертежей с ценами стоял первым, и до корабля, который надо
 * починить, на телефоне было два экрана прокрутки. Стройка — над всем: заказанный корабль был виден только
 * тому, кто догадался пролистать.
 */
import { useMemo, useState } from 'react';
import { SHIP_DEFINITIONS, calculateShipUpgradeCost } from '../../core/constants/ships';
import type { ResourceType, ShipType } from '../../core/gameTypes';
import { formatNumber, formatPercent } from '../../core/math/format';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import type { Price } from '../../core/systems/baseStock';
import {
  FLEET_BASE_SHARE,
  FLEET_DOCK_REPAIR_PER_MINUTE,
  FLEET_FIRE_SHARE,
  FLEET_FLAGSHIP_BONUS,
  FLEET_RETREAT_SHARE,
  shipEvasion,
} from '../../core/systems/fleetBattle';
import { RETREAT_LABEL } from '../../core/systems/fleetNotices';
import { baseGuardLine, fleetPosts, fleetSummary, shipStatus, shipsInOrder } from '../../core/systems/fleetStatus';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { formatRemaining, progressOf, remainingMs, type Job } from '../../core/systems/jobs';
import { SHIP_REPAIR_SHARE, canPay, costLines, shipRepairCost, type CostLine } from '../../core/systems/shipCost';
import { shortageRows } from '../../core/systems/shortage';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { usePanelFullscreen } from '../../hooks/usePanelFullscreen';
import { EmptyState, Fold, Meter, Switch, Tabs } from '../ui';
import { GameIcon } from '../ui/icons';
import { CostText, Shortage } from './fleet/Cost';
import { ShipCard } from './fleet/ShipCard';

const SHIP_TYPES = Object.keys(SHIP_DEFINITIONS) as ShipType[];

const SHIPYARD = 'fleet-shipyard';

/** Цена с тем, что есть. Читается из снимка стора: подписка на склад перерисовывала бы раздел на каждом шаге. */
function linesOf(price: Price): CostLine[] {
  const { currency, resources } = useGameStore.getState();
  return costLines(price, (id) => (id === 'credits' ? currency.credits : resources[id as ResourceType]?.amount));
}
const shortageOf = (lines: readonly CostLine[]) => shortageRows(lines, useGameStore.getState());

export function FleetPanel() {
  const ships = useGameStore((s) => s.fleet.ships);
  const queue = useGameStore((s) => s.fleet.buildQueue);
  // Прогресс считается из startedAt + duration, а не хранится: без своих часов полоса стояла бы на месте (bigplan 25).
  const now = useNowTicker(1000);
  const phone = usePanelFullscreen();
  const chosen = useUiStore((s) => s.fleetTab);
  const setTab = useUiStore((s) => s.setFleetTab);
  const tab = chosen ?? (ships.length > 0 ? 'ships' : 'build');

  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      {ships.length > 0 && <Summary />}
      {queue.length > 0 && <Queue jobs={queue} now={now} />}
      {phone && (
        <Tabs
          items={[
            { id: 'ships', label: `Корабли ${ships.length}` },
            { id: 'build', label: 'Построить' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {(!phone || tab === 'ships') && <Ships now={now} />}
      {(!phone || tab === 'build') && <Shipyard now={now} />}
      <Fold title="Как это работает">
        <ul className="list-disc space-y-1 pl-4 text-content-secondary">
          <li>Корабль всегда в одном месте и защищает только его: базу, платформу или караван.</li>
          <li>Без поста — резерв: с «Автозащитой» он сам летит туда, где идёт бой, и возвращается.</li>
          <li>
            У базы флот берёт на себя до {formatPercent(FLEET_BASE_SHARE.get(), 0)} волны, у платформы и каравана принимает до{' '}
            {formatPercent(FLEET_FIRE_SHARE.get(), 0)} огня: турели и щиты нужны всегда.
          </li>
          <li>
            В бою корабли теряют прочность и получают опыт. Вне боя чинятся сами: {formatPercent(FLEET_DOCK_REPAIR_PER_MINUTE.get(), 0)} в
            минуту.
          </li>
          <li>
            Мгновенный ремонт платный и берёт за недостающую прочность: корабль на грани гибели — {formatPercent(SHIP_REPAIR_SHARE.get(), 0)}{' '}
            цены постройки.
          </li>
          <li>С караваном корабль уходит на один рейс и возвращается на прежний пост.</li>
          <li>Уклонение — какую долю удара корабль пропускает мимо: истребители получают меньше, тяжёлые корабли — больше.</li>
          <li>Топлива кораблям не нужно: его берут только караваны и автовывоз.</li>
          <li>Опыт — за сбитых врагов, поровну на всех у поста. Быстрее всего он идёт у платформы: у базы врагов сбивают и турели.</li>
        </ul>
      </Fold>
    </div>
  );
}

function Summary() {
  const ships = useGameStore((s) => s.fleet.ships);
  const autoDefend = useGameStore((s) => s.fleet.autoDefend);
  const autoRetreat = useGameStore((s) => s.fleet.autoRetreat !== false);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const caravans = useGameStore((s) => s.intergalacticLogistics.caravans);
  const toggleAutoDefend = useGameStore((s) => s.toggleAutoDefend);
  const toggleAutoRetreat = useGameStore((s) => s.toggleAutoRetreat);
  const damage = useGameStore(
    (s) => aggregatePolicyEffects(s.politics.activePolicies).specials.damage * galaxyEffectsOf(s.proceduralGalaxies.galaxies).fleet,
  );
  const places = useMemo(() => fleetSummary(ships, fleetPosts(platforms, caravans)), [ships, platforms, caravans]);

  return (
    <section className="space-y-1.5 rounded border border-edge p-3">
      <p className="text-sm font-semibold">{places.map(({ name, count }) => `${name}: ${count}`).join(' · ')}</p>
      <p className="text-content-secondary">{baseGuardLine(ships, autoDefend, damage)}</p>
      <Switch checked={autoDefend} onChange={toggleAutoDefend}>
        Автозащита: резерв сам летит туда, где идёт бой
      </Switch>
      <Switch
        checked={autoRetreat}
        onChange={toggleAutoRetreat}
        hint={autoRetreat ? undefined : <span className="text-danger">Выключено: корабли сражаются до гибели, погибший не вернётся</span>}
      >
        {RETREAT_LABEL} при {formatPercent(FLEET_RETREAT_SHARE.get(), 0)} прочности
      </Switch>
    </section>
  );
}

function Queue({ jobs, now }: { jobs: readonly Job[]; now: number }) {
  const cancel = useGameStore((s) => s.cancelShipJob);
  return (
    <section className="space-y-2 rounded border border-info/40 p-3">
      <h3 className="font-semibold">Строится: {jobs.length}</h3>
      {jobs.map((job) => {
        const def = SHIP_DEFINITIONS[job.target as ShipType];
        if (!def) return null;
        return (
          <div key={job.id}>
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">
                {def.name} · ещё {formatRemaining(remainingMs(job, now))}
              </span>
              <button
                type="button"
                className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]"
                onClick={() => cancel(job.id)}
              >
                Отменить
              </button>
            </div>
            <Meter value={progressOf(job, now)} tone="info" className="mt-1" />
          </div>
        );
      })}
      <p className="text-xs text-content-muted">Отмените постройку — ресурсы вернутся на склад.</p>
    </section>
  );
}

function Ships({ now }: { now: number }) {
  const ships = useGameStore((s) => s.fleet.ships);
  const queued = useGameStore((s) => s.fleet.buildQueue.length);
  const autoDefend = useGameStore((s) => s.fleet.autoDefend);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const caravans = useGameStore((s) => s.intergalacticLogistics.caravans);
  const setTab = useUiStore((s) => s.setFleetTab);
  const phone = usePanelFullscreen();
  const posts = useMemo(() => fleetPosts(platforms, caravans), [platforms, caravans]);
  const ordered = useMemo(() => shipsInOrder(ships), [ships]);
  const costs = useMemo(
    () =>
      new Map(
        ships.map((ship) => [
          ship.id,
          { upgrade: linesOf(calculateShipUpgradeCost(ship.type, ship.upgradeLevel) as Price), repair: linesOf(shipRepairCost(ship)) },
        ]),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- склад читаем раз в секунду, см. linesOf
    [ships, now],
  );

  if (ships.length === 0) {
    // Первый корабль уже на верфи — «Флот пуст» рядом с его полосой сбивало с толку.
    if (queued > 0) return null;
    return (
      <EmptyState
        icon={<GameIcon icon="🛸" className="text-2xl" />}
        title="Кораблей пока нет"
        hint="Первый корабль прикроет базу, платформу или караван."
        action={
          phone ? (
            <button type="button" className="btn btn-primary hud-touch" onClick={() => setTab('build')}>
              Построить корабль
            </button>
          ) : undefined
        }
      />
    );
  }
  return (
    <section className="space-y-2">
      {!phone && (
        <h3 className="flex items-baseline justify-between gap-2 font-semibold text-content-secondary">
          Корабли: {ships.length}
          {/* Верфь стоит под карточками: с большим флотом до неё пришлось бы листать. */}
          <button
            type="button"
            className="place-link"
            onClick={() => document.getElementById(SHIPYARD)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            Построить ещё <span aria-hidden="true">▾</span>
          </button>
        </h3>
      )}
      {ordered.map((ship) => (
        <ShipCard
          key={ship.id}
          ship={ship}
          posts={posts}
          status={shipStatus(ship, posts, autoDefend)}
          upgrade={costs.get(ship.id)?.upgrade ?? []}
          repair={costs.get(ship.id)?.repair ?? []}
          shortageOf={shortageOf}
        />
      ))}
    </section>
  );
}

function Shipyard({ now }: { now: number }) {
  const ships = useGameStore((s) => s.fleet.ships);
  const queue = useGameStore((s) => s.fleet.buildQueue);
  const buildShip = useGameStore((s) => s.buildShip);
  const phone = usePanelFullscreen();
  const rows = useMemo(
    () =>
      SHIP_TYPES.map((type) => {
        const lines = linesOf(SHIP_DEFINITIONS[type].buildCost as Price);
        return { type, lines, short: canPay(lines) ? [] : shortageOf(lines) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- склад читаем раз в секунду; после заказа — сразу
    [now, queue],
  );
  /*
   * Где взять недостающее — у одного корабля: одна и та же строка про Оружейный Завод стояла у всех пяти (bigplan 77).
   * Пока не выбрали, — у первого, кому чего-то не хватает: он и самый дешёвый.
   */
  const [asked, setAsked] = useState<ShipType | null>(null);
  const helped = asked ?? rows.find(({ short }) => short.length > 0)?.type;

  return (
    <section id={SHIPYARD} className="space-y-2">
      {!phone && <h3 className="font-semibold text-content-secondary">Построить</h3>}
      {rows.map(({ type, lines, short }) => {
        const def = SHIP_DEFINITIONS[type];
        const owned = ships.filter((ship) => ship.type === type).length;
        const building = queue.filter((job) => job.target === type);
        return (
          <article key={type} className="space-y-1 rounded border border-edge p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-bold">
                  {def.name}
                  {owned > 0 && <span className="font-normal text-content-muted"> · у вас {owned}</span>}
                </h4>
                <p className="text-content-secondary">
                  Прочность {formatNumber(def.baseHp)} · урон {formatNumber(def.baseDps)} · броня {formatNumber(def.baseArmor)} · уклонение{' '}
                  {formatPercent(shipEvasion(def.baseSpeed), 0)}
                </p>
                {type === 'flagship' && (
                  <p className="text-content-secondary">
                    Кораблям на том же посту +{formatPercent(FLEET_FLAGSHIP_BONUS.get(), 0)} урона; два флагмана не складываются
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-primary hud-touch shrink-0 px-3 py-1 text-[0.75rem]"
                disabled={short.length > 0}
                onClick={() => buildShip(type)}
              >
                Построить
              </button>
            </div>
            <p className="text-content-muted">
              <CostText lines={lines} /> · {formatRemaining(def.buildTime)}
            </p>
            {building.length > 0 && (
              <p className="font-semibold text-info">
                Строится: {building.length}, ближайший через {formatRemaining(Math.min(...building.map((job) => remainingMs(job, now))))}
              </p>
            )}
            {short.length > 0 &&
              (type === helped ? (
                <Shortage rows={short} />
              ) : (
                <button type="button" className="place-link" onClick={() => setAsked(type)}>
                  Чего не хватает и где взять <span aria-hidden="true">▾</span>
                </button>
              ))}
          </article>
        );
      })}
    </section>
  );
}
