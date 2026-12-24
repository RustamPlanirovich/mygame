import { useMemo } from 'react';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { useGameStore } from '../../features/gameStore';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { formatCountdown, formatMultiplier, formatNumber, formatPercent, D } from '../../core/math/format.ts';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { baseGuard } from '../../core/systems/fleetStatus';
import { EMERGENCY_REPAIR_COST_ENERGY, EMERGENCY_REPAIR_COST_STEEL, EMERGENCY_REPAIR_HP } from '../../core/constants/combatParams';
import { hullOutputMultiplier } from '../../core/systems/hullPenalty';
import { ENEMY_LABEL } from '../../core/constants/labels';
import { ShieldAlert } from 'lucide-react';
import { BASE_TURRET_ID, countBaseDefense } from '../../core/systems/baseDefenseStatus';
import { currentWaveVerdict, defenseStorageHint, lastWaveLine, threatReason, waveVerdict } from '../../core/systems/defenseAdvice';
import { currentWave, heldPower, nextWave } from '../../core/systems/waveForecast';
import { chapterPrestigeOf, isBuildCategoryOpen } from '../../core/constants/chapters';
import { GameIcon, IconText } from '../ui/icons';

const FORECAST_TONE = { holds: 'text-cyber-green', leaks: 'text-yellow-400', breaks: 'text-cyber-red' } as const;

export function CombatPanel() {
  const combat = useGameStore((s) => s.combat);
  // Ссылка в закрытое ядро открывала общее меню (bigplan 71).
  const coreOpen = useSectionOpen('demons');
  const tiles = useGameStore((s) => s.grid.tiles);
  const tileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const tileJobs = useGameStore((s) => s.grid.tileJobs);
  const energy = useGameStore((s) => s.resources.energy.amount);
  const steel = useGameStore((s) => s.resources.steel?.amount ?? D(0));
  const emergencyRepairBase = useGameStore((s) => s.emergencyRepairBase);
  const openIcarus = useUiStore((s) => s.openIcarus);
  const storageHint = useGameStore(defenseStorageHint);
  const ships = useGameStore((s) => s.fleet.ships);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const guard = useMemo(
    () => baseGuard(ships, aggregatePolicyEffects(activePolicies).specials.damage * galaxyEffectsOf(galaxies).fleet),
    [ships, activePolicies, galaxies],
  );
  // Отсчёт до волны ведут часы, а не combat: в тишине шаг игры его не меняет (аудит 12.2026, п. 173).
  const now = useNowTicker(1000);
  /*
   * Следующая волна и предел обороны (bigplan 72). Раз в секунду по снимку стора: расчёт читает полсостояния,
   * и подписка на каждое поле перерисовывала бы раздел на каждом шаге игры.
   */
  const forecast = useMemo(() => {
    const state = useGameStore.getState();
    const next = nextWave(state);
    return next && { next, held: heldPower(state), current: currentWave(state, Date.now()) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [now]);

  // Те же параметры, что спишет стор: с числами в коде правка из редактора меняла цену, но не подпись.
  const REPAIR_COST_ENERGY = EMERGENCY_REPAIR_COST_ENERGY.dec();
  const REPAIR_COST_STEEL = EMERGENCY_REPAIR_COST_STEEL.dec();
  const REPAIR_HP = EMERGENCY_REPAIR_HP.dec();

  /*
   * Турели считаем по клеткам базы, а не по счётчику каталога: постройка на орбитальной
   * платформе увеличивает тот же счётчик, и раздел «Оборона» показывал стволы, которых на
   * базе нет (см. core/systems/baseDefenseStatus.countBaseDefense).
   */
  const turretCount = useMemo(
    () => countBaseDefense(tiles, tileDisabled, tileJobs).find((b) => b.id === BASE_TURRET_ID)?.count ?? 0,
    [tiles, tileDisabled, tileJobs],
  );

  const { basePct, secondsToNextWave, secondsToWaveEnd, waveActive, baseRegen, baseDamagePenalty, canRepair, needsRepair } = useMemo(() => {
    const basePctRaw = combat.baseMaxHp.gt(0) ? combat.baseHp.div(combat.baseMaxHp) : combat.baseHp;
    const basePct = Math.max(0, Math.min(1, Number(basePctRaw.toString())));

    const waveActive = combat.waveEndsAt > now;
    const secondsToWaveEnd = waveActive ? Math.ceil((combat.waveEndsAt - now) / 1000) : 0;

    const secondsToNextWave = combat.nextWaveAt > now ? Math.ceil((combat.nextWaveAt - now) / 1000) : 0;

    // Base regen info
    const baseRegen = combat.baseRegenPerSecond ?? D(0);
    
    // Та же потеря выпуска, что берёт шаг: предел стоит в редакторе игры, а не «50» (bigplan 71).
    const baseDamagePenalty = Math.round((1 - hullOutputMultiplier(combat)) * 100);
    
    // Can afford repair?
    const canRepair = energy.gte(REPAIR_COST_ENERGY) && steel.gte(REPAIR_COST_STEEL);
    const needsRepair = combat.baseHp.lt(combat.baseMaxHp);

    return { basePct, secondsToNextWave, secondsToWaveEnd, waveActive, baseRegen, baseDamagePenalty, canRepair, needsRepair };
  }, [combat.baseHp, combat.baseMaxHp, combat.nextWaveAt, combat.waveEndsAt, combat.enemies.length, combat.baseRegenPerSecond, energy, steel, now]);

  // Между врагами карта пустеет на секунды, а волна идёт: «ТИШИНА» посреди атаки была неправдой (bigplan 73).
  const underAttack = waveActive || combat.enemies.length > 0;
  const status = combat.baseHp.lte(0) ? 'ОФФЛАЙН' : underAttack ? 'АТАКА' : 'ТИШИНА';
  const statusTime = waveActive
    ? `ещё ${formatCountdown(secondsToWaveEnd * 1000)}`
    : underAttack
      ? 'летят последние'
      : forecast
        ? `волна через ${formatCountdown(secondsToNextWave * 1000)}`
        : 'на этой карте волн нет';

  const turretState =
    turretCount === 0
      ? 'нечем стрелять'
      : combat.enemies.length === 0 || combat.baseHp.lte(0)
        ? 'ждут врага'
        : energy.gt(0)
          ? 'ведут огонь'
          : 'молчат без энергии';

  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  const openPanel = useUiStore((s) => s.open);
  // Пока вкладка «Оборона» закрыта целями главы, кнопка вела бы в каталог без турели.
  const turretsOpen = useGameStore((s) => isBuildCategoryOpen('defense', chapterPrestigeOf(s), s.scenario));
  const wantsTurret = turretsOpen && forecast !== null && forecast.next.verdict !== 'holds';

  const defenseNeed = combat.defenseEnergyNeedPerSecond;
  const defenseUsed = combat.defenseEnergyUsedPerSecond;
  const defenseRatio = Math.max(0, Math.min(1, Number(combat.defenseFireRatio.toString())));
  const baseDmg = combat.baseDamageTakenPerSecond;

  const shieldPct = useMemo(() => {
    const raw = combat.shieldMaxHp.gt(0) ? combat.shieldHp.div(combat.shieldMaxHp) : combat.shieldHp;
    return Math.max(0, Math.min(1, Number(raw.toString())));
  }, [combat.shieldHp, combat.shieldMaxHp]);

  const shieldNeed = combat.shieldEnergyNeedPerSecond;
  const shieldUsed = combat.shieldEnergyUsedPerSecond;
  const shieldRegen = combat.shieldRegenPerSecond;
  const shieldAbsorb = combat.shieldAbsorbedPerSecond;

  const pressure = combat.enemyPressurePerSecond;
  const pressurePotential = combat.enemyPressurePotentialPerSecond;


  return (
    <div className="p-3 border-b border-cyber-gray">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg text-cyber-green uppercase tracking-wide flex items-center gap-1.5">
          <ShieldAlert size={16} className="text-cyber-green" />
          <span>Угроза</span>
        </h2>
        <div className="text-[10px] text-cyber-text-dim">
          <span className="text-cyber-text font-semibold">{status}</span>
          <span className="tabular-nums text-cyber-text-dim"> · {statusTime}</span>
        </div>
      </div>

      <div className="cyber-panel p-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className={`text-sm font-semibold ${basePct < 0.25 ? 'text-cyber-red' : basePct < 0.5 ? 'text-yellow-400' : 'text-cyber-blue'}`}>
              База {basePct < 0.25 ? '⚠️' : ''}
            </div>
            <div className="text-[10px] text-cyber-text-dim">
              {formatNumber(combat.baseHp)} / {formatNumber(combat.baseMaxHp)}
            </div>
          </div>
          <div className="text-[10px] text-cyber-text-dim text-right">
            <div>Враги: <span className="text-cyber-text">{combat.enemies.length}</span></div>
            <div>Турели: <span className="text-cyber-text">{turretCount}</span> · {turretState}</div>
            {guard && (
              <div title="Какую часть врагов волны корабли на посту у базы берут на себя">
                Флот: <span className="text-cyber-text">{guard.count}</span> · {formatPercent(guard.share, 0)} волны
              </div>
            )}
          </div>
        </div>

        {/* Почему следующая волна такая и хватит ли на неё обороны — до атаки, а не после пробоины. */}
        {forecast && (
          <div className="mt-2 rounded border border-cyber-gray/40 px-2 py-1.5 text-[10px] text-cyber-text-dim">
            <div className="flex items-baseline justify-between gap-2">
              <span>
                {forecast.current ? 'Эта волна' : 'Следующая волна'}:{' '}
                <span className="font-semibold text-cyber-text">сила {formatMultiplier(forecast.next.power)}</span>
              </span>
              <span title="Самая сильная волна, которую база отобьёт без потерь при нынешнем накопителе и заряде щита">
                оборона держит до <span className="text-cyber-text">{formatMultiplier(forecast.held)}</span>
              </span>
            </div>
            {forecast.current ? (
              <div className={FORECAST_TONE[forecast.current.holds ? 'holds' : 'breaks']}>
                {currentWaveVerdict(forecast.current)}
              </div>
            ) : (
              <>
                <div className={FORECAST_TONE[forecast.next.verdict]}>{waveVerdict(forecast.next)}</div>
                <div className="mt-0.5">{threatReason(forecast.next)}</div>
              </>
            )}
            {combat.lastWave && <div className="mt-0.5">{lastWaveLine(combat.lastWave)}</div>}
            {wantsTurret && (
              <button
                type="button"
                className="btn-primary btn-xs mt-1.5 w-full"
                onClick={() => {
                  setUiPrefs({ buildPanel: { category: 'defense' } });
                  openPanel('build');
                }}
              >
                Поставить турель
              </button>
            )}
          </div>
        )}

        {/* Warning and penalties when base is damaged */}
        {baseDamagePenalty > 0 && (
          <div className="mt-1.5 text-[10px] bg-cyber-red/20 border border-cyber-red/40 rounded px-2 py-1">
            <div className="text-cyber-red font-semibold">
              <GameIcon icon="⚠️" /> База повреждена — производство -{baseDamagePenalty}%
            </div>
            {baseRegen.gt(0) && (
              <div className="text-cyber-text-dim mt-0.5">
                <GameIcon icon="🔧" /> Регенерация: +{formatNumber(baseRegen)} HP/с
              </div>
            )}
            {!baseRegen.gt(0) && combat.enemies.length > 0 && (
              <div className="text-cyber-text-dim mt-0.5">
                <GameIcon icon="⏳" /> Регенерация начнётся после окончания атаки
              </div>
            )}
          </div>
        )}

        {/* Emergency repair button */}
        {needsRepair && (
          <div className="mt-2">
            <button
              className={`w-full cyber-button text-[10px] py-1.5 px-2 ${
                canRepair ? 'bg-cyber-green/20 border-cyber-green hover:bg-cyber-green/30' : 'opacity-50 cursor-not-allowed'
              }`}
              disabled={!canRepair}
              onClick={() => emergencyRepairBase()}
              title={`Восстанавливает +${formatNumber(REPAIR_HP)} HP базы. Стоимость: ${formatNumber(REPAIR_COST_ENERGY)}⚡ + ${formatNumber(REPAIR_COST_STEEL)} стали`}
            >
              <GameIcon icon="🔧" /> Экстренный ремонт (+{formatNumber(REPAIR_HP)} HP) — {formatNumber(REPAIR_COST_ENERGY)}<GameIcon icon="⚡" /> + {formatNumber(REPAIR_COST_STEEL)} <GameIcon icon="🔩" />
            </button>
          </div>
        )}

        <div className="mt-1.5 text-[10px] text-cyber-text-dim flex flex-wrap gap-x-2 gap-y-0.5">
          {defenseNeed.gt(0) ? (
            <div>
              Оборона: <span className={defenseRatio < 0.5 ? 'text-cyber-red' : defenseRatio < 0.99 ? 'text-cyber-blue' : 'text-cyber-text'}>
                {formatNumber(defenseUsed)}<GameIcon icon="⚡" />
              </span>
              <span className="text-cyber-gray-light">/{formatNumber(defenseNeed)}</span>
              <span className="text-cyber-gray-light"> ({Math.round(defenseRatio * 100)}%)</span>
            </div>
          ) : (
            <div>Оборона: <span className="text-cyber-gray-light">—</span></div>
          )}

          {combat.enemies.length > 0 ? (
            <div>
              Давление: <span className="text-cyber-text">{formatNumber(pressure)}/с</span>
              {/* Потенциал — суммарный DPS всех живых врагов, т.е. сколько станет,
                  когда они все дойдут до базы. Считался и сохранялся, но не показывался. */}
              {pressurePotential.gt(pressure) ? (
                <span className="text-cyber-gray-light"> (потенциал {formatNumber(pressurePotential)}/с)</span>
              ) : null}
            </div>
          ) : null}

          {baseDmg.gt(0) ? (
            <div>
              Урон: <span className="text-cyber-red">-{formatNumber(baseDmg)}/с</span>
            </div>
          ) : null}
        </div>

        <div className="mt-3 h-2 bg-cyber-gray/40 rounded overflow-hidden">
          <div
            className={`h-full ${basePct < 0.25 ? 'bg-cyber-red animate-pulse' : basePct < 0.5 ? 'bg-yellow-400' : 'bg-cyber-green'}`}
            style={{ width: `${Math.round(basePct * 100)}%` }}
          />
        </div>

        {combat.shieldMaxHp.gt(0) ? (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[10px] text-cyber-text-dim">
              <div>
                Щит: <span className="text-cyber-text">{formatNumber(combat.shieldHp)}</span>
                <span className="text-cyber-gray-light">/{formatNumber(combat.shieldMaxHp)}</span>
              </div>
              {shieldNeed.gt(0) ? (
                <div>
                  {formatNumber(shieldUsed)}<GameIcon icon="⚡" />
                  <span className="text-cyber-gray-light">/{formatNumber(shieldNeed)}<GameIcon icon="⚡" /></span>
                </div>
              ) : (
                <div className="text-cyber-gray-light">—</div>
              )}
            </div>
            <div className="mt-1 h-1.5 bg-cyber-gray/40 rounded overflow-hidden">
              <div
                className="h-full bg-cyber-blue"
                style={{ width: `${Math.round(shieldPct * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-cyber-gray-light flex gap-2">
              <div>Реген: <span className={shieldRegen.gt(0) ? 'text-cyber-text' : 'text-cyber-gray-light'}>+{formatNumber(shieldRegen)}</span></div>
              <div>Погл.: <span className={shieldAbsorb.gt(0) ? 'text-cyber-text' : 'text-cyber-gray-light'}>{formatNumber(shieldAbsorb)}</span></div>
            </div>
          </div>
        ) : null}

        {/*
          Нано-рой и Эгида переехали в «Ядро ИКАРа» → «Оборона» (Scens/17, §4.5): это прокачка,
          а не обстановка боя. Отсюда — одна ссылка, чтобы в разгар волны не искать их в меню.
        */}
        {coreOpen && (
          <button
            type="button"
            className="mt-3 w-full rounded border border-cyber-gray/40 px-2 py-1.5 text-left text-[10px] text-cyber-text-dim hover:text-cyber-text"
            onClick={() => openIcarus('defense')}
          >
            <GameIcon icon="🛡️" /> Нано-рой и Эгида: ИКАР → Оборона ▸
          </button>
        )}

        {combat.enemies.length > 0 ? (
          <div className="mt-3 space-y-1.5">
            {combat.enemies.slice(0, 5).map((e) => {
              const pctRaw = e.maxHp.gt(0) ? e.hp.div(e.maxHp) : e.hp;
              const pct = Math.max(0, Math.min(1, Number(pctRaw.toString())));
              const distPct = Math.max(0, Math.min(100, Math.round(e.distance * 100)));

              const label = ENEMY_LABEL[e.type];
              const roleHint =
                e.type === 'brute'
                  ? '🛡️'
                  : e.type === 'swarmer'
                    ? '⚡'
                    : e.type === 'scout'
                      ? '🔍'
                      : null;

              return (
                <div key={e.id} className="text-[10px]">
                  <div className="flex items-center justify-between text-cyber-text-dim">
                    <div className="text-cyber-text-dim">
                      {label} {roleHint}
                    </div>
                    <div className="text-cyber-text-dim"><GameIcon icon="🎯" /> {distPct}%</div>
                  </div>
                  <div className="mt-0.5 h-1.5 bg-cyber-gray/40 rounded overflow-hidden">
                    <div
                      className={pct < 0.25 ? 'h-full bg-cyber-blue animate-pulse' : 'h-full bg-cyber-blue'}
                      style={{ width: `${Math.round(pct * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {combat.enemies.length > 5 ? (
              <div className="text-[10px] text-cyber-text-dim">+ещё {combat.enemies.length - 5}</div>
            ) : null}
          </div>
        ) : (
          <div className="text-[10px] text-cyber-text-dim mt-2">
            {waveActive ? 'Враги на подлёте.' : 'Врагов нет.'}
          </div>
        )}

        <div className="text-[10px] text-cyber-text-dim mt-2">
          <GameIcon icon="💡" /> При нехватке <GameIcon icon="⚡" /> эффективность турелей падает.
        </div>
        {storageHint && (
          <div className="text-[10px] text-yellow-400 mt-1">
            <IconText>{storageHint}</IconText>
          </div>
        )}
      </div>
    </div>
  );
}
