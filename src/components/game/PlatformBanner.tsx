/**
 * ПЛАШКА АКТИВНОЙ ПЛАТФОРМЫ (bigplan.md, пункт 46).
 *
 * Запрос игрока: на плашке должно быть видно, ЧЕРЕЗ СКОЛЬКО платформа развалится, если её не
 * защищать. Раньше здесь были только название и кнопка «На базу»: платформа молча теряла
 * корпус, а узнать об этом можно было, лишь открыв панель платформ — и то без сроков.
 *
 * Считает не эта плашка, а `core/systems/platformDefense.ts` — тот же модуль, которым тик
 * ведёт бой. Иначе повторилась бы старая история: два мнения о том, кто платформу защищает
 * (боевой блок брал турели из глобального счётчика каталога, а панель — из поля, которое
 * никто не заполнял).
 *
 * Вынесено из FactoryGrid отдельным компонентом сознательно: платформа пересобирается каждым
 * тиком, и подписка на неё внутри FactoryGrid перерисовывала бы всю сцену 20 раз в секунду.
 */

import { useMemo } from 'react';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { useGameStore } from '../../features/gameStore';
import { D, formatMultiplier, formatNumber, formatPercent } from '../../core/math/format';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { formatRemaining } from '../../core/systems/jobs';
import { platformHullWarning } from '../../core/systems/platformSafety';
import { fleetFireShare, fleetRoster } from '../../core/systems/fleetBattle';
import {
  computePlatformDefense,
  computePlatformThreat,
  platformDefenseDps,
  type PlatformThreat,
} from '../../core/systems/platformDefense';
import { fuelAdvice, isFuelOut } from '../../core/systems/platformFuel';
import type { PlatformFuel } from '../../core/gameTypes';
import { GameIcon } from '../ui/icons';
import { Meter } from '../ui';
import { isSectionUnlocked, selectChapterPrestige } from '../../core/constants/chapters';

/** Что писать в строке состояния и каким цветом. */
function describe(
  threat: PlatformThreat,
  ctx: { turretCount: number; guards: number; powered: boolean; fleetOpen: boolean; fuel: readonly PlatformFuel[] },
): {
  text: string;
  tone: 'danger' | 'warning' | 'accent' | 'dim';
  hint?: string;
} {
  const inTime = (seconds: number | null) => (seconds === null ? '—' : formatRemaining(seconds * 1000));
  // Турели построены, но обесточены — это другая беда и другое лекарство, чем «турелей нет».
  const starved = ctx.turretCount > 0 && !ctx.powered;
  // Станция есть, а бак пуст: вторая станция не поможет (platformFuel.ts, bigplan 73).
  const noFuel = ctx.fuel.length > 0 ? `У станций нет топлива. ${fuelAdvice(ctx.fuel)}` : null;

  switch (threat.level) {
    case 'destroyed':
      return { text: 'Платформа уничтожена', tone: 'danger' };

    case 'undefended':
      return {
        text: starved
          ? `Турели без энергии · разрушение через ${inTime(threat.secondsToDestruction)}`
          : `Без обороны · разрушение через ${inTime(threat.secondsToDestruction)}`,
        tone: 'danger',
        hint: starved
          ? noFuel ?? 'Обесточенная турель не стреляет. Нужна электростанция на самой платформе.'
          : // Флот — глава 6: в пятой совет «пришлите флот» был невыполним (bigplan 58).
            `Врагов сбивать нечем. Постройте «Защитную Турель»${ctx.fleetOpen ? ' или пришлите флот' : ' на платформе'}.`,
      };

    case 'losing':
      return {
        text: `Оборона не справляется · разрушение через ${inTime(threat.secondsToDestruction)}`,
        tone: 'danger',
        hint: 'Волна убивает платформу быстрее, чем оборона убивает волну.',
      };

    case 'holding':
      return {
        text: `Оборона держит · волна отбита через ${inTime(threat.secondsToClear)}`,
        tone: 'accent',
      };

    default: {
      // Тишина. Это единственный момент, когда игрок ещё успевает что-то построить, —
      // поэтому про беззащитность говорим здесь, а не когда уже поздно.
      const wave =
        threat.secondsToNextWave > 0 ? ` · волна через ${formatRemaining(threat.secondsToNextWave * 1000)}` : '';

      if (ctx.turretCount === 0 && ctx.guards === 0) {
        return {
          text: `Обороны нет${wave}`,
          tone: 'warning',
          hint: 'Первая же волна пойдёт прямо по корпусу.',
        };
      }
      if (starved) {
        return {
          text: `Турели без энергии${wave}`,
          tone: 'warning',
          hint: noFuel ?? 'К началу волны платформе нужна своя электростанция.',
        };
      }
      const hull = platformHullWarning(threat.hullRatio);
      if (hull) {
        return {
          text: `Повреждена, ${hull}${wave}`,
          tone: 'warning',
          hint: 'Почините её в разделе «Платформы» до следующей волны.',
        };
      }
      return { text: `Тихо${wave}`, tone: 'dim' };
    }
  }
}

const TONE_TEXT = {
  danger: 'text-danger',
  warning: 'text-warning',
  accent: 'text-accent',
  dim: 'text-cyber-text-dim',
} as const;

const TONE_BORDER = {
  danger: 'border-danger/70',
  warning: 'border-warning/60',
  accent: 'border-accent/50',
  dim: 'border-info/30',
} as const;

export function PlatformBanner() {
  const platform = useGameStore((s) =>
    s.galaxies.activePlatformId
      ? s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId) ?? null
      : null,
  );
  const buildings = useGameStore((s) => s.buildings);
  const ships = useGameStore((s) => s.fleet.ships);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const setActivePlatform = useGameStore((s) => s.setActivePlatform);
  const fleetOpen = useGameStore((s) => isSectionUnlocked('fleet', selectChapterPrestige(s)));

  const buildingsById = useMemo(() => new Map(buildings.map((b) => [b.id, b])), [buildings]);

  const view = useMemo(() => {
    if (!platform) return null;

    const specials = aggregatePolicyEffects(activePolicies).specials;
    // Как в бою: броню платформ и урон кораблей поднимают и процедурные галактики (bigplan 73).
    const bonus = galaxyEffectsOf(galaxies);
    const policy = { ...specials, defense: specials.defense * bonus.platforms };
    const defense = computePlatformDefense({
      tiles: platform.grid.tiles,
      tileJobs: platform.grid.tileJobs,
      tileDisabled: platform.grid.tileDisabled,
      buildingsById,
      defenseLevel: platform.upgrades?.defense,
      policy,
    });

    // Корабли на посту — та же сводка, что в боевом блоке тика: с флагманом и без тех, что в доке.
    const guards = fleetRoster(ships).posts.get(platform.id) ?? null;
    const shipDps = D((guards?.dps ?? 0) * policy.damage * bonus.fleet);
    const fireShare = fleetFireShare(
      guards,
      platform.maxHp.add(platform.maxArmor).add(platform.shieldMaxHp).toNumber(),
    );

    /*
     * Обесточенные турели не стреляют (см. platformDefenseDps), поэтому и срок до разрушения
     * должен считаться по ним же — иначе плашка обещала бы оборону, которой нет.
     * `status` считает тик и в сейв не пишет: до первого шага считаем, что энергия есть.
     */
    const threat = computePlatformThreat({
      hp: platform.hp,
      maxHp: platform.maxHp,
      armor: platform.armor,
      shieldHp: platform.shieldHp,
      enemies: platform.combat.enemies,
      defenseDps: platformDefenseDps(defense, platform.status?.energyEfficiency ?? 1, shipDps),
      // Часть огня принимает флот — на срок до разрушения это влияет так же, как бронепластина.
      damageTakenMultiplier: defense.damageTakenMultiplier * (1 - fireShare),
      nextWaveAt: platform.combat.nextWaveAt,
      now: Date.now(),
    });

    return {
      defense,
      threat,
      guards: guards?.count ?? 0,
      status: describe(threat, {
        turretCount: defense.turretCount,
        guards: guards?.count ?? 0,
        powered: (platform.status?.energyEfficiency ?? 1) > 0,
        fleetOpen,
        fuel: (platform.status?.fuel ?? []).filter(isFuelOut),
      }),
    };
  }, [platform, buildingsById, ships, fleetOpen, activePolicies, galaxies]);

  if (!platform || !view) return null;

  const { defense, threat, status, guards } = view;
  const hullPct = Math.round(threat.hullRatio * 100);

  return (
    <div className="absolute top-4 left-1/2 z-10 w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2">
      <div className={`glass rounded-md border ${TONE_BORDER[status.tone]} shadow-elev-3`}>
        {/* Кто это и как вернуться на базу — то, ради чего плашка появилась изначально */}
        <div className="flex items-center gap-3 px-4 py-2">
          <span className="text-2xl"><GameIcon icon="🛰️" /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-white">{platform.name}</div>
            <div className="text-xs text-cyan-300">Управление платформой</div>
          </div>
          <button
            onClick={() => setActivePlatform(null)}
            className="shrink-0 rounded bg-cyan-600 px-3 py-1 text-xs text-white transition-all hover:bg-cyan-700"
          >
            <GameIcon icon="←" /> На базу
          </button>
        </div>

        {/* Корпус и срок: главное, чего плашке не хватало */}
        <div className="border-t border-cyber-gray/30 px-4 py-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[10px] text-cyber-text-dim">
            <span>Корпус</span>
            <span className="font-mono tabular-nums">
              {formatNumber(platform.hp)} / {formatNumber(platform.maxHp)}
            </span>
          </div>
          <Meter
            value={hullPct}
            max={100}
            tone={hullPct < 40 ? 'danger' : hullPct < 75 ? 'warning' : 'accent'}
          />
          <div className={`mt-1 text-[11px] font-semibold leading-snug ${TONE_TEXT[status.tone]}`}>
            {status.text}
          </div>
          {status.hint && (
            <div className="text-[10px] leading-snug text-cyber-text-dim">{status.hint}</div>
          )}
        </div>

        {/* Из чего сложился срок: сколько стволов бьёт и сколько врагов бьёт по платформе */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-cyber-gray/30 px-4 py-1 text-[10px] text-cyber-text-dim">
          <span>
            Турели: <span className="font-mono tabular-nums text-cyber-text">{defense.turretCount}</span>
          </span>
          {guards > 0 && (
            <span>
              Флот: <span className="font-mono tabular-nums text-cyber-text">{guards}</span>
            </span>
          )}
          <span>
            Урон обороны:{' '}
            <span className="font-mono tabular-nums text-cyber-text">{formatNumber(threat.defenseDps)}</span>/с
          </span>
          {/* Радары и пластины раньше не делали ничего; теперь видно, сколько они дают. */}
          {defense.radarCount > 0 && (
            <span>
              Радары: <span className="font-mono tabular-nums text-cyber-text">{defense.radarCount}</span>{' '}
              (урон турелей {formatMultiplier(defense.radarDpsMultiplier)})
            </span>
          )}
          {defense.armorCount > 0 && (
            <span>
              Пластины: <span className="font-mono tabular-nums text-cyber-text">{defense.armorCount}</span>{' '}
              (урон по платформе {formatPercent(defense.damageTakenMultiplier, 0)})
            </span>
          )}
          {threat.enemies > 0 && (
            <span>
              Врагов: <span className="font-mono tabular-nums text-danger">{threat.enemies}</span> ·{' '}
              <span className="font-mono tabular-nums text-danger">{formatNumber(threat.incomingDps)}</span>/с по платформе
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
