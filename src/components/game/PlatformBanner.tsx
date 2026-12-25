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

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Home } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { formatMultiplier, formatNumber, formatPercent } from '../../core/math/format';
import { formatRemaining } from '../../core/systems/jobs';
import { platformBattle, platformBattleContext, platformHullWarning, platformVerdict, type PlatformBattle } from '../../core/systems/platformSafety';
import { PLATFORM_TURRET_IDS } from '../../core/systems/platformDefense';
import { fuelAdvice } from '../../core/systems/platformFuel';
import { GameIcon } from '../ui/icons';
import { Meter } from '../ui';
import { isSectionUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { SendShip } from './platforms/SendShip';

/** Что писать в строке состояния и каким цветом. */
function describe(
  battle: PlatformBattle,
  ctx: { building: number; fleetOpen: boolean },
): {
  text: string;
  tone: 'danger' | 'warning' | 'accent' | 'dim';
  hint?: string;
} {
  const { threat, defense, guards, powered } = battle;
  const inTime = (seconds: number | null) => (seconds === null ? '—' : formatRemaining(seconds * 1000));
  // Турели построены, но обесточены — это другая беда и другое лекарство, чем «турелей нет».
  const starved = defense.turretCount > 0 && !powered;
  // Станция есть, а бак пуст: вторая станция не поможет (platformFuel.ts, bigplan 73).
  const noFuel = battle.fuelOut.length > 0 ? `У станций нет топлива. ${fuelAdvice(battle.fuelOut)}` : null;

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
          : ctx.building > 0
            ? `Турелей строится: ${ctx.building}. До тех пор врагов сбивать нечем.`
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
      // поэтому про беззащитность говорим здесь, а не когда уже поздно. Слова — те же, что на карточке.
      const verdict = platformVerdict(battle);
      const tone = verdict.tone === 'ok' ? 'dim' : verdict.tone;
      if (defense.turretCount === 0 && guards === 0) {
        const hint = ctx.building > 0 ? `Турелей строится: ${ctx.building}.` : 'Первая же волна пойдёт прямо по корпусу.';
        return { text: verdict.text, tone, hint };
      }
      if (starved && guards === 0) {
        return { text: verdict.text, tone, hint: noFuel ?? 'К началу волны платформе нужна своя электростанция.' };
      }
      if (platformHullWarning(threat.hullRatio)) {
        return { text: verdict.text, tone, hint: 'Чинят её в разделе «Платформы».' };
      }
      return { text: verdict.text, tone };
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
  const fleet = useGameStore((s) => s.fleet);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const setActivePlatform = useGameStore((s) => s.setActivePlatform);
  const fleetOpen = useGameStore((s) => isSectionUnlocked('fleet', selectChapterPrestige(s)));

  const battle = useMemo(
    () => platformBattleContext(buildings, fleet, activePolicies, galaxies),
    [buildings, fleet, activePolicies, galaxies],
  );

  const view = useMemo(() => {
    if (!platform) return null;

    /*
     * Обесточенные турели не стреляют, и срок до разрушения считается по ним же — иначе плашка обещала бы
     * оборону, которой нет. Расчёт общий с карточкой платформы и разделом «Бой» (platformSafety.ts).
     */
    const now = platformBattle(platform, battle, Date.now());
    const building = Object.values(platform.grid.tileJobs ?? {}).filter(
      (job) => job.kind === 'build' && (PLATFORM_TURRET_IDS as readonly string[]).includes(job.buildingId),
    ).length;
    return { ...now, status: describe(now, { building, fleetOpen }) };
  }, [platform, battle, fleetOpen]);

  const [opened, setOpened] = useState(false);

  if (!platform || !view) return null;

  const { defense, threat, status, guards } = view;
  const hullPct = Math.round(threat.hullRatio * 100);
  // В тишине хватает строки: четыре строки плашки накрывали четверть маленького поля (bigplan 77). Беда — целиком.
  const trouble = status.tone === 'danger' || status.tone === 'warning';
  const full = trouble || opened;

  return (
    <div className="absolute top-4 left-1/2 z-10 w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 min-[1400px]:w-[31rem]">
      <div className={`glass rounded-md border ${TONE_BORDER[status.tone]} shadow-elev-3`}>
        {/* Кто это и как вернуться на базу — то, ради чего плашка появилась изначально */}
        <div className="flex items-center gap-2 py-1.5 pl-3 pr-1.5">
          <GameIcon icon="🛰️" size={18} className="shrink-0" />
          <div className="min-w-0 flex-1 text-xs leading-snug">
            <span className="text-sm font-bold text-white">{platform.name}</span>
            {!full && <span className={TONE_TEXT[status.tone]}> · {status.text}</span>}
          </div>
          {!trouble && (
            <button
              type="button"
              onClick={() => setOpened(!opened)}
              aria-expanded={opened}
              aria-label={opened ? 'Свернуть' : 'Корпус и оборона платформы'}
              title={opened ? 'Свернуть' : 'Корпус и оборона платформы'}
              className="icon-btn hud-touch h-8 w-8 shrink-0"
            >
              {opened ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          )}
          <button type="button" onClick={() => setActivePlatform(null)} className="btn btn-info hud-touch shrink-0 px-3 py-1 text-xs">
            <Home size={14} /> На базу
          </button>
        </div>

        {full && (
        <>
        {/* Корпус и срок: главное, чего плашке не хватало */}
        <div className="border-t border-cyber-gray/30 px-4 py-1.5">
          <div className="flex items-baseline justify-between gap-2 text-2xs text-cyber-text-dim">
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
            <div className="text-2xs leading-snug text-cyber-text-dim">{status.hint}</div>
          )}
          {/* «Пришлите флот» было советом без кнопки, а счёт идёт на секунды (bigplan 77). */}
          {status.tone === 'danger' && threat.level !== 'destroyed' && (
            <div className="mt-1 text-[0.75rem]">
              <SendShip platformId={platform.id} needed />
            </div>
          )}
        </div>

        {/* Из чего сложился срок: сколько стволов бьёт и сколько врагов бьёт по платформе */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-cyber-gray/30 px-4 py-1 text-2xs text-cyber-text-dim">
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
        </>
        )}
      </div>
    </div>
  );
}
