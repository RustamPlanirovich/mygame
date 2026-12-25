/**
 * РАЗДЕЛ «БОЙ» (раскладка — bigplan 73).
 *
 * Первая строка отвечает на единственный вопрос, с которым сюда идут: выдержит ли база следующую волну. Рядом —
 * чем помочь и сколько это даст. Раньше ответ был пятой строкой мелкого текста, а сила врагов, регенерация и
 * прочерки занимали столько же места, сколько он сам, — теперь они в «Подробностях».
 */
import { useMemo, type ReactNode } from 'react';
import { computeAegisInterferenceMultiplier } from '../../core/constants/aegis';
import { EMERGENCY_REPAIR_COST_ENERGY, EMERGENCY_REPAIR_COST_STEEL, EMERGENCY_REPAIR_HP } from '../../core/constants/combatParams';
import { ENEMY_LABEL } from '../../core/constants/labels';
import type { CombatState } from '../../core/gameTypes';
import { plural } from '../../core/i18n/plural';
import { D, formatCountdown, formatMultiplier, formatNumber, formatPercent, formatPrice, formatTime } from '../../core/math/format';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { BASE_SHIELD_ID, BASE_TURRET_ID, defenseWorks } from '../../core/systems/baseDefenseStatus';
import {
  BATTERY_ID,
  currentWaveHeadline,
  defenseStorageHint,
  lastWaveLine,
  threatReason,
  waveHeadline,
  worksLine,
} from '../../core/systems/defenseAdvice';
import { defenseOptions, type DefenseOption } from '../../core/systems/defenseHelp';
import { BASE_POST } from '../../core/systems/fleetBattle';
import { waveGuard } from '../../core/systems/fleetStatus';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { hullOutputMultiplier } from '../../core/systems/hullPenalty';
import { missingOffer } from '../../core/systems/missingGoods';
import { platformBattleContext, platformViews } from '../../core/systems/platformSafety';
import { currentWave, heldPower, nextWave, waveEnergyShare } from '../../core/systems/waveForecast';
import { waveReward } from '../../core/systems/waveThreat';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { showBaseTile } from '../../features/mapNavigation';
import { goToPlatform } from '../../features/platformNavigation';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { ActionButton, Fold, Meter } from '../ui';
import { GameIcon, IconText } from '../ui/icons';
import { BuyMissing } from './BuyMissing';
import { PlaceLink } from './PlaceLink';
import { SendShip } from './platforms/SendShip';

const FORECAST_TONE = { holds: 'text-accent', leaks: 'text-warning', breaks: 'text-danger' } as const;
/** Гибнущая платформа — тем же крупным ответом, что и база: строкой в 12 px под «Выдержит без потерь» её не замечали (bigplan 77). */
const PLATFORM_TONE = { ok: 'text-content-muted', warning: 'text-warning', danger: 'text-base font-bold leading-snug text-danger' } as const;
/** Больше платформ «Бой» не перечисляет: дальше — раздел, где у каждой своя карточка. */
const PLATFORMS_SHOWN = 6;
const ENEMIES_SHOWN = 5;
const ZERO = D(0);

const BLOCK = 'rounded border border-edge p-3';

const shareOf = (part: CombatState['baseHp'], whole: CombatState['baseHp']): number =>
  whole.gt(0) ? Math.max(0, Math.min(1, part.div(whole).toNumber())) : 0;

/** Всё, что считается прогоном волны: раз в секунду по снимку стора, а не по подписке на полсостояния. */
function forecastNow() {
  const state = useGameStore.getState();
  const next = nextWave(state);
  if (!next) return null;
  // Учебную волну сравниваем с учебной: «Выдержит без потерь» стояло над «x1.00 · держит до x0.57» (bigplan 77).
  const held = heldPower(state, next.share);
  return {
    next,
    held,
    heldFull: next.share < 1 ? heldPower(state) : held,
    current: currentWave(state, Date.now()),
    options: defenseOptions(state, held, next.share),
    works: defenseWorks(state.grid, state.combat.nextWaveAt),
    energyShare: waveEnergyShare(state),
    reward: waveReward(next.power, state.prestige.runPeakValuePerSec ?? D(0)),
  };
}

function platformsNow() {
  const { galaxies, buildings, fleet, politics, proceduralGalaxies } = useGameStore.getState();
  if (galaxies.platforms.length === 0) return [];
  const ctx = platformBattleContext(buildings, fleet, politics.activePolicies, proceduralGalaxies.galaxies);
  const rows = platformViews(galaxies.platforms, ctx, Date.now()).map(({ platform, battle, verdict }) => ({
    id: platform.id,
    name: platform.name,
    here: platform.id === galaxies.activePlatformId,
    hull: battle.threat.hullRatio,
    ...verdict,
  }));
  // Гибнущие уже впереди; следом — та, на которой игрок стоит.
  const rank = (row: (typeof rows)[number]) => (row.tone === 'danger' ? 0 : row.here ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b));
}

export function CombatPanel() {
  const combat = useGameStore((s) => s.combat);
  // Отсчёт до волны ведут часы, а не combat: в тишине шаг игры его не меняет (аудит 12.2026, п. 173).
  const now = useNowTicker(1000);
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  const shipCount = useGameStore((s) => s.fleet.ships.length);
  // Нарочно раз в секунду, а не по подписке: см. forecastNow.
  const forecast = useMemo(forecastNow, [now]);
  // Ещё и на переход: иначе «вы здесь» секунду стояло бы не у той.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- состояние читает сама platformsNow
  const platforms = useMemo(platformsNow, [now, activePlatformId, shipCount]);

  const waveActive = combat.waveEndsAt > now;
  // Между врагами карта пустеет на секунды, а волна идёт: «ТИШИНА» посреди атаки была неправдой.
  const underAttack = waveActive || combat.enemies.length > 0;
  /*
   * С платформы сюда приходят спросить о ней, а первым и крупным стоял ответ про базу: «Выдержит без потерь», пока
   * платформа гибла (bigplan 77).
   */
  const platformsFirst = platforms.some((row) => row.here || row.tone === 'danger');
  const platformList = platforms.length > 0 && <PlatformList rows={platforms} />;

  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      {platformsFirst && platformList}
      {forecast ? (
        <Verdict forecast={forecast} now={now} named={platforms.length > 0} />
      ) : (
        <div className={BLOCK}>
          <p className="text-base font-bold text-accent">На этой планете волн нет</p>
          <p className="mt-1 text-content-muted">Базу никто не атакует: турели и щиты здесь не нужны.</p>
        </div>
      )}
      <Hull waveActive={waveActive} underAttack={underAttack} />
      {!platformsFirst && platformList}
      <Details underAttack={underAttack} forecast={forecast} />
    </div>
  );
}

const optionLabel = (option: DefenseOption): string => {
  if (option.kind === 'fleet') return `Корабли к базе (${option.ships.length}): до ${formatMultiplier(option.held)}`;
  const price = option.credits.gt(0) ? ` · ${formatPrice(option.credits)} ₡` : '';
  return `${option.kind === 'turret' ? '+ Турель' : '+ Щит'}: до ${formatMultiplier(option.held)}${price} · ${formatTime(option.seconds)}`;
};

type Forecast = NonNullable<ReturnType<typeof forecastNow>>;

function Verdict({ forecast, now, named }: { forecast: Forecast; now: number; named: boolean }) {
  const combat = useGameStore((s) => s.combat);
  const storageHint = useGameStore(defenseStorageHint);
  const assignShip = useGameStore((s) => s.assignShip);
  const { next, held, heldFull, current, options, works, energyShare, reward } = forecast;

  const broken = combat.baseHp.lte(0);
  const worst = options.every((option) => option.held < next.power);
  const needsHelp = (current ?? next).verdict !== 'holds';
  const starved = energyShare < 0.99;

  const untilWave = Math.max(0, combat.nextWaveAt - now);
  const when = current
    ? current.secondsLeft > 0
      ? `идёт волна · ещё ${formatCountdown(current.secondsLeft * 1000)}`
      : 'волна кончается · летят последние'
    : `следующая волна через ${formatCountdown(untilWave)}`;

  const take = (option: DefenseOption) => {
    if (option.kind === 'fleet') for (const ship of option.ships) assignShip(ship.id, BASE_POST);
    else followGoalLink({ target: { to: 'building', buildingId: option.buildingId } });
  };
  // Всё, что предлагаем строить, встанет только после начала волны.
  const late = !current && options.length > 0 && options.every((o) => o.kind !== 'fleet' && o.seconds * 1000 > untilWave);

  return (
    <section className={BLOCK}>
      <p className="text-content-muted">{named ? `База · ${when}` : when[0].toUpperCase() + when.slice(1)}</p>
      <p className={`text-base font-bold leading-snug ${broken ? 'text-danger' : FORECAST_TONE[(current ?? next).verdict]}`}>
        {broken ? 'Корпус разбит' : current ? currentWaveHeadline(current) : waveHeadline(next)}
      </p>
      <p className="mt-0.5 text-content-secondary">
        {current ? (
          // «Держит до» — о целой волне с начала: посреди боя рядом с ответом про эту волну оно спорило бы с ним.
          <>
            Волна <Times value={current.power} />
            {combat.enemies.length > 0 && ` · врагов на подлёте ${combat.enemies.length}`}
          </>
        ) : next.share < 1 ? (
          <>
            Учебная волна <Times value={next.power} />, врагов {formatPercent(next.share, 0)}: таких оборона держит до <Times value={held} />, полных
            — до <Times value={heldFull} />
          </>
        ) : (
          <>
            Волна <Times value={next.power} /> · оборона держит до <Times value={held} />
          </>
        )}
      </p>
      {works && (
        <p className={`mt-1 ${!current && works.inTime === 0 && needsHelp ? 'text-warning' : 'text-info'}`}>{worksLine(works, now, current !== null)}</p>
      )}

      {starved && (
        <p className="mt-2 text-warning">
          Обороне хватит энергии на {formatPercent(energyShare, 0)} боя: дальше турели и щиты замолчат.{' '}
          <PlaceLink target={{ to: 'section', section: 'power' }}>Энергия</PlaceLink>
        </p>
      )}

      {options.length > 0 && (
        <>
          {(current || late) && (
            <p className="mt-2 text-content-muted">{current ? 'К следующей волне:' : 'К этой волне уже не достроить, к следующей — успеете:'}</p>
          )}
          <div className={`flex flex-wrap gap-1.5 ${current || late ? 'mt-1' : 'mt-2'}`}>
            {options.map((option, i) => (
              <button
                key={option.kind}
                type="button"
                className={`btn hud-touch px-2.5 py-1 text-[0.75rem] ${needsHelp && !broken && i === 0 ? 'btn-primary' : ''}`}
                onClick={() => take(option)}
              >
                {optionLabel(option)}
              </button>
            ))}
          </div>
        </>
      )}
      {!current && needsHelp && options.length > 0 && worst && (
        <p className="mt-1.5 text-content-muted">Одной постройки мало: чтобы отбить {formatMultiplier(next.power)}, нужно несколько.</p>
      )}
      {storageHint && (
        <p className="mt-1.5 text-warning">
          <IconText>{storageHint}</IconText>{' '}
          <PlaceLink target={{ to: 'building', buildingId: BATTERY_ID }}>Поставить</PlaceLink>
        </p>
      )}
      {reward.gt(0) && (
        <p className="mt-2 text-content-muted">
          Награда, если отбить чисто: <b className="text-content-secondary">≈ {formatNumber(reward)} ₡</b>
        </p>
      )}
    </section>
  );
}

const Times = ({ value }: { value: number }) => <b className="font-mono tabular-nums">{formatMultiplier(value)}</b>;

/** Какое здание показали последним: следующее нажатие ведёт к следующему, как в «Зданиях». */
const shownAt = new Map<string, number>();

/** «турелей 3 ▸» — к ним на карту; искать свои турели приходилось через «Здания» и прокрутку (bigplan 77). */
function DefenseCount({ buildingId, label }: { buildingId: string; label: string }) {
  const tiles = useGameStore((s) => s.grid.tiles);
  const jobs = useGameStore((s) => s.grid.tileJobs);
  const stopped = useGameStore((s) => s.grid.tileDisabled);
  // По клеткам базы, а не по счётчику каталога: в него входят и постройки на платформах.
  const standing = useMemo(
    () => Object.keys(tiles).filter((key) => tiles[key] === buildingId && !jobs?.[key] && !stopped?.[key]),
    [tiles, jobs, stopped, buildingId],
  );
  if (standing.length === 0) return <>{label} 0</>;
  return (
    <button
      type="button"
      className="place-link"
      title={standing.length > 1 ? 'Показать на карте. Нажмите ещё раз — покажет следующее' : 'Показать на карте'}
      onClick={() => {
        const at = ((shownAt.get(buildingId) ?? -1) + 1) % standing.length;
        shownAt.set(buildingId, at);
        showBaseTile(standing[at]);
      }}
    >
      {label} {standing.length}
      <span aria-hidden="true"> ▸</span>
    </button>
  );
}

/** Кто из флота встретит волну — вместе с резервом: он в прогнозе есть, а в строке обороны его не было (bigplan 77). */
function GuardLine(): ReactNode {
  const fleet = useGameStore((s) => s.fleet);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const guard = useMemo(
    () => waveGuard(fleet, aggregatePolicyEffects(activePolicies).specials.damage * galaxyEffectsOf(galaxies).fleet),
    [fleet, activePolicies, galaxies],
  );
  if (!guard) return null;
  const { count, called, share } = guard;
  const from = called === 0 ? '' : called === count ? ' из резерва' : `, из них ${called} из резерва`;
  return (
    <>
      {' · '}
      {count} {plural(count, 'корабль', 'корабля', 'кораблей')}
      {from} {plural(count, 'возьмёт', 'возьмут', 'возьмут')} {formatPercent(share, 0)} волны:{' '}
      <PlaceLink target={{ to: 'section', section: 'fleet' }}>Флот</PlaceLink>
    </>
  );
}

function Hull({ waveActive, underAttack }: { waveActive: boolean; underAttack: boolean }) {
  const combat = useGameStore((s) => s.combat);
  const energy = useGameStore((s) => s.resources.energy.amount);
  const steel = useGameStore((s) => s.resources.steel?.amount ?? ZERO);
  const encryption = useGameStore((s) => s.aegis.levels.encryption ?? 0);
  const repair = useGameStore((s) => s.emergencyRepairBase);

  const hull = shareOf(combat.baseHp, combat.baseMaxHp);
  // Та же потеря выпуска, что берёт шаг: предел стоит в редакторе игры.
  const penalty = 1 - hullOutputMultiplier(combat);
  // Враги у базы мешают выпуску, а внизу было написано, что волна бьёт только корпус (bigplan 77).
  const interference = 1 - computeAegisInterferenceMultiplier(combat.enemies.length, encryption, waveActive);
  const regen = combat.baseRegenPerSecond ?? D(0);
  // Те же параметры, что спишет стор.
  const costEnergy = EMERGENCY_REPAIR_COST_ENERGY.dec();
  const costSteel = EMERGENCY_REPAIR_COST_STEEL.dec();
  const lacks = [
    ...(energy.lt(costEnergy) ? [`${formatPrice(costEnergy.sub(energy))} ⚡`] : []),
    ...(steel.lt(costSteel) ? [`стали ${formatPrice(costSteel.sub(steel))}`] : []),
  ];

  // Стальной завод на разбитой базе строить поздно, а купить двадцать штук можно сразу (bigplan 77).
  const steelOffer = hull < 1 && steel.lt(costSteel) ? missingOffer('steel', costSteel, steel, useGameStore.getState()) : null;

  return (
    <section className={`${BLOCK} space-y-2`}>
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="font-semibold text-content-secondary">Корпус базы</span>
          <span className="font-mono tabular-nums">
            {formatNumber(combat.baseHp)} / {formatNumber(combat.baseMaxHp)}
          </span>
        </div>
        <Meter value={hull} tone={hull < 0.25 ? 'danger' : hull < 0.5 ? 'warning' : 'accent'} />
      </div>
      {combat.shieldMaxHp.gt(0) && (
        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="text-content-secondary">Щит</span>
            <span className="font-mono tabular-nums">
              {formatNumber(combat.shieldHp)} / {formatNumber(combat.shieldMaxHp)}
            </span>
          </div>
          <Meter value={shareOf(combat.shieldHp, combat.shieldMaxHp)} tone="info" />
        </div>
      )}
      <p className="text-content-secondary">
        <DefenseCount buildingId={BASE_TURRET_ID} label="Турелей" /> · <DefenseCount buildingId={BASE_SHIELD_ID} label="щитов" />
        <GuardLine />
      </p>
      {hull < 1 && (
        <>
          {penalty > 0.005 && <p className="font-semibold text-danger">Выпуск базы −{formatPercent(penalty, 0)}, пока корпус не починен</p>}
          <p className="text-content-muted">
            {regen.gt(0) ? `Чинится сам: +${formatNumber(regen)} в секунду.` : underAttack ? 'Сам начнёт чиниться после атаки.' : ''}
          </p>
          <ActionButton block tone={hull <= 0 ? 'primary' : 'default'} onClick={repair} reason={lacks.length > 0 ? `Не хватает: ${lacks.join(', ')}` : null}>
            Починить +{formatNumber(EMERGENCY_REPAIR_HP.dec())} · {formatPrice(costEnergy)} <GameIcon icon="⚡" /> и {formatPrice(costSteel)} стали
          </ActionButton>
          {steelOffer && <BuyMissing offer={steelOffer} />}
        </>
      )}
      {interference >= 0.005 ? (
        <p className="text-warning">Выпуск базы −{formatPercent(interference, 0)}, пока враги рядом.</p>
      ) : (
        <p className="text-content-muted">Здания волна не ломает, но с побитым корпусом они работают хуже.</p>
      )}
    </section>
  );
}

function PlatformList({ rows }: { rows: ReturnType<typeof platformsNow> }) {
  const hidden = rows.length - PLATFORMS_SHOWN;
  return (
    <section className={BLOCK}>
      <h3 className="mb-1.5 font-semibold text-content-secondary">Платформы</h3>
      <ul className="divide-y divide-edge">
        {rows.slice(0, PLATFORMS_SHOWN).map((row) => (
          <li key={row.id} className="space-y-1.5 py-1.5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate">
                  <b>{row.name}</b>{' '}
                  <span className="text-content-muted">
                    {row.here && '· вы здесь '}· корпус {formatPercent(row.hull, 0)}
                  </span>
                </p>
                <p className={PLATFORM_TONE[row.tone]}>{row.text}</p>
              </div>
              {!row.here && (
                <button type="button" className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]" onClick={() => goToPlatform(row.id)}>
                  Перейти
                </button>
              )}
            </div>
            {row.tone !== 'ok' && <SendShip platformId={row.id} needed={row.tone === 'danger'} />}
          </li>
        ))}
      </ul>
      <PlaceLink target={{ to: 'section', section: 'platforms' }} className="mt-1.5">
        {hidden > 0 ? `Ещё ${hidden}: все платформы` : 'Починить и улучшить: Платформы'}
      </PlaceLink>
    </section>
  );
}

function Details({ underAttack, forecast }: { underAttack: boolean; forecast: Forecast | null }) {
  const combat = useGameStore((s) => s.combat);
  // Ссылка в закрытое ядро открывала общее меню (bigplan 71).
  const coreOpen = useSectionOpen('demons');
  const openIcarus = useUiStore((s) => s.openIcarus);

  const fire = combat.defenseFireRatio.toNumber();
  const { enemies } = combat;

  return (
    <Fold title="Подробности" note={enemies.length > 0 ? `врагов ${enemies.length}` : undefined}>
      <div className="space-y-2 text-content-secondary">
        {forecast && <p>{threatReason(forecast.next)}</p>}
        {combat.lastWave && <p>{lastWaveLine(combat.lastWave)}</p>}
        {forecast && (
          <p className="text-content-muted">
            «Держит до» — самая сильная волна, которую база отобьёт без потерь при нынешних турелях, запасе энергии и заряде щита.
          </p>
        )}
        {underAttack && (
          <>
            {combat.defenseEnergyNeedPerSecond.gt(0) && (
              <p className={fire < 0.5 ? 'text-danger' : fire < 0.99 ? 'text-warning' : ''}>
                Энергия турелей: {formatNumber(combat.defenseEnergyUsedPerSecond)} из {formatNumber(combat.defenseEnergyNeedPerSecond)} <GameIcon icon="⚡" />/с (
                {formatPercent(fire, 0)})
              </p>
            )}
            {combat.enemyPressurePotentialPerSecond.gt(0) && (
              <p>
                Урон врагов: {formatNumber(combat.enemyPressurePerSecond)}/с, вблизи — {formatNumber(combat.enemyPressurePotentialPerSecond)}/с
              </p>
            )}
            {combat.baseDamageTakenPerSecond.gt(0) && (
              <p className="text-danger">Корпус теряет {formatNumber(combat.baseDamageTakenPerSecond)}/с</p>
            )}
            {combat.shieldMaxHp.gt(0) && (
              <p>
                Щит: +{formatNumber(combat.shieldRegenPerSecond)}/с, поглощает {formatNumber(combat.shieldAbsorbedPerSecond)}/с, берёт{' '}
                {formatNumber(combat.shieldEnergyUsedPerSecond)} из {formatNumber(combat.shieldEnergyNeedPerSecond)} <GameIcon icon="⚡" />/с
              </p>
            )}
          </>
        )}
        {enemies.slice(0, ENEMIES_SHOWN).map((enemy) => (
          <div key={enemy.id}>
            <div className="flex justify-between gap-2">
              <span>{ENEMY_LABEL[enemy.type]}</span>
              <span className="font-mono tabular-nums text-content-muted">
                до базы {formatPercent(Math.max(0, Math.min(1, enemy.distance)), 0)}
              </span>
            </div>
            <Meter value={shareOf(enemy.hp, enemy.maxHp)} tone="info" />
          </div>
        ))}
        {enemies.length > ENEMIES_SHOWN && <p className="text-content-muted">и ещё {enemies.length - ENEMIES_SHOWN}</p>}
        {/* Прокачка живёт в «Ядре ИКАРа» (Scens/17, §4.5): отсюда — одна ссылка, чтобы не искать её в разгар волны. */}
        {coreOpen && (
          <button type="button" className="place-link" onClick={() => openIcarus('defense')}>
            Нано-рой и Эгида: ИКАР → Оборона ▸
          </button>
        )}
      </div>
    </Fold>
  );
}
