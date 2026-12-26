/**
 * Вкладка «Обзор» здания (bigplan 73): работает ли и почему нет — первой строкой, следом что выпускает и
 * берёт, улучшение, подробности свёрнутыми блоками, а выключить, понизить и снести — внизу, причём снос
 * последним и красным: раньше он стоял первой кнопкой, рядом с описанием.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import {
  useGameStore,
  demolitionCostOf,
  demolitionOptionsOf,
  DOWNGRADE_REFUND_RATE,
  movePriceAt,
} from '../../../features/gameStore';
import { takeToMove } from '../../../features/placement';
import { askDestruction } from '../../../features/confirmStore';
import { selectBuildings } from '../../../features/mapNavigation';
import { ruinRefundText } from '../../../features/ruins';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { aggregateCultureEffects, countCultureBuildings, isCultureBuilding } from '../../../core/constants/cultureBuildings';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { BUILDING_MODES } from '../../../core/gameTypes.buildings';
import type { ResourceType } from '../../../core/gameTypes';
import { depositLabel } from '../../../core/i18n/label';
import { D, formatMultiplier, formatNumber, formatPercent, formatTime } from '../../../core/math/format';
import { activeGridOf } from '../../../core/systems/activeGrid';
import { baseCapsMultiplier, energyStorageFrom } from '../../../core/systems/baseStorage';
import { downgradeRefund } from '../../../core/systems/baseStock';
import { describeRule, rulesControlling, rulesOf } from '../../../core/systems/buildingRules';
import { baseTileProblem, type RosterProblem } from '../../../core/systems/buildingRoster';
import { capacityText, cultureText, currencyText, defenseText, outputText } from '../../../core/systems/buildingOutput';
import { demolishMessage, downgradeMessage, formatRefund } from '../../../core/systems/confirmTexts';
import { defenseLossNote } from '../../../core/systems/defenseHelp';
import { jobProgress } from '../../../core/systems/construction';
import { PASSPORT_FORCE, defenseForce, passportGap } from '../../../core/systems/defenseForce';
import { strayBuildingText } from '../../../core/systems/defensePlacement';
import { planDemolition } from '../../../core/systems/demolition';
import { depositSeconds } from '../../../core/systems/depositLife';
import { energyAfterDemolition, energyWarning } from '../../../core/systems/demolitionEnergy';
import { RUIN_REFUND_MAX, RUIN_REFUND_MIN, requiredDepositForBuilding } from '../../../core/systems/deposits';
import { happinessProductionMultiplier } from '../../../core/systems/happinessProduction';
import { hullOutputMultiplier } from '../../../core/systems/hullPenalty';
import { baseEffectsOf } from '../../../core/systems/mapBonuses';
import { baseOutputMeter } from '../../../core/systems/outputMeter';
import { storageBuildingFor } from '../../../core/systems/priceWait';
import { isMovable } from '../../../core/systems/moveBuilding';
import { isStorageBuilding } from '../../../core/systems/storageNetwork';
import { scaleCounts } from '../../../core/systems/supportUpkeep';
import { tileConditions } from '../../../core/systems/tileConditions';
// Те же пороги, что у полосы эффективности на карте: цвет в инспекторе и на клетке не должен расходиться.
import { EFFICIENCY_OK, EFFICIENCY_WARN } from '../../../core/systems/tileEfficiency';
import { ratesText, tileRates, type TileRates } from '../../../core/systems/tileRates';
import { Fold, Meter } from '../../ui';
import { IconText } from '../../ui/icons';
import { ProblemText } from '../building/ProblemText';
import { VeinNext } from '../building/VeinNext';
import { PlaceLink } from '../PlaceLink';
import { EvolutionBlock } from './EvolutionBlock';
import { FlowFold } from './FlowFold';
import { formatJobRemaining, type BuildingTileContext, type TilePlacement } from './model';
import { PlatformTileNotice } from './shared';
import { StorageContents } from './StorageContents';
import { UpgradeBlock } from './UpgradeBlock';

interface OverviewTabProps {
  ctx: BuildingTileContext;
  placement: TilePlacement | null;
  /** Перейти во «Настройки» сразу на подвкладку правил. */
  onOpenRules: () => void;
  onOpenNeighborhood: () => void;
}

/** Ниже этой доли выпуска здание не «работает плохо», а стоит. */
const STANDS_STILL = 0.005;

/** Состояние одной строкой: точка — работает, квадрат — стоит. Цвет — не единственный признак. */
function StatusLine({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'off'; children: ReactNode }) {
  const color = { ok: 'text-accent', warn: 'text-warning', bad: 'text-danger', off: 'text-content-muted' }[tone];
  return (
    <p className="flex items-baseline gap-2 text-sm font-semibold leading-snug text-content-primary">
      <span aria-hidden="true" className={`shrink-0 text-[12px] ${color}`}>
        {tone === 'ok' || tone === 'warn' ? '●' : '■'}
      </span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="text-[12px] leading-snug text-content-muted">{children}</p>
);

export function OverviewTab({ ctx, placement, onOpenRules, onOpenNeighborhood }: OverviewTabProps) {
  const {
    grid, coord, tileKey, buildingId, building, level, evolutionLevel, isDisabled, activeJob, isRuined, deposit,
    depositInfo, platformId, platformTileState,
  } = ctx;

  const resources = useGameStore((s) => s.resources);
  const allBuildings = useGameStore((s) => s.buildings);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  const pollutionEfficiency = useGameStore((s) => s.pollution.efficiencyMultiplier);
  // Бонус музеев и Вечного маяка к выпуску базы — тот же множитель, что берёт тик (bigplan 52).
  const cultureWork = useGameStore((s) => s.energyFlow.cultureWork);
  const cultureProductivity = useMemo(
    () => aggregateCultureEffects(scaleCounts(countCultureBuildings(allBuildings), cultureWork)).globalProductivity,
    [allBuildings, cultureWork],
  );
  // Счастье населения — тоже множитель выпуска базы (п. 163).
  const happinessProduction = useGameStore((s) => happinessProductionMultiplier(s.culture.happiness.current));
  const hull = useGameStore((s) => hullOutputMultiplier(s.combat));
  // Лаборатории, фермы и культура: какую часть своего они отдают при такой энергосети.
  const supportWork = useGameStore((s) => s.energyFlow.work[buildingId]);
  // Культура и очки культурных зданий растут и падают со счастьем (шаг множит их сам); у прочих — null.
  const cultureIncome = useGameStore((s) => (isCultureBuilding(buildingId) ? s.culture.happiness.productivityMultiplier : null));
  const energyFlow = useGameStore((s) => (platformId ? 0 : (s.energyFlow.tiles[tileKey] ?? 0)));
  const tileBuffer = useGameStore((s) => s.grid.buffers[tileKey]);
  // Настройки клеток есть только у базы: на платформе тот же ключ указывал бы на чужое здание.
  const settings = useGameStore((s) => (platformId ? undefined : s.grid.tileSettings?.[tileKey]));
  // Понижение отдаёт ₡ только из уплаченных за улучшения этой клетки (bigplan 71, А1).
  const paidUpgradeCredits = useGameStore((s) => activeGridOf(s).grid.tileUpgradeCredits?.[tileKey]);

  const touch = useMediaQuery('(hover: none)');
  const removeBuildingAt = useGameStore((s) => s.removeBuildingAt);
  const selectTile = useGameStore((s) => s.selectTile);
  const downgradeBuildingAt = useGameStore((s) => s.downgradeBuildingAt);
  const toggleBuildingDisabled = useGameStore((s) => s.toggleBuildingDisabled);
  const cancelTileJob = useGameStore((s) => s.cancelTileJob);

  /*
   * Снос спрашивает (аудит 12.2026, п. 102). Руину разбираем без вопроса — работать она уже не может.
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
        message: [
          // Последняя турель перед волной — первой строкой (bigplan 77). На платформе бой свой.
          state.galaxies.activePlatformId ? null : defenseLossNote(state, [tileKey]),
          demolishMessage({
            name: building.name,
            level,
            evolution: evolutionLevel,
            refund: plan.refund,
            refundCredits: plan.refundCredits,
            rate: activeJob?.kind === 'build' ? undefined : plan.rate,
          }),
        ].filter(Boolean).join('\n'),
        warning: platformId ? undefined : energyWarning(energyAfterDemolition(state, state.energyFlow.tiles, [tileKey])),
        confirmText: 'Снести',
        type: 'alert',
      });
      if (!agreed) return;
    }
    removeBuildingAt(coord);
    // Клетка остаётся выбранной: рядом откроется каталог для неё же — сносят чаще всего ради замены.
    selectTile(coord);
  };
  const movable = isMovable(buildingId);
  // Цена зависит только от числа копий и уплаченного за клетку — они и есть повод посчитать заново.
  const paidCredits = useGameStore((s) => activeGridOf(s).grid.tilePaidCredits?.[tileKey]);
  const movePriceText = useMemo(() => {
    void paidCredits;
    const { credits, ...cost } = movePriceAt(useGameStore.getState(), coord)?.price ?? {};
    return movable && building.count > 0 ? formatRefund(cost, credits) : '';
  }, [movable, building.count, coord, paidCredits]);
  /** Что вернёт разбор руины. Долю бросает кубик при нажатии, поэтому сумма — от и до (bigplan 73). */
  const ruinRefund = useMemo(() => (isRuined ? ruinRefundText([tileKey]) : null), [isRuined, tileKey]);

  // Кредиты не вернутся — спрашиваем: уровень за триллионы снимался одним нажатием (bigplan 73).
  const askDowngrade = async () => {
    const loss = downgradeMessage(building, level, paidUpgradeCredits);
    const agreed =
      loss === null ||
      (await askDestruction({
        title: `Понизить «${building.name}» до уровня ${level - 1}?`,
        message: loss,
        confirmText: 'Понизить',
        type: 'alert',
      }));
    if (agreed) downgradeBuildingAt(coord);
  };
  const downgradeBack = useMemo(() => {
    if (level <= 1) return null;
    const { credits, ...refund } = downgradeRefund(building, level, DOWNGRADE_REFUND_RATE.get(), paidUpgradeCredits).refund;
    return { text: formatRefund(refund as Partial<Record<ResourceType, Decimal>>, credits ?? D(0)), noCredits: Boolean(building.creditCost?.gt(0)) && !credits?.gt(0) };
  }, [building, level, paidUpgradeCredits]);

  /*
   * Часы для полосы работы. Тикают ТОЛЬКО когда на клетке идёт работа: стройка идёт секунды, и полоса
   * должна двигаться, даже если в состоянии больше ничего не меняется.
   */
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!activeJob) return;
    const id = setInterval(() => setNowTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [activeJob]);

  const canDisable = isBuildingDisableable(buildingId);
  /*
   * Кнопка «Отключить» и правила пишут ОДИН флаг `grid.tileDisabled` (bigplan 42). Но ручное нажатие
   * откатится на ближайшей проверке, и без пометки это читается как сломанная кнопка.
   */
  const powerRules = useMemo(() => rulesControlling(rulesOf(settings), 'power'), [settings]);

  const problem: RosterProblem | null = platformId
    ? null
    : baseTileProblem(tileKey, building, {
        grid: { depositReserves: grid.depositReserves, buffers: { [tileKey]: tileBuffer ?? {} } },
        resources,
        isPowered: placement?.power.isPowered ?? true,
        autoStopped: baseOutputMeter.stopped,
      });

  /*
   * Ставки — по множителям шага: их же показывают «Цепочки». Платформа считает выпуск сама, без режимов
   * и района, поэтому у неё паспорт × уровень (platformProduction.ts).
   */
  const ratesAt = (lvl: number): TileRates => {
    if (!platformId) return tileRates(grid, building, tileKey, lvl, baseOutputMeter);
    const side = (map: Partial<Record<ResourceType, Decimal>> | undefined) =>
      (Object.entries(map ?? {}) as Array<[ResourceType, Decimal]>)
        .filter(([resource, rate]) => resource !== 'energy' && rate.gt(0))
        .map(([resource, rate]) => ({ resource, rate: rate.mul(lvl) }));
    return { output: side(building.production), input: side(building.consumption) };
  };
  const rates = ratesAt(level);
  const state = useGameStore.getState();
  /** Прибавка места — с исследованиями и бонусами батарей, как её считает шаг (bigplan 71). */
  const capacityBonus = (resource: ResourceType): number =>
    baseCapsMultiplier(state).toNumber() *
    (resource === 'energy' ? energyStorageFrom(state.politics.activePolicies, state.artifacts) : 1);
  const station = building.production?.energy?.gt(0) ?? false;
  /** Что здание даёт на уровне: выпуск, энергия, валюта, место. null — уровень ему ничего не меняет. */
  const givesAt = (lvl: number): string | null => {
    const place = capacityText(building, lvl, capacityBonus, 3);
    const energy = energyFlow > 0 ? D(energyFlow).mul(lvl / level) : D(building.production?.energy ?? 0).mul(lvl);
    const parts = [
      ratesText(lvl === level ? rates.output : ratesAt(lvl).output),
      station ? `${formatNumber(energy)} ⚡/с` : '',
      currencyText(buildingId, lvl, supportWork ?? 1) ?? '',
      place ? `место: ${place}` : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : null;
  };
  // Сила в бою, а не паспорт: исследования и Ядро умножают турель втрое (bigplan 77).
  const platform = platformId ? state.galaxies.platforms.find((p) => p.id === platformId) ?? null : null;
  const force = building.combat || building.defense ? defenseForce(building, state, platform) : PASSPORT_FORCE;
  const defense = defenseText(building, force);
  const defenseGap = passportGap(building, force);
  const gives = givesAt(level) ?? defense ?? cultureText(buildingId, (cultureIncome ?? 1) * (supportWork ?? 1));

  /*
   * Эффективность — доля паспортной выработки, которую клетка получает от условий (tileConditions.ts).
   * Нехватку сырья сюда не подмешиваем: о ней говорит строка состояния. Только для главной базы.
   */
  const produced = Object.keys(building.production ?? {}) as ResourceType[];
  // Для смешанных зданий берём не энергию: к ней половина множителей не применяется.
  const mainOutput = produced.find((r) => r !== 'energy') ?? produced[0];
  /** Во сколько раз больше паспорта уровня выпускает здание. Станцию с собственным расходом не сравнить: её вклад — уже за вычетом. */
  const actual = (() => {
    const passport = D(mainOutput ? building.production[mainOutput] ?? 0 : 0).toNumber() * level;
    if (!(passport > 0)) return undefined;
    if (mainOutput !== 'energy') return (rates.output.find((r) => r.resource === mainOutput)?.rate.toNumber() ?? 0) / passport;
    return building.consumption?.energy?.gt(0) || building.energyConsumption?.gt(0) ? undefined : energyFlow / passport;
  })();
  const efficiency = useMemo(() => {
    if (platformId || !placement) return null;
    if (!mainOutput) {
      // Очки, влияние и кредиты корпус не режет: они идут мимо выпуска заводов.
      if (supportWork === undefined && cultureIncome === null) return null;
      const factors = [
        { label: 'энергосеть', value: supportWork ?? 1 },
        { label: 'счастье', value: cultureIncome ?? 1 },
      ];
      return {
        boost: 1,
        total: factors.reduce((total, { value }) => total * value, 1),
        factors: factors.filter(({ value }) => Math.abs(value - 1) >= 0.005),
      };
    }
    return tileConditions({
      resource: mainOutput,
      mode: BUILDING_MODES[settings?.mode ?? 'normal'] ?? BUILDING_MODES.normal,
      energyEfficiency,
      pollutionEfficiency,
      proximity: building.proximityMultiplier ?? 1,
      logistics: placement.logistics.efficiency,
      culture: cultureProductivity,
      happiness: happinessProduction,
      hull,
      actual,
    });
  }, [platformId, placement, mainOutput, actual, building.proximityMultiplier, settings?.mode, energyEfficiency, pollutionEfficiency, cultureProductivity, happinessProduction, supportWork, cultureIncome, hull]);

  // Поставить здание на чужую сетку больше нельзя, но в старых сейвах такие остались (bigplan 52, 77).
  const wrongGrid = strayBuildingText(buildingId, platformId ? 'platform' : 'base');
  const sameKeys = useMemo(
    () => Object.keys(grid.tiles).filter((k) => grid.tiles[k] === buildingId),
    [grid.tiles, buildingId],
  );
  const nearest = placement?.power.nearest;
  const ownDeposit = requiredDepositForBuilding(buildingId);
  const lifeSeconds = platformId || isRuined
    ? null
    : depositSeconds(grid, building, tileKey, baseOutputMeter, baseEffectsOf(state.maps.currentMapId, state.proceduralGalaxies.galaxies));
  const works = !activeJob && !isDisabled && !isRuined && !problem;
  // Стоящее здание платит сети крохи и рывками: рядом с «берёт 18.6 руды» они выглядели бы его расходом.
  const draw = works && !platformId ? D(-energyFlow) : D(building.consumption?.energy ?? 0).mul(level);
  const takes = [ratesText(rates.input), draw.gt(0) ? `${formatNumber(draw)} ⚡/с` : ''].filter(Boolean).join(', ');

  const status = (): ReactNode => {
    if (isRuined) {
      return (
        <>
          <StatusLine tone="bad">Жила выработана: добычи здесь больше не будет</StatusLine>
          <Hint>
            Улучшать здание незачем. Разберите его — вернётся {Math.round(RUIN_REFUND_MIN * 100)}–
            {Math.round(RUIN_REFUND_MAX * 100)}% вложенного вместе с улучшениями.
          </Hint>
          <button type="button" className="btn btn-primary btn-block hud-touch" onClick={() => void demolish()}>
            Разобрать{ruinRefund && ` · вернётся ${ruinRefund}`}
          </button>
          {ownDeposit && !platformId && (
            <Hint>
              <VeinNext deposit={ownDeposit} buildingId={buildingId} />
            </Hint>
          )}
        </>
      );
    }
    if (activeJob) {
      return (
        <>
          <StatusLine tone="off">
            {activeJob.kind === 'build' ? 'Строится' : `Улучшается до ур. ${activeJob.targetLevel ?? level + 1}`} · осталось{' '}
            <span className="tabular-nums">{formatJobRemaining(activeJob, nowTick)}</span>
          </StatusLine>
          <Meter value={jobProgress(activeJob, nowTick)} tone="info" />
          <div className="flex items-center justify-between gap-3">
            <Hint>До конца работы здание не выпускает и не тратит.</Hint>
            <button type="button" className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]" onClick={() => cancelTileJob(coord)}>
              Отменить и вернуть ресурсы
            </button>
          </div>
        </>
      );
    }
    if (wrongGrid) {
      return (
        <>
          <StatusLine tone="bad">Здесь не действует</StatusLine>
          <Hint>{wrongGrid}</Hint>
        </>
      );
    }
    if (isDisabled) {
      return (
        <>
          <StatusLine tone="off">{powerRules.length > 0 ? 'Стоит: остановлено правилом' : 'Стоит: выключено'}</StatusLine>
          <Hint>Ничего не выпускает и не тратит.<IconText>{gives && ` Включённое даёт: ${gives}.`}</IconText></Hint>
        </>
      );
    }
    if (problem) {
      return (
        <>
          <StatusLine tone="bad">
            Стоит: <ProblemText problem={problem} onPlatform={false} withAdvice spot={{ key: tileKey, name: building.name }} />
          </StatusLine>
          {problem.kind === 'unpowered' && (
            <Hint>
              {nearest
                ? `Ближайший источник — «${nearest.name}»: до него ${nearest.distance} кл., а достаёт он на ${nearest.radius}.`
                : 'На карте нет ни одного работающего источника энергии.'}
            </Hint>
          )}
          {problem.kind === 'full' && problem.resource && (
            <Hint>
              Некуда складывать выпуск. Поставьте{' '}
              <PlaceLink target={{ to: 'building', buildingId: storageBuildingFor(problem.resource, allBuildings)?.id ?? 'warehouse_mk1' }}>
                склад
              </PlaceLink>
              , потребителя этого ресурса или продайте излишек.
            </Hint>
          )}
          {gives && <Hint>Должно давать: <IconText>{gives}</IconText></Hint>}
        </>
      );
    }
    // «Вспомогательное здание» про турель — ничего не сказать: ей, как и на базе, — «Готово к бою» и сила (bigplan 77).
    if (platformTileState && !(platformTileState === 'support' && defense)) {
      // Причину простоя на платформе называет её собственный тик (bigplan 45).
      return (
        <>
          <PlatformTileNotice state={platformTileState} />
          {gives && <Hint>По паспорту на этом уровне: <IconText>{gives}</IconText></Hint>}
        </>
      );
    }
    const stands = efficiency !== null && efficiency.total < STANDS_STILL;
    const weak = efficiency !== null && efficiency.total < EFFICIENCY_WARN;
    const cut = [...(efficiency?.factors ?? [])].sort((a, b) => a.value - b.value)[0];
    return (
      <>
        <StatusLine tone={stands ? 'bad' : weak ? 'warn' : 'ok'}>
          {stands ? `Стоит: ${cut?.label ?? 'условия'} ${formatPercent(cut?.value ?? 0, 0)}` : defense && !givesAt(level) ? 'Готово к бою' : 'Работает'}
          {gives && <span className="font-normal text-content-secondary"> · <IconText>{gives}</IconText></span>}
        </StatusLine>
        {defenseGap && (
          <Hint>
            По паспорту — {defenseGap}; остальное дают{' '}
            {platformId ? 'радары и военные политики' : 'исследования, Ядро, артефакты, политики и соседство'}.
          </Hint>
        )}
        {weak && !stands && cut && (
          <Hint>
            Вполсилы: {cut.label} {formatPercent(cut.value, 0)}.
          </Hint>
        )}
      </>
    );
  };

  return (
    <div className="space-y-3">
      <section className="space-y-1.5">
        {status()}
        {/* Строящееся и выключенное не тратит — строка выше так и говорит. */}
        {!isRuined && !activeJob && !isDisabled && takes && <Hint>Берёт: <IconText>{takes}</IconText></Hint>}
        {/*
          Правило сильнее ручного нажатия: оно перещёлкнет обратно на ближайшей проверке. Молча
          возвращающаяся кнопка читается как поломка, поэтому называем виновника (bigplan 42).
        */}
        {canDisable && powerRules.length > 0 && (
          <Hint>
            Выключателем управляет {powerRules.length > 1 ? 'автоматика' : 'правило'}: {powerRules.map((r) => describeRule(r)).join('; ')}.
            Нажатие продержится до ближайшей проверки.{' '}
            <button type="button" className="place-link" onClick={onOpenRules}>
              Правила<span aria-hidden="true"> ▸</span>
            </button>
          </Hint>
        )}
      </section>

      {/*
        Остаток жилы: по нему видно, когда искать новое место. Только у добытчика: складу на той же клетке
        жила безразлична, а совет про «следующую шахту» он показывал тоже (bigplan 71).
      */}
      {depositInfo && deposit && !isRuined && ownDeposit && (
        <section className="space-y-1 text-[12px]">
          <p className="flex justify-between gap-2 text-content-secondary">
            <span>Жила «{depositLabel(deposit)}»</span>
            <span className="tabular-nums">
              осталось {formatNumber(D(depositInfo.left))} из {formatNumber(D(depositInfo.total))}
            </span>
          </p>
          {/* Время, а не только штуки: делить 75.11K на 6.02/с игрок не обязан (bigplan 77). */}
          {lifeSeconds !== null && <p className="text-content-muted">При такой добыче хватит на {formatTime(lifeSeconds)}.</p>}
          <Meter value={depositInfo.ratio} tone={depositInfo.ratio < 0.15 ? 'danger' : depositInfo.ratio < 0.4 ? 'warning' : 'accent'} />
          {depositInfo.ratio < 0.15 && <p className="text-warning">Почти выработана: присмотрите место под следующий добытчик.</p>}
        </section>
      )}

      {/* Здание, которое здесь не действует, улучшать незачем: «ур. 2 → Влияние 0.40/с» обещало бы то, чего не будет. */}
      {!isRuined && !activeJob && !wrongGrid && <UpgradeBlock ctx={ctx} givesAt={givesAt} />}

      {sameKeys.length > 1 && (
        <button type="button" className="btn btn-block hud-touch" onClick={() => selectBuildings(sameKeys, tileKey)}>
          Выделить все такие же · {sameKeys.length}
        </button>
      )}
      {/* Рамку и Shift пальцем не повторить: с этого здания выделение начинают, дальше — касанием (bigplan 77). */}
      {touch && (
        <button type="button" className="btn btn-block hud-touch" onClick={() => selectBuildings([tileKey], tileKey)}>
          Выделить несколько
        </button>
      )}

      <div className="space-y-1">
        {efficiency && works && (
          <Fold
            title="Эффективность"
            note={
              <span className={efficiency.total >= EFFICIENCY_OK ? 'text-accent' : efficiency.total >= EFFICIENCY_WARN ? 'text-warning' : 'text-danger'}>
                {formatPercent(efficiency.total, 0)}
              </span>
            }
          >
            <div className="space-y-1 text-[12px] leading-snug text-content-secondary">
              {efficiency.factors.map((f) => (
                <p key={f.label} className="flex justify-between gap-2">
                  <span>{f.label}</span>
                  <span className={`tabular-nums ${f.value < 1 ? 'text-warning' : 'text-accent'}`}>{formatPercent(f.value, 0)}</span>
                </p>
              ))}
              {efficiency.boost !== 1 && (
                <p className="flex justify-between gap-2 border-t border-edge-subtle pt-1">
                  <span>и отдельно — Ядро, рой, исследования, престиж</span>
                  <span className="tabular-nums text-content-primary">{formatMultiplier(efficiency.boost)}</span>
                </p>
              )}
              <p className="text-content-muted">
                {efficiency.factors.length === 0 && 'Ничто не срезает выпуск. '}
                {efficiency.boost !== 1
                  ? `Вместе — ${formatPercent(efficiency.total * efficiency.boost, 0)} от паспорта уровня. `
                  : 'Доля от паспорта уровня. '}
                Нехватка сырья сюда не входит. Что рядом мешает и помогает —{' '}
                <button type="button" className="place-link" onClick={onOpenNeighborhood}>
                  Соседство<span aria-hidden="true"> ▸</span>
                </button>
              </p>
            </div>
          </Fold>
        )}
        {/* Что лежит на складе и кто сюда возит (bigplan 48). Только база: у платформы склад свой. */}
        {placement && isStorageBuilding(building) && <StorageContents ctx={ctx} placement={placement} />}
        <FlowFold
          ctx={ctx}
          placement={placement}
          rates={rates}
          idle={!works || (platformTileState !== null && platformTileState !== 'working' && platformTileState !== 'support')}
          modeEnergy={BUILDING_MODES[settings?.mode ?? 'normal']?.energyMultiplier ?? 1}
        />
        <EvolutionBlock ctx={ctx} />
        <Fold title="Описание">
          <div className="space-y-1 text-[12px] leading-snug text-content-secondary">
            <p>
              <IconText>{building.description}</IconText>
            </p>
            {[outputText(building, 1), defense, cultureText(buildingId), capacityText(building, 1, () => 1, 8)]
              .filter(Boolean)
              .map((text) => (
                <p key={text} className="text-content-muted">
                  По паспорту на первом уровне: {text}
                </p>
              ))}
          </div>
        </Fold>
      </div>

      {!isRuined && (
        <section className="border-t border-edge pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {canDisable && (
              <button type="button" className="btn hud-touch" onClick={() => toggleBuildingDisabled(coord)}>
                {isDisabled ? 'Включить' : 'Отключить'}
              </button>
            )}
            {level > 1 && (
              <button type="button" className="btn hud-touch" disabled={Boolean(activeJob)} onClick={() => void askDowngrade()}>
                Понизить до ур. {level - 1}
              </button>
            )}
            {movable && (
              <button type="button" className="btn hud-touch" disabled={Boolean(activeJob)} onClick={() => takeToMove(coord)}>
                Переставить
              </button>
            )}
            <button type="button" className="btn btn-danger hud-touch ml-auto" onClick={() => void demolish()}>
              Снести
            </button>
          </div>
          {movable && !activeJob && (
            <p className="mt-1.5 text-[12px] leading-snug text-content-muted">
              Перестановка: {movePriceText ? `${movePriceText}, уровень и настройки останутся` : 'бесплатно'}.
            </p>
          )}
          {downgradeBack && (
            <p className="mt-1.5 text-[12px] leading-snug text-content-muted">
              {activeJob ? 'Понизить можно, когда закончится работа. ' : ''}
              Понижение вернёт: {downgradeBack.text || 'ничего'}.
              {/* Уровни, поднятые до записи уплаченного (bigplan 71): молча не вернуть кредиты — хуже, чем сказать. */}
              {downgradeBack.noCredits && ' Кредиты не вернутся: игра не знает, сколько за этот уровень заплачено.'}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
