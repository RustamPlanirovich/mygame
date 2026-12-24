/**
 * Вкладка «Обзор» инспектора (Scens/17, §3.8): что делает здание, работает ли оно и насколько
 * эффективно, уровень и эволюция, и все частые действия — улучшить, понизить, выключить,
 * снести, отменить стройку. Клик по новой клетке всегда открывает именно её.
 */

import { useEffect, useMemo, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { ArrowUp, ArrowDown, Sparkles, Power, PowerOff } from 'lucide-react';
import {
  useGameStore,
  demolitionCostOf,
  demolitionOptionsOf,
  DOWNGRADE_REFUND_RATE,
} from '../../../features/gameStore';
import { BASE_RESOURCE_MAX, baseCapsMultiplier, energyStorageFrom } from '../../../core/systems/baseStorage';
import { D, formatNumber, formatPercent, formatTime } from '../../../core/math/format';
import type { ResourceType } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { BUILDING_MODES } from '../../../core/gameTypes.buildings';
import {
  BUILDING_EVOLUTIONS,
  getNextEvolution,
  getCurrentEvolution,
  getEvolutionMultiplier,
} from '../../../core/constants/buildingEvolutions';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { describeRule, rulesControlling, rulesOf } from '../../../core/systems/buildingRules';
// Рост цены — параметр редактора игры: панель обязана показать ту же цену, что спишет стор.
import { jobProgress, upgradeCostFactor } from '../../../core/systems/construction';
import { isUpgradeUseful } from '../../../core/systems/upgradeUse';
import { MAX_BUILDING_LEVEL, planUpgrade } from '../../../core/systems/upgradePlan';
import { tileConditions } from '../../../core/systems/tileConditions';
import { hullOutputMultiplier } from '../../../core/systems/hullPenalty';
import { defenseText, outputText } from '../../../core/systems/buildingOutput';
import { defenseGridOf } from '../../../core/systems/defensePlacement';
import { aggregateCultureEffects, countCultureBuildings } from '../../../core/constants/cultureBuildings';
import { scaleCounts } from '../../../core/systems/supportUpkeep';
// Те же пороги, что у полосы эффективности на карте: цвет в инспекторе и на клетке не должен расходиться.
import { EFFICIENCY_OK, EFFICIENCY_WARN } from '../../../core/systems/tileEfficiency';
import { RUIN_REFUND_MAX, RUIN_REFUND_MIN, requiredDepositForBuilding } from '../../../core/systems/deposits';
import { isStorageFull } from '../../../core/systems/storageAlarm';
import { supplyAdvice } from '../../../core/systems/supplyAdvice';
import { followIcarusLink, type IcarusLink } from '../../../features/icarusLinks';
import { supplyLink } from '../../../features/supplyLinks';
import { isInputMissing } from '../../../core/systems/inputShortage';
import { planDemolition } from '../../../core/systems/demolition';
import { happinessProductionMultiplier } from '../../../core/systems/happinessProduction';
import { activeGridOf } from '../../../core/systems/activeGrid';
import { downgradeRefund } from '../../../core/systems/baseStock';
import { demolishMessage, downgradeMessage, formatRefundRange } from '../../../core/systems/confirmTexts';
import { askDestruction } from '../../../features/confirmStore';
import { expandWarehouseProductionMultipliers, isStorageBuilding } from '../../../core/systems/storageNetwork';
import { GameIcon, IconText } from '../../ui/icons';
import { formatJobRemaining, type BuildingTileContext, type TilePlacement } from './model';
import { PlatformTileNotice } from './shared';
import { StorageContents } from './StorageContents';

interface OverviewTabProps {
  ctx: BuildingTileContext;
  placement: TilePlacement | null;
  /** Перейти во «Настройки» сразу на подвкладку правил. */
  onOpenRules: () => void;
}

type Tone = 'ok' | 'bad' | 'info';

const TONE_CARD: Record<Tone, string> = {
  ok: 'bg-cyan-900/20 border-cyan-500/30',
  bad: 'bg-red-900/20 border-red-500/30',
  info: 'bg-cyber-dark/40 border-cyber-blue/40',
};

const TONE_TITLE: Record<Tone, string> = {
  ok: 'text-cyan-300',
  bad: 'text-red-300',
  info: 'text-cyber-blue',
};

export function OverviewTab({ ctx, placement, onOpenRules }: OverviewTabProps) {
  const { coord, tileKey, buildingId, building, level: buildingLevel, evolutionLevel, isDisabled, activeJob, isRuined, deposit, depositInfo, platformId, platformTileState } = ctx;

  /*
   * Склад БАЗЫ и на платформе тоже: улучшение оплачивается с него. Панель сверяла цену со
   * складом платформы, и кнопка гасла при полной базе (аудит 12.2026, п. 49).
   */
  const resources = useGameStore((s) => s.resources);
  const currency = useGameStore((s) => s.currency);
  const ascension = useGameStore((s) => s.ascension);
  // Quantum Points live in prestige.availableQuantumPoints (a number). `s.quantumPoints`
  // does not exist on GameState, so this was always undefined and the .gte() call below
  // threw whenever an evolution had a quantum_points cost.
  const quantumPoints = useGameStore((s) => s.prestige.availableQuantumPoints);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  const pollutionEfficiency = useGameStore((s) => s.pollution.efficiencyMultiplier);
  // Бонус музеев и Вечного маяка к выпуску базы — тот же множитель, что берёт тик (bigplan 52).
  const allBuildings = useGameStore((s) => s.buildings);
  const cultureWork = useGameStore((s) => s.energyFlow.cultureWork);
  const cultureProductivity = useMemo(
    () => aggregateCultureEffects(scaleCounts(countCultureBuildings(allBuildings), cultureWork)).globalProductivity,
    [allBuildings, cultureWork],
  );
  // Счастье населения — тоже множитель выпуска базы (п. 163).
  const happinessProduction = useGameStore((s) => happinessProductionMultiplier(s.culture.happiness.current));
  // Лаборатории, фермы и культура: какую часть своего они отдают при такой энергосети.
  const supportWork = useGameStore((s) => s.energyFlow.work[buildingId]);

  const removeBuildingAt = useGameStore((s) => s.removeBuildingAt);
  /*
   * Снос спрашивает (аудит 12.2026, п. 102): кнопка стоит в шапке инспектора, и промах стоил
   * здания со всеми улучшениями. Руину разбираем без вопроса — работать она уже не может.
   * Возврат считаем тем же планом и с теми же условиями, что применит стор (demolitionOptionsOf):
   * обещать одну сумму, а вернуть другую хуже, чем не показать никакой.
   */
  const demolish = async () => {
    if (!isRuined) {
      const state = useGameStore.getState();
      const plan = planDemolition(
        [tileKey],
        activeGridOf(state).grid.tiles,
        state.buildings,
        demolitionCostOf,
        demolitionOptionsOf(state),
      );
      const agreed = await askDestruction({
        title: `Снести «${building.name}»?`,
        message: demolishMessage({
          name: building.name,
          level: buildingLevel,
          evolution: evolutionLevel,
          refund: plan.refund,
          refundCredits: plan.refundCredits,
        }),
        confirmText: 'Снести',
        type: 'alert',
      });
      if (!agreed) return;
    }
    removeBuildingAt(coord);
  };
  /** Что вернёт разбор руины. Долю бросает кубик при нажатии, поэтому сумма — от и до (bigplan 73). */
  const ruinRefund = useMemo(() => {
    if (!isRuined) return null;
    const state = useGameStore.getState();
    const plan = (ruinRefundRate: number) => planDemolition(
      [tileKey], activeGridOf(state).grid.tiles, state.buildings, demolitionCostOf,
      { ...demolitionOptionsOf(state), ruinRefundRate },
    );
    return formatRefundRange(plan(RUIN_REFUND_MIN), plan(RUIN_REFUND_MAX));
  }, [isRuined, tileKey]);
  const upgradeBuildingAt = useGameStore((s) => s.upgradeBuildingAt);
  const downgradeBuildingAt = useGameStore((s) => s.downgradeBuildingAt);
  const evolveBuildingAt = useGameStore((s) => s.evolveBuildingAt);
  const toggleBuildingDisabled = useGameStore((s) => s.toggleBuildingDisabled);
  const cancelTileJob = useGameStore((s) => s.cancelTileJob);

  /*
   * Правила, распоряжающиеся остановкой этой клетки (bigplan 42).
   *
   * Кнопка «ОТКЛЮЧИТЬ» и правила пишут ОДИН флаг `grid.tileDisabled`, поэтому остановленное
   * правилом здание кнопка показывает верно само по себе. Но нажатие тут же откатится на
   * ближайшей проверке, и без пометки это читается как сломанная кнопка.
   */
  const tileSettingsForKey = useGameStore((s) => s.grid.tileSettings?.[tileKey]);
  // Настройки клеток есть только у базы: на платформе тот же ключ указывал бы на чужое здание.
  const powerRules = useMemo(
    () => (platformId ? [] : rulesControlling(rulesOf(tileSettingsForKey), 'power')),
    [platformId, tileSettingsForKey],
  );
  // Обороне, броне и инфраструктуре уровень ничего не даёт — цену за него не предлагаем (п. 151).
  const upgradeUseful = isUpgradeUseful(building);
  const downgradeRate = DOWNGRADE_REFUND_RATE.get();
  // Понижение отдаёт ₡ только из уплаченных за улучшения этой клетки (bigplan 71, А1).
  const paidUpgradeCredits = useGameStore((s) => activeGridOf(s).grid.tileUpgradeCredits?.[tileKey]);
  // Кредиты не вернутся — спрашиваем: уровень за триллионы снимался одним нажатием (bigplan 73).
  const askDowngrade = async () => {
    const loss = downgradeMessage(building, buildingLevel, paidUpgradeCredits);
    const agreed =
      loss === null ||
      (await askDestruction({
        title: `Понизить «${building.name}» до уровня ${buildingLevel - 1}?`,
        message: loss,
        confirmText: 'Понизить',
        type: 'alert',
      }));
    if (agreed) downgradeBuildingAt(coord);
  };

  /*
   * Часы для прогресс-бара. Тикают ТОЛЬКО когда на выбранной клетке идёт работа: панель и без
   * того перерисовывается на каждый тик игры, но полагаться на это нельзя — стройка идёт
   * секунды, и полоса должна двигаться, даже если в стейте больше ничего не меняется.
   */
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!activeJob) return;
    const id = setInterval(() => setNowTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [activeJob]);

  const canDisable = isBuildingDisableable(buildingId);
  const powered = placement ? placement.power.isPowered : true;

  /*
   * Чего не хватает зданию (Scens/19, этап 3.2). Вход — пусто и в буфере клетки, и на складе, из
   * которого тик его пополняет (isInputMissing, аудит 12.2026, п. 184); выход — полный лимит
   * ресурса. Энергия не вход: у неё своё состояние «вне зоны покрытия» выше.
   */
  const tileBuffer = useGameStore((s) => s.grid.buffers[tileKey]);
  const starvedInput = useMemo<ResourceType | null>(() => {
    if (platformId || isDisabled || activeJob || isRuined) return null;
    for (const [res, perSecond] of Object.entries(building.consumption ?? {})) {
      if (res === 'energy') continue;
      const buffered = Number(tileBuffer?.[res as ResourceType] ?? 0);
      const stock = Number(resources[res as ResourceType]?.amount ?? 0);
      if (isInputMissing(buffered, stock, Number(perSecond?.toString() ?? 0))) return res as ResourceType;
    }
    return null;
  }, [platformId, isDisabled, activeJob, isRuined, building.consumption, tileBuffer, resources]);
  const outputFull = useMemo<ResourceType | null>(() => {
    if (platformId || isDisabled || activeJob || isRuined) return null;
    for (const res of Object.keys(building.production ?? {})) {
      if (res === 'energy') continue;
      const r = resources[res as ResourceType];
      if (r && isStorageFull(r)) return res as ResourceType;
    }
    return null;
  }, [platformId, isDisabled, activeJob, isRuined, building.production, resources]);
  /*
   * Где взять недостающее — тем же советом, что в «Цепочках»: кнопка вела к шахте и там, где жил этого
   * ресурса на планете нет (bigplan 73). Пересчёт — когда меняется карта, а не каждый шаг.
   */
  const baseTiles = useGameStore((s) => s.grid.tiles);
  const supply = useMemo(
    () => (starvedInput && baseTiles ? supplyAdvice(starvedInput, useGameStore.getState()) : null),
    [starvedInput, baseTiles],
  );

  /*
   * Эффективность — доля паспортной выработки, которую клетка реально получает от условий
   * (tileConditions.ts). Нехватку сырья сюда не подмешиваем — это доля от буфера на конкретном
   * тике, её видно на вкладке «Ресурсы».
   *
   * Только для главной базы: тик платформы режимов, логистики и соседства не знает.
   */
  const hull = useGameStore((s) => hullOutputMultiplier(s.combat));
  const efficiency = useMemo(() => {
    if (platformId || !placement) return null;
    const produced = Object.keys(building.production ?? {}) as ResourceType[];
    if (produced.length === 0) {
      // Очки, влияние и кредиты корпус не режет: они идут мимо выпуска заводов.
      if (supportWork === undefined) return null;
      return { total: supportWork, factors: supportWork < 0.995 ? [{ label: 'энергосеть', value: supportWork }] : [] };
    }
    return tileConditions({
      // Для смешанных зданий берём не энергию: к ней половина множителей не применяется.
      resource: produced.find((r) => r !== 'energy') ?? produced[0],
      mode: BUILDING_MODES[tileSettingsForKey?.mode ?? 'normal'] ?? BUILDING_MODES.normal,
      energyEfficiency,
      pollutionEfficiency,
      proximity: building.proximityMultiplier ?? 1,
      logistics: placement.logistics.efficiency,
      culture: cultureProductivity,
      happiness: happinessProduction,
      hull,
    });
  }, [platformId, placement, building.production, building.proximityMultiplier, tileSettingsForKey?.mode, energyEfficiency, pollutionEfficiency, cultureProductivity, happinessProduction, supportWork, hull]);

  const output = outputText(building, buildingLevel);
  const defense = defenseText(building);

  /*
   * Одно состояние вместо трёх плашек. Раньше «здание работает» (кнопка отключения),
   * «ЗДАНИЕ ОТКЛЮЧЕНО» и «ВНЕ ЗОНЫ ЭНЕРГОПОКРЫТИЯ» были отдельными блоками в разных концах
   * прокрутки и могли одновременно говорить «работает» и «не работает».
   */
  const status: { tone: Tone; title: string; hint: string; action?: IcarusLink | null } = activeJob
    ? {
        tone: 'info',
        title: activeJob.kind === 'build' ? '🏗️ Не работает: идёт постройка' : '🏗️ Не работает: идёт улучшение',
        hint: 'Пока идёт работа, здание не производит и не потребляет.',
      }
    : isDisabled
    ? {
        tone: 'bad',
        title: powerRules.length > 0 ? '🤖 Остановлено правилом' : '⏸️ Здание отключено',
        hint: canDisable
          ? 'Производство и потребление ресурсов остановлено. Включите здание кнопкой справа.'
          : 'Производство и потребление ресурсов остановлено.',
      }
    : platformId
    ? {
        // Причину простоя на платформе называет плашка платформы, а не мы: у неё свой тик.
        tone: 'ok',
        title: '▶️ Здание включено',
        hint: 'Работает ли оно на самом деле — сказано в плашке платформы выше.',
      }
    : !powered
    ? {
        tone: 'bad',
        title: '⚠️ ВНЕ ЗОНЫ ЭНЕРГОПОКРЫТИЯ',
        hint: '💡 Постройте электростанцию или подстанцию поблизости! Где ближайший источник — во вкладке «Соседство».',
      }
    : starvedInput
    ? {
        /*
         * «Почему стоит» одной строкой (Scens/19, этап 3.2): самый нужный ответ в factory-игре.
         * Раньше запитанное здание без сырья писало «работает» — и игрок искал поломку в энергосети.
         */
        tone: 'bad',
        title: `⏸️ Не хватает ресурса «${RESOURCE_LABEL[starvedInput]}»`,
        hint: `На складе пусто: здание стоит или работает урывками. ${supply?.text ?? ''}`,
        action: supplyLink(supply?.place ?? null),
      }
    : outputFull
    ? {
        tone: 'bad',
        title: `⏸️ Стоит: склад полон — «${RESOURCE_LABEL[outputFull]}»`,
        hint: 'Некуда складывать выпуск. Поставьте склад, потребителя этого ресурса или продайте излишек.',
        action: { label: 'Поставить склад', target: { kind: 'section', section: 'build', buildCategory: 'storage' } },
      }
    : {
        tone: 'ok',
        title: '▶️ Здание работает',
        // Турель и склад ничего не производят: слова о сырье у них звали искать его (bigplan 73).
        hint: `${
          output
            ? 'Производство идёт автоматически, если хватает входных ресурсов.'
            : defense
              ? 'Вступит в бой само, когда придёт волна: нужна только энергия.'
              : 'Действует, пока стоит и включено.'
        }${canDisable ? ' Остановить можно кнопкой справа.' : ''}`,
      };

  /*
   * Прибавка склада — с исследованиями и бонусами батарей, как её считает шаг: панель обещала
   * «+500 за уровень», а лимит рос на тысячу (bigplan 71).
   */
  const capacityMultiplier = (resource: string): number => {
    const state = useGameStore.getState();
    const energy = resource === 'energy' ? energyStorageFrom(state.politics.activePolicies, state.artifacts) : 1;
    return baseCapsMultiplier(state).toNumber() * energy;
  };

  // На какой сетке работает эта оборона, если стоит не на ней; null — всё на месте.
  const onlyGrid = defenseGridOf(buildingId);
  const wrongGrid = onlyGrid && onlyGrid !== (platformId ? 'platform' : 'base') ? onlyGrid : null;

  return (
    <div className="space-y-2">
      {/* Что делает здание — и главное разрушительное действие рядом, как было в шапке. */}
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10px] leading-relaxed text-cyber-gray-light">
          <IconText>{building.description}</IconText>
        </div>
        {!isRuined && (
          <button className="cyber-button shrink-0 text-xs py-2 px-3" onClick={() => void demolish()}>
            СНЕСТИ
          </button>
        )}
      </div>

      {/*
        Разрушенное здание (bigplan.md, пункт 38). Отдельная плашка, а не строка в
        описании: молча вставшая шахта читается как поломка энергосети, и игрок будет
        искать причину не там. Здесь же сразу сказано, что делать и что за это будет.
      */}
      {isRuined ? (
        <div className="p-2 rounded border bg-red-900/20 border-red-500/40">
          <div className="text-xs font-bold text-red-300 flex items-center gap-1">
            <GameIcon icon="broken_image" size={13} />
            Здание разрушено: месторождение выработано
          </div>
          <div className="text-[10px] text-cyber-gray-light mt-0.5">
            Добыча остановлена навсегда — жила пуста, и улучшать здание незачем. При разборе вернётся{' '}
            {Math.round(RUIN_REFUND_MIN * 100)}–{Math.round(RUIN_REFUND_MAX * 100)}% всего вложенного в клетку,
            включая улучшения.
          </div>
          <button className="cyber-button mt-2 min-h-[44px] w-full px-3 py-2 text-xs md:min-h-0" onClick={() => void demolish()}>
            РАЗОБРАТЬ{ruinRefund && <span className="text-cyber-green"> · вернётся {ruinRefund}</span>}
          </button>
        </div>
      ) : null}

      {/*
        Оборона не на своей сетке (bigplan 52). Поставить её так больше нельзя, но в старых
        сейвах она осталась: без плашки такое здание выглядело бы исправным — и бесполезно
        тянуло энергию.
      */}
      {wrongGrid && (
        <div className="p-2 rounded border bg-red-900/20 border-red-500/40">
          <div className="text-xs font-bold text-red-300">Здесь не действует</div>
          <div className="text-[10px] text-cyber-gray-light mt-0.5">
            {wrongGrid === 'platform'
              ? 'Это оборона орбитальной платформы: бой базы её не учитывает. Снесите и поставьте на платформе.'
              : 'Это оборона главной базы: бой платформы её не учитывает. Снесите и поставьте на базе.'}
          </div>
        </div>
      )}

      {/* Почему здание на платформе стоит (bigplan.md, пункт 45) */}
      {platformTileState && <PlatformTileNotice state={platformTileState} />}

      {/*
        Состояние: работает ли, почему нет, и кнопка остановки (ФАЗА 11). У разрушенного
        здания состояние уже названо плашкой выше; на платформе — плашкой платформы, и
        карточка нужна только ради кнопки.
      */}
      {!isRuined && (!platformId || canDisable) && (
        <div className={`p-2 rounded border ${TONE_CARD[status.tone]}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 text-xs">
              <div className={`font-bold ${TONE_TITLE[status.tone]}`}>
                <IconText>{status.title}</IconText>
              </div>
              <div className="text-[10px] text-cyber-gray-light mt-0.5">
                <IconText>{status.hint}</IconText>
              </div>
              {status.action && (
                <button
                  type="button"
                  className="btn btn-xs mt-1 min-h-[44px] md:min-h-0"
                  onClick={() => followIcarusLink(status.action!.target)}
                >
                  {status.action.label}
                </button>
              )}
            </div>
            {canDisable && (
              <button
                className={`shrink-0 px-4 py-2 rounded text-xs font-bold flex items-center gap-2 transition-all ${
                  isDisabled
                    ? 'bg-green-600 hover:bg-green-500 text-white'
                    : 'bg-red-600 hover:bg-red-500 text-white'
                }`}
                onClick={() => toggleBuildingDisabled(coord)}
              >
                {isDisabled ? (
                  <>
                    <Power size={14} />
                    <span>ВКЛЮЧИТЬ</span>
                  </>
                ) : (
                  <>
                    <PowerOff size={14} />
                    <span>ОТКЛЮЧИТЬ</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Эффективность — только у работающего здания: у стоящего она нулевая по причине выше. */}
          {efficiency && status.tone === 'ok' && (
            <div className="mt-1.5 border-t border-cyber-border/50 pt-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-cyber-text-dim">Эффективность</span>
                <span
                  className={`font-mono font-bold ${
                    efficiency.total >= EFFICIENCY_OK ? 'text-cyber-green' : efficiency.total >= EFFICIENCY_WARN ? 'text-orange-400' : 'text-cyber-red'
                  }`}
                >
                  {formatPercent(efficiency.total, 0)}
                </span>
              </div>
              <div className="h-1.5 bg-cyber-gray/20 rounded-full overflow-hidden mt-1">
                <div
                  className={`h-full transition-all ${
                    efficiency.total >= EFFICIENCY_OK ? 'bg-cyber-green' : efficiency.total >= EFFICIENCY_WARN ? 'bg-orange-400' : 'bg-cyber-red'
                  }`}
                  style={{ width: `${Math.max(2, Math.min(100, Math.round(efficiency.total * 100)))}%` }}
                />
              </div>
              <div className="text-[10px] text-cyber-gray-light mt-1">
                {efficiency.factors.length > 0
                  ? efficiency.factors.map((f) => `${f.label} ${formatPercent(f.value, 0)}`).join(' · ')
                  : 'Все условия в норме: корпус, режим, энергосеть, загрязнение, соседство и логистика не срезают выпуск.'}
              </div>
              <div className="text-[9px] text-cyber-gray-light/70 mt-0.5">
                Доля паспортной выработки на текущем уровне. Нехватка сырья сюда не входит — см. «Ресурсы».
              </div>
            </div>
          )}

          {/*
            Правило сильнее ручного нажатия: оно перещёлкнет обратно на ближайшей
            проверке. Молча возвращающаяся кнопка читается как поломка, поэтому
            называем виновника прямо здесь (bigplan 42).
          */}
          {canDisable && powerRules.length > 0 && (
            <div className="mt-1.5 border-t border-cyber-border/50 pt-1.5 text-[10px] text-cyber-gray-light">
              Остановкой управляет {powerRules.length > 1 ? 'автоматика' : 'правило'}:{' '}
              {powerRules.map(r => describeRule(r)).join('; ')}. Ручное переключение
              продержится до ближайшей проверки — правило меняется во вкладке «Настройки» →{' '}
              <button type="button" className="text-cyber-blue underline hover:text-cyber-text" onClick={onOpenRules}>
                «Правила»
              </button>.
            </div>
          )}
        </div>
      )}

      {/* Что лежит на складе и кто сюда возит (bigplan 48). Только база: у платформы склад свой. */}
      {placement && isStorageBuilding(building) && <StorageContents ctx={ctx} placement={placement} />}

      {/*
        Остаток жилы под добывающим зданием: по нему видно, когда искать новое место. Только у
        добытчика: складу на той же клетке жила безразлична, а совет «присмотрите место под
        следующую шахту» он показывал тоже (bigplan 71).
      */}
      {depositInfo && !isRuined && requiredDepositForBuilding(buildingId) ? (
        <div className="p-2 rounded border bg-cyber-dark/40 border-cyber-gray/30">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-cyber-text-dim">
              Месторождение: <span className="text-cyber-text">{RESOURCE_LABEL[deposit as ResourceType]}</span>
            </span>
            <span className="font-mono text-cyber-text">
              {formatNumber(D(depositInfo.left))}
              {' / '}
              {formatNumber(D(depositInfo.total))}
            </span>
          </div>
          <div className="h-1.5 bg-cyber-gray/20 rounded-full overflow-hidden mt-1">
            <div
              className={`h-full transition-all ${
                depositInfo.ratio < 0.15
                  ? 'bg-cyber-red'
                  : depositInfo.ratio < 0.4
                    ? 'bg-orange-400'
                    : 'bg-cyber-green'
              }`}
              style={{ width: `${Math.max(2, Math.round(depositInfo.ratio * 100))}%` }}
            />
          </div>
          {depositInfo.ratio < 0.15 ? (
            <div className="text-[10px] text-cyber-red mt-0.5">
              Жила почти выработана: присмотрите место под следующую шахту.
            </div>
          ) : null}
        </div>
      ) : null}

      {/*
        Идёт стройка или улучшение (bigplan.md, пункты 18–19). Блок объясняет, почему
        здание не производит, показывает остаток времени и даёт отменить — без отмены
        ошибочный клик по дорогому зданию заморозил бы ресурсы до конца работы.
      */}
      {activeJob && (
        <div className="bg-cyber-dark/40 p-2 rounded border border-cyber-blue/40">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-xs text-cyber-blue">
              <GameIcon icon="🏗️" />{' '}
              {activeJob.kind === 'build'
                ? 'Идёт постройка'
                : `Идёт улучшение до ур. ${activeJob.targetLevel ?? '?'}`}
            </div>
            <div className="text-xs font-mono text-cyber-text-dim tabular-nums">
              {formatJobRemaining(activeJob, nowTick)}
            </div>
          </div>

          <div className="h-1.5 rounded bg-cyber-black/60 overflow-hidden">
            <div
              className="h-full bg-cyber-blue transition-[width] duration-200"
              style={{ width: `${Math.round(jobProgress(activeJob, nowTick) * 100)}%` }}
            />
          </div>

          <button
            type="button"
            className="mt-2 w-full bg-red-600/70 hover:bg-red-600 text-white text-xs py-1.5 px-3 rounded"
            onClick={() => cancelTileJob(coord)}
          >
            Отменить и вернуть ресурсы
          </button>
        </div>
      )}

      {/* ФАЗА 8.5: Система уровней зданий. У руины её нет: за уровень здания, которое не заработает, брали полную цену. */}
      {!isRuined && <div className="bg-cyber-dark/40 p-2 rounded border border-cyber-green/30">
        <div className="text-xs text-cyber-text-dim mb-2"><GameIcon icon="⬆️" /> Улучшение здания</div>

        {(() => {
          // Рассчитываем стоимость улучшения
          const costFactor = upgradeCostFactor(buildingLevel);
          const upgradeCost: Array<{resource: string, amount: Decimal, available: Decimal, canAfford: boolean}> = [];
          // Пока на клетке идёт работа, новое улучшение в очередь не ставим.
          let canAffordUpgrade = buildingLevel < MAX_BUILDING_LEVEL && !activeJob;

          Object.entries(building.baseCost).forEach(([resource, baseCost]) => {
            const cost = D(baseCost).mul(costFactor);
            const available = resources[resource as ResourceType]?.amount || D(0);
            const canAfford = available.gte(cost);
            if (!canAfford) canAffordUpgrade = false;
            upgradeCost.push({ resource, amount: cost, available, canAfford });
          });

          if (building.creditCost) {
            const creditCost = building.creditCost.mul(costFactor);
            const canAfford = currency.credits.gte(creditCost);
            if (!canAfford) canAffordUpgrade = false;
            upgradeCost.push({ resource: 'credits', amount: creditCost, available: currency.credits, canAfford });
          }

          // «МАКС» — одна работа до уровня, на который хватит склада: показываем её до нажатия (Б7).
          const maxPlan = activeJob
            ? null
            : planUpgrade(building, buildingLevel, (r) => resources[r]?.amount ?? D(0), currency.credits, MAX_BUILDING_LEVEL);

          // Рассчитываем возврат за понижение
          const refundLines = Object.entries(
            downgradeRefund(building, buildingLevel, downgradeRate, paidUpgradeCredits).refund,
          ).map(([resource, amount]) => ({ resource, amount: D(amount) }));

          return (
            <>
              {!upgradeUseful && (
                <div className="text-[11px] text-cyber-text-dim mb-2">
                  Уровень этому зданию ничего не даёт: оно работает по паспортным числам.
                </div>
              )}
              <div className="flex items-center gap-2">
                {upgradeUseful && <>
                <button
                  className="flex-1 bg-green-600/80 hover:bg-green-600 text-white text-xs py-2 px-3 rounded flex items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => upgradeBuildingAt(coord)}
                  disabled={!canAffordUpgrade}
                >
                  <ArrowUp size={14} />
                  <span>Улучшить (Ур. {buildingLevel + 1})</span>
                </button>
                <button
                  className="bg-cyan-600/80 hover:bg-cyan-600 text-white text-xs py-2 px-2 rounded flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => useGameStore.getState().maxUpgradeBuildingAt(coord)}
                  disabled={!canAffordUpgrade}
                  title={maxPlan ? `Улучшить сразу до ур. ${maxPlan.level}: займёт ${formatTime(maxPlan.seconds)}` : 'Улучшить, насколько хватит склада'}
                >
                  <span className="font-bold">МАКС</span>
                </button>
                </>}
                {/* У первого уровня понижать некуда: кнопка «Понизить (Ур. 0)» стояла серой у каждого нового здания. */}
                {buildingLevel > 1 && <button
                  className="flex-1 bg-orange-600/80 hover:bg-orange-600 text-white text-xs py-2 px-3 rounded flex items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => void askDowngrade()}
                  disabled={!!activeJob}
                >
                  <ArrowDown size={14} />
                  <span>Понизить (Ур. {buildingLevel - 1})</span>
                </button>}
              </div>

              {/* Стоимость улучшения */}
              {upgradeUseful && buildingLevel < MAX_BUILDING_LEVEL && upgradeCost.length > 0 && (
                <div className="text-[10px] mt-2 p-1.5 bg-green-900/20 rounded border border-green-500/30">
                  <div className="text-green-400 font-semibold mb-1"><GameIcon icon="📈" /> Стоимость улучшения:</div>
                  <div className="flex flex-wrap gap-2">
                    {upgradeCost.map(({ resource, amount, canAfford }) => (
                      <span key={resource} className={canAfford ? 'text-green-300' : 'text-red-400'}>
                        <IconText>{resource === 'credits' ? '💰' : RESOURCE_LABEL[resource as ResourceType]}</IconText> {formatNumber(amount)}
                      </span>
                    ))}
                  </div>
                  {maxPlan && maxPlan.level > buildingLevel + 1 && (
                    <div className="mt-1 pt-1 border-t border-green-500/20 text-green-200/80">
                      «МАКС» — сразу до ур. {maxPlan.level}, займёт {formatTime(maxPlan.seconds)}:{' '}
                      {Object.entries(maxPlan.price).map(([res, amount]) => (
                        <span key={res} className="mr-2 whitespace-nowrap">
                          <IconText>{res === 'credits' ? '💰' : RESOURCE_LABEL[res as ResourceType]}</IconText> {formatNumber(amount)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Возврат за понижение */}
              {buildingLevel > 1 && refundLines.length > 0 && (
                <div className="text-[10px] mt-2 p-1.5 bg-orange-900/20 rounded border border-orange-500/30">
                  <div className="text-orange-400 font-semibold mb-1"><GameIcon icon="📉" /> Возврат за понижение ({Math.round(downgradeRate * 100)}%):</div>
                  <div className="flex flex-wrap gap-2">
                    {refundLines.map(({ resource, amount }) => (
                      <span key={resource} className="text-orange-300">
                        <IconText>{resource === 'credits' ? '💰' : RESOURCE_LABEL[resource as ResourceType]}</IconText> {formatNumber(amount)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {/* Уровни, поднятые до записи уплаченного (bigplan 71): молча не вернуть кредиты — хуже, чем сказать. */}
              {buildingLevel > 1 && building.creditCost && !refundLines.some((line) => line.resource === 'credits') && (
                <div className="text-[10px] mt-2 text-cyber-text-dim">
                  Кредиты за понижение не вернутся: игра не знает, сколько за этот уровень заплачено.
                </div>
              )}

              <div className="text-[10px] text-cyber-gray-light mt-2 space-y-0.5">
                {upgradeUseful && <div><GameIcon icon="💡" /> Каждый уровень прибавляет столько же, сколько первый: и выпуск, и расход</div>}

                {/* Что выпускает: ресурсы, очки, влияние, кредиты. */}
                {output && (
                  <>
                    <div><GameIcon icon="🎯" /> Производство на уровне {buildingLevel}: {output}</div>
                    {buildingLevel < MAX_BUILDING_LEVEL && (
                      <div><GameIcon icon="🔮" /> На уровне {buildingLevel + 1}: {outputText(building, buildingLevel + 1)}</div>
                    )}
                  </>
                )}
                {defense && <div><GameIcon icon="🎯" /> {defense}</div>}

                {/* Вместимость (для складов) */}
                {building.productionMultipliers && Object.keys(building.productionMultipliers).length > 0 && (() => {
                  const effective = expandWarehouseProductionMultipliers(
                    building.id,
                    building.productionMultipliers,
                    BASE_RESOURCE_MAX
                  );
                  const entries = Object.entries(effective);
                  const LIMIT = 8;

                  const fmt = (lvl: number) => {
                    const parts = entries.map(([res, amt]) =>
                      `${RESOURCE_LABEL[res as ResourceType]} +${formatNumber(D(amt).mul(lvl).mul(capacityMultiplier(res)))}`
                    );
                    const shown = parts.slice(0, LIMIT);
                    const more = parts.length - shown.length;
                    return `${shown.join(', ')}${more > 0 ? `, … +ещё ${more}` : ''}`;
                  };

                  return (
                    <>
                      {/* Здесь печатался сам номер уровня вместо разбивки по ресурсам:
                          fmt() собран как раз для этого, но его забыли вызвать. */}
                      <div className="text-purple-300"><GameIcon icon="📦" /> Вместимость на уровне {buildingLevel}: {fmt(buildingLevel)}</div>
                      {buildingLevel < MAX_BUILDING_LEVEL && (
                        <div className="text-purple-400"><GameIcon icon="🔮" /> На уровне {buildingLevel + 1}: {fmt(buildingLevel + 1)}</div>
                      )}
                    </>
                  );
                })()}
              </div>
            </>
          );
        })()}
      </div>}

      {/* PHASE 4: ЭВОЛЮЦИЯ ЗДАНИЙ */}
      {(() => {
        // Проверяем, разблокирована ли эволюция
        // На платформе её нет: эволюция меняет здание базы на клетке с теми же координатами.
        if (!ascension.unlocks.buildingEvolution || platformId || isRuined) return null;

        const evolutionConfig = BUILDING_EVOLUTIONS[buildingId];
        if (!evolutionConfig || !evolutionConfig.tiers || evolutionConfig.tiers.length === 0) return null;

        const currentEvolution = getCurrentEvolution(buildingId, evolutionLevel);
        const nextEvolution = getNextEvolution(buildingId, evolutionLevel);
        const currentMultiplier = getEvolutionMultiplier(buildingId, evolutionLevel);

        if (!nextEvolution) {
          // Максимальная эволюция достигнута
          return (
            <div className="bg-gradient-to-r from-purple-900/40 to-pink-900/40 p-2 rounded border border-purple-500/50">
              <div className="flex items-center gap-2 text-xs text-purple-300">
                <Sparkles size={14} className="text-purple-400" />
                <span className="font-bold"><GameIcon icon="⭐" /> МАКС. ЭВОЛЮЦИЯ</span>
              </div>
              <div className="text-[10px] text-purple-200 mt-1">
                {currentEvolution?.nameRu || 'Максимальная форма'}: Множитель производства ×{currentMultiplier}
              </div>
            </div>
          );
        }

        const canEvolveLevel = buildingLevel >= nextEvolution.level;

        // Проверяем стоимость
        const hasEnoughCredits = !nextEvolution.cost?.credits || currency.credits.gte(nextEvolution.cost.credits);
        // availableQuantumPoints — number, а цена эволюции — Decimal; сравниваем так же,
        // как evolveBuildingAt в сторе, иначе кнопка расходилась бы с реальной проверкой.
        const hasEnoughQP = !nextEvolution.cost?.quantum_points || quantumPoints >= Number(nextEvolution.cost.quantum_points);
        const canAfford = hasEnoughCredits && hasEnoughQP;
        const canEvolve = canEvolveLevel && canAfford;

        const progressPercent = Math.min(100, (buildingLevel / nextEvolution.level) * 100);

        return (
          <div className="bg-gradient-to-r from-purple-900/20 to-pink-900/20 p-2 rounded border border-purple-500/30">
            <div className="text-xs text-cyber-text-dim mb-2 flex items-center gap-2">
              <Sparkles size={14} className="text-purple-400" />
              <span><GameIcon icon="🧬" /> Эволюция здания</span>
            </div>

            {currentEvolution && (
              <div className="text-[10px] text-purple-300 mb-2">
                <GameIcon icon="✨" /> Текущая: {currentEvolution.nameRu} (×{currentMultiplier} производство)
              </div>
            )}

            <div className="mb-2">
              <div className="flex justify-between text-[10px] text-cyber-text-dim mb-1">
                <span>Прогресс до следующей эволюции</span>
                <span>{buildingLevel} / {nextEvolution.level}</span>
              </div>
              <div className="w-full bg-cyber-dark/60 h-2 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-purple-500 to-pink-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {nextEvolution.cost && (
              <div className="text-[10px] text-cyber-text-dim mb-2 flex flex-wrap gap-2">
                {nextEvolution.cost.credits && (
                  <span className={hasEnoughCredits ? 'text-cyber-green' : 'text-cyber-red'}>
                    <GameIcon icon="💰" /> {formatNumber(nextEvolution.cost.credits)}
                  </span>
                )}
                {nextEvolution.cost.quantum_points && (
                  <span className={hasEnoughQP ? 'text-cyber-green' : 'text-cyber-red'}>
                    <GameIcon icon="⚛️" /> {formatNumber(nextEvolution.cost.quantum_points)} QP
                  </span>
                )}
              </div>
            )}

            <button
              className={`w-full text-xs py-2 px-3 rounded flex items-center justify-center gap-2 transition-all ${
                canEvolve
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white animate-pulse'
                  : 'bg-cyber-dark/60 text-cyber-text-dim cursor-not-allowed'
              }`}
              onClick={() => canEvolve && evolveBuildingAt(coord)}
              disabled={!canEvolve}
            >
              <Sparkles size={14} />
              <span>
                <IconText>{!canEvolveLevel
                  ? `Требуется уровень ${nextEvolution.level}`
                  : !canAfford
                  ? 'Недостаточно ресурсов'
                  : `Эволюционировать → ${nextEvolution.nameRu}`
                }</IconText>
              </span>
            </button>

            <div className="text-[10px] text-purple-200/80 mt-2 space-y-0.5">
              <div><GameIcon icon="🌟" /> {nextEvolution.nameRu}: ×{nextEvolution.multiplier} к производству</div>
              {nextEvolution.description && (
                <div className="text-purple-300/60"><IconText>{nextEvolution.description}</IconText></div>
              )}
            </div>
          </div>
        );
      })()}

    </div>
  );
}
