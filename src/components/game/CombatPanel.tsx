/**
 * РАЗДЕЛ «БОЙ» (раскладка — bigplan 73).
 *
 * Первая строка отвечает на единственный вопрос, с которым сюда идут: выдержит ли база следующую волну. Рядом —
 * чем помочь и сколько это даст. Раньше ответ был пятой строкой мелкого текста, а сила врагов, регенерация и
 * прочерки занимали столько же места, сколько он сам, — теперь они в «Подробностях».
 */
import { useMemo } from 'react';
import { EMERGENCY_REPAIR_COST_ENERGY, EMERGENCY_REPAIR_COST_STEEL, EMERGENCY_REPAIR_HP } from '../../core/constants/combatParams';
import { ENEMY_LABEL } from '../../core/constants/labels';
import type { CombatState } from '../../core/gameTypes';
import { D, formatCountdown, formatMultiplier, formatNumber, formatPercent } from '../../core/math/format';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { BASE_SHIELD_ID, BASE_TURRET_ID, countBaseDefense } from '../../core/systems/baseDefenseStatus';
import {
  BATTERY_ID,
  currentWaveHeadline,
  defenseStorageHint,
  lastWaveLine,
  threatReason,
  waveHeadline,
} from '../../core/systems/defenseAdvice';
import { defenseOptions, type DefenseOption } from '../../core/systems/defenseHelp';
import { BASE_POST } from '../../core/systems/fleetBattle';
import { baseGuard } from '../../core/systems/fleetStatus';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { hullOutputMultiplier } from '../../core/systems/hullPenalty';
import { platformBattleContext, platformViews } from '../../core/systems/platformSafety';
import { currentWave, heldPower, nextWave, waveEnergyShare } from '../../core/systems/waveForecast';
import { waveReward } from '../../core/systems/waveThreat';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { goToPlatform } from '../../features/platformNavigation';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { ActionButton, Fold, Meter } from '../ui';
import { IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

const FORECAST_TONE = { holds: 'text-accent', leaks: 'text-warning', breaks: 'text-danger' } as const;
const PLATFORM_TONE = { ok: 'text-content-muted', warning: 'text-warning', danger: 'text-danger' } as const;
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
  const held = heldPower(state);
  return {
    next,
    held,
    current: currentWave(state, Date.now()),
    options: defenseOptions(state, held),
    energyShare: waveEnergyShare(state),
    reward: waveReward(next.power, state.prestige.runPeakValuePerSec ?? D(0)),
  };
}

function platformsNow() {
  const { galaxies, buildings, fleet, politics, proceduralGalaxies } = useGameStore.getState();
  if (galaxies.platforms.length === 0) return [];
  const ctx = platformBattleContext(buildings, fleet.ships, politics.activePolicies, proceduralGalaxies.galaxies);
  return platformViews(galaxies.platforms, ctx, Date.now()).map(({ platform, battle, verdict }) => ({
    id: platform.id,
    name: platform.name,
    hull: battle.threat.hullRatio,
    ...verdict,
  }));
}

export function CombatPanel() {
  const combat = useGameStore((s) => s.combat);
  // Отсчёт до волны ведут часы, а не combat: в тишине шаг игры его не меняет (аудит 12.2026, п. 173).
  const now = useNowTicker(1000);
  // Нарочно раз в секунду, а не по подписке: см. forecastNow.
  const forecast = useMemo(forecastNow, [now]);
  const platforms = useMemo(platformsNow, [now]);

  const waveActive = combat.waveEndsAt > now;
  // Между врагами карта пустеет на секунды, а волна идёт: «ТИШИНА» посреди атаки была неправдой.
  const underAttack = waveActive || combat.enemies.length > 0;

  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      {forecast ? (
        <Verdict forecast={forecast} now={now} />
      ) : (
        <div className={BLOCK}>
          <p className="text-base font-bold text-accent">На этой планете волн нет</p>
          <p className="mt-1 text-content-muted">Базу никто не атакует: турели и щиты здесь не нужны.</p>
        </div>
      )}
      <Hull underAttack={underAttack} />
      {platforms.length > 0 && <PlatformList rows={platforms} />}
      <Details underAttack={underAttack} forecast={forecast} />
    </div>
  );
}

const optionLabel = (option: DefenseOption): string =>
  option.kind === 'fleet' ? `Корабли к базе (${option.ships.length})` : option.kind === 'turret' ? '+ Турель' : '+ Щит';

type Forecast = NonNullable<ReturnType<typeof forecastNow>>;

function Verdict({ forecast, now }: { forecast: Forecast; now: number }) {
  const combat = useGameStore((s) => s.combat);
  const storageHint = useGameStore(defenseStorageHint);
  const assignShip = useGameStore((s) => s.assignShip);
  const { next, held, current, options, energyShare, reward } = forecast;

  const broken = combat.baseHp.lte(0);
  const worst = options.every((option) => option.held < next.power);
  const needsHelp = current ? !current.holds : next.verdict !== 'holds';
  const starved = energyShare < 0.99;

  const when = current
    ? current.secondsLeft > 0
      ? `Идёт волна · ещё ${formatCountdown(current.secondsLeft * 1000)}`
      : 'Волна кончается · летят последние'
    : `Следующая волна через ${formatCountdown(Math.max(0, combat.nextWaveAt - now))}`;

  const take = (option: DefenseOption) => {
    if (option.kind === 'fleet') for (const ship of option.ships) assignShip(ship.id, BASE_POST);
    else followGoalLink({ target: { to: 'building', buildingId: option.buildingId } });
  };

  return (
    <section className={BLOCK}>
      <p className="text-content-muted">{when}</p>
      <p
        className={`text-base font-bold leading-snug ${
          broken ? 'text-danger' : current ? FORECAST_TONE[current.holds ? 'holds' : 'breaks'] : FORECAST_TONE[next.verdict]
        }`}
      >
        {broken ? 'Корпус разбит' : current ? currentWaveHeadline(current) : waveHeadline(next)}
      </p>
      <p className="mt-0.5 text-content-secondary">
        {next.share < 1 ? 'Учебная волна' : 'Волна'} <b className="font-mono tabular-nums">{formatMultiplier(next.power)}</b> · оборона держит до{' '}
        <b className="font-mono tabular-nums">{formatMultiplier(held)}</b>
      </p>

      {starved && (
        <p className="mt-2 text-warning">
          Обороне хватит энергии на {formatPercent(energyShare, 0)} боя: дальше турели и щиты замолчат.{' '}
          <PlaceLink target={{ to: 'section', section: 'power' }}>Энергия</PlaceLink>
        </p>
      )}

      {options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {options.map((option, i) => (
            <button
              key={option.kind}
              type="button"
              className={`btn hud-touch px-2.5 py-1 text-[0.75rem] ${needsHelp && !broken && i === 0 ? 'btn-primary' : ''}`}
              onClick={() => take(option)}
            >
              {optionLabel(option)}: до {formatMultiplier(option.held)}
            </button>
          ))}
        </div>
      )}
      {needsHelp && options.length > 0 && worst && (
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

function Hull({ underAttack }: { underAttack: boolean }) {
  const combat = useGameStore((s) => s.combat);
  const energy = useGameStore((s) => s.resources.energy.amount);
  const steel = useGameStore((s) => s.resources.steel?.amount ?? ZERO);
  const tiles = useGameStore((s) => s.grid.tiles);
  const tileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const tileJobs = useGameStore((s) => s.grid.tileJobs);
  const ships = useGameStore((s) => s.fleet.ships);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const repair = useGameStore((s) => s.emergencyRepairBase);

  /*
   * По клеткам базы, а не по счётчику каталога: постройка на платформе увеличивает тот же счётчик, и раздел
   * показывал стволы, которых на базе нет.
   */
  const defense = useMemo(() => {
    const counts = countBaseDefense(tiles, tileDisabled, tileJobs);
    const of = (id: string) => counts.find((c) => c.id === id)?.count ?? 0;
    return { turrets: of(BASE_TURRET_ID), shields: of(BASE_SHIELD_ID) };
  }, [tiles, tileDisabled, tileJobs]);
  const guard = useMemo(
    () => baseGuard(ships, aggregatePolicyEffects(activePolicies).specials.damage * galaxyEffectsOf(galaxies).fleet),
    [ships, activePolicies, galaxies],
  );

  const hull = shareOf(combat.baseHp, combat.baseMaxHp);
  // Та же потеря выпуска, что берёт шаг: предел стоит в редакторе игры.
  const penalty = 1 - hullOutputMultiplier(combat);
  const regen = combat.baseRegenPerSecond ?? D(0);
  // Те же параметры, что спишет стор.
  const costEnergy = EMERGENCY_REPAIR_COST_ENERGY.dec();
  const costSteel = EMERGENCY_REPAIR_COST_STEEL.dec();
  const lacks = [
    ...(energy.lt(costEnergy) ? [`${formatNumber(costEnergy.sub(energy))} ⚡`] : []),
    ...(steel.lt(costSteel) ? [`стали ${formatNumber(costSteel.sub(steel))}`] : []),
  ];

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
        Турелей {defense.turrets} · щитов {defense.shields}
        {guard && ` · кораблей ${guard.count} (берут ${formatPercent(guard.share, 0)} волны)`}
      </p>
      {hull < 1 && (
        <>
          {penalty > 0.005 && <p className="font-semibold text-danger">Выпуск базы −{formatPercent(penalty, 0)}, пока корпус не починен</p>}
          <p className="text-content-muted">
            {regen.gt(0) ? `Чинится сам: +${formatNumber(regen)} в секунду.` : underAttack ? 'Сам начнёт чиниться после атаки.' : ''}
          </p>
          <ActionButton block tone={hull <= 0 ? 'primary' : 'default'} onClick={repair} reason={lacks.length > 0 ? `Не хватает: ${lacks.join(', ')}` : null}>
            Починить +{formatNumber(EMERGENCY_REPAIR_HP.dec())} · {formatNumber(costEnergy)} ⚡ и {formatNumber(costSteel)} стали
          </ActionButton>
        </>
      )}
      <p className="text-content-muted">Волна бьёт только корпус: здания целы, но с побитым корпусом работают хуже.</p>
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
          <li key={row.id} className="flex items-center gap-2 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate">
                <b>{row.name}</b> <span className="text-content-muted">· корпус {formatPercent(row.hull, 0)}</span>
              </p>
              <p className={PLATFORM_TONE[row.tone]}>{row.text}</p>
            </div>
            <button type="button" className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]" onClick={() => goToPlatform(row.id)}>
              Перейти
            </button>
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
                Энергия турелей: {formatNumber(combat.defenseEnergyUsedPerSecond)} из {formatNumber(combat.defenseEnergyNeedPerSecond)} ⚡/с (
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
                {formatNumber(combat.shieldEnergyUsedPerSecond)} из {formatNumber(combat.shieldEnergyNeedPerSecond)} ⚡/с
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
