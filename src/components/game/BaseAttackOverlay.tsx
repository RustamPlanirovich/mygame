/**
 * ПЛАШКА ТРЕВОГИ: НА БАЗУ НАПАЛИ (bigplan 39).
 *
 * Запрос игрока: во время атаки должно быть видно, что турели и щиты работают, а если их нет —
 * что база страдает. Первую половину закрывает подсветка клеток в FactoryGrid, вторую — эта
 * плашка: она отвечает на «что вообще происходит» с любого места карты и, главное, на «что
 * с этим делать» — кнопкой в нужный раздел.
 *
 * Плашка появляется, только когда расчёт говорит, что волну оборона НЕ удержит (bigplan 73). Она
 * выходила на каждую, закрывала верх поля всю волну, и под ней не нажимались клетки, хотя почти все
 * волны отбивались без единой царапины. О таких говорит строка в шапке (attackLine.ts). Правила состояния берутся из core/systems/baseDefenseStatus.ts — того же модуля,
 * которым раскрашивается сетка, чтобы карта и плашка не спорили друг с другом.
 */

import { useMemo, useRef } from 'react';
import { AlertTriangle, Crosshair, Rocket, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { getMapDefinition } from '../../core/constants/maps';
import { formatMultiplier, formatNumber, formatPercent } from '../../core/math/format';
import { followGoalLink } from '../../features/goalNavigation';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { baseGuard } from '../../core/systems/fleetStatus';
import {
  BASE_SHIELD_ID,
  BASE_TURRET_ID,
  computeBaseDefenseStatus,
  countBaseDefense,
  defenseWorks,
} from '../../core/systems/baseDefenseStatus';
import { currentWaveHeadline, defenseStorageHint, worksLine } from '../../core/systems/defenseAdvice';
import { currentWave } from '../../core/systems/waveForecast';
import { galaxyEffectsOf } from '../../core/systems/galaxyBonuses';
import { Meter } from '../ui';
import { IconText } from '../ui/icons';
import { UI_COLOR, cssColor } from '../../core/tuning/colorParams';

/** Цвет — от того же ответа, что и слова: рамка бралась из другого расчёта, и «не держит» висело зелёным (bigplan 77). */
const TONE = {
  holds: { border: 'border-accent/60', text: 'text-accent' },
  leaks: { border: 'border-warning/70', text: 'text-warning' },
  breaks: { border: 'border-danger/70', text: 'text-danger' },
} as const;

export function BaseAttackOverlay() {
  const combat = useGameStore((s) => s.combat);
  const buildings = useGameStore((s) => s.buildings);
  // Оборона считается по клеткам базы: счётчик каталога включает и постройки на платформах.
  const tiles = useGameStore((s) => s.grid.tiles);
  const tileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const tileJobs = useGameStore((s) => s.grid.tileJobs);
  const currentMapId = useGameStore((s) => s.maps.currentMapId);
  // Плашка про ГЛАВНУЮ базу: у платформ свой бой, и показывать её поверх чужой сетки нельзя.
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  const openPanel = useUiStore((s) => s.open);
  // В открытом «Бое» всё это уже написано, а плашка сдвигала вниз карточку цели.
  const combatShown = useUiStore((s) => s.section === 'combat');
  const ships = useGameStore((s) => s.fleet.ships);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const guard = useMemo(
    () => baseGuard(ships, aggregatePolicyEffects(activePolicies).specials.damage * galaxyEffectsOf(galaxies).fleet),
    [ships, activePolicies, galaxies],
  );

  // Считаем только в бою: плашка смонтирована всегда, а стор меняется пять раз в секунду.
  const storageHint = useGameStore((s) =>
    s.combat.enemies.length > 0 || s.combat.waveEndsAt > s.lastTick ? defenseStorageHint(s) : null,
  );

  const isPeacefulMap = useMemo(() => {
    if (!currentMapId) return false;
    return getMapDefinition(currentMapId)?.modifiers?.includes('peaceful') ?? false;
  }, [currentMapId]);

  /*
   * Date.now() внутри useMemo — осознанно: пока идёт волна, и ещё шаг после неё стор отдаёт
   * новый combat каждым шагом (keepReference в тике держит прежний только в тишине), значит
   * memo пересчитывается тогда же, и «секунд до конца волны» не застревает.
   */
  const defense = useMemo(
    () =>
      computeBaseDefenseStatus(
        combat,
        countBaseDefense(tiles, tileDisabled, tileJobs),
        Date.now(),
        isPeacefulMap,
        guard?.count,
      ),
    [combat, tiles, tileDisabled, tileJobs, isPeacefulMap, guard],
  );

  // Названия берём из каталога, а не пишем текстом: иначе плашка соврёт после переименования.
  const turretName = buildings.find((b) => b.id === BASE_TURRET_ID)?.name ?? '';
  const shieldName = buildings.find((b) => b.id === BASE_SHIELD_ID)?.name ?? '';

  // Чем волна кончится — тот же ответ, что в шапке и в «Бою». Пересчёт — на новый combat: в бою он новый каждый шаг.
  const wave = useMemo(
    () => currentWave(useGameStore.getState(), Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- см. выше
    [combat],
  );
  /*
   * Расчёт ведётся по средней волне, и у самой границы ответ меняется посреди боя. Плашка, которая
   * мигает, хуже лишней: появившись, она остаётся до конца этой волны — но говорит то, что верно сейчас.
   */
  const alarmedWave = useRef(0);
  if (wave && wave.verdict !== 'holds') alarmedWave.current = combat.waveEndsAt;

  if (activePlatformId || !defense.alarm || !wave || alarmedWave.current !== combat.waveEndsAt) return null;

  const undefended = defense.level === 'undefended';
  const tone = TONE[wave.verdict];
  const works = defenseWorks({ tiles, tileDisabled, tileJobs }, combat.nextWaveAt);

  // Совет «постройте ещё» — только когда оборона не справляется: в спокойном бою он лишний.
  const wantsMore = wave.verdict !== 'holds' || defense.takingDamage;
  const shieldPct = Math.round(defense.shieldRatio * 100);
  const basePct = Math.round(defense.baseRatio * 100);

  return (
    <>
      {/*
        Красная виньетка по краям экрана — единственный индикатор, который видно, даже если
        игрок смотрит в панель, а не на карту. Держится только пока урон идёт РЕАЛЬНО: постоянно
        мигающий экран за минуту становится фоном и перестаёт читаться.
      */}
      {defense.takingDamage && (
        <div
          className="pointer-events-none absolute inset-0 z-20 animate-pulse"
          style={{ boxShadow: `inset 0 0 90px 10px ${cssColor(UI_COLOR.rose[400], 0.35)}` }}
        />
      )}

      {!combatShown && (
      <div className="pointer-events-auto absolute left-1/2 top-3 z-30 w-[min(30rem,calc(100vw-1.5rem))] -translate-x-1/2">
        <div className={`rounded border ${tone.border} bg-cyber-black/95 shadow-lg`}>
          {/* Строка состояния: что происходит и сколько это ещё продлится */}
          <div className="flex items-center gap-2 px-3 py-1.5">
            <AlertTriangle size={14} className={`shrink-0 ${tone.text} ${wave.verdict === 'breaks' ? 'animate-pulse' : ''}`} />
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-bold leading-snug ${tone.text}`}>{currentWaveHeadline(wave)}</p>
              <p className="font-mono text-2xs tabular-nums text-cyber-text-dim">
                врагов {defense.enemies} · сила {formatMultiplier(wave.power)}
                {defense.secondsLeft > 0 && ` · ещё ${defense.secondsLeft} с`}
              </p>
            </div>
            <button type="button" className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]" onClick={() => openPanel('combat')}>
              Бой ▸
            </button>
          </div>

          {/* Полосы: корпус базы и щит. Их падение — это и есть «база страдает». */}
          <div className="grid grid-cols-2 gap-3 border-t border-cyber-gray/30 px-3 py-1.5">
            <div>
              <div className="flex items-baseline justify-between text-2xs text-cyber-text-dim">
                <span>Корпус базы</span>
                <span className="font-mono tabular-nums">
                  {formatNumber(combat.baseHp)} / {formatNumber(combat.baseMaxHp)}
                </span>
              </div>
              <Meter value={basePct} max={100} tone={basePct < 40 ? 'danger' : basePct < 75 ? 'warning' : 'accent'} />
            </div>
            <div>
              <div className="flex items-baseline justify-between text-2xs text-cyber-text-dim">
                <span>Щит</span>
                <span className="font-mono tabular-nums">
                  {defense.shieldCount > 0
                    ? `${formatNumber(combat.shieldHp)} / ${formatNumber(combat.shieldMaxHp)}`
                    : 'нет'}
                </span>
              </div>
              <Meter value={defense.shieldCount > 0 ? shieldPct : 0} max={100} tone={defense.shieldDown ? 'danger' : 'info'} />
            </div>
          </div>

          {/* Что именно делает оборона — и что делать игроку, если она не делает ничего */}
          <div className="border-t border-cyber-gray/30 px-3 py-1.5">
            {undefended ? (
              <div className="flex items-center gap-2">
                <ShieldAlert size={13} className="shrink-0 text-danger" />
                <span className="min-w-0 flex-1 text-[11px] leading-snug text-cyber-text-dim">
                  Ни турелей, ни щитов: весь урон идёт по корпусу, а с побитым корпусом выпуск меньше.{' '}
                  {works ? worksLine(works, Date.now(), true) : `Постройте «${turretName}» или «${shieldName}».`}
                </span>
                {!works && (
                  <button
                    type="button"
                    className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]"
                    onClick={() => followGoalLink({ target: { to: 'building', buildingId: BASE_TURRET_ID } })}
                  >
                    Построить ▸
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                <span className="inline-flex items-center gap-1">
                  <Crosshair
                    size={12}
                    className={defense.firing ? 'text-warning' : defense.turretsStarved ? 'text-danger' : 'text-cyber-text-dim'}
                  />
                  <span className="text-cyber-text-dim">
                    Турели: <span className="font-mono tabular-nums">{defense.turretCount}</span>
                    {defense.turretCount === 0
                      ? ' — нет'
                      : defense.firing
                        ? ' — ведут огонь'
                        : defense.turretsStarved
                          ? ' — молчат'
                          : ' — целей нет'}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1">
                  {defense.shieldDown ? (
                    <ShieldAlert size={12} className="text-danger" />
                  ) : (
                    <ShieldCheck size={12} className={defense.shieldCount > 0 ? 'text-info' : 'text-cyber-text-dim'} />
                  )}
                  <span className="text-cyber-text-dim">
                    Щиты: <span className="font-mono tabular-nums">{defense.shieldCount}</span>
                    {defense.shieldCount === 0
                      ? ' — нет'
                      : defense.shieldDown
                        ? ' — пробит'
                        : ` — заряд ${shieldPct}%`}
                  </span>
                </span>

                {guard && (
                  <span className="inline-flex items-center gap-1 text-cyber-text-dim">
                    <Rocket size={12} className="text-info" />
                    Флот: <span className="font-mono tabular-nums">{guard.count}</span> — берёт{' '}
                    {formatPercent(guard.share, 0)} волны
                  </span>
                )}

                {(defense.turretsStarved || defense.shieldDown) && (
                  <button
                    type="button"
                    className="ml-auto inline-flex shrink-0 items-center gap-1 rounded border border-warning/60 px-2 py-0.5 text-2xs text-warning hover:bg-warning/10"
                    onClick={() => openPanel('power')}
                    title="Во время волны турели и щиты едят энергию: при её нехватке они не работают"
                  >
                    <Zap size={11} /> Энергия
                  </button>
                )}
              </div>
            )}
            {wantsMore && storageHint && (
              <p className="mt-1 text-[11px] leading-snug text-warning">
                <IconText>{storageHint}</IconText>
              </p>
            )}
          </div>
        </div>
      </div>
      )}
    </>
  );
}
