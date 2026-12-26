import { create } from 'zustand';
import type Decimal from 'break_eternity.js';
import type {
  Building,
  CombatState,
  DemonId,
  DemonsState,
  Enemy,
  GameState,
  GridCoord,
  GridState,
  NanoSwarmChannel,
  ProductionMatrixUpgradeId,
  ResourceState,
  ResourceType,
  ShipModuleId,
  TradeResourceType,
  SignalType,
  TradingOrder,
  MegastructureId,
  EndingId,
} from '../core/gameTypes';
import { D, formatNumber, formatPercent } from '../core/math/format.ts';
import { RESOURCE_LABEL } from '../core/constants/labels';
import { SAVE_VERSION, serializeGame, deserializeGame, migrateSave, type LoadedGameState } from './gameSave';
// Финансы — отдельный store, поэтому их снимок добавляется к payload здесь, а не внутри
// serializeGame (который работает только с GameState).
import { bankFacts, serializeFinance, hydrateFinance, registerGameCreditsAdapter, resetFinanceState, resetRunFinance } from './financeStore';
import { baseResearchPointsPerSecond, currencyProximityMultipliers } from '../core/production/currencyRates';
import { saveCurrentSaveIdToServer, getAuthHeaders, isAuthenticated, getCurrentSlotId } from '../utils/settingsApi';
import { ackGrants, fetchPendingGrants, markGrantsSeen, type PendingGrant } from '../utils/grantsApi';
import { forgetTabSlot, getSaveSession, getWriterId, markSaveLoaded, noteWorkingRow, patchSaveSession, recallTabSlot } from './saveRevision';
import { isReadableSave, saveProblemText, toSaveReason, type VaultChange, type VaultMark, type VaultOp } from './savePolicy';
import { createSaveWriter, type VaultTransfer } from './saveWriter';
import { holdForVault, settleVaultOp, vaultOutcomeNotice, withVaultHold } from './vaultBridge';
import { dropSnapshot, getSave, openSave, putSave, writeSnapshot } from './saveTransport';
import { fetchSlotSave, loadProblemText } from './saveLoader';
import { useUiStore } from './uiStore';
import { isBuildingDisableable } from '../core/constants/buildingCategories';
import {
  DEMON_BALANCE,
  DEMON_DEFS,
  UPGRADE_DEFS,
  computeCapsMultiplier,
  computeCombatMultiplier,
  computeSpeedMultiplier,
  computeTradeMultiplier,
  upgradeCost,
} from '../core/constants/progression';
import {
  INITIAL_NANO_SWARM,
  computeNanoAttackDpsPerSecond,
  computeNanoBoostMultiplier,
  computeNanoRepairHpPerSecond,
  nanoClamp01,
  normalizeNanoAllocation,
} from '../core/constants/nanoSwarm';
import {
  SHIP_MODULE_DEFS,
} from '../core/constants/ship';
import {
  STAR_CHART_UPGRADE_DEFS,
  computeStarChartAnomalySteelBonus,
  starChartUpgradeCost,
} from '../core/constants/starChart';
import {
  AEGIS_UPGRADE_DEFS,
  aegisUpgradeCost,
  computeAegisInterferenceMultiplier,
  computeAegisSmartTargetingEnabled,
  computeAegisShieldBoostMultiplier,
  computeAegisTurretOverdriveMultiplier,
  computeAegisAutoRepairPerSecond,
} from '../core/constants/aegis';
import {
  PRODUCTION_MATRIX_UPGRADE_DEFS,
  computeColdFusionEnergyMultiplier,
  computeMolecularStabilityDoubleChance,
  computeAutoSortEnabled,
  computeAutoSortStartRatio,
  computeAutoSortTargetRatio,
  productionMatrixUpgradeCost,
} from '../core/constants/productionMatrix';
import { updateAllProximityMultipliers } from '../utils/proximityHelpers';
import { TECHNOLOGIES, canResearchTechnology } from '../core/constants/technologies';
import { getEvolutionMultiplier } from '../core/constants/buildingEvolutions';
import { POLICIES, canActivatePolicy } from '../core/constants/policies';
import { aggregatePolicyEffects } from '../core/production/policyEffects';
import { GALAXIES, galaxyUnlockBlock, galaxyUnlockCost } from '../core/constants/galaxies';
import { SHIP_DEFINITIONS, calculateShipStats, calculateShipUpgradeCost, generateShipName } from '../core/constants/ships';
import { calculateLogisticsEfficiency } from '../utils/logisticsHelpers';
import { BASE_EVENT_INTERVAL_MIN, BASE_EVENT_INTERVAL_MAX, countEvent } from '../core/constants/randomEvents';
import { getAchievementById } from '../core/constants/achievements';
import { MEGASTRUCTURES, GAME_ENDINGS, achievedEndingIds, getMegastructureRewards, megastructureEffects, megastructureEnergyPerSecond, checkEndingRequirements, endingCheckStateFrom } from '../core/constants/megastructures';
import { ASCENSION_UPGRADES, ascensionGain, ascensionMultipliersFor, ascensionRunMultipliers, ascensionStatus, ascensionUnlocksFor } from '../core/constants/ascension';
import { ANCIENT_ARTIFACT_GALAXY, nextAncientArtifact } from '../core/constants/ancientArtifacts';
import { freshSubjects, markPrologueSeen, obsoleteLines, rearmedKeys, saidKeys, selectIcarusLine, type IcarusVerbosity } from '../core/icarus/icarus';
import { newArchiveFragments } from '../core/icarus/archive';
import {
  DEAL_REFRESH_MS,
  TRADER_LINES,
  TRADER_NAME,
  TRADER_WANTS,
  pickTraderWants,
  firstDeal,
  generateDeals,
  shouldMeetTrader,
  freshTraderDemand,
  quoteTraderSale,
} from '../core/constants/npcTrader';
import { canBuyPrestigeUpgrade, getTotalPrestigeBonuses, prestigeLevelsFor, prestigeRunMultipliers, quantumPointBreakdown, type QuantumPointsInput } from '../core/constants/prestige';
import { calculateArtifactBonuses, calculateMaxSlots, calculateUsedSlots, getUpgradeCost, shouldDropArtifactFromGalaxy, generateGalaxyArtifact } from '../utils/artifactHelpers';
import {
  canClaimDailyReward,
  claimDailyReward as applyDailyRewardClaim,
  collectContainer,
  generateDailyRewardsCalendar,
  sumRewards,
  updateDailyLogin,
  updateTimeBasedRewards,
} from '../utils/dailyRewardsHelpers';
import { describeGrantedReward, energyWithinRoom, settleResourceReward, type SettledReward } from '../core/systems/rewardGrant';
import { STARTER_QUESTS, questReward } from '../core/constants/quests';
import { getTotalRepeatableBonuses } from '../utils/repeatableResearchHelpers';
import { canFundRepeatable, payRepeatable, planRepeatablePayment, repeatableBulk, repeatableLines, repeatableStock } from '../core/systems/repeatableFunding';
import { shouldSpawnSignal, spawnSignal, calculateNextSignalTime, removeExpiredBoosts, isSignalExpired, getSignalRewardDescription, createBoostFromReward } from '../utils/signalHelpers';
import { REPEATABLE_RESEARCHES } from '../core/constants/repeatableResearch';
import { BUILDING_EVOLUTIONS, getNextEvolution } from '../core/constants/buildingEvolutions';
import { generateGalaxy, getDiscoveryCost } from '../utils/galaxyGenerator';
import { localizeGeneratedName, platformTitle, resourceLabel } from '../core/i18n/label';
import { rewardLabel, wholeNumber } from '../core/i18n/rewardLabel';
import {
  DOWNGRADE_REFUND_RATE,
  buildCreditCost,
  buildDurationSeconds,
  collectCompletedJobs,
  effectiveDisabledTiles,
  setUpgradeCostMult,
  type TileJob,
} from '../core/systems/construction';
import { createJob, splitCompleted, type Job } from '../core/systems/jobs';
import { scanGrid } from '../core/systems/gridScan';
import { createStorageRouter } from '../core/systems/storageNetwork';
import { keepReference } from '../core/systems/keepReference';
import { createBufferAccess, deliveryBuffer } from '../core/systems/tickBuffers';
import { createLogisticsRouteCache } from '../core/systems/logisticsRoutes';
import { EXPEDITION_COST, expeditionPlan, expeditionReport } from '../core/systems/expeditionLoot';
import { SHIP_SCRAP_REFUND_RATE, formatPoints } from '../core/systems/confirmTexts';
import { unpaidGalaxies } from '../core/systems/galaxyReward';
import {
  beginEnergyStep,
  computeEnergyBalance,
  createEnergyMeter,
  EMPTY_ENERGY_FLOW,
  energyNet,
  keepDecimal,
  keepRecord,
  noteOtherEnergy,
  noteRent,
  noteTileWork,
  drainEnergy,
  settleEnergy,
  withUnpoweredTiles,
  workOfTile,
} from '../core/systems/energyBalance';
import {
  advanceSupportShare,
  computeSupportWork,
  newRunSupportShare,
  nextRunSupportShare,
  scaleCounts,
  supplySupport,
  createSupportNoticeMemo,
  supportNotice,
} from '../core/systems/supportUpkeep';
import { chapterPrestigeOf, chapterReward, chapterStepsRemaining, currentChapter, isFeatureUnlocked, isSectionUnlocked, storyPrestigeOf } from '../core/constants/chapters';
import { scenarioAfterAscension, scenarioAfterPrestige } from '../core/systems/scenarioCycle';
import { blueprintPurchaseBlock, getBlueprint, isBuildingBlueprintOwned, isTechnologyBlueprintOwned } from '../core/constants/blueprints';
import { generateCurrencies } from '../core/systems/currencyGeneration';
import { megastructureInfluence } from '../core/systems/influenceIncome';
import { createInfluenceMemo, watchInfluence } from '../core/systems/influenceReserve';
import { outputMultiplier } from '../core/systems/productionOutput';
import { BROKER_KEEP_SHARE, baseBrokerMeter, createBrokerMeter, noteBrokerSales } from '../core/systems/broker';
import { dueAfterAway } from '../core/systems/afterAway';
import { grossOutput, ordinaryOutput } from '../core/systems/signalReward';
import { baseOutputMeter, beginOutputSample, noteOutputGain, resetOutputMeter } from '../core/systems/outputMeter';
import { baseOutputValue, noteOutputValue } from '../core/systems/outputValue';
import { advancePeakMeter, createPeakMeter } from '../core/systems/runPeak';
import { boughtUpgrades, runStartNow, runStartOf } from '../core/systems/runStart';
import { netRatePerSecond } from '../core/systems/netRate';
import {
  buyUnitPrice,
  exportEnergyPrice,
  importEnergyPrice,
  marketQuote,
  sellUnitPrice,
  tradeLinePerSecond,
  tradeTermsFrom,
  tradeTermsOf,
} from '../core/systems/marketPrice';
import { buildingGateOf } from '../core/systems/buildingAccess';
import { isSpotBuyOpen } from '../core/systems/spotMarket';
import { buyOrderCollateral, closedOrderNotice, returnSaleCollateral, settleLimitOrders, type ClosedOrder, type SoldOverflow } from '../core/systems/marketOrders';
import { deliverContracts, deliveryText } from '../core/systems/contractDelivery';
import {
  createContract,
  lateGoodsOutput,
  type ContractInput,
  type MarketView,
} from '../core/systems/contracts';
import { autoStoppedBuildings } from '../core/systems/autoStop';
import { recordPrices } from '../core/systems/marketHistory';
import { keepNotices, noticesOfPastRun, waveNotice, withAwayNotice, type TickNotice } from '../core/systems/noticeLog';
import { awayNotice, tellAway } from '../core/systems/awayText';
import { isInputStarved } from '../core/systems/flowMap';
import { autoSellAmount } from '../core/systems/autoSell';
import { autoSortVictims } from '../core/systems/autoSort';
import { megastructureTechnologies } from '../core/systems/megastructureAccess';
import { addFunds, canFundMegastructure, canStartMegastructure, hasFunds, isFullyFunded, planContribution, withdrawalOf } from '../core/systems/megastructureFunding';
import { bumpMastery, isDemonMastered } from '../core/systems/demonMastery';
import { dropExpiredEvents, eventNotificationType, nextEventDelay, recordEvents } from '../core/systems/randomEventSchedule';
import { runScrubber, stepPollution, wasteFlow } from '../core/systems/pollution';
import { bulkSettingsNotice, copySettings, hasWorkMode, modeOf, siblingsOf, spreadMode } from '../core/systems/bulkSettings';
import { advanceSchedule, createTickSchedule } from '../core/systems/tickSchedule';
import { countBuildings, countUnfinished, isEmptyPlan, planDemolition, uncountBuildings } from '../core/systems/demolition';
import { activeGridOf, clearTiles, moveTile, patchActiveGrid } from '../core/systems/activeGrid';
import { moveBlock, movePrice } from '../core/systems/moveBuilding';
import { placementRefusal, shortageOf } from '../core/systems/placement';
import { upgradeRefusal } from '../core/systems/upgradeUse';
import {
  STARTER_MAP_DEPOSITS,
  absentOnGrid,
  drainDeposit,
  depositRatio,
  isDepositExhausted,
  isTileRuined,
  requiredDepositForBuilding,
  rollRuinRefundRate,
  type DepositReserves,
} from '../core/systems/deposits';
import {
  describeGrant,
  grantMessage,
  measureGrant,
  type GrantOutcome,
  isEmptyGrant,
  parseGrantDeltas,
  selectAckableGrants,
  selectGrantsForSlot,
  grantTitle,
} from '../core/systems/adminGrant';
import { computeOfflineMining, isWorthTelling } from '../core/systems/offlineProgress';
import { currentGuildBoosts, guildMultiplier, NO_GUILD_BOOSTS, readSavedGuildBoosts } from '../core/systems/guildBoosts';
import { computePlatformTick, withoutDisabledTiles } from '../core/systems/platformProduction';
import { gatherPlatformForce, restPlatformShield, stepPlatformFight } from '../core/systems/platformFight';
import { platformBattle } from '../core/systems/platformSafety';
import { fuelAdvice, isFuelOut } from '../core/systems/platformFuel';
import { stepAutoTransport } from '../core/systems/platformExport';
import {
  BASE_SHIELD_ID,
  BASE_TURRET_ID,
  countBaseDefense,
} from '../core/systems/baseDefenseStatus';
import {
  computePlatformDefense,
  platformBuildLock,
  platformShieldMax,
} from '../core/systems/platformDefense';
import {
  PLATFORM_FIRST_WAVE_SECONDS,
  PLATFORM_WAVE_INTERVAL_SECONDS,
  normalizePlatformEnemies,
  spawnPlatformWave,
} from '../core/systems/platformWaves';
import { NEW_PLATFORM_HULL, PLATFORM_CREDIT_COST, PLATFORM_INFLUENCE_COST, platformRepairCost, platformUpgradeCost } from '../core/systems/platformCost';
import { shipRepairCost } from '../core/systems/shipCost';
import { platformLossMessage, platformTrophyText, rememberLostPlatforms } from '../core/systems/platformTexts';
import {
  BASE_POST,
  FleetSession,
  orderShip,
  baseNeedDps,
  dpsToClear,
  fleetFireShare,
  fleetWaveShare,
  fromDock,
  isIntercepted,
  releaseOrphanShips,
  sendToDock,
} from '../core/systems/fleetBattle';
import { fleetNotices } from '../core/systems/fleetNotices';
import {
  caravanHull,
  caravanRoute,
  caravanSeconds,
  caravanUpgradeCost,
  overCapacity,
  routeRisk,
  stepCaravanBattle,
} from '../core/systems/caravanBattle';
import { addBoost, boostEffects } from '../core/systems/activeBoosts';
import { innovationGift } from '../core/systems/freeTechnology';
import { rememberTrip } from '../core/logistics/caravanForm';
import { gridRefusal } from '../core/systems/defensePlacement';
import { hullOutputMultiplier } from '../core/systems/hullPenalty';
import { freeDepositTypes, isOracleCandidate, pickFastestPayback, type OracleGate } from '../core/systems/oracleAdvice';
import { fullResources } from '../core/systems/payback';
import { payTransportFuel } from '../core/systems/transportFuel';
import { futureShiftMs, shiftTimers } from '../core/systems/timeShift';
import { awayClock, noteSimulated, readSaveMarks, restartClock, trustedNow } from './awayClock';
import { stockCeiling } from '../core/systems/stockCeiling';
import { addProduced, createProducedMeter, flushProduced, noteProduced } from '../core/systems/producedTotals';
import { playSfx } from '../core/audio/sfx';
import { SCENARIO_DONE_TITLE, availableScenarioSteps, isFirstWaveNear, type ScenarioStep } from '../core/constants/scenario';
import { subscribeTuning, whenTuningReady } from '../core/tuning/tuning';
import { balanceNumber } from '../core/tuning/balance';

/*
 * Когда последний раз проверяли условие текущей цели сценария. Вне стора: это троттлинг,
 * а не игровое состояние, и в сейв ему попадать незачем.
 */
let lastScenarioCheckAt = 0;

/** Шаг, которым измеряют ставки перед расчётом отлучки: обычный шаг игры, база его и не заметит. */
const AWAY_MEASURE_STEP = 0.2;
const SCENARIO_CHECK_INTERVAL_MS = 1000;

/**
 * Сколько loadGame ждёт правки баланса с сервера конфигурации (core/tuning). Дольше — игрок
 * смотрит на пустой экран; не дождались — играем по значениям из кода, правка доедет по SSE.
 */
const TUNING_WAIT_MS = 4000;

/*
 * Уже применённые админские выдачи (bigplan.md, пункт 9). Живёт вне стора: это защита от
 * повторного начисления, а не игровое состояние.
 *
 * ПОЧЕМУ ДВА НАБОРА, А НЕ ОДИН. С переходом на очередь (utils/grantsApi.ts) выдача забирается
 * запросом, а не приходит событием, и дедупликации «на время жизни вкладки» стало мало:
 *   - applied — начислено в ПАМЯТЬ. Отсекает повтор в этой сессии (две вкладки, два события);
 *   - persisted — начисление доехало до СЕЙВА. Только такие можно подтверждать серверу: ack
 *     закрывает строку навсегда, и подтвердив несохранённое, мы потеряли бы его при перезагрузке.
 * persisted переживает перезагрузку (пишется в payload сейва рядом с finance), поэтому выдача,
 * применённая, но не подтверждённая из-за обрыва сети, не начислится второй раз.
 */
const appliedGrantIds = new Set<string>();
const persistedGrantIds = new Set<string>();

/** Снимок для payload сейва: см. serializeFinance — тот же приём, GameState тут ни при чём. */
function serializeAppliedGrants(): string[] {
  // Список растёт только на админских выдачах, но потолок нужен: сейв не место для журнала.
  return [...appliedGrantIds].slice(-200);
}

function hydrateAppliedGrants(raw: unknown): void {
  appliedGrantIds.clear();
  persistedGrantIds.clear();
  if (!Array.isArray(raw)) return;
  for (const id of raw) {
    if (typeof id !== 'string' || id.length === 0) continue;
    appliedGrantIds.add(id);
    // Раз оно пришло из сейва — оно в сейве и есть.
    persistedGrantIds.add(id);
  }
}

/** Параллельный забор очереди (загрузка + событие из канала) начислил бы дважды. */
let grantDrainInFlight = false;

/**
 * Итог применённых, но ещё не подтверждённых выдач. Отдельно от прохода drainPendingGrants:
 * запись сейва могла не удаться, и подтверждать выдачу будет уже следующий проход.
 */
const grantOutcomes = new Map<string, GrantOutcome>();

const grantStock = (state: GameState) => ({ currency: state.currency, base: state.grid.buffers.base ?? {} });

/** Идёт loadGame: очередь выдач в этот момент забирать нельзя — см. drainPendingGrants. */
let gameLoadInFlight = false;

/*
 * Какие правила автоматизации были истинны на прошлой проверке (bigplan 42). key = tileKey.
 * Вне стора и вне сейва: нужно ТОЛЬКО действию «Уведомить», чтобы отличить фронт от
 * постоянно истинного условия. В сохранении это был бы второй источник правды, который
 * однажды разойдётся со списком правил; после перезагрузки лишнее уведомление безобидно.
 */
const buildingRuleFiredCache = new Map<string, Record<string, boolean>>();

/**
 * Всё, что уходит в сейв. GameState сериализует ./gameSave.ts, а здесь к нему добавляется то, что
 * живёт вне его: финансы (отдельный стор) и список применённых выдач (bigplan.md, пункт 9) — по
 * нему после перезагрузки видно, что начисление уже учтено, даже если подтвердить его не удалось.
 *
 * Один сборщик на автосейв, ручную копию, перезапись, экспорт и локальный снимок: три почти
 * одинаковых литерала уже однажды стоили десяти секций, забытых в двух из них.
 */
export function buildSavePayload(): Record<string, unknown> {
  const state = useGameStore.getState();
  const now = Date.now();
  return {
    // Взнос в сейф биржи, на который сервер ещё не ответил, пока лежит на складе (п. 25).
    ...serializeGame(withVaultHold(state, getSaveSession().vaultOp)),
    savedAt: now,
    // Когда собран payload: по этому полю локальный снимок решает, новее ли он серверной версии. Отдельно от savedAt —
    // у сейвов прежних сборок тот сдвинут назад на непринятый доход за отсутствие.
    writtenAt: now,
    // Сколько партия прожила: по этому числу снимок и строка сервера сверяются без часов (awayClock.ts).
    simulated: Math.round(awayClock.simulated),
    finance: serializeFinance(),
    appliedGrants: serializeAppliedGrants(),
    // Только для расчёта отсутствия: сохранённые ставки уже умножены на «Общую смену» (guildBoosts.ts).
    guildBoosts: guildBoostsOf(state),
  };
}

/** Усиления гильдии, которые действуют в этой партии: «Творческий режим» и «Карта дня» — без них. */
export const guildBoostsOf = (state: GameState) =>
  isSandboxMap(state.maps.currentMapId) || state.daily.day ? NO_GUILD_BOOSTS : currentGuildBoosts();

/** Рабочий сейв этой вкладки: одна запись в работе, одна в очереди (saveWriter.ts). */
const workingSave = createSaveWriter({
  collect: () => {
    const data = buildSavePayload();
    /*
     * Список берём из САМОГО payload: выдача, применённая, пока идёт запрос, в него не попала, и
     * пометить её сохранённой значило бы потерять её при следующей загрузке.
     */
    const grants = data.appliedGrants as string[];
    return {
      data,
      onPersisted: () => {
        for (const id of grants) persistedGrantIds.add(id);
      },
    };
  },
  onRejected: (error) =>
    useGameStore.getState().addNotification({
      type: 'warning',
      title: 'Прогресс не сохраняется',
      message: saveProblemText(error),
    }),
  onRowChanged: (saveId) => void saveCurrentSaveIdToServer(saveId),
  vault: {
    hold: holdForVault,
    settle: (op, applied) => {
      settleVaultOp(op, applied);
      if (op.reported) useGameStore.getState().addNotification(vaultOutcomeNotice(op, applied));
    },
  },
});

/** Операция сейфа биржи: проводится вместе с записью партии, одной транзакцией (п. 25, 35). */
export const runVaultOp = (op: VaultOp): Promise<VaultTransfer> => workingSave.transfer(op);

/** Локальный снимок для закрытия вкладки: сеть в этот момент уже не работает (аудит 12.2026, п. 17). */
export const snapshotWorkingSave = (): boolean => workingSave.snapshot();

/**
 * Отдельная копия партии: новая строка или явная перезапись прежней копии. Рабочую строку и её
 * версию не трогает. `data` — чужой payload (импорт из файла); без него пишется текущая база.
 * `vaultSeq` — какие операции сейфа биржи учтены в `data`: без номера открытая потом копия не знала бы,
 * сколько вернуть из сейфа (п. 205).
 */
export async function writeSaveCopy(copy: {
  name: string;
  saveId?: number;
  baseRevision?: number;
  data?: Record<string, unknown>;
  vaultSeq?: number;
  /** Игра, когда партия вкладки не открылась и своего слота у неё ещё нет. */
  slotId?: number;
  /** Отметка файла (null — её в нём нет): по ней сервер решает, своя это партия или чужая (bigplan 77). */
  fileMark?: VaultMark | null;
}): Promise<{ ok: boolean; save?: any; error?: string }> {
  if (!isAuthenticated()) return { ok: false, error: 'NOT_AUTHENTICATED' };
  const { loaded, slotId, vaultSeq, fileRun } = getSaveSession();
  // Копия стартовой заглушки базу не сотрёт, но игрок примет её за свою контрольную точку.
  if (!loaded && !copy.data) return { ok: false, error: 'NOT_LOADED' };

  const reply = await putSave({
    saveType: 'manual',
    ...(vaultSeq !== null ? { vaultSeq } : {}),
    fileRun,
    ...copy,
    data: copy.data ?? buildSavePayload(),
    writerId: getWriterId(),
    ...(slotId !== null ? { slotId } : {}),
  });
  if ('error' in reply) return { ok: false, error: reply.error };
  if (reply.body?.ok !== true) {
    if (reply.status === 401) patchSaveSession({ authLost: true });
    return { ok: false, error: String(reply.body?.error ?? `HTTP ${reply.status}`) };
  }
  return { ok: true, save: reply.body.save };
}

type LoadResult = { ok: true; flush?: boolean } | { ok: false; error: string; changes?: VaultChange[] };

let activeLoad: Promise<LoadResult> | null = null;

/**
 * ОБОЛОЧКА ЗАГРУЗКИ (аудит 12.2026, п. 10, 24, 117).
 *
 * Что было сломано. Признак «идёт загрузка» снимался в finally одного из двух try, и все ранние
 * выходы его не снимали: новый игрок не получал выдачи админа до перезагрузки. А признака
 * «загружено» не было вовсе: любой сбой — 500, обрыв, исключение внутри set — оставлял в памяти
 * стартовую базу, и автосейв через полминуты писал её поверх настоящей.
 *
 * Загрузка идёт одна (в dev StrictMode зовёт её дважды), ждёт конца начатой записи и отвечает
 * результатом: `loaded` ставит само тело и только после успешного set.
 *
 * `quiet` — открывают копию: о неудаче скажет окно сохранений, а экрану «База не открылась» нужна причина
 * самой базы, а не копии.
 */
function runLoad(body: () => Promise<LoadResult>, { quiet = false } = {}): Promise<LoadResult> {
  if (activeLoad) return activeLoad;
  gameLoadInFlight = true;
  patchSaveSession({ loading: true });
  activeLoad = (async (): Promise<LoadResult> => {
    let result: LoadResult;
    try {
      await workingSave.idle();
      result = await body();
    } catch (e) {
      console.error('[load] загрузка не удалась', e);
      result = { ok: false, error: 'LOAD_FAILED' };
    }
    gameLoadInFlight = false;
    activeLoad = null;
    // Открытой партии отказ сервера ничего не портит: в памяти её же база. Если же сломалось само
    // применение, `loaded` уже снят — и вместо игры будет экран «Повторить».
    const opened = getSaveSession().loaded;
    patchSaveSession({ loading: false });
    if (!quiet || result.ok || result.error === 'SAVE_BROKEN') {
      patchSaveSession({ loadError: result.ok || opened ? null : result.error });
    }
    if (!result.ok && opened && !quiet) {
      useGameStore.getState().addNotification({
        type: 'warning',
        title: 'Загрузка не удалась',
        message: loadProblemText(result.error),
      });
    }
    if (result.ok && result.flush) void workingSave.flush('action');
    return result;
  })();
  return activeLoad;
}

/**
 * Забыть, какие правила срабатывали. Зовётся при смене базы (загрузка сейва, новая игра):
 * ключ кэша — координата клетки, а на другой карте по тем же координатам стоит другое
 * здание с другими правилами, и чужая запись «уже срабатывало» съела бы первое уведомление.
 */
export function resetBuildingRuleCache(): void {
  buildingRuleFiredCache.clear();
}

/**
 * Снимок величин для правил автоматизации. Считается ОДИН раз на всю базу: правила читают
 * общебазовые показатели, и пересчитывать их на каждую клетку значило бы умножить работу
 * на число зданий без единого нового числа.
 */
function collectRuleReadings(state: GameState): RuleReadings {
  const resources: RuleReadings['resources'] = {};
  for (const key in state.resources) {
    const res = state.resources[key as ResourceType];
    if (!res) continue;
    resources[key as ResourceType] = {
      amount: res.amount.toNumber(),
      max: res.max.toNumber(),
      production: res.production.toNumber(),
    };
  }

  const prices: RuleReadings['prices'] = {};
  const rawPrices = state.market?.prices;
  if (rawPrices) {
    for (const key in rawPrices) {
      const price = rawPrices[key as TradeResourceType];
      if (price) prices[key as ResourceType] = price.toNumber();
    }
  }

  return {
    resources,
    prices,
    energyProduction: state.energyProduction?.toNumber() ?? 0,
    // Весь расход, с подпрограммами: правило «баланс энергии» обязано видеть то же, что шапка.
    energyConsumption: state.energyProduction && state.energyConsumption
      ? state.energyProduction.sub(energyNet(state)).toNumber()
      : 0,
    credits: state.currency.credits.toNumber(),
    // efficiencyMultiplier — доля СОХРАНЁННОГО производства, игрок же думает про штраф.
    pollutionPenalty: Math.max(0, (1 - (state.pollution?.efficiencyMultiplier ?? 1)) * 100),
    happiness: state.culture?.happiness?.current ?? 100,
  };
}
import { SANDBOX_MAP_ID, getMapDefinition, isMapUnlocked, isSandboxMap, nextMapAfter } from '../core/constants/maps';
import { baseEffectsOf, mapYield } from '../core/systems/mapBonuses';
import { galaxyBonusReport, galaxyEffectsOf } from '../core/systems/galaxyBonuses';
import { buildingCostMultiplierOf, nextCopyCost, runCostMultiplierOf } from '../core/systems/buildingPrice';
import {
  CULTURE_BUILDINGS,
  isCultureBuilding,
  isCultureBuildingAvailable,
  aggregateCultureEffects,
  countCultureBuildings,
  cultureResearchPerSecond,
} from '../core/constants/cultureBuildings';
import { getCultureLevel, getCultureProgress, getHappinessTier } from '../core/constants/cultureLevels';
import { cultureLevelUpNotice } from '../core/systems/cultureLevelSignal';
import { workModeShares } from '../core/systems/workModes';
import { calculateHappiness, calculateHappinessTrend, smoothHappinessTransition } from '../utils/happinessCalculator';
import { happinessProductionMultiplier } from '../core/systems/happinessProduction';
import type { PrestigeUpgradeId } from '../core/gameTypes';
import type { GeneratedMapData, MapId } from '../core/gameTypes.maps';
import type { Quest, QuestState } from '../core/gameTypes.tutorial';
import type {
  TileBuildingSettings,
  BuildingMode,
  AutoSellConfig,
} from '../core/gameTypes.buildings';
import {
  BUILDING_MODES,
  createDefaultTileSettings,
} from '../core/gameTypes.buildings';
import {
  evaluateTileRules,
  rulesOf,
  type BuildingRule,
  type RuleNotice,
  type RuleReadings,
  type RuleTileReadings,
} from '../core/systems/buildingRules';
import { getTunedBuildingCatalog, retuneBuildings } from '../core/constants/buildings';
import {
  BASE_MAX_HP,
  BASE_REGEN_COOLDOWN_SECONDS,
  BASE_REGEN_PER_SECOND,
  EMERGENCY_REPAIR_COST_ENERGY,
  EMERGENCY_REPAIR_COST_STEEL,
  EMERGENCY_REPAIR_HP,
  ENEMY_IMPACT_DAMAGE,
  FIRST_WAVE_DELAY_SECONDS,
  SPAWN_INTERVAL_SECONDS,
  firstWaveDelaySeconds,
  isFirstRun,
  softWaveShare,
  spawnIntervalSeconds,
  WAVE_DURATION_SECONDS,
  WAVE_INTERVAL_SECONDS,
} from '../core/constants/combatParams';
import { ENEMY_TRAITS, createEnemy, enemyDamageFactor, pickMaxHpEnemyIndex } from '../core/systems/waveEnemies';
import { baseTurretDps, nextWave } from '../core/systems/waveForecast';
import { defenseStarves, starvedDefenseLine } from '../core/systems/waveAdvice';
import { baseWaveNotice, firstWaveNotice, platformWaveNotice } from '../core/systems/waveNotices';
import { closeWave, startWave, waveDamageFactor } from '../core/systems/waveThreat';
import {
  INITIAL_MARKET,
  MARKET_UPDATE_SECONDS,
  TRADEABLE,
  baseMarketPricesSnapshot,
  rollEvent,
  updateMarketPrices,
} from '../core/systems/baseMarket';
import {
  ICARUS_LOG_LIMIT,
  INITIAL_ACHIEVEMENTS,
  INITIAL_AEGIS,
  INITIAL_ARTIFACTS,
  INITIAL_ASCENSION,
  INITIAL_COMBAT,
  INITIAL_CULTURE,
  INITIAL_CURRENCY,
  INITIAL_DAILY,
  INITIAL_DEMONS,
  INITIAL_ENDGAME,
  INITIAL_EXPEDITION,
  INITIAL_FLEET,
  INITIAL_GALAXIES,
  INITIAL_ICARUS,
  INITIAL_INTERGALACTIC_LOGISTICS,
  INITIAL_MAPS,
  INITIAL_MEGASTRUCTURES,
  INITIAL_META,
  INITIAL_NPC_TRADER,
  INITIAL_PLAYER_STATS,
  INITIAL_POLITICS,
  INITIAL_POLLUTION,
  INITIAL_PRESTIGE,
  INITIAL_PROCEDURAL_GALAXIES,
  INITIAL_PRODUCTION_MATRIX,
  INITIAL_RANDOM_EVENTS,
  INITIAL_REPEATABLE_RESEARCH,
  INITIAL_RESEARCH,
  INITIAL_RESOURCES,
  INITIAL_RETENTION,
  INITIAL_SCENARIO,
  INITIAL_SHIP,
  INITIAL_SIGNAL_INTERCEPTION,
  INITIAL_STAR_CHART,
  INITIAL_UI_PREFS,
  MAX_PINNED_RESOURCES,
  freshRandomEvents,
  getRunStartCurrency,
  startingCurrency,
} from '../core/constants/initialState';
import {
  BASE_RESOURCE_MAX,
  baseCapsMultiplier,
  energyStorageFrom,
  platformStorageCaps,
  recomputeCaps,
  setEnergyStorageMult,
  stockWithReserve,
} from '../core/systems/baseStorage';
import {
  DEFAULT_GRID,
  ensureGridSize,
  generateDeposits,
  getBasePos,
  gridSizeForLoadedMap,
  mapDepositOptions,
  runGridSize,
  startingBaseBuffers,
  startingGrid,
  withDepositReserves,
  withRuinedTiles,
} from '../core/systems/baseGrid';
import type { Price } from '../core/systems/baseStock';
import {
  D_ZERO,
  canAffordFromBase,
  clampBaseBufferToCaps,
  downgradeRefund,
  getBuf,
  grantResourceReward,
  keyOf,
  paidOf,
  parseKey,
  payFromBase,
  purseOf,
  pursePatch,
  refundToBase,
  releaseTileBuffers,
  scalePrice,
  setBuf,
  spendCostFromBase,
  syncResourcesFromBase,
  withPaidCredits,
  withUpgradePaid,
} from '../core/systems/baseStock';
import { MAX_BUILDING_LEVEL, planBulkUpgrade, planUpgrade } from '../core/systems/upgradePlan';
import { applyEventEffects, eventText, generateRandomEvent } from '../core/systems/randomEventEffects';
import { STARTER_MAP_ID, lifetimeStatsOf, mapRunPatch, mapUnlockProgressOf, resolveRunMap } from '../core/systems/mapRun';
import { plural } from '../core/i18n/plural';

/*
 * Контракты — один из немногих повторяемых источников очков исследований на раннем этапе
 * (второй — квесты), поэтому они обязаны появляться сами. Интервал выбран по сроку жизни
 * самих контрактов: они живут 3–7 минут, так что при выдаче раз в 90 секунд у игрока
 * стабильно висит 2–4 штуки, но список не забивается мгновенно.
 */
const CONTRACT_SPAWN_INTERVAL_SECONDS = balanceNumber({
  key: 'contracts.spawn_interval_seconds',
  group: 'Контракты',
  section: 'Выдача',
  label: 'Интервал выдачи нового контракта',
  unit: 'с',
  default: 90,
  min: 5,
  max: 86400,
  step: 5,
});

/** Потолок одновременно висящих контрактов: панель на большее не рассчитана. */
export const MAX_ACTIVE_CONTRACTS = balanceNumber({
  key: 'contracts.max_active',
  group: 'Контракты',
  section: 'Выдача',
  label: 'Сколько контрактов висит одновременно',
  hint: 'Панель рассчитана на пять; больше — список уйдёт в прокрутку',
  default: 5,
  min: 0,
  max: 20,
  int: true,
});

/*
 * Таймер выдачи живёт в модуле, а не в MarketState, по двум причинам: в срезе нет такого
 * поля (тип общий с сервером), и таймер НЕ должен переживать перезагрузку — иначе после
 * ночи офлайна накопился бы «долг» и контракты высыпались бы пачкой.
 * Значение всегда выставляется как now + интервал (не += ), поэтому серия догоняющих
 * шагов тика в одном кадре не может выдать больше одного контракта.
 */
let nextContractAt = 0;

/** Что нужно фабрике заказов от базы: цены, выпуск поздних заводов и ёмкость склада. */
const contractInputOf = (state: GameState, market: GameState['market'], now: number): ContractInput => ({
  now,
  prices: market.prices,
  lateOutput: lateGoodsOutput(
    {
      tiles: state.grid.tiles,
      tileLevels: state.grid.tileLevels,
      idle: effectiveDisabledTiles(state.grid.tileDisabled, state.grid.tileJobs),
      efficiency: state.energyEfficiency,
      // Пустой склад — ещё не нехватка: цепочка в равновесии держит его около нуля.
      isSupplied: (res, perSecond) =>
        !isInputStarved(state.resources[res].amount.toNumber(), perSecond) || state.resources[res].production.gte(0),
    },
    state.buildings,
  ),
  capOf: (res) => state.resources[res]?.max.toNumber() ?? 0,
});

/** Рынок глазами сдачи заказа: одна выборка для начисления и для карточки. */
export const contractMarketOf = (state: GameState): MarketView => ({
  prices: state.market.prices,
  eventMultiplier: state.market.event?.multiplier,
  terms: tradeTermsOf(state.politics.activePolicies, state.research.levels),
});

/**
 * Единственное место, где растёт прогресс квестов.
 *
 * Раньше эта пятистрочная выкладка была скопирована в каждый обработчик, и копий было
 * ровно три — на постройку, на исследование и на продажу. Из-за этого четыре квеста
 * (`explore`, `combat`, build+platform, build+ship) не имели обработчика вовсе: их некуда
 * было дописать, не продублировав код ещё раз.
 *
 * Награду выдаёт claimQuestReward: он требует isCompleted и переносит квест в
 * completedQuests, поэтому заплатить дважды за один квест нельзя, сколько бы раз сюда ни
 * пришло событие.
 *
 * Возвращает ИСХОДНЫЙ объект, если ничего не изменилось: quests — срез Zustand, и новая
 * ссылка на каждом тике перерисовывала бы список задач впустую.
 */
function advanceQuests(
  quests: QuestState,
  matches: (quest: Quest) => boolean,
  step = 1,
): QuestState {
  let changed = false;
  const activeQuests = quests.activeQuests.map((quest) => {
    if (quest.isCompleted || !matches(quest)) return quest;
    changed = true;
    const newAmount = (quest.currentAmount || 0) + step;
    // targetAmount не задан — квест одноразовый, засчитываем сразу.
    const isCompleted = quest.targetAmount ? newAmount >= quest.targetAmount : true;
    return { ...quest, currentAmount: newAmount, isCompleted };
  });
  return changed ? { ...quests, activeQuests } : quests;
} // Сколько HP восстанавливает экстренный ремонт

/** Маршруты доставки между шагами: строятся заново, только когда сменились здания или рецепты. */
const logisticsCache = createLogisticsRouteCache();

// PRODUCTION RATES CACHE: Пересчитываем только при изменении сетки/зданий
/*
 * Расписание медленных подсистем (bigplan.md, пункт 22). Живёт РЯДОМ со стором, а не в нём:
 * это состояние планировщика, а не игры — в сейв ему незачем, а подписчикам стора незачем
 * узнавать о нём 20 раз в секунду.
 */
const tickSchedule = createTickSchedule();

/** Измеритель пика производства — рядом со стором по той же причине (см. runPeak.ts). */
const peakMeter = createPeakMeter();

/** Выпуск, ещё не попавший в пожизненный итог (producedTotals.ts), — рядом со стором по той же причине. */
const producedMeter = createProducedMeter();

/** Память энергобаланса между шагами: простой клеток и недоплата (см. energyBalance.ts). */
const energyMeter = createEnergyMeter();

/** Когда последний раз сказали, что подключение зданий к энергосети потребует новых станций. */
const supportNoticeAt = createSupportNoticeMemo();

/**
 * Предупреждён ли игрок, что влияние кончается. Вне стора: это защита от спама, а не игровое
 * состояние, и в сохранение ей незачем.
 */
const influenceMemo = createInfluenceMemo();

/**
 * Антиспам для двух подсказок по космосу (bigplan.md, пункт 45): обесточенная платформа и
 * вставший авто-транспорт. Там же, где и предупреждение о влиянии, и по той же причине.
 */
let lastPlatformPowerWarningAt = 0;
/** Когда последний раз говорили, что добыча с платформ не помещается на склад. */
let lastLootOverflowAt = 0;
let lastTransportFuelWarningAt = 0;

/** Сброс расписания: новая игра или загрузка не должны наследовать фазу предыдущей. */
export function resetTickSchedule(): void {
  const fresh = createTickSchedule();
  for (const key of Object.keys(fresh) as Array<keyof typeof fresh>) {
    tickSchedule[key].accumulated = fresh[key].accumulated;
    tickSchedule[key].period = fresh[key].period;
  }
  beginEnergyStep(energyMeter, undefined);
  resetOutputMeter(baseOutputMeter);
  Object.assign(baseBrokerMeter, createBrokerMeter());
  Object.assign(supportNoticeAt, createSupportNoticeMemo());
  Object.assign(influenceMemo, createInfluenceMemo());
  Object.assign(producedMeter, createProducedMeter());
}

// Это экономит O(N*M) операций каждый тик где N=tiles, M=resources
let productionRatesCache: {
  tilesCount: number;
  tileLevelsRef: any;
  tileEvolutionLevelsRef: any;
  tileSettingsRef: any; // ФАЗА 5
  tileDisabledRef: any; // ФАЗА 5
  /*
   * Ссылка на grid.tileJobs. Ставки производства считаются по НАБОРУ отключённых клеток,
   * в который входят и строящиеся (см. effectiveDisabledTiles). Без этого ключа завершённая
   * стройка не попадала бы в ставки: tileJobs изменился, а tileDisabled — нет, и кэш считал
   * бы себя актуальным.
   */
  tileJobsRef: any;
  /*
   * Ссылка на activePolicies. В кэшированные ставки теперь вмешаны множители политик,
   * поэтому переключение политики обязано его сбрасывать — иначе игрок видел бы старые
   * цифры до ближайшей постройки. Сравниваем по ссылке: activatePolicy/deactivatePolicy
   * всегда создают новый массив, а мутации массива на месте в сторе нет.
   */
  activePoliciesRef: readonly string[] | null;
  buildingsCount: number;
  /*
   * Счётчик выработанных жил (bigplan.md, пункт 38). Разрушенная шахта выпадает из ставок,
   * и кэш обязан это заметить. По ССЫЛКЕ на grid.depositReserves сравнивать нельзя: она
   * меняется на каждом тике, где вообще шла добыча, и полный пересчёт шёл бы 20 раз в
   * секунду. Счётчик же растёт только в момент, когда клетка кончилась.
   */
  ruinRevision: number;
  rates: Record<ResourceType, Decimal> | null;
  lastCalculatedAt: number;
} = {
  tilesCount: 0,
  tileLevelsRef: null,
  tileEvolutionLevelsRef: null,
  tileSettingsRef: null, // ФАЗА 5
  tileDisabledRef: null, // ФАЗА 5
  tileJobsRef: null,
  activePoliciesRef: null,
  buildingsCount: 0,
  ruinRevision: -1,
  rates: null,
  lastCalculatedAt: 0,
};

/** Сколько раз за сессию жила кончалась. Ключ инвалидации кэша ставок, см. выше. */
let ruinRevision = 0;

/**
 * Вход формулы QP по состоянию — один на кнопку престижа и на экран перезапуска
 * (Scens/19, этап 4.2). Экспортируется ради панели: считать это дважды значит разъехаться.
 */
export function quantumPointsInputOf(state: GameState): QuantumPointsInput {
  /*
   * Прогресс забега = текущий баланс минус то, с чем забег начался. Стартовые бонусы
   * престижа и вознесения выдаются при сбросе, и без вычитания они сами превращались бы
   * в QP: у прокачанного игрока свежий забег начинается с сотен тысяч кредитов и тысяч
   * влияния, то есть кнопка «Престиж» снова была бы активна сразу после престижа.
   */
  const runStart = runStartNow(state);
  /*
   * Планета тоже даёт стартовые кредиты: престиж с выбором планеты поднимает кредиты до её
   * минимума (mapRunPatch, keepEconomy). У «Творческого режима» это миллион — без этой
   * поправки перезапуск на нём снова и снова приносил бы QP за подаренные кредиты.
   */
  const currentMapDef = state.maps.currentMapId ? getMapDefinition(state.maps.currentMapId) : null;
  const mapStartCredits = D(currentMapDef?.startingCredits ?? 0);
  /*
   * Долг банку — не прогресс: престиж его списывает (аудит 12.2026, п. 135), и без вычета взятый
   * перед перезапуском кредит превращался бы в QP бесплатно. Займы между игроками не вычитаются:
   * они живут на сервере, и возвращать их придётся в любом забеге.
   */
  const runCredits = state.currency.credits.sub(runStart.credits.max(mapStartCredits)).sub(bankFacts().debt);
  const runInfluence = state.currency.influence.sub(runStart.influence);
  // Стартовые очки — подарок престижа, а не прогресс забега: в QP их не пересчитываем.
  const runResearch = state.currency.researchPoints.sub(runStart.researchPoints);

  return {
    runCredits: runCredits.lt(0) ? D(0) : runCredits,
    researchPoints: runResearch.lt(0) ? D(0) : runResearch,
    /*
     * Не «сколько зданий стоит», а «сколько база производила на пике» (Scens/19, этап 0.2):
     * десять генераторов на стартовые кредиты давали 1 QP и горящую кнопку на первой минуте.
     */
    peakValuePerSec: state.prestige.runPeakValuePerSec,
    /*
     * Технологии — только те, что игрок ИССЛЕДОВАЛ в этом забеге: стартовая `basic_mining`
     * и эры 1–3, которые выдаёт улучшение «Квантовая База Знаний», не считаются. Иначе
     * улучшение превращалось бы в бесплатные очки за каждый престиж — ровно та дыра, что
     * уже была с `Math.max(1, …)`.
     */
    technologiesResearched: Object.values(TECHNOLOGIES).filter(
      (tech) =>
        state.research.technologies[tech.id] &&
        tech.cost > 0 &&
        !(runStart.technologies && tech.era <= 3),
    ).length,
    influence: runInfluence.lt(0) ? D(0) : runInfluence,
    megastructuresBuilt: Object.keys(state.megastructures.built).length,
    endingsAchieved: Object.values(state.endgame.endings).filter((e) => e.unlocked).length,
    /*
     * Галактики формула учитывала, а сюда их никто не передавал: обещанные «50 за каждую» не
     * платились (аудит 12.2026, п. 155). Платит только первое открытие за цикл вознесения (bigplan 72).
     */
    newGalaxies: unpaidGalaxies(state).length,
    /*
     * Награда за главу — когда её шаги пройдены (те же ворота, что и у performPrestige) и пока
     * она не выдана. Глава с последним номером не сменяется следующей, и без второй проверки
     * каждый пустой перезапуск платил за неё снова (аудит 12.2026, п. 45).
     */
    chapterCleared: chapterReward(state) === 'due',
    prestigeCount: state.prestige.prestigeCount,
  };
}

/** Множители к QP сверх формулы: артефакты, вознесение, повторяемые исследования, процедурные галактики. */
export function prestigeGainMultiplier(state: GameState): number {
  // Песочница QP не приносит (аудит 12.2026, п. 68). Ноль стоит здесь, а не в кнопке: этот же
  // множитель берёт прогноз на экране престижа, и обещанное там не разойдётся с начисленным.
  if (isSandboxMap(state.maps.currentMapId)) return 0;
  const artifactBonuses = calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped);
  const repeatableBonuses = getTotalRepeatableBonuses(state.repeatableResearch.researches);
  return artifactBonuses.prestigeGain * ascensionRunMultipliers(state.ascension).qpGain * repeatableBonuses.qpGainMultiplier *
    galaxyEffectsOf(state.proceduralGalaxies.galaxies).quantumPoints;
}

/**
 * ВЫХОД ИЗ ПЕСОЧНИЦЫ (аудит 12.2026, п. 68). QP там не начисляются, а обычный престиж при нуле QP
 * закрыт — без отдельного выхода забег на «Творческом режиме» не кончился бы никогда. Забег
 * сбрасывается как при престиже, но престижем не считается: счётчик, оплаченные главы, галактики и
 * статистика прошлых забегов (по ней открываются концовки) остаются как до входа.
 */
function sandboxExitPrestige(before: GameState['prestige']): Partial<GameState['prestige']> {
  return {
    prestigeCount: before.prestigeCount,
    paidChapters: before.paidChapters,
    paidGalaxies: before.paidGalaxies,
    stats: before.stats,
  };
}

/**
 * Культурное здание ставится с главы культуры и с нужного уровня культуры — те же два замка,
 * что в панели строительства. Проверка здесь, а не только в интерфейсе: иначе здание из будущей
 * главы ставилось бы горячей клавишей или повтором последней постройки.
 */
function isCultureBuildingPlaceable(state: GameState, buildingId: string): boolean {
  if (!isCultureBuilding(buildingId)) return true;
  if (!isSectionUnlocked('culture', chapterPrestigeOf(state))) return false;
  return isCultureBuildingAvailable(
    buildingId as import('../core/gameTypes.culture').CultureBuildingType,
    state.culture?.currentLevel ?? 1,
  );
}

/** Чертёж и очередь мегаструктуры. «Мегапроекты» открывают её без технологии — как и в панели. */
const megastructureGateOf = (state: GameState, id: MegastructureId) => ({
  technologies: megastructureTechnologies(id, state.research.technologies, state.politics.activePolicies),
  megastructures: state.megastructures,
});

/** Сколько есть у игрока для взноса: по складу базы — из буфера, `resources` лишь его зеркало. */
const megastructureStock = (state: GameState, key: import('../core/gameTypes').MegastructureFundKey): Decimal => {
  if (key === 'credits' || key === 'researchPoints' || key === 'influence') return state.currency[key];
  return getBuf(state.grid.buffers, 'base', key);
};

/** Поставить мегаструктуру в очередь. Оплата уже снята взносами, здесь только время. */
const megastructureStartPatch = (
  state: GameState,
  id: MegastructureId,
): Pick<GameState, 'megastructures' | 'galaxies'> => {
  const megastructure = MEGASTRUCTURES[id];
  const now = Date.now();
  return {
    megastructures: {
      ...state.megastructures,
      constructionQueue: [
        ...state.megastructures.constructionQueue,
        {
          megastructureId: id,
          startedAt: now,
          // buildTime в каталоге — в СЕКУНДАХ. «Квантовое Строительство Мегаструктур» (bigplan 59): ×0,5.
          duration: Math.max(0, megastructure.buildTime * 1000 * prestigeRunMultipliers(state.prestige).megastructureBuildTime),
        },
      ],
    },
    galaxies: {
      ...state.galaxies,
      notifications: [
        ...state.galaxies.notifications,
        {
          id: `megastructure_${id}_${now}`,
          type: 'info' as const,
          title: `🏗️ Начато строительство`,
          message: `${megastructure.name}: внесено всё, стройка началась.`,
          timestamp: now,
          read: false,
        },
      ],
    },
  };
};

/** Работы всех сеток: счётчик каталога у базы и платформ общий, и снос считает по нему цену. */
const allTileJobsOf = (state: GameState) => [
  state.grid.tileJobs,
  ...state.galaxies.platforms.map((p) => p.grid.tileJobs),
];

/**
 * Поставить улучшение клетки активной сетки: не больше `maxSteps` уровней и пока хватает склада.
 *
 * Одна функция на «Улучшить» и «МАКС»: это были две копии на 200 строк с разной проверкой
 * запаса (зеркало против буфера). «МАКС» — одна работа до финального уровня, а не очередь из N:
 * промежуточные уровни не влияют на производство, пока работа идёт.
 *
 * Улучшение занимает время (bigplan.md, пункт 19): уровень поднимет тик по targetLevel.
 */
function queueUpgrade(state: GameState, coord: GridCoord, maxSteps: number): GameState | Partial<GameState> {
  const target = activeGridOf(state);
  const { grid } = target;
  const k = keyOf(coord);
  const building = state.buildings.find((b) => b.id === grid.tiles[k]);
  // Второе улучшение на клетку с работой не ставим; где уровень ничего не даёт — деньги не берём (п. 151).
  if (!building || grid.tileJobs?.[k] || upgradeRefusal(building, grid.depositReserves, k)) return state;

  const from = grid.tileLevels?.[k] || 1;
  const start = purseOf(state);
  const plan = planUpgrade(building, from, (res) => getBuf(start.buffers, 'base', res), start.credits, maxSteps);
  const purse = plan && payFromBase(start, plan.price);
  if (!plan || !purse) return state;

  const job: TileJob = {
    kind: 'upgrade',
    buildingId: building.id,
    startedAt: Date.now(),
    duration: Math.round(plan.seconds * 1000),
    targetLevel: plan.level,
    ...paidOf(plan.price),
  };
  return {
    resources: purse.resources,
    currency: { ...state.currency, credits: purse.credits },
    ...patchActiveGrid(state, target, { tileJobs: { ...(grid.tileJobs ?? {}), [k]: job } }, purse.buffers),
    // Улучшение руками — мастерство Разгона (Scens/19, этап 5): на сколько уровней разом, не важно — «+5» и «МАКС» счёт
    // не двигали, а карточка о том молчала (bigplan 77). Платформа, как и раньше, не в счёт.
    ...(target.kind === 'base' ? { stats: bumpMastery(state.stats, 'manualUpgrades') } : {}),
  };
}

/**
 * Улучшить сразу несколько клеток (bigplan 73). Платим теми же `payFromBase` и ставим те же работы, что одиночное
 * улучшение, но одним обновлением: двадцать отдельных пересобирали бы состояние двадцать раз.
 */
function queueUpgrades(state: GameState, coords: readonly GridCoord[], steps: number): GameState | Partial<GameState> {
  const target = activeGridOf(state);
  const { grid } = target;
  const start = purseOf(state);
  const plan = planBulkUpgrade(
    grid,
    state.buildings,
    coords.map(keyOf),
    (res) => getBuf(start.buffers, 'base', res),
    start.credits,
    steps,
  );
  const purse = plan.items.length > 0 ? payFromBase(start, plan.price) : null;
  if (!purse) return state;

  const startedAt = Date.now();
  const tileJobs = { ...(grid.tileJobs ?? {}) };
  for (const { key, plan: one } of plan.items) {
    tileJobs[key] = {
      kind: 'upgrade',
      buildingId: grid.tiles[key],
      startedAt,
      duration: Math.round(one.seconds * 1000),
      targetLevel: one.level,
      ...paidOf(one.price),
    };
  }
  return {
    resources: purse.resources,
    currency: { ...state.currency, credits: purse.credits },
    ...patchActiveGrid(state, target, { tileJobs }, purse.buffers),
    // Десять улучшений разом — те же десять, что по одному: и в мастерстве Разгона тоже.
    ...(target.kind === 'base' ? { stats: bumpMastery(state.stats, 'manualUpgrades', plan.items.length) } : {}),
  };
}

/** Сказать, почему улучшения не будет. true — отказано: молчаливый отказ выглядит поломкой (bigplan 73). */
function refuseUpgrade(state: GameState, coord: GridCoord): boolean {
  const { grid } = activeGridOf(state);
  const k = keyOf(coord);
  const building = state.buildings.find((b) => b.id === grid.tiles[k]);
  const refusal = building && upgradeRefusal(building, grid.depositReserves, k);
  if (!refusal) return false;
  playSfx('error');
  state.addNotification({ type: 'warning', title: 'Улучшить нельзя', message: refusal });
  return true;
}

/** Клетки всех сеток — чтобы понять, осталось ли где-нибудь здание этого типа. */
const allTilesOf = (state: Pick<GameState, 'grid' | 'galaxies'>) => [
  state.grid.tiles,
  ...state.galaxies.platforms.map((p) => p.grid.tiles),
];

/** Сообщение о товаре с закрытой продажи, которому не хватило места на складе. */
const orderOverflowNotice = (closed: 'истёк' | 'отменён', sold: SoldOverflow) => ({
  type: 'warning' as const,
  title: `Ордер ${closed}, а склад полон`,
  message: `${resourceLabel(sold.resource)}: ${formatNumber(sold.amount)} не поместилось и продано по рынку за ${formatNumber(sold.credits)} ₡.`,
});

/** Почему здание не встанет на клетку активной сетки; null — встанет. */
export function placementRefusalAt(state: GameState, pos: GridCoord, building: Building): string | null {
  const { kind, grid } = activeGridOf(state);
  return placementRefusal({
    kind,
    grid,
    pos,
    basePos: getBasePos(grid),
    building,
    ...shortageOf(
      calculateCost(building),
      calculateCreditCost(building),
      (res) => ({ held: getBuf(state.grid.buffers, 'base', res), cap: state.resources[res]?.max ?? D(0) }),
      state.currency.credits,
    ),
    rewardWaiting: state.quests.activeQuests.some((quest) => quest.isCompleted),
    // Те же два замка, что в панели строительства (Scens/18, §6).
    blueprintOwned: isBuildingBlueprintOwned(building.id, state),
    cultureOpen: isCultureBuildingPlaceable(state, building.id),
  });
}

/** Сколько стоит переставить здание с этой клетки активной сетки (moveBuilding.ts). null — на клетке пусто. */
export function movePriceAt(state: GameState, pos: GridCoord): { building: Building; price: Price } | null {
  const { grid } = activeGridOf(state);
  const k = keyOf(pos);
  const building = state.buildings.find((b) => b.id === grid.tiles[k]);
  if (!building) return null;
  const unfinished = countUnfinished(allTileJobsOf(state))[building.id] ?? 0;
  return { building, price: movePrice(building, unfinished, demolitionCostOf, grid.tilePaidCredits?.[k]) };
}

/** Почему здание с `from` не переставить на `to`: те же правила клетки, что у постройки, но своя цена (bigplan 80). */
export function moveRefusalAt(state: GameState, from: GridCoord, to: GridCoord): string | null {
  const { kind, grid } = activeGridOf(state);
  const quote = movePriceAt(state, from);
  const blocked = moveBlock(grid, keyOf(from), quote?.building.name ?? '');
  if (blocked || !quote) return blocked;
  const { credits = D(0), ...cost } = quote.price;
  return placementRefusal({
    kind,
    grid,
    pos: to,
    basePos: getBasePos(grid),
    building: quote.building,
    ...shortageOf(
      cost,
      credits,
      (res) => ({ held: getBuf(state.grid.buffers, 'base', res), cap: state.resources[res]?.max ?? D(0) }),
      state.currency.credits,
    ),
    // Здание уже стоит: чертёж и культуру спрашивали, когда его строили.
    blueprintOwned: true,
    cultureOpen: true,
  });
}

/** Причина последнего отказа в постройке: повторные клики не должны засыпать экран уведомлениями. */
let lastPlacementRefusal = { message: '', at: 0 };
const PLACEMENT_REFUSAL_REPEAT_MS = 3_000;
function sayRefusal(title: string, message: string): void {
  const now = Date.now();
  if (message === lastPlacementRefusal.message && now - lastPlacementRefusal.at <= PLACEMENT_REFUSAL_REPEAT_MS) return;
  lastPlacementRefusal = { message, at: now };
  playSfx('error');
  useGameStore.getState().addNotification({ type: 'warning', title, message });
}

export const useGameStore = create<GameState>((set, get) => ({
  resources: syncResourcesFromBase(INITIAL_RESOURCES, DEFAULT_GRID.buffers),
  // Правок при загрузке модуля ещё нет — это каталог из кода; приедут — пересоберёт подписка.
  buildings: getTunedBuildingCatalog(),
  currency: INITIAL_CURRENCY,
  market: INITIAL_MARKET,
  combat: INITIAL_COMBAT,
  grid: DEFAULT_GRID,
  research: INITIAL_RESEARCH,
  demons: INITIAL_DEMONS,
  meta: INITIAL_META,
  expedition: INITIAL_EXPEDITION,
  nanoSwarm: INITIAL_NANO_SWARM,
  ship: INITIAL_SHIP,
  starChart: INITIAL_STAR_CHART,
  aegis: INITIAL_AEGIS,
  productionMatrix: INITIAL_PRODUCTION_MATRIX,
  politics: INITIAL_POLITICS,
  galaxies: INITIAL_GALAXIES,
  fleet: INITIAL_FLEET,
  pollution: INITIAL_POLLUTION,
  intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
  randomEvents: INITIAL_RANDOM_EVENTS,
  achievements: INITIAL_ACHIEVEMENTS,
  megastructures: INITIAL_MEGASTRUCTURES,
  endgame: INITIAL_ENDGAME,
  prestige: INITIAL_PRESTIGE,
  ascension: INITIAL_ASCENSION,
  repeatableResearch: INITIAL_REPEATABLE_RESEARCH,
  proceduralGalaxies: INITIAL_PROCEDURAL_GALAXIES,
  artifacts: INITIAL_ARTIFACTS,
  /*
   * Функция для списания кредитов.
   *
   * Эти четыре хелпера не объявлены в GameState, поэтому контекстной типизации у них нет и
   * параметр приходится аннотировать вручную — иначе он implicit any. Вызывают их
   * CheatPanel и SidePanelTabs, всегда обычным числом.
   */
  spendCredits: (amount: Decimal | number | string) => {
    set((state) => {
      const decAmount = D(amount);
      if (state.currency.credits.lt(decAmount)) return state;
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(decAmount).max(D(0)),
        },
      };
    });
  },
  retention: INITIAL_RETENTION,
  signalInterception: INITIAL_SIGNAL_INTERCEPTION,
  maps: INITIAL_MAPS,
  culture: INITIAL_CULTURE,
  quests: {
    activeQuests: [...STARTER_QUESTS],
    completedQuests: [],
  },
  lastTick: Date.now(),
  stats: { ...INITIAL_PLAYER_STATS, sessionsCount: 1, currentSessionStart: Date.now() },
  // Отчёт об офлайн-добыче появляется только после загрузки сейва (см. loadGame).
  offlineMining: null,
  scenario: { ...INITIAL_SCENARIO },
  daily: { ...INITIAL_DAILY },
  icarus: { ...INITIAL_ICARUS, said: {}, log: [], archive: [] },
  npcTrader: { ...INITIAL_NPC_TRADER, deals: [] },
  uiPrefs: {
    ...INITIAL_UI_PREFS,
    buildPanel: { ...INITIAL_UI_PREFS.buildPanel },
    layout: { ...INITIAL_UI_PREFS.layout },
  },

  // Energy balance telemetry
  energyProduction: D(0),
  energyConsumption: D(0),
  energyDemonRent: D(0),
  energyOther: D(0),
  energyFlow: EMPTY_ENERGY_FLOW,
  energySupportShare: newRunSupportShare(),
  energyEfficiency: 1.0,

  addResource: (type, amount) => {
    set((state) => {
      const res = state.resources[type];
      const delta = D(amount);
      const cur = getBuf(state.grid.buffers, 'base', type);
      const cappedNext = cur.add(delta).min(stockCeiling(cur, res.max));
      const nextBuffers = setBuf(state.grid.buffers, 'base', type, cappedNext);
      const newAmount = cappedNext;
      return {
        grid: { ...state.grid, buffers: nextBuffers },
        resources: {
          ...state.resources,
          [type]: { ...res, amount: newAmount }
        },
      };
    });
  },

  addCredits: (amount: Decimal | number | string) => {
    set((state) => ({
      currency: {
        ...state.currency,
        credits: state.currency.credits.add(D(amount))
      }
    }));
  },

  addResearchPoints: (amount: Decimal | number | string) => {
    set((state) => ({
      currency: {
        ...state.currency,
        researchPoints: state.currency.researchPoints.add(D(amount))
      }
    }));
  },

  addInfluence: (amount: Decimal | number | string) => {
    set((state) => ({
      currency: {
        ...state.currency,
        influence: state.currency.influence.add(D(amount))
      }
    }));
  },

  buyBuilding: (buildingId) => {
    set((state) => {
      const buildingIndex = state.buildings.findIndex(b => b.id === buildingId);
      if (buildingIndex === -1) return state;

      const building = state.buildings[buildingIndex];
      const cost = calculateCost(building);
      const creditCost = calculateCreditCost(building);
      if (state.currency.credits.lt(creditCost)) return state;

      // Check resource affordability
      for (const [resType, amount] of Object.entries(cost)) {
        const rType = resType as ResourceType;
        const needed = D(amount);
        if (!state.resources[rType] || state.resources[rType].amount.lt(needed)) return state;
      }

      // Pay credit cost
      const newCurrency = { ...state.currency, credits: state.currency.credits.sub(creditCost).max(D(0)) };

      // Pay resource cost
      const newResources = { ...state.resources };
      for (const [resType, amount] of Object.entries(cost)) {
        const rType = resType as ResourceType;
        if (!newResources[rType]) continue;
        newResources[rType] = {
          ...newResources[rType],
          amount: newResources[rType].amount.sub(amount).max(D(0))
        };
      }

      // Update building count
      const newBuildings = [...state.buildings];
      newBuildings[buildingIndex] = {
        ...building,
        count: building.count + 1
      };

      const capsMult = baseCapsMultiplier(state);
      const capped = recomputeCaps(newResources, newBuildings, capsMult, state.grid);
      return { resources: capped, buildings: newBuildings, currency: newCurrency };
    });
  },

  selectTile: (pos) => {
    set((state) => patchActiveGrid(state, activeGridOf(state), { selected: pos }));
  },

  setCameraPosition: (x, y, zoom, center) => {
    set((state) => ({
      grid: { ...state.grid, cameraX: x, cameraY: y, cameraZoom: zoom, cameraCenter: center },
    }));
  },

  selectBuild: (buildingId) => {
    /*
     * Оборону чужой сетки не выбираем вовсе (bigplan 52): панель стройки её уже не показывает,
     * но здание можно выбрать из списка производства или пипеткой. Молча отказать при клике по
     * клетке — худший вариант: игрок не поймёт, почему ничего не строится.
     */
    if (buildingId) {
      const current = get();
      const onPlatform = activeGridOf(current).kind === 'platform';
      const name = current.buildings.find((b) => b.id === buildingId)?.name ?? 'Это здание';
      const refusal = gridRefusal({ id: buildingId, name }, onPlatform ? 'platform' : 'base');
      if (refusal) {
        current.addNotification({ type: 'warning', title: 'Здесь не работает', message: refusal });
        return;
      }
    }

    set((state) => {
      const target = activeGridOf(state);
      return patchActiveGrid(state, target, {
        selectedBuildId: buildingId,
        ...(target.kind === 'base' ? { focusedLink: null } : {}),
      });
    });
  },

  setHighlightedBuilding: (buildingId) => {
    set((state) => ({ grid: { ...state.grid, highlightedBuildingId: buildingId } }));
  },

  placeSelectedBuildAt: (pos) => {
    /*
     * Флаг и причина вместо звука и уведомления прямо в апдейтере: сайд-эффект внутри `set` —
     * тот же антипаттерн, из-за которого раньше терялись начисления (bigplan.md, пункт 36).
     */
    let placedOk = false;
    let refusal: string | null = null;

    set((state) => {
      const target = activeGridOf(state);
      const { kind, grid } = target;
      const building = state.buildings.find((b) => b.id === grid.selectedBuildId);
      if (!building) return state;

      const k = keyOf(pos);
      const credits = calculateCreditCost(building);
      const price: Price = { ...calculateCost(building), credits };
      refusal = placementRefusalAt(state, pos, building);
      const paid = refusal ? null : payFromBase(purseOf(state), price);
      if (!paid) return state;

      const newBuildings = state.buildings.map((b) => (b === building ? { ...b, count: b.count + 1 } : b));

      /*
       * Стройка занимает время (bigplan.md, пункт 18). Клетка занимается и стоимость
       * списывается сразу — иначе можно было бы «поставить» сто зданий бесплатно и ждать, —
       * но здание не работает, пока в grid.tileJobs есть работа по этой клетке.
       *
       * Кривая обучения считается по УЖЕ построенным зданиям этого типа (building.count до
       * инкремента): десятый майнер ставится заметно быстрее первого.
       *
       * Квест на постройку продвигается по ЗАВЕРШЕНИИ, а не по старту — см. обработку
       * завершённых работ в tick. Иначе задание закрывалось бы недостроенным зданием.
       */
      const patch: Partial<GridState> = {
        tiles: { ...grid.tiles, [k]: building.id },
        tileLevels: { ...(grid.tileLevels ?? {}), [k]: 1 },
        tileEvolutionLevels: { ...(grid.tileEvolutionLevels ?? {}), [k]: 0 },
        /*
         * Уплаченные кредиты помнит и работа, и клетка: отмена вернёт их по работе целиком, а снос
         * готового здания — долю по клетке, когда работы уже нет (аудит 12.2026, п. 72).
         */
        tilePaidCredits: withPaidCredits(grid.tilePaidCredits, k, credits),
        tileUpgradeCredits: withPaidCredits(grid.tileUpgradeCredits, k, D(0)),
        tileJobs: {
          ...(grid.tileJobs ?? {}),
          [k]: {
            kind: 'build',
            buildingId: building.id,
            startedAt: Date.now(),
            duration: Math.round(buildDurationSeconds(building, building.count) * 1000),
            ...paidOf(price),
          },
        },
        /*
         * Здание остаётся в руке (bigplan 73): десять одинаковых ставят десятью нажатиями, а не двадцатью.
         * Клетку отпускаем: она больше не «куда поставить», и открывать на ней нечего.
         */
        selected: grid.selected && keyOf(grid.selected) === k ? null : grid.selected,
      };

      // Лимиты складов считаются по клеткам БАЗЫ, где бы ни шла стройка.
      const onBase = kind === 'base';
      const capsMult = baseCapsMultiplier(state);
      const capped = recomputeCaps(
        paid.resources,
        newBuildings,
        capsMult,
        onBase ? { ...state.grid, ...patch } : state.grid,
      );
      const buffers = onBase && !paid.buffers[k] ? { ...paid.buffers, [k]: {} } : paid.buffers;

      placedOk = true;
      return {
        // Поставленное здание и добытчик на жиле — мастерство Аналитика и Геолога (Scens/19, этап 5).
        ...(onBase
          ? {
              stats: bumpMastery(
                bumpMastery(state.stats, 'buildingsPlaced'),
                'minersPlaced',
                requiredDepositForBuilding(building.id) ? 1 : 0,
              ),
            }
          : {}),
        resources: capped,
        buildings: newBuildings,
        currency: { ...state.currency, credits: paid.credits },
        ...patchActiveGrid(state, target, patch, buffers),
      };
    });

    // Звук постройки (bigplan.md, пункт 16) — после set, не внутри апдейтера.
    if (placedOk) playSfx('place');

    // Молчаливый отказ выглядел поломкой: клик есть, здания нет (аудит 12.2026, п. 145).
    if (refusal) sayRefusal('Построить нельзя', refusal);
    return refusal;
  },

  /**
   * Переставить здание вместе с уровнем, настройками и буфером (bigplan 80). Счётчики постройки не трогаем: здание то же
   * самое, и «поставьте три плавильни» перестановкой одной не закрыть.
   */
  moveBuilding: (from, to) => {
    let refusal: string | null = null;
    let moved = false;

    set((state) => {
      const target = activeGridOf(state);
      const { kind, grid } = target;
      const [fromKey, toKey] = [keyOf(from), keyOf(to)];
      refusal = moveRefusalAt(state, from, to);
      const quote = movePriceAt(state, from);
      const paid = refusal || !quote ? null : payFromBase(purseOf(state), quote.price);
      if (!paid) return state;

      const carry = (buffers: GridState['buffers']) => {
        const { [fromKey]: row, [toKey]: _stale, ...rest } = buffers;
        return row ? { ...rest, [toKey]: row } : rest;
      };
      const onBase = kind === 'base';
      const patch: Partial<GridState> = {
        ...moveTile(grid, fromKey, toKey),
        selected: null,
        ...(onBase ? {} : { buffers: carry(grid.buffers) }),
      };
      const patched = patchActiveGrid(state, target, patch, onBase ? carry(paid.buffers) : paid.buffers);
      // «Правило уже срабатывало» помнится по клетке — на новой счёт начинается заново.
      if (onBase) for (const key of [fromKey, toKey]) buildingRuleFiredCache.delete(key);

      moved = true;
      return {
        ...patched,
        resources: recomputeCaps(paid.resources, state.buildings, baseCapsMultiplier(state), { ...state, ...patched }.grid),
        currency: { ...state.currency, credits: paid.credits },
      };
    });

    if (moved) playSfx('place');
    if (refusal) sayRefusal('Переставить нельзя', refusal);
    return refusal;
  },

  /**
   * Отменить незавершённую постройку/улучшение и вернуть списанное.
   *
   * Без отмены очередь была бы ловушкой: ошибочный клик по дорогому зданию заморозил бы
   * ресурсы до конца стройки.
   */
  cancelTileJob: (pos) => {
    set((state) => {
      const target = activeGridOf(state);
      const { kind, grid } = target;
      const k = keyOf(pos);
      const job = grid.tileJobs?.[k];
      if (!job) return state;

      const refund = { ...job.paidCost, credits: job.paidCredits ?? 0 };
      let purse = refundToBase(
        purseOf(state),
        Object.fromEntries(Object.entries(refund).map(([res, amount]) => [res, D(amount)])) as Price,
      );
      const currency = { ...state.currency, credits: purse.credits };

      if (job.kind === 'upgrade') {
        // Улучшение: здание остаётся на месте на прежнем уровне, снимаем только работу.
        const { [k]: _done, ...tileJobs } = grid.tileJobs!;
        return {
          resources: purse.resources,
          currency,
          ...patchActiveGrid(state, target, { tileJobs }, purse.buffers),
        };
      }

      // Постройка: убираем недостроенное здание с клетки и откатываем счётчик каталога.
      if (kind === 'base') purse = releaseTileBuffers(purse, [k]);
      const patched = patchActiveGrid(state, target, clearTiles(grid, [k]), purse.buffers);
      const next = { ...state, ...patched };
      const newBuildings = uncountBuildings(state.buildings, { [job.buildingId]: 1 }, allTilesOf(next));

      const capsMult = baseCapsMultiplier(state);
      return {
        ...patched,
        resources: recomputeCaps(purse.resources, newBuildings, capsMult, next.grid),
        currency,
        buildings: newBuildings,
      };
    });
  },

  removeBuildingAt: (pos) => {
    // Один код сноса на все случаи: раньше поштучный снос был отдельной реализацией,
    // и массовый неизбежно разошёлся бы с ним по правилам возврата.
    get().removeBuildingsAt([pos]);
  },

  /**
   * Снести несколько зданий одним обновлением состояния (bigplan.md, пункты 10 и 28).
   *
   * Почему не N вызовов removeBuildingAt: каждый — отдельный `set()` и отдельный полный
   * пересчёт вместимости складов (recomputeCaps) по всем зданиям. На выделении из 50 клеток
   * это 50 пересчётов и 50 ререндеров всего интерфейса вместо одного.
   */
  removeBuildingsAt: (positions) => {
    if (positions.length === 0) return;

    let removedCount = 0;
    let skippedBase = false;
    let ruinedCount = 0;
    let ruinRate = 0;

    set((state) => {
      const target = activeGridOf(state);
      const { kind, grid } = target;
      /*
       * Разбор руин (bigplan.md, пункт 38): здание на выработанной жиле возвращает 25–50%
       * всего вложенного вместе с улучшениями. Бросок делается ЗДЕСЬ и один на действие —
       * планировщик обязан остаться чистой функцией, а разная ставка на каждую клетку в
       * одном сносе выглядела бы как случайный обсчёт.
       */
      const ruinRefundRate = rollRuinRefundRate(Math.random());
      const plan = planDemolition(positions.map(keyOf), grid.tiles, state.buildings, demolitionCostOf, {
        ...demolitionOptionsOf(state),
        ruinRefundRate,
      });

      skippedBase = plan.skipped.some((s) => s.reason === 'base');
      if (isEmptyPlan(plan)) return state;

      ruinedCount = plan.ruined.keys.length;
      ruinRate = plan.ruined.rate;
      removedCount = plan.keys.length;

      let purse = refundToBase(purseOf(state), { ...plan.refund, credits: plan.refundCredits });
      if (kind === 'base') {
        purse = releaseTileBuffers(purse, plan.keys);
        // Кэш «правило уже срабатывало» привязан к клетке: новое здание начинает с чистого.
        for (const key of plan.keys) buildingRuleFiredCache.delete(key);
      }

      const patched = patchActiveGrid(
        state,
        target,
        {
          ...clearTiles(grid, plan.keys),
          // Выбранная клетка могла быть только что снесена — иначе инспектор покажет призрак.
          selected: grid.selected && plan.keys.includes(keyOf(grid.selected)) ? null : grid.selected,
        },
        purse.buffers,
      );
      const next = { ...state, ...patched };
      const newBuildings = uncountBuildings(state.buildings, plan.countByBuilding, allTilesOf(next));
      const capsMult = baseCapsMultiplier(state);

      return {
        ...patched,
        // Снос руками — мастерство Санитара (Scens/19, этап 5); считаем клетки, а не клики.
        stats: bumpMastery(state.stats, 'manualDemolitions', plan.keys.length),
        buildings: newBuildings,
        resources: recomputeCaps(purse.resources, newBuildings, capsMult, next.grid),
        currency: { ...state.currency, credits: purse.credits },
      };
    });

    // Звук сноса (bigplan.md, пункт 16). Один на действие, а не на каждое здание:
    // на выделении из пятидесяти клеток это был бы треск.
    if (removedCount > 0) playSfx('remove');

    // Сайд-эффект после set: массовое действие должно подтверждаться, иначе непонятно,
    // сработало ли оно и почему снеслось меньше, чем выделено.
    if (removedCount > 1) {
      get().addNotification({
        type: 'info',
        title: 'Здания снесены',
        message: skippedBase
          ? `Снесено: ${removedCount}. Ядро базы снести нельзя.`
          : `Снесено: ${removedCount}`,
      });
    }

    /*
     * Разбор руины подтверждается отдельно и при одиночном сносе тоже: ставка случайная,
     * и без сообщения игрок не поймёт, почему за две одинаковые шахты вернулось разное.
     */
    if (ruinedCount > 0) {
      get().addNotification({
        type: 'success',
        title: 'Руины разобраны',
        message: `Разобрано построек на выработанных жилах: ${ruinedCount}. Возврат: ${Math.round(ruinRate * 100)}% вложенного вместе с улучшениями.`,
      });
    }
  },

  /**
   * Включить или выключить сразу несколько зданий (bigplan.md, пункт 28).
   * Выключенное здание не производит и не потребляет — быстрый способ разгрузить энергосеть.
   */
  setBuildingsDisabled: (positions, disabled) => {
    if (positions.length === 0) return;

    set((state) => {
      const target = activeGridOf(state);
      const next = { ...(target.grid.tileDisabled ?? {}) };
      let changed = false;

      for (const pos of positions) {
        const key = keyOf(pos);
        const buildingId = target.grid.tiles[key];
        // Пустые клетки и здания, которые нельзя отключать, молча пропускаем.
        if (!buildingId || !isBuildingDisableable(buildingId)) continue;

        const current = next[key] === true;
        if (current === disabled) continue;

        if (disabled) next[key] = true;
        else delete next[key];
        changed = true;
      }

      if (!changed) return state;
      return patchActiveGrid(state, target, { tileDisabled: next });
    });
  },

  setTileMarketPolicy: (tileKey, resource, patch) => {
    set((state) => {
      // Автодокупка — та же покупка: закрытое рынок не продаёт и за энергию (bigplan 73).
      if (patch.import && !isSpotBuyOpen(resource, state.buildings, buildingGateOf(state))) return state;
      const prev = state.grid.marketPolicy ?? {};
      const prevTile = prev[tileKey] ?? {};
      const prevRes = prevTile[resource] ?? {};
      const nextTile = { ...prevTile, [resource]: { ...prevRes, ...patch } };
      return { grid: { ...state.grid, marketPolicy: { ...prev, [tileKey]: nextTile } } };
    });
  },

  sellResource: (type, amount) => {
    set((state) => {
      const sellAmount = D(amount);
      const res = state.resources[type];
      if (!res || res.amount.lte(0)) return state;

      const actual = res.amount.min(sellAmount);
      if (actual.lte(0)) return state;

      // Цена — общая для всех сделок (core/systems/marketPrice.ts): ручная продажа не знала
      // «Маржи», хотя улучшение обещает её именно на продаже (аудит 12.2026, п. 130).
      const terms = tradeTermsOf(state.politics.activePolicies, state.research.levels);
      const quote = marketQuote(state.market.prices[type], state.market.event?.multiplier);
      const earned = sellUnitPrice(quote, terms).mul(actual);

      const nextResources = { ...state.resources };
      // Remove from base buffer
      let nextBuffers = state.grid.buffers;
      const cur = getBuf(nextBuffers, 'base', type);
      nextBuffers = setBuf(nextBuffers, 'base', type, cur.sub(actual).max(D(0)));
      nextResources[type] = { ...res, amount: res.amount.sub(actual) };
      
      // Add credits (no cap for currency)
      const nextCurrency = {
        ...state.currency,
        credits: state.currency.credits.add(earned)
      };

      // Обновляем прогресс квестов на продажу ресурсов
      const updatedQuests = advanceQuests(
        state.quests,
        (quest) => quest.type === 'produce' && quest.target === 'market_sale',
      );

      return { 
        resources: nextResources, 
        grid: { ...state.grid, buffers: nextBuffers },
        currency: nextCurrency,
        quests: updatedQuests,
        // Ручная продажа — мастерство Брокера (Scens/19, этап 5).
        stats: bumpMastery(state.stats, 'manualSales'),
      };
    });
  },

  buyResource: (type, amount) => {
    set((state) => {
      const buyAmount = D(amount);
      if (buyAmount.lte(0)) return state;

      const res = state.resources[type];
      if (!res) return state;
      // Продаётся то, чьё производство открыто: иначе рынок отдавал бы детали будущих глав (bigplan 73).
      if (!isSpotBuyOpen(type, state.buildings, buildingGateOf(state))) return state;

      // Наценка и торговые политики — в marketPrice.ts: покупка всегда дороже продажи. Раньше
      // под «Свободным рынком» она стоила 1,04 котировки при продаже по 1,25 (аудит 12.2026, п. 27).
      const terms = tradeTermsOf(state.politics.activePolicies, state.research.levels);
      const quote = marketQuote(state.market.prices[type], state.market.event?.multiplier);
      const unitCost = buyUnitPrice(quote, terms, type);

      const currentCredits = state.currency.credits;
      if (currentCredits.lte(0)) return state;

      // Respect cap of the purchased resource in base
      let buffers = state.grid.buffers;
      const curR = getBuf(buffers, 'base', type);
      const capR = state.resources[type].max;
      const room = capR.sub(curR).max(D(0));
      if (room.lte(0)) return state;

      const desired = buyAmount.min(room);
      const desiredCost = unitCost.mul(desired);
      if (desiredCost.lte(0)) return state;

      // Clamp to affordable amount
      const affordable = currentCredits.div(unitCost).max(D(0));
      const actual = desired.min(affordable);
      if (actual.lte(0)) return state;

      const cost = unitCost.mul(actual);
      
      // Deduct credits and add resource
      const nextCurrency = {
        ...state.currency,
        credits: currentCredits.sub(cost).max(D(0))
      };
      
      buffers = setBuf(buffers, 'base', type, curR.add(actual));
      const nextResources = syncResourcesFromBase({ ...state.resources }, buffers);
      
      return { 
        resources: nextResources, 
        grid: { ...state.grid, buffers },
        currency: nextCurrency,
        // Ручная покупка — мастерство Снабженца (Scens/19, этап 5).
        stats: bumpMastery(state.stats, 'manualPurchases'),
      };
    });
  },

  // Generate a new random contract
  generateContract: () => {
    set((state) => {
      const current = state.market.contracts ?? [];
      // Потолок соблюдаем отказом, а не вытеснением: shift() удалял самый старый контракт,
      // над которым игрок мог уже работать, и вложенные в него ресурсы просто пропадали.
      if (current.length >= MAX_ACTIVE_CONTRACTS.get()) return state;

      return {
        market: { ...state.market, contracts: [...current, createContract(contractInputOf(state, state.market, Date.now()))] },
      };
    });
  },

  // Сдача контрактов: что уйдёт и что придёт, считает core/systems/contractDelivery.ts.
  completeContract: (contractIds) => {
    const ids = typeof contractIds === 'string' ? [contractIds] : contractIds;
    // Уведомление — после set(): из апдейтера это был бы setState посреди setState.
    let told: ReturnType<typeof deliveryText> | null = null;

    set((state) => {
      const contracts = state.market.contracts ?? [];
      let buffers = state.grid.buffers;
      const delivery = deliverContracts({
        contracts: ids.flatMap((id) => contracts.find((c) => c.id === id) ?? []),
        haveOf: (r) => getBuf(buffers, 'base', r),
        market: contractMarketOf(state),
        now: Date.now(),
      });
      if (delivery.done.length === 0) return state;
      for (const [r, amount] of Object.entries(delivery.cargo) as Array<[ResourceType, Decimal]>) {
        buffers = setBuf(buffers, 'base', r, getBuf(buffers, 'base', r).sub(amount).max(D(0)));
      }
      told = deliveryText(delivery);

      return {
        resources: syncResourcesFromBase({ ...state.resources }, buffers),
        grid: { ...state.grid, buffers },
        currency: {
          credits: state.currency.credits.add(delivery.credits),
          researchPoints: state.currency.researchPoints.add(delivery.researchPoints),
          influence: state.currency.influence.add(delivery.influence),
        },
        market: { ...state.market, contracts: contracts.filter((c) => !delivery.done.includes(c)) },
        stats: lifetimeStatsOf(state, { ...state.stats, contractsCompleted: state.stats.contractsCompleted + delivery.done.length }),
      };
    });

    if (!told) return null;
    const { title, message }: ReturnType<typeof deliveryText> = told;
    // Рядовое: на телефоне итог стоит в самих «Контрактах», плашка закрыла бы следующую карточку.
    get().addNotification({ type: 'success', title, message, routine: true, link: { to: 'market', tab: 'contracts' } });
    return `${title}: ${message}.`;
  },

  // Place a trading order (buy/sell at target price)
  placeTradingOrder: (resource: TradeResourceType, type: 'buy' | 'sell', targetPrice: Decimal, amount: Decimal) => {
    set((state) => {
      const amountDec = D(amount);
      const targetPriceDec = D(targetPrice);
      
      if (amountDec.lte(0) || targetPriceDec.lte(0)) return state;
      
      let collateral = D(0);
      let buffers = state.grid.buffers;
      const nextCurrency = { ...state.currency };
      
      if (type === 'buy') {
        // Тот же замок, что у покупки руками: ордер — та же сделка, только позже.
        if (!isSpotBuyOpen(resource, state.buildings, buildingGateOf(state))) return state;
        // Lock credits as collateral
        const terms = tradeTermsOf(state.politics.activePolicies, state.research.levels);
        collateral = buyOrderCollateral(targetPriceDec, amountDec, terms, resource);
        if (nextCurrency.credits.lt(collateral)) return state;
        nextCurrency.credits = nextCurrency.credits.sub(collateral);
      } else {
        // Lock resources as collateral
        collateral = amountDec;
        const have = getBuf(buffers, 'base', resource);
        if (have.lt(collateral)) return state;
        buffers = setBuf(buffers, 'base', resource, have.sub(collateral));
      }
      
      const order: TradingOrder = {
        id: `order_${Date.now()}_${Math.random()}`,
        resource,
        type,
        targetPrice: targetPriceDec,
        amount: amountDec,
        collateral,
        placedAt: Date.now(),
        expiresAt: Date.now() + 300000, // 5 minutes
      };
      
      const orders = [...(state.market.orders ?? []), order];
      
      const nextResources = syncResourcesFromBase({ ...state.resources }, buffers);
      
      return {
        resources: nextResources,
        grid: { ...state.grid, buffers },
        currency: nextCurrency,
        market: { ...state.market, orders }
      };
    });
  },

  // Cancel a trading order
  cancelTradingOrder: (orderId: string) => {
    let notice: ReturnType<typeof orderOverflowNotice> | null = null;
    set((state) => {
      const orders = state.market.orders ?? [];
      const order = orders.find(o => o.id === orderId);
      if (!order) return state;

      const market = { ...state.market, orders: orders.filter(o => o.id !== orderId) };
      if (order.type === 'buy') {
        return { market, currency: { ...state.currency, credits: state.currency.credits.add(order.collateral) } };
      }

      // Что не поместилось, продаётся по рынку: положенное сверх лимита срезал бы ближайший шаг (bigplan 71, А4).
      const held = getBuf(state.grid.buffers, 'base', order.resource);
      const { back, sold } = returnSaleCollateral(
        order,
        state.resources[order.resource].max.sub(held),
        marketQuote(state.market.prices[order.resource], state.market.event?.multiplier),
        tradeTermsOf(state.politics.activePolicies, state.research.levels),
      );
      const buffers = back.gt(0) ? setBuf(state.grid.buffers, 'base', order.resource, held.add(back)) : state.grid.buffers;
      if (sold) notice = orderOverflowNotice('отменён', sold);
      return {
        resources: syncResourcesFromBase({ ...state.resources }, buffers),
        grid: { ...state.grid, buffers },
        currency: { ...state.currency, credits: state.currency.credits.add(sold?.credits ?? D(0)) },
        market,
      };
    });
    if (notice) get().addNotification(notice);
  },

  buyUpgrade: (id) => {
    set((state) => {
      const curLevel = state.research.levels[id] ?? 0;
      const def = UPGRADE_DEFS[id];
      if (curLevel >= def.maxLevel) return state;

      const cost = upgradeCost(id, curLevel);
      if (!canAffordFromBase(state.grid.buffers, cost)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, cost);

      const levels = { ...state.research.levels, [id]: curLevel + 1 };
      let grid = { ...state.grid, buffers };
      if (id === 'sector_expansion') {
        const mapId = state.maps.currentMapId;
        const desired = runGridSize(mapId, levels);
        grid = ensureGridSize(grid as any, desired.width, desired.height, mapId) as any;
      }
      const capsMult = baseCapsMultiplier(state, levels);

      let resources = syncResourcesFromBase({ ...state.resources }, grid.buffers);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(grid.buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);
      grid = { ...grid, buffers };

      return {
        research: { 
          levels,
          technologies: state.research.technologies 
        },
        resources,
        grid,
      };
    });
  },

  researchTechnology: (id) => {
    set((state) => {
      const tech = TECHNOLOGIES[id];
      
      // Check if can research
      if (!canResearchTechnology(id, state.research.technologies, state.currency.researchPoints.toNumber())) {
        return state;
      }
      // Технология за квантовым чертежом: без чертежа не исследуется, сколько бы 🔬 ни было.
      if (!isTechnologyBlueprintOwned(id, state)) return state;
      
      // Deduct research points
      const newRP = state.currency.researchPoints.sub(tech.cost);
      
      // Unlock technology
      const technologies = { ...state.research.technologies, [id]: true };
      
      // Прогресс квестов на исследование конкретной технологии и на исследование любой.
      const updatedQuests = advanceQuests(
        state.quests,
        (quest) => quest.type === 'research' && (quest.target === id || quest.target === 'any'),
      );
      
      return {
        currency: {
          ...state.currency,
          researchPoints: newRP,
        },
        research: {
          ...state.research,
          technologies,
        },
        quests: updatedQuests,
        // Исследование — мастерство Архивариуса (Scens/19, этап 5).
        stats: bumpMastery(state.stats, 'technologiesResearched'),
      };
    });
  },

  toggleDemon: (id) => {
    set((state) => {
      /*
       * Включить можно только освоенную подпрограмму (Scens/19, этап 5, demonMastery.ts);
       * выключить — всегда: мастерство пожизненное, но сейв из другого слота его не имеет.
       */
      if (!state.demons.active[id] && !isDemonMastered(id, state.stats)) return state;
      return {
        demons: {
          ...state.demons,
          active: { ...state.demons.active, [id]: !state.demons.active[id] },
        },
      };
    });
  },

  toggleBrokerAutoSell: (resource: TradeResourceType) => {
    set((state) => ({
      demons: {
        ...state.demons,
        brokerExcludeFromAutoSell: {
          ...state.demons.brokerExcludeFromAutoSell,
          [resource]: !state.demons.brokerExcludeFromAutoSell[resource],
        },
      },
    }));
  },

  setNanoSwarmAllocation: (channel, pct) => {
    set((state) => {
      const value = nanoClamp01(pct);
      const prev = state.nanoSwarm.allocation;
      const otherChannels: NanoSwarmChannel[] = (['attack', 'repair', 'boost'] as NanoSwarmChannel[]).filter((c) => c !== channel);
      const remaining = 1 - value;
      const otherSum = (prev[otherChannels[0]] ?? 0) + (prev[otherChannels[1]] ?? 0);

      let nextOther0 = 0;
      let nextOther1 = 0;
      if (remaining <= 0) {
        nextOther0 = 0;
        nextOther1 = 0;
      } else if (otherSum <= 0) {
        nextOther0 = remaining / 2;
        nextOther1 = remaining / 2;
      } else {
        nextOther0 = remaining * ((prev[otherChannels[0]] ?? 0) / otherSum);
        nextOther1 = remaining * ((prev[otherChannels[1]] ?? 0) / otherSum);
      }

      const nextAlloc = normalizeNanoAllocation({
        ...prev,
        [channel]: value,
        [otherChannels[0]]: nextOther0,
        [otherChannels[1]]: nextOther1,
      } as Record<NanoSwarmChannel, number>);

      return {
        nanoSwarm: {
          ...state.nanoSwarm,
          allocation: nextAlloc,
        },
      };
    });
  },

  selectShipModule: (slot, moduleId) => {
    set((state) => {
      const def = SHIP_MODULE_DEFS[moduleId as ShipModuleId];
      if (!def) return state;
      if (def.slot !== slot) return state;
      if (!state.ship.unlocked[moduleId]) return state;
      return {
        ship: {
          ...state.ship,
          installed: {
            ...state.ship.installed,
            [slot]: moduleId,
          },
        },
      };
    });
  },

  unlockShipModule: (moduleId) => {
    set((state) => {
      if (state.ship.unlocked[moduleId]) return state;
      const def = SHIP_MODULE_DEFS[moduleId as ShipModuleId];
      if (!def) return state;
      const cost = def.cost;
      if (!canAffordFromBase(state.grid.buffers, cost)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, cost);
      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      return {
        resources,
        grid: { ...state.grid, buffers },
        ship: {
          ...state.ship,
          unlocked: {
            ...state.ship.unlocked,
            [moduleId]: true,
          },
        },
      };
    });
  },

  buyStarChartUpgrade: (id) => {
    set((state) => {
      const def = STAR_CHART_UPGRADE_DEFS[id];
      const curLevel = state.starChart.levels[id] ?? 0;
      if (curLevel >= def.maxLevel) return state;

      const cost = starChartUpgradeCost(id, curLevel);
      if (!canAffordFromBase(state.grid.buffers, cost)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, cost);

      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      return {
        resources,
        grid: { ...state.grid, buffers },
        starChart: {
          levels: {
            ...state.starChart.levels,
            [id]: curLevel + 1,
          },
        },
      };
    });
  },

  buyAegisUpgrade: (id) => {
    set((state) => {
      const def = AEGIS_UPGRADE_DEFS[id];
      const curLevel = state.aegis.levels[id] ?? 0;
      if (curLevel >= def.maxLevel) return state;

      const cost = aegisUpgradeCost(id, curLevel);
      if (!canAffordFromBase(state.grid.buffers, cost)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, cost);

      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      return {
        resources,
        grid: { ...state.grid, buffers },
        aegis: {
          levels: {
            ...state.aegis.levels,
            [id]: curLevel + 1,
          },
        },
      };
    });
  },

  emergencyRepairBase: () => {
    let success = false;
    set((state) => {
      // Can only repair if base HP is below max
      if (state.combat.baseHp.gte(state.combat.baseMaxHp)) {
        return state;
      }

      // Check if we can afford the repair
      const cost: Partial<Record<ResourceType, Decimal>> = {
        energy: EMERGENCY_REPAIR_COST_ENERGY.dec(),
        steel: EMERGENCY_REPAIR_COST_STEEL.dec(),
      };

      if (!canAffordFromBase(state.grid.buffers, cost)) {
        return state;
      }

      // Spend the resources
      let buffers = spendCostFromBase(state.grid.buffers, cost);

      // Repair the base
      const newBaseHp = state.combat.baseHp.add(EMERGENCY_REPAIR_HP.dec()).min(state.combat.baseMaxHp);

      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      success = true;
      return {
        resources,
        grid: { ...state.grid, buffers },
        combat: {
          ...state.combat,
          baseHp: newBaseHp,
        },
      };
    });
    return success;
  },

  buyProductionMatrixUpgrade: (id: ProductionMatrixUpgradeId) => {
    set((state) => {
      const def = PRODUCTION_MATRIX_UPGRADE_DEFS[id];
      const curLevel = state.productionMatrix.levels[id] ?? 0;
      if (curLevel >= def.maxLevel) return state;

      const cost = productionMatrixUpgradeCost(id, curLevel);
      if (state.meta.blueprints.lt(D(cost))) return state;

      return {
        meta: { ...state.meta, blueprints: state.meta.blueprints.sub(D(cost)) },
        productionMatrix: {
          levels: {
            ...state.productionMatrix.levels,
            [id]: curLevel + 1,
          },
        },
      };
    });
  },

  activatePolicy: (policyId: import('../core/gameTypes').PolicyId) => {
    set((state) => {
      const policy = POLICIES[policyId];
      
      if (!policy) return state;
      
      const check = canActivatePolicy(
        policyId,
        Number(state.currency.influence.toString()),
        state.research.technologies,
        state.politics.activePolicies,
        state.politics.maxActivePolicies
      );
      
      if (!check.can) {
        console.warn(`Cannot activate policy: ${check.reason}`);
        return state;
      }
      
      // Deduct influence cost
      const newInfluence = state.currency.influence.sub(D(policy.influenceCost)).max(D(0));

      const nextActive = [...state.politics.activePolicies, policyId];

      // Лимит энергии зависит от политик, поэтому его надо пересчитать сразу: иначе бонус
      // «удвоенных аккумуляторов» проявился бы только после следующей постройки/продажи.
      setEnergyStorageMult(energyStorageFrom(nextActive, state.artifacts));
      const capsMult = baseCapsMultiplier(state);
      const resources = recomputeCaps(
        { ...state.resources },
        state.buildings,
        capsMult,
        state.grid,
      );

      /*
       * Уникальные политики за всё время (bigplan.md, пункты 11 и 26). Достижение «Правитель»
       * требует 10 РАЗНЫХ активированных политик, а проверка смотрела на activePolicies.length,
       * ограниченный maxActivePolicies — то есть условие могло быть недостижимо в принципе.
       * Список только растёт: деактивация политики не отбирает достижение.
       */
      const everActivated = state.stats.uniquePoliciesActivated.includes(policyId)
        ? state.stats.uniquePoliciesActivated
        : [...state.stats.uniquePoliciesActivated, policyId];

      return {
        ...state,
        resources,
        currency: {
          ...state.currency,
          influence: newInfluence,
        },
        politics: {
          ...state.politics,
          activePolicies: nextActive,
          lastActivated: {
            ...(state.politics.lastActivated || {}),
            [policyId]: Date.now(),
          },
        },
        ...(everActivated !== state.stats.uniquePoliciesActivated
          ? { stats: lifetimeStatsOf(state, { ...state.stats, uniquePoliciesActivated: everActivated }) }
          : {}),
      };
    });
  },

  deactivatePolicy: (policyId: import('../core/gameTypes').PolicyId) => {
    set((state) => {
      if (!state.politics.activePolicies.includes(policyId)) return state;

      const nextActive = state.politics.activePolicies.filter(id => id !== policyId);

      // Симметрично активации: снятие политики может УМЕНЬШИТЬ лимит энергии. Накопленное
      // сверх него остаётся и тратится, но больше не растёт (см. stockCeiling).
      setEnergyStorageMult(energyStorageFrom(nextActive, state.artifacts));
      const capsMult = baseCapsMultiplier(state);
      const resources = recomputeCaps(
        { ...state.resources },
        state.buildings,
        capsMult,
        state.grid,
      );

      return {
        resources,
        politics: {
          ...state.politics,
          activePolicies: nextActive,
        },
      };
    });
  },

  startExpedition: () => {
    set((state) => {
      if (state.expedition.active) return state;
      if (!canAffordFromBase(state.grid.buffers, EXPEDITION_COST)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, EXPEDITION_COST);
      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      const { durationMs, rewardMult, chances } = expeditionPlan(
        state.ship,
        state.starChart,
        calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped).expeditionSuccess,
      );
      const endsAt = Date.now() + durationMs;
      const anomaly = Math.random() < chances.anomaly;

      const reward: Partial<Record<TradeResourceType, string>> = {
        ore: D(30 + Math.random() * 30).mul(D(rewardMult)).toString(),
        ice: D(20 + Math.random() * 25).mul(D(rewardMult)).toString(),
        carbon: D(15 + Math.random() * 25).mul(D(rewardMult)).toString(),
      };
      if (Math.random() < chances.steel) {
        reward.steel = D(2 + Math.random() * 4).mul(D(rewardMult)).toString();
      }

      if (anomaly) {
        const bonus = D(1.5 + Math.random() * 2.5)
          .mul(D(rewardMult))
          .mul(computeStarChartAnomalySteelBonus(state.starChart.levels.anomaly ?? 0));
        const cur = reward.steel ? D(reward.steel) : D(0);
        reward.steel = cur.add(bonus).toString();
      }

      return {
        resources,
        grid: { ...state.grid, buffers },
        expedition: {
          active: true,
          kind: 'recon',
          endsAt,
          reward,
          lastReport: null,
          foundArtifactId: null,
          anomaly,
        },
      };
    });
  },

  tick: (dt) => {
    set((state) => {
      const now = Date.now();

      /*
       * Расписание медленных подсистем (bigplan.md, пункт 22). Продвигается ОДИН раз в
       * начале тика, чтобы все решения «пора / не пора» были приняты в одной точке, а не
       * разбросаны счётчиками по трём тысячам строк.
       */
      const slowRuns = advanceSchedule(tickSchedule, dt);

      const debugState = (state as any).debug as
        | {
            traceFlows?: boolean;
            lastFlow?: any;
          }
        | undefined;
      const traceFlows = !!debugState?.traceFlows;

      // Calculate artifact bonuses
      const artifactBonuses = calculateArtifactBonuses(
        state.artifacts.discovered,
        state.artifacts.equipped
      );
      
      // Calculate repeatable research bonuses
      const repeatableBonuses = getTotalRepeatableBonuses(state.repeatableResearch.researches);

      /*
       * Policy effects. Until now `policy.effects` was never read anywhere: all 41 policies
       * charged an activation cost and a per-second influence upkeep, and only `eco_friendly`
       * (hardcoded by id) did anything. Every declared multiplier was dead data.
       */
      const policyEffects = aggregatePolicyEffects(state.politics.activePolicies);

      // Страховка от рассинхрона: политика могла прийти из загрузки сейва, минуя activatePolicy.
      setEnergyStorageMult(policyEffects.specials.energyStorage * artifactBonuses.energyCapacity);
      // Открытые процедурные галактики: множители, вместимость, скидка на улучшения (bigplan 73).
      const galaxyEffects = galaxyEffectsOf(state.proceduralGalaxies.galaxies);
      setUpgradeCostMult(galaxyEffects.upgradeCost);

      const waveActiveEconomy = state.combat.waveEndsAt > now;
      const smartTargeting = computeAegisSmartTargetingEnabled(state.aegis.levels);
      const interferenceMult = computeAegisInterferenceMultiplier(
        state.combat.enemies.length,
        state.aegis.levels.encryption ?? 0,
        waveActiveEconomy,
      );
      
      // Aegis multipliers
      const aegisShieldBoostMult = computeAegisShieldBoostMultiplier(state.aegis.levels.shield_boost ?? 0);
      const aegisTurretOverdriveMult = computeAegisTurretOverdriveMultiplier(state.aegis.levels.turret_overdrive ?? 0);
      const aegisAutoRepairPerSec = computeAegisAutoRepairPerSecond(state.aegis.levels.auto_repair ?? 0);

      // Base damage penalty: production decreases as base HP goes down
      // At 100% HP: no penalty (mult = 1.0)
      // At 0% HP: max penalty (mult = 1 - BASE_DAMAGE_PRODUCTION_PENALTY_MAX = 0.5)
      const baseDamageMult = hullOutputMultiplier(state.combat);

      const levels = state.research.levels;
      const tradeMult = computeTradeMultiplier(levels);
      const capsMult = baseCapsMultiplier(state, levels);
      const combatMult = computeCombatMultiplier(levels).mul(artifactBonuses.combatPower);

      // Update proximity multipliers for all buildings
      /*
       * Правка каталога из редактора игры подменяет state.buildings — кэш близости увидит это
       * по ссылке на здания (см. buildingsChanged в utils/proximityHelpers) и пересчитает
       * результат по новым определениям, а не отдаст копии со старыми ставками.
       */
      const buildingsWithProximity = updateAllProximityMultipliers(state.buildings, state.grid.tiles);

      /*
       * Культурные здания (bigplan 52): их особые эффекты и «наука» раньше считались и не
       * применялись нигде. Считаем один раз на шаг — по тем же счётчикам каталога, что и фаза
       * культуры, — и раздаём выпуску, очкам исследований и загрязнению.
       */
      const cultureCounts = countCultureBuildings(state.buildings);
      // Недоплаченная культура работает вполсилы — доля с прошлого шага (supportUpkeep.ts).
      const cultureEffects = aggregateCultureEffects(scaleCounts(cultureCounts, state.energyFlow.cultureWork));
      // Счастье населения: от −10 до +30 % выпуска, кроме энергии (happinessProduction.ts, п. 163).
      const happinessProductionMult = happinessProductionMultiplier(state.culture.happiness.current);

      // OPTIMIZATION: Prepare data structures once (Move BEFORE caps and energy calc)
      const buildingsMap = new Map(buildingsWithProximity.map(b => [b.id, b]));

      const tiles = state.grid.tiles;
      /*
       * Строящиеся и улучшаемые клетки не производят: складываем их в тот же набор, что и
       * вручную отключённые здания — все дальнейшие проверки по tileDisabled работают без
       * изменений. Когда работ нет, effectiveDisabledTiles возвращает ИСХОДНУЮ ссылку, иначе
       * кэш ставок производства (productionRatesCache.tileDisabledRef) сбрасывался бы
       * 20 раз в секунду.
       */
      const tileDisabled = withRuinedTiles(
        effectiveDisabledTiles(state.grid.tileDisabled, state.grid.tileJobs),
        state.grid,
      );

      /*
       * Скан сетки и энергосеть — в core/systems/gridScan.ts (bigplan.md, пункт 22).
       * Здесь была ТРЕТЬЯ реализация проверки радиуса, считавшая манхэттенское расстояние,
       * тогда как рисование зоны и powerGridHelpers считают шаговое: здание в зелёной зоне
       * по диагонали от генератора молча не работало. Метрика теперь одна.
       */
      const scan = scanGrid({
        tiles,
        buildingsById: buildingsMap,
        tileDisabled,
        width: state.grid.width,
        height: state.grid.height,
      });
      const tilesByBuildingId = scan.tilesByBuildingId;
      const activeLogisticsHubs = scan.activeLogisticsHubs;
      const isPoweredFast = scan.isPowered;

      let newResources = recomputeCaps(
        state.resources,
        buildingsWithProximity, 
        capsMult,
        state.grid,
      );

      const baseKey = 'base';

      /*
       * Буферы ресурсов (bigplan.md, пункт 22) — правила чтения и записи вынесены в
       * core/systems/tickBuffers.ts: кэш разбора строк, копирование клетки при первой
       * записи, клампинг отрицательных значений. Здесь остаются только локальные имена,
       * которыми пользуется всё тело тика.
       */
      let buffers = { ...state.grid.buffers };
      const bufferAccess = createBufferAccess();
      const getBuf = bufferAccess.get;
      const setBuf = bufferAccess.set;

      /*
       * Запасы месторождений (bigplan.md, пункт 38). Ссылка та же, что в состоянии, пока
       * добыча реально не списала ни одной единицы: копия на каждом прогоне подменяла бы
       * объект 20 раз в секунду и перерисовывала бы всё, что на него подписано.
       *
       * `depletedTiles` собирает клетки, кончившиеся ИМЕННО в этом тике: уведомление о
       * разрушении шахты должно уйти ровно один раз, а не на каждом прогоне после нуля.
       */
      let depositReserves: DepositReserves = state.grid.depositReserves ?? {};
      const depletedTiles: string[] = [];

      // Track real energy flow for UI (per-tick amounts)
      // This includes ALL drains/sources that touch base energy.
      let energyProducedTick = D_ZERO;
      let energyConsumedTick = D_ZERO;

      // Optional diagnostics: break down energy drains by subsystem.
      let energyDrainDemonsTick = D_ZERO;
      /*
       * Только аренда, без сдельной части: сдельная зависит от того, сколько демон сделал в этом
       * тике, и в «−N/с» у энергобаланса она прыгала бы. Аренда — постоянная плата, и её игрок
       * должен видеть там же, где расход зданий: при полном накопителе списание незаметно
       * (генераторы тут же доливают), и казалось, что демон заплачен один раз.
       */
      let energyDrainDemonsRentTick = D_ZERO;
      let energyRentAskedTick = D_ZERO;
      let energyDrainMarketImportTick = D_ZERO;
      let energyDrainBuildingsTick = D_ZERO;
      /** Выручка экспорта с клеток: она идёт энергией и в выработку станций не входит. */
      let energyEarnedTick = D_ZERO;
      let energyDrainCombatShieldTick = D_ZERO;
      let energyDrainCombatTurretsTick = D_ZERO;
      let autoSellCreditsEarned = D_ZERO; // Аккумулятор кредитов от autoSell

      const energySpentByBuilding: Record<string, number> = {};

      // Ensure base buffer exists
      if (!buffers[baseKey]) buffers[baseKey] = {};

      // Meta
      let lifetimeEnergyProduced = state.meta.lifetimeEnergyProduced;
      let blueprints = state.meta.blueprints;

      // Demons: pay rent upfront from base energy (otherwise demon is effectively OFF this tick)
      const demonsPaid: Record<DemonId, boolean> = { ...state.demons.active };
      for (const id of Object.keys(state.demons.active) as DemonId[]) {
        if (!state.demons.active[id]) {
          demonsPaid[id] = false;
          continue;
        }
        const need = DEMON_DEFS[id].energyPerSecond.mul(dt);
        energyRentAskedTick = energyRentAskedTick.add(need);
        const have = getBuf(buffers, baseKey, 'energy');
        if (need.lte(0) || have.lt(need)) {
          demonsPaid[id] = false;
          continue;
        }
        buffers = setBuf(buffers, baseKey, 'energy', have.sub(need));
        energyConsumedTick = energyConsumedTick.add(need);
        energyDrainDemonsTick = energyDrainDemonsTick.add(need);
        energyDrainDemonsRentTick = energyDrainDemonsRentTick.add(need);
        demonsPaid[id] = true;
      }

      const speedMult = computeSpeedMultiplier(levels, demonsPaid.overclocker);
      const boostMult = computeNanoBoostMultiplier(state.nanoSwarm.allocation.boost ?? 0);
      
      // Apply ascension multipliers
      const { globalProduction: ascensionProdMult, researchSpeed: ascensionResearchMult } =
        ascensionRunMultipliers(state.ascension);
      
      // Apply repeatable research bonuses
      const repeatableProdMult = repeatableBonuses.productionMultiplier;
      const repeatableExoticMult = repeatableBonuses.exoticResourcesMultiplier;

      /*
       * Улучшения престижа за QP (bigplan 59). До этой строки их множители в тик не попадали
       * никогда: работали только стартовые валюты и сохранение ресурсов. Применяются к базе —
       * как вознесение и повторяемые исследования; платформы считают свой выпуск отдельно.
       */
      const prestigeMult = prestigeRunMultipliers(state.prestige);
      // Бонусы планеты: раньше карточка их обещала, а шаг не читал (аудит 12.2026, п. 68). С процедурными
      // галактиками вышло то же самое, и входят они теми же множителями (bigplan 73).
      const planet = baseEffectsOf(state.maps.currentMapId, state.proceduralGalaxies.galaxies);
      // Работающие мегаструктуры (аудит 12.2026, п. 69): прежде в тик шли только влияние и энергия.
      const megaEffects = megastructureEffects(state.megastructures.built);
      // С наградой «Освободителя»: «приток влияния удвоен» — это и о мегаструктурах (bigplan 73).
      const megaInfluencePerSecond = megastructureInfluence(state.megastructures.built, state.prestige);
      
      /*
       * Спецэффекты политик. Разворачиваются один раз на тик: всё, что ниже читает `specials`
       * внутри цикла по тайлам, обязано брать уже готовые числа, а не пересобирать их.
       */
      const specials = policyEffects.specials;
      // Булевы флаги снимаем здесь же — внутри цикла по тайлам Set.has() был бы лишним.
      const gasPlantGasoline = policyEffects.specialEffects.has('gas_power_produces_gasoline');

      // Условия сделок за кредиты и предел автоматической торговли за шаг (marketPrice.ts).
      const terms = tradeTermsFrom(policyEffects, levels);
      // «Эффективность Автоматизации» обещала бонус, а её множитель не читал никто (bigplan 72).
      const tradeLineUnits = tradeLinePerSecond(levels).mul(repeatableBonuses.automationSpeed).mul(dt);

      /*
       * Фактический выпуск минус фактический расход за шаг — по нему считается пик производства
       * (runPeak.ts). Энергия сюда не попадает: цены у неё нет.
       */
      const netOutputTick: Partial<Record<ResourceType, Decimal>> = {};
      const countOutput = (r: ResourceType, amount: Decimal) => {
        netOutputTick[r] = (netOutputTick[r] ?? D_ZERO).add(amount);
      };
      /** Разовые поступления на склад за шаг: в показанную ставку «±N/с» они не входят (netRate.ts). */
      const oneOffGoods: Partial<Record<ResourceType, Decimal>> = {};
      const countOneOff = (r: ResourceType, amount: Decimal) => {
        oneOffGoods[r] = (oneOffGoods[r] ?? D_ZERO).add(amount);
      };

      /*
       * «Роботы ускоряют производство»: каждый произведённый робот даёт +robotBonusPerUnit
       * к глобальному выпуску. Роботы копятся без потолка, поэтому бонус жёстко ограничен
       * +200% — иначе поздняя игра с фабриками роботов уходит в бесконечный самоусиливающийся
       * цикл (больше производства -> больше роботов -> больше производства).
       */
      let robotProdMult = 1;
      if (specials.robotBonusPerUnit > 0) {
        const robotCount = Number(getBuf(buffers, baseKey, 'robot').toString());
        if (Number.isFinite(robotCount) && robotCount > 0) {
          robotProdMult = 1 + Math.min(2, specials.robotBonusPerUnit * robotCount);
        }
      }

      // Бусты сигналов и событий: показывались, но до выпуска не доходили (аудит 12.2026, п. 61).
      const boosts = boostEffects(state.signalInterception.activeBoosts, now);
      const guildBoosts = guildBoostsOf(state);
      const guildProductionMult = guildMultiplier(guildBoosts, 'production', now);

      const dtFacilities = dt * speedMult * boostMult * interferenceMult * baseDamageMult *
        artifactBonuses.globalProduction * artifactBonuses.buildingEfficiency *
        ascensionProdMult * repeatableProdMult * policyEffects.production *
        specials.productionSpeed * robotProdMult * prestigeMult.production *
        planet.production * megaEffects.production * boosts.production * guildProductionMult;

      /*
       * «Авто-стоп убыточных производств» (specialEffect auto_stop_unprofitable).
       *
       * Останов НЕ пишется в state.grid.tileDisabled и не трогает tileSettings.enabled: набор
       * пересобирается каждый тик, поэтому здание само оживает, как только рынок или цепочка
       * поставок меняются, а ручные переключатели игрока остаются его собственными.
       *
       * Кого и почему останавливать — `autoStop.ts`; сюда передаём только стоящие здания.
       */
      const autoStoppedBuildingIds = policyEffects.specialEffects.has('auto_stop_unprofitable')
        ? autoStoppedBuildings(
            buildingsWithProximity.filter((b) => b.count > 0 && tilesByBuildingId.has(b.id)),
            state.market.prices,
            isBuildingDisableable,
          )
        : null;

      const coldFusionMult = computeColdFusionEnergyMultiplier(state.productionMatrix.levels.cold_fusion ?? 0);
      const doubleChance = computeMolecularStabilityDoubleChance(state.productionMatrix.levels.molecular_stability ?? 0);
      const autoSortLevel = state.productionMatrix.levels.auto_sort ?? 0;
      const autoSortEnabled = computeAutoSortEnabled(autoSortLevel);
      const autoSortStartRatio = computeAutoSortStartRatio(autoSortLevel);
      const autoSortTargetRatio = computeAutoSortTargetRatio(autoSortLevel);

      // Reset production rates for display
      for (const key in newResources) {
        // Важно: создаем новый объект чтобы Zustand заметил изменение
        newResources[key as ResourceType] = { ...newResources[key as ResourceType], production: D(0) };
      }

      const baseBefore: Record<ResourceType, Decimal> = {
        energy: getBuf(buffers, baseKey, 'energy'),
        ore: getBuf(buffers, baseKey, 'ore'),
        ice: getBuf(buffers, baseKey, 'ice'),
        carbon: getBuf(buffers, baseKey, 'carbon'),
        steel: getBuf(buffers, baseKey, 'steel'),
        dark_matter: getBuf(buffers, baseKey, 'dark_matter'),
        // Фаза 2: Базовые новые ресурсы
        natural_gas: getBuf(buffers, baseKey, 'natural_gas'),
        oil: getBuf(buffers, baseKey, 'oil'),
        gasoline: getBuf(buffers, baseKey, 'gasoline'),
        plastic: getBuf(buffers, baseKey, 'plastic'),
        glass: getBuf(buffers, baseKey, 'glass'),
        chemicals: getBuf(buffers, baseKey, 'chemicals'),
        sand: getBuf(buffers, baseKey, 'sand'),
        // Фаза 2.3: Металлические ресурсы
        uranium: getBuf(buffers, baseKey, 'uranium'),
        chrome: getBuf(buffers, baseKey, 'chrome'),
        titanium: getBuf(buffers, baseKey, 'titanium'),
        // Фаза 2.4-2.5: Продвинутые ресурсы
        copper: getBuf(buffers, baseKey, 'copper'),
        semiconductors: getBuf(buffers, baseKey, 'semiconductors'),
        dynamite: getBuf(buffers, baseKey, 'dynamite'),
        fiber: getBuf(buffers, baseKey, 'fiber'),
        // Фаза 2.6: Сложные производственные ресурсы
        integrated_circuit: getBuf(buffers, baseKey, 'integrated_circuit'),
        battery: getBuf(buffers, baseKey, 'battery'),
        engine: getBuf(buffers, baseKey, 'engine'),
        display: getBuf(buffers, baseKey, 'display'),
        computer: getBuf(buffers, baseKey, 'computer'),
        liquid_fuel: getBuf(buffers, baseKey, 'liquid_fuel'),
        chrome_alloy: getBuf(buffers, baseKey, 'chrome_alloy'),
        titanium_alloy: getBuf(buffers, baseKey, 'titanium_alloy'),
        enriched_uranium: getBuf(buffers, baseKey, 'enriched_uranium'),
        // Фаза 2.7: Военные ресурсы
        weapon: getBuf(buffers, baseKey, 'weapon'),
        artillery: getBuf(buffers, baseKey, 'artillery'),
        radar: getBuf(buffers, baseKey, 'radar'),
        nuclear_bomb: getBuf(buffers, baseKey, 'nuclear_bomb'),
        // Фаза 2.8: Космические ресурсы
        jet_engine: getBuf(buffers, baseKey, 'jet_engine'),
        satellite: getBuf(buffers, baseKey, 'satellite'),
        rocket: getBuf(buffers, baseKey, 'rocket'),
        spaceship: getBuf(buffers, baseKey, 'spaceship'),
        console: getBuf(buffers, baseKey, 'console'),
        space_station: getBuf(buffers, baseKey, 'space_station'),
        // Фаза 2.9: Специальные ресурсы
        robot: getBuf(buffers, baseKey, 'robot'),
        // Фаза 8.1: Экология
        waste: getBuf(buffers, baseKey, 'waste'),
        radioactive_waste: getBuf(buffers, baseKey, 'radioactive_waste'),
        // Фаза 3: T6 Entertainment
        music_album: getBuf(buffers, baseKey, 'music_album'),
        movie: getBuf(buffers, baseKey, 'movie'),
        video_game: getBuf(buffers, baseKey, 'video_game'),
        streaming_service: getBuf(buffers, baseKey, 'streaming_service'),
        vr_headset: getBuf(buffers, baseKey, 'vr_headset'),
        ar_glasses: getBuf(buffers, baseKey, 'ar_glasses'),
        gaming_console: getBuf(buffers, baseKey, 'gaming_console'),
        smart_tv: getBuf(buffers, baseKey, 'smart_tv'),
        // Фаза 3: T6 Culture
        artwork: getBuf(buffers, baseKey, 'artwork'),
        sculpture: getBuf(buffers, baseKey, 'sculpture'),
        literature: getBuf(buffers, baseKey, 'literature'),
        architecture: getBuf(buffers, baseKey, 'architecture'),
        fashion: getBuf(buffers, baseKey, 'fashion'),
        jewelry: getBuf(buffers, baseKey, 'jewelry'),
        // Фаза 3: T7 Social
        social_network: getBuf(buffers, baseKey, 'social_network'),
        messaging_app: getBuf(buffers, baseKey, 'messaging_app'),
        search_engine: getBuf(buffers, baseKey, 'search_engine'),
        cloud_service: getBuf(buffers, baseKey, 'cloud_service'),
        ai_assistant: getBuf(buffers, baseKey, 'ai_assistant'),
        cryptocurrency: getBuf(buffers, baseKey, 'cryptocurrency'),
        // Фаза 3: T7 Medical
        medicine: getBuf(buffers, baseKey, 'medicine'),
        vaccine: getBuf(buffers, baseKey, 'vaccine'),
        bioimplant: getBuf(buffers, baseKey, 'bioimplant'),
        gene_therapy: getBuf(buffers, baseKey, 'gene_therapy'),
        cryonics: getBuf(buffers, baseKey, 'cryonics'),
        // Фаза 3: T8 Megastructures
        orbital_habitat: getBuf(buffers, baseKey, 'orbital_habitat'),
        dyson_component: getBuf(buffers, baseKey, 'dyson_component'),
        warp_core: getBuf(buffers, baseKey, 'warp_core'),
        quantum_computer: getBuf(buffers, baseKey, 'quantum_computer'),
        antimatter: getBuf(buffers, baseKey, 'antimatter'),
        // Фаза 3: T9 Transcendence
        singularity_core: getBuf(buffers, baseKey, 'singularity_core'),
        time_crystal: getBuf(buffers, baseKey, 'time_crystal'),
        dimensional_rift: getBuf(buffers, baseKey, 'dimensional_rift'),
        omega_matter: getBuf(buffers, baseKey, 'omega_matter'),
        ascension_essence: getBuf(buffers, baseKey, 'ascension_essence'),
      };

      // Маршруты доставки — в core/systems/logisticsRoutes.ts: O(N²) только после стройки, а не каждый шаг.
      const logisticsRoutes = logisticsCache.routesFor({
        tiles: state.grid.tiles,
        buildings: buildingsWithProximity,
        resources: state.resources,
        baseKey,
        basePos: getBasePos(state.grid),
      });

      // АВТОМАТИЧЕСКАЯ ЛОГИСТИКА: Находим ближайшие источники для каждого потребителя
      // Структура для хранения активных транспортов (для визуализации)
      /*
       * Перевозки шага записываются, только пока на карте включён слой «Потоки» (аудит 12.2026,
       * п. 198): это витрина, логистика идёт и без записи. Раньше писались первые двести, всегда и
       * даже в сейв, — на базе с тысячей перевозок слой показывал пятую их часть.
       */
      const recordTransports = traceFlows || useUiStore.getState().showFlows;
      const activeTransports: Array<{
        from: { x: number; y: number };
        to: { x: number; y: number };
        resource: ResourceType;
        amount: Decimal;
      }> = [];

      /*
       * ЭНЕРГОБАЛАНС (bigplan.md, пункт 22) — в core/systems/energyBalance.ts.
       *
       * Было ~150 строк здесь же: два прохода по зданиям, четыре множителя и три ветки
       * дефицита. Ошибка в них ничего не роняет — она просто делает всю базу медленнее на
       * несколько процентов, поэтому у блока теперь есть имя, границы и тесты на каждую ветку.
       */
      const tileLevels = state.grid.tileLevels || {};
      const tileEvolutionLevels = state.grid.tileEvolutionLevels || {};

      beginEnergyStep(energyMeter, state.grid.deposits);
      // Раньше выработка мегаструктур стояла в шапке, а в накопитель не попадала (п. 69).
      const megastructureEnergy = megastructureEnergyPerSecond(state.megastructures.built);
      const energySupportShare = advanceSupportShare(state.energySupportShare, dt);
      const energyIdleTiles = withUnpoweredTiles(tileDisabled, tilesByBuildingId, buildingsMap, isPoweredFast);
      const energyBalance = computeEnergyBalance({
        buildings: buildingsWithProximity,
        tilesByBuildingId,
        // Здания вне энергосети тик ниже пропускает — их спрос в балансе был мнимым.
        tileDisabled: energyIdleTiles,
        tileLevels,
        tileEvolutionLevels,
        tileSettings: state.grid.tileSettings,
        autoStoppedBuildingIds,
        buildingTypeMultipliers: policyEffects.buildingTypeMultipliers,
        waveActive: waveActiveEconomy,
        // Бой списывает энергию сам, ниже по тику: сюда идёт его спрос за прошлый шаг.
        combatDemand: state.combat.defenseEnergyNeedPerSecond.add(state.combat.shieldEnergyNeedPerSecond).toNumber(),
        repeatableEnergyEfficiency: repeatableBonuses.energyEfficiency,
        policyEnergyConsumption: policyEffects.energyConsumption * galaxyEffects.energyConsumption,
        policyEnergyProduction: policyEffects.energyProduction,
        specialConsumption: specials.consumption * boosts.energyCost,
        prestigeEnergyConsumption: prestigeMult.energyConsumption,
        megastructureEnergyConsumption: megaEffects.energyConsumption,
        prestigeEnergyProduction: prestigeMult.energyProduction,
        matrixEnergyConsumption: coldFusionMult,
        galaxyEnergyBonus: GALAXIES[state.galaxies.currentGalaxyId]?.resourceBonuses?.energy,
        mapEnergyBonus: planet.energy,
        bonusOutput: megastructureEnergy,
        supportShare: energySupportShare,
        workOf: (key, id) => workOfTile(energyMeter, key, id),
        energyDeficitRelief: specials.energyDeficitRelief,
        storedEnergy: getBuf(buffers, baseKey, 'energy'),
        energyCap: newResources.energy.max,
        debt: energyMeter.debt,
        dtFacilities,
        dt,
      });
      const energyEfficiency = energyBalance.efficiency;
      /** Выработано и потрачено зданиями за шаг; в накопитель попадёт одной операцией после цикла. */
      let energyMade = 0;
      let energySpent = 0;

      // Produce/consume into local tile buffers
      // ОПТИМИЗАЦИЯ: for...of вместо forEach (быстрее в V8)
      // Получаем позицию базы ОДИН раз за тик
      const basePosition = getBasePos(state.grid);
      /*
       * Сеть складов (bigplan 48): запас один — буфер базы, но груз здания в зоне склада
       * записывается в перевозки как едущий в ближайший склад, а не в базу. Стрелки слоя
       * «Потоки» раньше вели в базу от всех зданий, и склады выглядели неработающими.
       */
      const storageFor = createStorageRouter(
        { key: `${basePosition.x},${basePosition.y}`, pos: basePosition },
        scan.activeStorageNodes,
      );

      /*
       * Авто-продажа из настроек здания: со склада БАЗЫ за кредиты. Функцией, потому что звать её
       * надо из двух мест: здание с полным складом выходит из обработки клетки раньше конца, и
       * продажа молчала именно тогда, когда нужна (аудит 12.2026, п. 58).
       */
      const autoSellFromBase = (rules: import('../core/gameTypes.buildings').AutoSellConfig[] | undefined) => {
        if (!rules || rules.length === 0) return;
        for (const rule of rules) {
          const r = rule.resource;
          if (!(TRADEABLE as string[]).includes(r)) continue;
          const have = getBuf(buffers, baseKey, r);
          const unitPrice = sellUnitPrice(
            marketQuote(state.market.prices[r as TradeResourceType], state.market.event?.multiplier),
            terms,
          );
          const amount = autoSellAmount({
            rule,
            have,
            cap: newResources[r]?.max ?? D_ZERO,
            unitPrice,
            maxUnits: tradeLineUnits,
          });
          if (amount.lte(0)) continue;
          buffers = setBuf(buffers, baseKey, r, have.sub(amount));
          // Кредиты начислит генерация валют ниже: её владелец один.
          autoSellCreditsEarned = autoSellCreditsEarned.add(unitPrice.mul(amount));
        }
      };

      const currentGalaxy = GALAXIES[state.galaxies.currentGalaxyId];
      /** Весь множитель выпуска клетки. Его же раз в секунду записывает измеритель для панелей. */
      const multiplierOf = (
        b: Building,
        tileKey: string,
        tilePos: { x: number; y: number },
        rType: ResourceType,
        modeMultiplier: number,
        policyBuildingMultiplier: number,
      ): Decimal => {
        const evolutionLevel = state.grid.tileEvolutionLevels?.[tileKey] || 0;
        return outputMultiplier({
          resource: rType,
          buildingLevel: state.grid.tileLevels?.[tileKey] || 1,
          modeMultiplier,
          policyBuildingMultiplier,
          evolutionMultiplier: evolutionLevel > 0 ? getEvolutionMultiplier(b.id, evolutionLevel) : 1,
          // Доля энергии уже в ratio: второй раз выпуск она не режет (п. 57).
          energyEfficiency: 1,
          pollutionEfficiency: state.pollution.efficiencyMultiplier,
          proximityMultiplier: b.proximityMultiplier ?? 1,
          exoticMultiplier: repeatableExoticMult,
          galaxyBonus: currentGalaxy?.resourceBonuses?.[rType] ?? 1,
          mapBonus: planet.byResource[rType],
          // Добывающие здания привязаны к месторождению и штрафа за дальность не получают —
          // это решает calculateLogisticsEfficiency по id здания.
          logisticsEfficiency: calculateLogisticsEfficiency(
            tilePos,
            basePosition,
            activeLogisticsHubs,
            b.id,
            artifactBonuses.logisticsPenaltyReduction,
          ),
          cultureMultiplier: cultureEffects.globalProductivity,
          happinessMultiplier: happinessProductionMult,
        });
      };
      const samplingOutput = beginOutputSample(baseOutputMeter, dt, {
        speed: dtFacilities / dt,
        consumption: specials.consumption,
        stopped: autoStoppedBuildingIds,
      });
      if (samplingOutput) {
        baseOutputMeter.away = {
          makes: energyBalance.output,
          takes: energyBalance.demand,
          supportMain: energyBalance.supportMain,
          supportShed: energyBalance.supportShed,
          bonusEnergy: megastructureEnergy,
          passing: boosts.production * guildProductionMult * interferenceMult,
          energyCost: boosts.energyCost,
          influenceIncome: 0, // считается ниже по шагу, вместе с валютами
        };
      }

      for (const b of buildingsWithProximity) {
        if (b.count <= 0) continue;

        // Политика «авто-стоп убыточных»: здание не производит и не потребляет этот тик.
        if (autoStoppedBuildingIds?.has(b.id)) continue;

        // Find all placed instances of this building
        const placedKeys = tilesByBuildingId.get(b.id);
        if (!placedKeys || placedKeys.length === 0) continue;

        // Множитель производства по id здания из активных политик (ищем один раз на здание,
        // а не на каждый тайл — при сотне копий это разница в порядок вызовов).
        const policyBuildingMult = policyEffects.buildingTypeMultipliers[b.id] ?? 1;

        for (const tileKey of placedKeys) {
          if (!buffers[tileKey]) buffers[tileKey] = {};

          const tilePos = parseKey(tileKey);
          if (!tilePos) continue;

          // Фаза 8.2: Проверка энергопокрытия
          // Здания без энергопокрытия не работают (кроме источников энергии)
          const isPowerSource = b.powerGridRadius && b.powerGridRadius > 0;
          if (!isPowerSource) {
            const isPowered = isPoweredFast(tilePos.x, tilePos.y);
            
            // Если здание не в зоне покрытия - пропускаем его (не производит и не потребляет)
            if (!isPowered) {
              continue;
            }
          }

          /*
           * Остановленные здания не работают (не производят и не потребляют).
           * `tileDisabled` — ЕДИНСТВЕННЫЙ флаг остановки: сюда пишут и кнопка в инспекторе,
           * и тумблер в настройках, и правила автоматизации (bigplan 42). Раньше рядом
           * проверялось ещё и `tileSettings.enabled`, и два флага расходились.
           * ОПТИМИЗАЦИЯ: используем уже извлечённый tileDisabled.
           */
          if (tileDisabled[tileKey]) {
            continue;
          }

          // ФАЗА 5: Получаем настройки здания и множители режима
          const tileSettings = state.grid.tileSettings?.[tileKey];
          const buildingMode = tileSettings?.mode || 'normal';

          // Получаем множители из режима работы.
          // Множитель расхода от политик вмешан прямо сюда (обычным умножением чисел): так он
          // попадает разом и в проверку доступности входов, и в само списание — если развести
          // их по разным местам, проверка и дебет разойдутся и буферы уйдут в минус.
          const modeConfig = BUILDING_MODES[buildingMode];
          const productionMult = modeConfig?.productionMultiplier ?? 1;
          const consumptionMult = (modeConfig?.consumptionMultiplier ?? 1) * specials.consumption;

          // До проверок склада: мощность нужна панелям и у здания, которое сейчас стоит без сырья.
          if (samplingOutput) {
            const evolutionLevel = state.grid.tileEvolutionLevels?.[tileKey] || 0;
            const nominal = (state.grid.tileLevels?.[tileKey] || 1) * productionMult * (b.proximityMultiplier ?? 1) *
              (evolutionLevel > 0 ? getEvolutionMultiplier(b.id, evolutionLevel) : 1);
            for (const out in b.production) {
              if (out === 'energy') continue;
              const full = multiplierOf(b, tileKey, tilePos, out as ResourceType, productionMult, policyBuildingMult);
              noteOutputGain(baseOutputMeter, tileKey, out, full.toNumber() * (1 + doubleChance), nominal);
            }
          }

          // Если здание производственное, но его выходы уже заблокированы (переполнение),
          // то оно не должно тратить энергию/ресурсы «вхолостую».
          // ОПТИМИЗАЦИЯ: проверяем наличие production без Object.keys
          const hasProductionOutputs = !!b.production;
          if (hasProductionOutputs) {
            let canProduceAny = false;
            for (const outResType in b.production) {
              const outType = outResType as ResourceType;
              const outPerSecond = b.production[outType];
              if (!outPerSecond) continue;
              
              const perSec = D(outPerSecond);
              if (perSec.lte(0)) continue;

              // Если у ресурса нет caps в newResources (на всякий случай) — считаем что можно производить.
              if (!newResources[outType]) {
                canProduceAny = true;
                break;
              }

              const cap = newResources[outType].max;
              if (cap.gt(0)) {
                const baseAmount = getBuf(buffers, baseKey, outType);
                // Если база почти заполнена — этот выход блокируется
                // (энергии при полном накопителе вырабатывается столько, сколько тратится).
                if (outType === 'energy' ? energyBalance.generation <= 0 : baseAmount.gte(cap)) {
                  continue;
                }

                // Для энергии локальный буфер не используется
                if (outType !== 'energy') {
                  const localAmount = getBuf(buffers, tileKey, outType);
                  const maxLocalBuffer = perSec.mul(20);
                  if (localAmount.gte(maxLocalBuffer)) {
                    continue;
                  }
                }
              }

              canProduceAny = true;
              break;
            }

            if (!canProduceAny) {
              // Выпуск встал из-за полного склада — разгрузить его и есть дело автопродажи.
              autoSellFromBase(tileSettings?.autoSell);
              // Стоящее здание энергии не просит. У станции так бывает только при полном накопителе.
              if (!b.production.energy && energyBalance.demand.has(tileKey)) {
                noteTileWork(energyMeter, tileKey, b.id, 0, dt);
              }
              continue;
            }
          }

          const tilePolicy = state.grid.marketPolicy?.[tileKey];

          // Проверяем - не переполнены ли выходные ресурсы. Если да - здание фактически не работает,
          // и ему не нужно ни доставлять входы, ни покупать их на рынке.
          let outputsBlocked = false;
          if (b.production) {
            for (const [prodResType] of Object.entries(b.production)) {
              const pType = prodResType as ResourceType;
              if (newResources[pType]) {
                const baseCap = newResources[pType].max;
                if (baseCap.gt(0)) {
                  const baseAmount = getBuf(buffers, baseKey, pType);
                  const localAmount = getBuf(buffers, tileKey, pType);
                  const productionRate = D(b.production[pType] || 0);
                  const maxLocalBuffer = productionRate.mul(20);

                  if (pType === 'energy' ? energyBalance.generation <= 0 : localAmount.gte(maxLocalBuffer) || baseAmount.gte(baseCap)) {
                    outputsBlocked = true;
                    break;
                  }
                }
              }
            }
          }

          /*
           * Market Policy (import): try to top-up missing inputs from the market (tradeable only)
           *
           * Сюда же подключён демон-СНАБЖЕНЕЦ: он делает то же самое, но сразу для всех
           * зданий и без настройки по клетке — за это платит наценку к рынку, тогда как
           * ручная политика покупает ДЕШЕВЛЕ рынка (importEnergyPrice). Иначе демон обнулял
           * бы смысл торговых политик: они бы стоили столько же, но требовали возни.
           */
          const supplierPaid = demonsPaid.supplier;
          if ((tilePolicy || supplierPaid) && b.consumption && !outputsBlocked) {
            for (const [resType, perSecond] of Object.entries(b.consumption)) {
              const rType = resType as ResourceType;
              if (rType === 'energy') continue;
              if (!(TRADEABLE as string[]).includes(rType)) continue;

              // `?.`: Снабженец работает и на клетке без своей политики. Без него первое же такое
              // здание роняло шаг целиком, и игра вставала до выключения демона — а он в сейве
              // (аудит 12.2026, п. 4).
              const p = tilePolicy?.[rType as TradeResourceType];
              const byPolicy = Boolean(p?.import);
              if (!byPolicy && !supplierPaid) continue;

              // Нужда с уровнем и режимом — та же, что спишется ниже: иначе здание 10-го уровня
              // докупало бы десятую часть сырья (аудит 12.2026, п. 59).
              const need = D(perSecond).mul(dtFacilities).mul(state.grid.tileLevels?.[tileKey] || 1).mul(consumptionMult);
              if (need.lte(0)) continue;

              const available = getBuf(buffers, tileKey, rType);
              if (available.gte(need)) continue;

              /*
               * Снабженец покупает только настоящий дефицит. Блок докупки идёт ДО
               * автоматической доставки, поэтому без этой проверки демон скупал бы вход,
               * который через десять строк и так приедет со склада базы, — то есть жёг бы
               * энергию на пустом месте на каждой клетке каждый тик.
               */
              if (!byPolicy && getBuf(buffers, baseKey, rType).gte(need)) continue;

              const missing = need.sub(available).max(D(0));
              if (missing.lte(0)) continue;

              const price = state.market.prices[rType as TradeResourceType];
              const unitCost = byPolicy
                ? importEnergyPrice(price, tradeMult, rType)
                : price.mul(D(DEMON_BALANCE.SUPPLIER_PRICE_MARKUP)).max(D(0));
              if (unitCost.lte(0)) continue;

              const curE = getBuf(buffers, baseKey, 'energy');
              if (curE.lte(0)) continue;

              const desired = missing.min(tradeLineUnits);
              const affordable = curE.div(unitCost).max(D(0));
              const actual = desired.min(affordable);
              if (actual.lte(0)) continue;

              const cost = unitCost.mul(actual);
              buffers = setBuf(buffers, baseKey, 'energy', curE.sub(cost).max(D(0)));
              energyConsumedTick = energyConsumedTick.add(cost);
              energyDrainMarketImportTick = energyDrainMarketImportTick.add(cost);
              const curLocal = getBuf(buffers, tileKey, rType);
              buffers = setBuf(buffers, tileKey, rType, curLocal.add(actual));
            }
          }

          // АВТОМАТИЧЕСКАЯ ДОСТАВКА: Собираем ресурсы от ВСЕХ доступных источников
          if (b.consumption) {
            if (!outputsBlocked) {
              for (const [resType, perSecond] of Object.entries(b.consumption)) {
              const rType = resType as ResourceType;
              if (rType === 'energy') continue; // Энергия всегда доступна с базы
              
              const need = D(perSecond).mul(dtFacilities).mul(state.grid.tileLevels?.[tileKey] || 1).mul(consumptionMult);
              if (need.lte(0)) continue;

              const currentAvailable = getBuf(buffers, tileKey, rType);
              // Держим буфер на 5 секунд работы вместо одного тика
              const targetBuffer = deliveryBuffer(D(perSecond), need);
              let shortfall = targetBuffer.sub(currentAvailable).max(D(0));
              
              if (shortfall.gt(0)) {
                // Ищем источники используя кэшированные маршруты (O(1) access + O(K) iter)
                const sourceKeys = logisticsRoutes[tileKey]?.[rType];
                
                if (sourceKeys) {
                    for (const sourceKey of sourceKeys) {
                      if (shortfall.lte(0)) break;
                      
                      const sourceAvailable = getBuf(buffers, sourceKey, rType);
                      // Skip empty sources (fast check)
                      if (sourceAvailable.lte(0)) continue; 
                      
                      const toTransfer = sourceAvailable.min(shortfall);
                      
                      if (toTransfer.gt(0)) {
                        // Mutates buffers directly via optimized setBuf shadow
                        const prevSource = getBuf(buffers, sourceKey, rType);
                        buffers = setBuf(buffers, sourceKey, rType, prevSource.sub(toTransfer));
                        const prevTarget = getBuf(buffers, tileKey, rType);
                        buffers = setBuf(buffers, tileKey, rType, prevTarget.add(toTransfer));
                        
                        shortfall = shortfall.sub(toTransfer);
                        
                        if (recordTransports) {
                            // Со склада базы вход едет из ближайшего к потребителю склада сети.
                            const sourcePos = sourceKey === baseKey ? storageFor(tileKey, tilePos).pos : parseKey(sourceKey);
                            if (sourcePos) {
                                activeTransports.push({
                                  from: { x: sourcePos.x, y: sourcePos.y },
                                  to: { x: tilePos.x, y: tilePos.y },
                                  resource: rType,
                                  amount: toTransfer,
                                });
                            }
                        }
                      }
                    }
                }
              }
            }
          }
          } // Close if (b.consumption)
           
          // Determine how much we can run given inputs.
          let ratio = D(1);
          
          // Проверяем что здания-добытчики стоят на правильном депозите
          const requiredDeposit = requiredDepositForBuilding(b.id);
          if (requiredDeposit) {
            const tileDeposit = state.grid.deposits?.[tileKey];
            if (tileDeposit !== requiredDeposit) {
              ratio = D(0); // Не производим если нет депозита
            } else if (isDepositExhausted(depositReserves, tileKey)) {
              /*
               * Жила выработана — здание считается РАЗРУШЕННЫМ (bigplan.md, пункт 38) и не
               * производит ничего. Флага «разрушено» в состоянии нет: он мог бы разойтись с
               * остатком, а так оба вывода делаются из одного числа.
               */
              ratio = D(0);
            }
          }

          if (b.consumption) {
            const buildingLevel = state.grid.tileLevels?.[tileKey] || 1; // ФАЗА 8.5: Получаем уровень из tileLevels
            for (const [resType, perSecond] of Object.entries(b.consumption)) {
              const rType = resType as ResourceType;
              if (rType === 'energy') continue; // энергию считает энергобаланс, см. ниже
              const need = D(perSecond).mul(dtFacilities).mul(buildingLevel).mul(consumptionMult); // Умножаем на уровень и режим

              if (need.lte(0)) continue;

              const available = getBuf(buffers, tileKey, rType);
              if (available.lte(0)) {
                ratio = D(0);
                break;
              }
              ratio = ratio.min(available.div(need));
            }
            ratio = ratio.max(D(0)).min(D(1));
          }

          /*
           * ЭНЕРГИЯ (аудит 12.2026, п. 56, 57). Спрос клетки и общая доля посчитаны до цикла, в
           * energyBalance.ts; здесь здание только применяет их. Раньше доля бралась из накопителя
           * по очереди каталога и ещё раз множила выпуск. Станцию нехватка не режет — только
           * полный накопитель.
           */
          noteTileWork(energyMeter, tileKey, b.id, ratio.toNumber(), dt);
          const isEnergySource = energyBalance.output.has(tileKey);
          const energyAsked = (energyBalance.demand.get(tileKey) ?? 0) * dt * ratio.toNumber();
          /*
           * Полный накопитель убавляет мощность станции вместе с топливом. Колония топлива не жжёт,
           * и её сталь со спутниками от накопителя зависеть не должна (аудит 12.2026, п. 106).
           */
          const freeGoodsRatio = isEnergySource && Object.keys(b.consumption ?? {}).length === 0 ? ratio : null;
          ratio = ratio.mul(isEnergySource ? energyBalance.generation : energyEfficiency);
          if (energyAsked > 0) {
            const spent = energyAsked * (isEnergySource ? energyBalance.generation : energyBalance.paidShare);
            energySpent += spent;
            energySpentByBuilding[b.id] = (energySpentByBuilding[b.id] ?? 0) + spent;
          }

          if (b.consumption && ratio.gt(0)) {
            const buildingLevel = state.grid.tileLevels?.[tileKey] || 1; // ФАЗА 8.5: Получаем уровень из tileLevels
            for (const [resType, perSecond] of Object.entries(b.consumption)) {
              const rType = resType as ResourceType;
              if (rType !== 'energy') {
                const consume = D(perSecond).mul(dtFacilities).mul(ratio).mul(buildingLevel).mul(consumptionMult); // Умножаем на уровень и режим
                /*
                 * Переработка (specials.recycleRate): часть сырья возвращается в тот же буфер.
                 * Списываем сразу нетто вместо «списать и вернуть» — результат тот же, но без
                 * второй записи в буфер на каждый вход каждого тайла. Энергию не возвращаем:
                 * она глобальна, и рециклинг там означал бы вечный двигатель.
                 */
                const net = specials.recycleRate > 0 ? consume.mul(1 - specials.recycleRate) : consume;
                const localCur = getBuf(buffers, tileKey, rType);
                buffers = setBuf(buffers, tileKey, rType, localCur.sub(net));
                countOutput(rType, net.neg());
              }
            }
          }

          if (ratio.gt(0) || freeGoodsRatio?.gt(0)) {
            for (const [resType, perSecond] of Object.entries(b.production)) {
              const rType = resType as ResourceType;
              
              // Проверяем переполнение: когда база (или локальный буфер) заполнены, производство не идёт
              if (newResources[rType]) {
                const baseCap = newResources[rType].max;
                if (baseCap.gt(0)) {
                  const baseAmount = getBuf(buffers, baseKey, rType);
                  
                  // Энергии сверх накопителя не бывает: её мощность уже урезана в energyBalance.generation.
                  if (rType !== 'energy') {
                    // Для остальных ресурсов проверяем локальный буфер
                    const localAmount = getBuf(buffers, tileKey, rType);
                    
                    // Если уже есть локальный буфер >20 сек - не производим (переполнение)
                    const productionRate = D(perSecond);
                    const maxLocalBuffer = productionRate.mul(20);
                    if (localAmount.gte(maxLocalBuffer)) {
                      continue;
                    }
                    
                    // Если база заполнена - не производим
                    if (baseAmount.gte(baseCap)) {
                      continue;
                    }
                  }
                }
              }
              
              /*
               * Цепочка множителей выпуска — в core/systems/productionOutput.ts
               * (bigplan.md, пункт 22). Порядок и все исключения для энергии сохранены
               * дословно: именно там живёт правило «энергию не режут ни дефицит, ни
               * загрязнение, ни логистика», которое посреди цикла было не видно.
               */
              const multiplier = rType === 'energy' ? D_ZERO : multiplierOf(b, tileKey, tilePos, rType, productionMult, policyBuildingMult);

              let produced = rType === 'energy'
                ? ratio.mul((energyBalance.output.get(tileKey) ?? 0) * dt)
                : D(perSecond).mul(dtFacilities).mul(freeGoodsRatio ?? ratio).mul(multiplier);

              if (rType !== 'energy' && produced.gt(0) && doubleChance > 0 && Math.random() < doubleChance) {
                produced = produced.mul(2);
              }

              /*
               * РАСХОД МЕСТОРОЖДЕНИЯ (bigplan.md, пункт 38).
               *
               * Списываем ровно то, что добыли, и не больше остатка: последний тик забирает
               * хвост жилы, а не уходит в минус. Списание идёт ПОСЛЕ всех множителей —
               * шахта высокого уровня выкачивает клетку во столько же раз быстрее, во
               * сколько больше даёт. Это и есть цена разгона.
               *
               * Удвоение (doubleChance) тоже считается добычей: иначе бонусный выпуск брался
               * бы из воздуха и жила пережила бы больше руды, чем в ней было.
               */
              if (requiredDeposit && rType === requiredDeposit && produced.gt(0)) {
                if (depositReserves === state.grid.depositReserves) {
                  // Копия при первой записи: тик идёт 20 раз в секунду, и новая карта
                  // запасов на каждом прогоне сбрасывала бы мемоизацию подписчиков.
                  depositReserves = { ...(state.grid.depositReserves ?? {}) };
                }

                /*
                 * ДЕМОН-ГЕОЛОГ. Списывает с жилы меньше, чем добыто: выпуск не меняется,
                 * месторождение живёт дольше. Разницу он покупает энергией по цене
                 * GEOLOGIST_PRICE_MULTIPLIER рыночных — то есть ЗАВЕДОМО дороже, чем ту же
                 * единицу можно купить на бирже. Иначе демон превращался бы в бесконечный
                 * источник руды из энергии и обнулял бы всю идею истощения (bigplan 38).
                 *
                 * Плата берётся за фактически сбережённое, уже ПОСЛЕ списания: последний тик
                 * жилы отдаёт остаток, и платить за «сбережённое» из пустой жилы не за что.
                 */
                // Прибавка планеты — сверх взятого из жилы, а не её ускоренная выработка (mapBonuses.ts).
                const yieldMult = mapYield(planet, rType);
                const dug = yieldMult > 1 ? produced.div(yieldMult) : produced;
                let drainAmount = dug;
                let unitSaveCost = D(0);
                if (demonsPaid.geologist) {
                  const price = state.market.prices[rType as TradeResourceType];
                  if (price?.gt(0)) {
                    unitSaveCost = price.mul(D(DEMON_BALANCE.GEOLOGIST_PRICE_MULTIPLIER));
                    const wantSave = dug.mul(D(DEMON_BALANCE.GEOLOGIST_SAVE_SHARE));
                    const affordable = getBuf(buffers, baseKey, 'energy').div(unitSaveCost);
                    const save = wantSave.min(affordable).max(D(0));
                    drainAmount = dug.sub(save).max(D(0));
                  }
                }

                const drained = drainDeposit(depositReserves, tileKey, drainAmount.toNumber());
                /*
                 * Множитель «сколько добыто на единицу списанного»: без геолога он равен 1 и
                 * поведение прежнее (выпуск = списанное). С геологом он растягивает добытое
                 * на пропорцию, поэтому оборвавшаяся на середине тика жила отдаёт ровно свою
                 * долю выпуска, а не полную.
                 */
                const takenFactor = drainAmount.gt(0) ? produced.div(drainAmount) : D(1);
                produced = D(drained.taken).mul(takenFactor);

                if (unitSaveCost.gt(0)) {
                  const savedActual = (yieldMult > 1 ? produced.div(yieldMult) : produced).sub(D(drained.taken)).max(D(0));
                  if (savedActual.gt(0)) {
                    const cost = savedActual.mul(unitSaveCost);
                    const curE = getBuf(buffers, baseKey, 'energy');
                    buffers = setBuf(buffers, baseKey, 'energy', curE.sub(cost).max(D(0)));
                    energyConsumedTick = energyConsumedTick.add(cost);
                    energyDrainDemonsTick = energyDrainDemonsTick.add(cost);
                  }
                }

                if (drained.exhausted) {
                  depletedTiles.push(tileKey);
                  // Ставки производства пересчитываются по этому счётчику — см. productionRatesCache.
                  ruinRevision += 1;
                }
              }

              // ЭНЕРГИЯ идёт напрямую в базовый буфер (она глобальна)
              // Остальные ресурсы производятся в локальный буфер здания
              if (rType === 'energy') {
                // Энергия — в базу, но одной операцией с расходом, после цикла (settleEnergy).
                if (produced.gt(0)) {
                  energyMade += produced.toNumber();
                  // Для слоя «Потоки»: энергия не везётся, но идёт в накопитель базы — и игрок
                  // должен видеть, какая станция сколько даёт.
                  if (tilePos && recordTransports) {
                    activeTransports.push({ from: tilePos, to: basePosition, resource: 'energy', amount: produced });
                  }
                }
              } else {
                // Остальные ресурсы в локальный буфер здания
                // Автоматическая логистика доставит их туда, где они нужны
                const cur = getBuf(buffers, tileKey, rType);
                buffers = setBuf(buffers, tileKey, rType, cur.add(produced));
                countOutput(rType, produced);
                noteProduced(producedMeter, rType, produced);
              }
            }

            /*
             * Флаг gas_power_produces_gasoline: газовая станция дополнительно даёт побочный
             * бензин. Выпуск привязан к её паспортному расходу газа (10%), а не к отдельной
             * константе, чтобы бонус масштабировался вместе со зданием и его уровнем.
             */
            if (gasPlantGasoline && b.id === 'gas_power_plant_mk1' && b.consumption?.natural_gas) {
              const buildingLevel = state.grid.tileLevels?.[tileKey] || 1;
              const byproduct = D(b.consumption.natural_gas)
                .mul(D('0.1'))
                .mul(dtFacilities)
                .mul(ratio)
                .mul(buildingLevel)
                .mul(productionMult);
              // Кладём сразу на базу: вывоз излишков с тайла идёт только по объявленному
              // production здания, а бензина там нет — в локальном буфере он бы залип навсегда.
              if (byproduct.gt(0)) {
                const cur = getBuf(buffers, baseKey, 'gasoline');
                const cap = newResources.gasoline?.max;
                if (!cap || cap.lte(0) || cur.lt(cap)) {
                  buffers = setBuf(buffers, baseKey, 'gasoline', cur.add(byproduct));
                  countOutput('gasoline', byproduct);
                  noteProduced(producedMeter, 'gasoline', byproduct);
                }
              }
            }
          }

          // Market Policy (export): auto-sell surplus from this tile (tradeable only)
          if (tilePolicy) {
            // Проверяем что энергия не переполнена
            const energyCap = newResources.energy.max;
            const energyHave = getBuf(buffers, baseKey, 'energy');
            const energyThreshold = energyCap.mul(D('0.85')); // Не продаем если энергия >85%
            
            if (energyHave.lt(energyThreshold)) {
              for (const r of TRADEABLE) {
                const p = (tilePolicy as any)[r] as { import?: boolean; export?: boolean } | undefined;
                if (!p?.export) continue;

                const have = getBuf(buffers, tileKey, r);
                if (have.lte(0)) continue;

                // Keep a small working buffer if this building consumes the resource.
                const keep = b.consumption && (b.consumption as any)[r]
                  ? D((b.consumption as any)[r]).mul(dtFacilities).mul(D(2))
                  : D(0);

                const sellable = have.sub(keep).max(D(0));
                if (sellable.lte(0)) continue;

                const sellAmt = sellable.min(tradeLineUnits);
                if (sellAmt.lte(0)) continue;

                const price = state.market.prices[r];
                const unitEnergy = exportEnergyPrice(price, tradeMult);
                const earned = unitEnergy.mul(sellAmt);

                // Проверяем что заработанная энергия поместится
                const curE = getBuf(buffers, baseKey, 'energy');
                const futureE = curE.add(earned);
                if (futureE.gt(energyCap)) {
                  // Продаем только столько, сколько поместится
                  const room = energyCap.sub(curE).max(D(0));
                  if (room.lte(0)) break; // Нет места - прекращаем продажу
                  const affordableSell = room.div(unitEnergy).max(D(0));
                  const actualSell = sellAmt.min(affordableSell);
                  if (actualSell.lte(0)) continue;
                  
                  const actualEarned = unitEnergy.mul(actualSell);
                  buffers = setBuf(buffers, tileKey, r, have.sub(actualSell).max(D(0)));
                  buffers = setBuf(buffers, baseKey, 'energy', curE.add(actualEarned));
                  energyEarnedTick = energyEarnedTick.add(actualEarned);
                } else {
                  buffers = setBuf(buffers, tileKey, r, have.sub(sellAmt).max(D(0)));
                  buffers = setBuf(buffers, baseKey, 'energy', curE.add(earned));
                  energyEarnedTick = energyEarnedTick.add(earned);
                }
              }
            }
          }

          autoSellFromBase(tileSettings?.autoSell);
        }
      }

      // Автоматическая отправка ВСЕХ произведённых ресурсов на базу
      // Отправляем излишки, оставляя 10 секунд для локальной доставки соседним зданиям
      // ОПТИМИЗАЦИЯ: Используем for...in и buildingsMap вместо find()
      for (const tileKey in tiles) {
        if (tileKey === 'base') continue;
        
        const buildingId = tiles[tileKey];
        const building = buildingsMap.get(buildingId);
        if (!building?.production) continue;
        
        // Проходим по всем производимым ресурсам здания
        for (const rType in building.production) {
          const resourceType = rType as ResourceType;
          const prodRate = building.production[resourceType];
          if (!prodRate) continue;
          
          // Энергия уже добавляется напрямую в базу, пропускаем её здесь
          if (resourceType === 'energy') continue;
          const localAmount = getBuf(buffers, tileKey, resourceType);
          if (localAmount.lte(0)) continue;
          
          // Оставляем буфер на 10 секунд производства для соседних потребителей
          const keepAmount = D(prodRate).mul(10);
          const toTransfer = localAmount.sub(keepAmount).max(D(0));
          
          if (toTransfer.gt(0)) {
            buffers = setBuf(buffers, tileKey, resourceType, localAmount.sub(toTransfer));
            const baseAmount = getBuf(buffers, baseKey, resourceType);
            buffers = setBuf(buffers, baseKey, resourceType, baseAmount.add(toTransfer));
            /*
             * Вывоз на склад базы — самый частый поток на карте, а в перевозки он не писался:
             * слой «Потоки» видел только подвоз входов заводам, и на базе из шахт и генераторов
             * кнопка не рисовала ничего. Едет он в ближайший склад сети — базу или складской
             * модуль, в зоне которого стоит здание (bigplan 48).
             */
            if (recordTransports) {
              const from = parseKey(tileKey);
              if (from) activeTransports.push({ from, to: storageFor(tileKey, from).pos, resource: resourceType, amount: toTransfer });
            }
          }
        }
      }

      // Охлаждение и квантовая лаборатория берут своё сырьё последними (supportUpkeep.ts, п. 55).
      supplySupport({
        buildings: buildingsWithProximity,
        tilesByBuildingId,
        tileDisabled: energyIdleTiles,
        tileLevels,
        share: energySupportShare,
        dtFacilities,
        take: (resource, need) => {
          const have = getBuf(buffers, baseKey, resource);
          const taken = have.min(need);
          if (taken.gt(0)) {
            buffers = setBuf(buffers, baseKey, resource, have.sub(taken));
            countOutput(resource, taken.neg());
          }
          return taken.div(need).toNumber();
        },
        note: (key, id, ratio) => noteTileWork(energyMeter, key, id, ratio, dt),
      });

      /*
       * Сведение энергии шага: запас + выработка − расход, одной операцией. Бой ниже берёт из
       * остатка свою долю — она в балансе уже отложена.
       */
      energyMade += megastructureEnergy * energyBalance.generation * dt;
      energySpent += (energyBalance.supportMain * energyBalance.paidShare + energyBalance.supportShed * energyBalance.shedPaidShare) * dt;
      energyProducedTick = D(energyMade);
      energyDrainBuildingsTick = D(energySpent);
      energyConsumedTick = energyConsumedTick.add(energyDrainBuildingsTick);
      if (energyMade > 0) lifetimeEnergyProduced = lifetimeEnergyProduced.add(energyMade);
      buffers = setBuf(buffers, baseKey, 'energy', settleEnergy(energyMeter, getBuf(buffers, baseKey, 'energy'), energyMade, energySpent));

      // Clamp base buffer to caps to avoid hidden overflow.
      const energyBeforeClamp = traceFlows ? getBuf(buffers, baseKey, 'energy') : null;
      buffers = clampBaseBufferToCaps(buffers, newResources);
      // Объект заменён целиком — клетки в нём снова чужие (см. rebind в tickBuffers).
      bufferAccess.rebind();
      const energyAfterClamp = traceFlows ? getBuf(buffers, baseKey, 'energy') : null;
      const energyClampRemoved =
        traceFlows && energyBeforeClamp && energyAfterClamp
          ? energyBeforeClamp.sub(energyAfterClamp)
          : null;

      // Sync global resources from base buffer (and clamp by caps)
      newResources = syncResourcesFromBase(newResources, buffers);

      // ОПТИМИЗАЦИЯ: Calculate production rates только при изменении сетки
      // Используем count вместо ref для избежания ложных инвалидаций от Zustand
      const currentTilesCount = Object.keys(state.grid.tiles).length;
      const currentBuildingsCount = state.buildings.length;
      
      const needsProductionRatesRecalc =
        productionRatesCache.tilesCount !== currentTilesCount ||
        productionRatesCache.tileLevelsRef !== state.grid.tileLevels ||
        productionRatesCache.tileEvolutionLevelsRef !== state.grid.tileEvolutionLevels ||
        productionRatesCache.tileSettingsRef !== state.grid.tileSettings || // ФАЗА 5: инвалидация при изменении настроек
        productionRatesCache.tileDisabledRef !== state.grid.tileDisabled || // ФАЗА 5: инвалидация при отключении
        productionRatesCache.tileJobsRef !== state.grid.tileJobs || // стройка/улучшение началось или закончилось
        productionRatesCache.activePoliciesRef !== state.politics.activePolicies || // множители политик вмешаны в ставки
        productionRatesCache.buildingsCount !== currentBuildingsCount ||
        productionRatesCache.ruinRevision !== ruinRevision || // жила кончилась — шахта выпала из ставок
        !productionRatesCache.rates;

      let productionRates: Record<ResourceType, Decimal>;
      
      if (needsProductionRatesRecalc) {
        // Полный пересчёт (только при изменении структуры)
        productionRates = {
          energy: D_ZERO, ore: D_ZERO, ice: D_ZERO, carbon: D_ZERO, steel: D_ZERO, dark_matter: D_ZERO,
          natural_gas: D_ZERO, oil: D_ZERO, gasoline: D_ZERO, plastic: D_ZERO, glass: D_ZERO, chemicals: D_ZERO, sand: D_ZERO,
          uranium: D_ZERO, chrome: D_ZERO, titanium: D_ZERO, copper: D_ZERO, semiconductors: D_ZERO, dynamite: D_ZERO, fiber: D_ZERO,
          integrated_circuit: D_ZERO, battery: D_ZERO, engine: D_ZERO, display: D_ZERO, computer: D_ZERO, liquid_fuel: D_ZERO,
          chrome_alloy: D_ZERO, titanium_alloy: D_ZERO, enriched_uranium: D_ZERO,
          weapon: D_ZERO, artillery: D_ZERO, radar: D_ZERO, nuclear_bomb: D_ZERO,
          jet_engine: D_ZERO, satellite: D_ZERO, rocket: D_ZERO, spaceship: D_ZERO, console: D_ZERO, space_station: D_ZERO,
          robot: D_ZERO, waste: D_ZERO, radioactive_waste: D_ZERO,
          // Фаза 3: T6 Entertainment
          music_album: D_ZERO, movie: D_ZERO, video_game: D_ZERO, streaming_service: D_ZERO,
          vr_headset: D_ZERO, ar_glasses: D_ZERO, gaming_console: D_ZERO, smart_tv: D_ZERO,
          // Фаза 3: T6 Culture
          artwork: D_ZERO, sculpture: D_ZERO, literature: D_ZERO, architecture: D_ZERO, fashion: D_ZERO, jewelry: D_ZERO,
          // Фаза 3: T7 Social
          social_network: D_ZERO, messaging_app: D_ZERO, search_engine: D_ZERO,
          cloud_service: D_ZERO, ai_assistant: D_ZERO, cryptocurrency: D_ZERO,
          // Фаза 3: T7 Medical
          medicine: D_ZERO, vaccine: D_ZERO, bioimplant: D_ZERO, gene_therapy: D_ZERO, cryonics: D_ZERO,
          // Фаза 3: T8 Megastructures
          orbital_habitat: D_ZERO, dyson_component: D_ZERO, warp_core: D_ZERO, quantum_computer: D_ZERO, antimatter: D_ZERO,
          // Фаза 3: T9 Transcendence
          singularity_core: D_ZERO, time_crystal: D_ZERO, dimensional_rift: D_ZERO, omega_matter: D_ZERO, ascension_essence: D_ZERO,
        };
        
        /*
         * Множители политик, которые тик реально применяет к выпуску и расходу. Раскрываем
         * их здесь, ДО циклов по тайлам: агрегатор уже посчитан один раз на тик (policyEffects),
         * а внутри обхода остаётся только чтение чисел и поиск по id здания.
         *
         * Без этого витрина расходилась с кассой: при активной политике «+30% производства»
         * панель ресурсов показывала базовую ставку, а в буфер капало на 30% больше.
         * Множители, не зависящие от политик (speedMult/boost/артефакты/вознесение), сюда
         * намеренно не тянем — это отдельная правка и другой набор ключей инвалидации.
         */
        const policyProdMult = policyEffects.production * specials.productionSpeed;
        const policyConsMult = specials.consumption;
        const policyBuildingMults = policyEffects.buildingTypeMultipliers;

        // ОПТИМИЗАЦИЯ: Используем buildingsMap вместо find() каждый раз
        // Суммируем производство со всех зданий на карте
        for (const tileKey in state.grid.tiles) {
          const buildingId = state.grid.tiles[tileKey];
          const building = buildingsMap.get(buildingId);
          if (!building?.production) continue;

          /*
           * Остановка живёт только в tileDisabled. Поле `enabled` из настроек удалено (bigplan
           * 42), а проверка `!enabled` здесь осталась — и любая настройка здания (режим,
           * приоритет, автопродажа) выбрасывала его из ставок (аудит 12.2026, п. 153).
           */
          if (tileDisabled[tileKey]) continue;
          const tileSett = state.grid.tileSettings?.[tileKey];

          /*
           * Разрушенная шахта (жила выработана) в ставках не участвует: иначе панель
           * ресурсов показывала бы добычу, которой в буфере уже нет, и расхождение
           * витрины с кассой игрок читал бы как поломку логистики.
           */
          if (
            requiredDepositForBuilding(buildingId) &&
            isDepositExhausted(depositReserves, tileKey)
          ) {
            continue;
          }

          const buildingLevel = state.grid.tileLevels?.[tileKey] || 1;
          const evolutionLevel = state.grid.tileEvolutionLevels?.[tileKey] || 0;
          const evolutionMult = evolutionLevel > 0 ? getEvolutionMultiplier(buildingId, evolutionLevel) : 1;
          
          // ФАЗА 5: Получаем множитель режима
          const modeKey = tileSett?.mode || 'normal';
          const modeConf = BUILDING_MODES[modeKey];
          const prodModeMult = modeConf?.productionMultiplier ?? 1;

          // Тот же множитель по id здания, что тик применяет к выпуску (см. цикл производства).
          const policyMult = policyProdMult * (policyBuildingMults[buildingId] ?? 1);

          for (const resType in building.production) {
            const rType = resType as ResourceType;
            const baseRate = building.production[rType];
            if (!baseRate) continue;

            let rate = D(baseRate).mul(buildingLevel).mul(evolutionMult).mul(prodModeMult).mul(policyMult);

            // Применяем proximity множитель
            if (building.proximityMultiplier && building.proximityMultiplier !== 1) {
              rate = rate.mul(building.proximityMultiplier);
            }
            
            productionRates[rType] = productionRates[rType].add(rate);
          }
        }
        
        // Вычитаем потребление
        for (const tileKey in state.grid.tiles) {
          const buildingId = state.grid.tiles[tileKey];
          const building = buildingsMap.get(buildingId);
          if (!building?.consumption) continue;
          
          if (tileDisabled[tileKey]) continue;
          const tileSett = state.grid.tileSettings?.[tileKey];
          
          const buildingLevel = state.grid.tileLevels?.[tileKey] || 1;
          
          // ФАЗА 5: Получаем множитель режима
          const modeKey = tileSett?.mode || 'normal';
          const modeConf = BUILDING_MODES[modeKey];
          const consModeMult = modeConf?.consumptionMultiplier ?? 1;
          const energyModeMult = modeConf?.energyMultiplier ?? 1;
          
          for (const resType in building.consumption) {
            const rType = resType as ResourceType;
            const baseRate = building.consumption[rType];
            if (!baseRate) continue;
            
            // specials.consumption тик домешивает и в проверку доступности входов, и в само
            // списание — витрина обязана считать по той же ставке.
            const modeMult = (rType === 'energy' ? energyModeMult : consModeMult) * policyConsMult;
            const rate = D(baseRate).mul(buildingLevel).mul(modeMult);
            productionRates[rType] = productionRates[rType].sub(rate);
          }
        }
        
        // Сохраняем в кэш
        productionRatesCache = {
          tilesCount: currentTilesCount,
          tileLevelsRef: state.grid.tileLevels,
          tileEvolutionLevelsRef: state.grid.tileEvolutionLevels,
          tileSettingsRef: state.grid.tileSettings, // ФАЗА 5
          tileDisabledRef: state.grid.tileDisabled, // ФАЗА 5
          tileJobsRef: state.grid.tileJobs,
          activePoliciesRef: state.politics.activePolicies,
          buildingsCount: currentBuildingsCount,
          ruinRevision,
          rates: productionRates,
          lastCalculatedAt: now,
        };
      } else {
        // Используем кэшированные значения
        productionRates = productionRatesCache.rates!;
      }
      
      // Обновляем поле production в ресурсах
      for (const resourceType in newResources) {
        const rType = resourceType as ResourceType;
        newResources[rType] = {
          ...newResources[rType],
          production: productionRates[rType] || D(0),
        };
      }

      /*
       * ПИК ПРОИЗВОДСТВА ЗАБЕГА (Scens/19, этап 0.2) — в core/systems/runPeak.ts.
       * Считается по тому, что здания выпустили и израсходовали на этом шаге, а не по паспортным
       * ставкам: завод без сырья и вне сети давал полный пик (аудит 12.2026, п. 154).
       * Новый объект prestige — только когда пик вырос: иначе панель престижа
       * перерисовывалась бы 20 раз в секунду впустую.
       */
      let nextPrestige = state.prestige;
      /** Стоимость того, что база выпускает сейчас, ₡/с: по ней счастье узнаёт, работает ли экономика. */
      let baseValuePerSecond = D_ZERO;
      {
        const peak = state.prestige.runPeakValuePerSec ?? D_ZERO;
        // Временные бусты вычитаются так же, как усиление гильдии: пойманный «×7» удваивал QP (bigplan 71).
        const boost = guildProductionMult * boosts.production;
        baseValuePerSecond = advancePeakMeter(peakMeter, { runKey: state.grid.deposits, peak, net: netOutputTick, dt, boost });
        // То же самое — числу «Выпуск» в шапке: ставки склада для него не годятся, в них вычтены продажи (bigplan 77).
        noteOutputValue(baseOutputValue, { runKey: state.grid.deposits, net: netOutputTick, dt });
        if (baseValuePerSecond.gt(peak)) {
          nextPrestige = { ...state.prestige, runPeakValuePerSec: baseValuePerSecond };
        }
      }

      // Production Matrix: Auto-Sort — списывает только продукт, который глушит соседний
      // (core/systems/autoSort.ts), а не любое сырьё с полного склада, как раньше.
      if (autoSortEnabled) {
        const working = buildingsWithProximity.filter((b) =>
          tilesByBuildingId.get(b.id)?.some((key) => !tileDisabled[key]),
        );
        const fillOf = (r: ResourceType) => {
          const cap = newResources[r]?.max;
          return cap?.gt(0) ? getBuf(buffers, baseKey, r).div(cap).toNumber() : NaN;
        };
        for (const r of autoSortVictims(working, fillOf, autoSortStartRatio)) {
          buffers = setBuf(buffers, baseKey, r, newResources[r].max.mul(autoSortTargetRatio));
        }

        // Re-sync after deletion.
        newResources = syncResourcesFromBase(newResources, buffers);
      }

      // Market update
      let nextMarket = state.market;
      let orderCredits = D_ZERO;
      let soldOrderOverflow: SoldOverflow[] = [];
      let closedOrders: ClosedOrder[] = [];
      if (now >= state.market.nextUpdateAt) {
        const event = rollEvent();
        const prices = updateMarketPrices(state.market.prices);
        const history = recordPrices(state.market.history, prices, event?.multiplier);
        
        // Выдача и протухание контрактов вынесены из обновления рынка в отдельный блок ниже:
        // они живут по своему таймеру, а не по 30-секундному тику цен.

        /*
         * Лимитные ордера — в core/systems/marketOrders.ts. Кредиты копим и отдаём в генерацию
         * валют ниже: здешняя локальная `nextCurrency` терялась, и вместе с ней пропадали
         * выручка ордеров и залог (аудит 12.2026, п. 32). Автопродажа сюда НЕ входит — её
         * начисляет та же генерация валют, второе начисление удвоило бы выручку.
         */
        const settled = settleLimitOrders({
          orders: state.market.orders ?? [],
          now,
          quoteOf: (r) => marketQuote(prices[r], event?.multiplier),
          terms,
          roomOf: (r) => newResources[r].max.sub(getBuf(buffers, baseKey, r)),
        });
        soldOrderOverflow = settled.sold;
        closedOrders = settled.closed;
        orderCredits = settled.credits;
        for (const [res, amount] of Object.entries(settled.goods) as Array<[TradeResourceType, Decimal]>) {
          buffers = setBuf(buffers, baseKey, res, getBuf(buffers, baseKey, res).add(amount));
          countOneOff(res, amount);
        }

        nextMarket = {
          ...state.market,
          prices,
          event,
          nextUpdateAt: now + MARKET_UPDATE_SECONDS.get() * 1000,
          history,
          orders: settled.orders,
        };
      }

      /*
       * Автовыдача контрактов.
       *
       * Раньше generateContract не вызывался ниоткуда, а в обновлении рынка жила его
       * урезанная копия (без speedBonus и с фиксированным сроком в 2 минуты). Теперь
       * источник один — createContract, — и он привязан к собственному таймеру.
       *
       * nextContractAt всегда переустанавливается в now + интервал (а не увеличивается на
       * интервал), поэтому серия догоняющих шагов тика в одном кадре и возвращение из
       * офлайна дадут ровно один контракт, а не пачку.
       *
       * Массив пересобираем только когда он реально меняется: market — срез Zustand, и
       * новый contracts каждый тик заставлял бы перерисовываться всю торговую панель.
       */
      const currentContracts = nextMarket.contracts ?? [];
      const hasExpired = currentContracts.some(c => c.expiresAt <= now);
      /*
       * Новые контракты — только с главы, где у них есть панель (Scens/18, §7). В первой главе
       * они копились до пяти в состоянии, которого игрок не видит, и в момент открытия рынка
       * его встречали «пять горящих контрактов». Истёкшие по-прежнему убираются.
       */
      const contractsOpen = isSectionUnlocked('market', chapterPrestigeOf(state));
      const spawnDue = contractsOpen && now >= nextContractAt;
      if (hasExpired || spawnDue) {
        let contracts = hasExpired ? currentContracts.filter(c => c.expiresAt > now) : currentContracts;
        if (spawnDue) {
          nextContractAt = now + CONTRACT_SPAWN_INTERVAL_SECONDS.get() * 1000;
          if (contracts.length < MAX_ACTIVE_CONTRACTS.get()) {
            contracts = [...contracts, createContract(contractInputOf(state, nextMarket, now))];
          }
        }
        if (contracts !== currentContracts) {
          nextMarket = { ...nextMarket, contracts };
        }
      }

      // Smart-Broker: auto-sell surplus (only if rent was paid)
      // Сначала заполняет энергию, потом продаёт за кредиты
      let brokerCredits = D_ZERO;
      let brokerEnergy = D_ZERO;
      if (demonsPaid.smart_broker) {
        const energyCap = newResources.energy.max;
        for (const t of TRADEABLE) {
          // Пропускаем если пользователь отключил автопродажу этого ресурса
          if (state.demons.brokerExcludeFromAutoSell[t]) continue;
          
          const cap = newResources[t].max;
          let have = getBuf(buffers, baseKey, t);
          const limit = cap.mul(BROKER_KEEP_SHARE);
          if (have.lte(limit)) continue;

          const excess = have.sub(limit);
          let remainingSell = excess.min(tradeLineUnits);
          if (remainingSell.lte(0)) continue;

          const price = nextMarket.prices[t];
          const curE = getBuf(buffers, baseKey, 'energy');
          const energyRoom = energyCap.sub(curE).max(D(0));

          // Фаза 1: Сначала заполняем энергию
          if (energyRoom.gt(0) && remainingSell.gt(0)) {
            const unitEnergy = exportEnergyPrice(price, tradeMult);
            const sellForEnergy = energyRoom.div(unitEnergy).min(remainingSell).max(D(0));
            if (sellForEnergy.gt(0)) {
              const earnedEnergy = unitEnergy.mul(sellForEnergy);
              buffers = setBuf(buffers, baseKey, t, have.sub(sellForEnergy).max(D(0)));
              buffers = setBuf(buffers, baseKey, 'energy', curE.add(earnedEnergy));
              // Без этого шапка не видела выручки брокера: показывала убыль, пока запас рос (п. 56).
              energyEarnedTick = energyEarnedTick.add(earnedEnergy);
              brokerEnergy = brokerEnergy.add(earnedEnergy);
              have = getBuf(buffers, baseKey, t);
              remainingSell = remainingSell.sub(sellForEnergy);
            }
          }

          // Фаза 2: Если энергия полная и остались излишки - продаём за кредиты.
          // Фаза 1 выше меняет ресурс на энергию, а не на кредиты, поэтому там sellCredits не к месту.
          if (remainingSell.gt(0)) {
            const unitPrice = sellUnitPrice(marketQuote(price, nextMarket.event?.multiplier), terms);
            const earnedCredits = unitPrice.mul(remainingSell);
            buffers = setBuf(buffers, baseKey, t, have.sub(remainingSell).max(D(0)));
            // Накапливаем кредиты, добавим к nextCurrency позже
            autoSellCreditsEarned = autoSellCreditsEarned.add(earnedCredits);
            brokerCredits = brokerCredits.add(earnedCredits);
          }
        }

        buffers = clampBaseBufferToCaps(buffers, newResources);
      // Объект заменён целиком — клетки в нём снова чужие (см. rebind в tickBuffers).
      bufferAccess.rebind();
        newResources = syncResourcesFromBase(newResources, buffers);
      }

      // Сколько принёс Брокер — карточке на «Рынке»: в общем приходе кредитов его выручка не видна (bigplan 73).
      noteBrokerSales(baseBrokerMeter, dt, brokerCredits, brokerEnergy, Boolean(demonsPaid.smart_broker));

      // Demons: tick telemetry
      let nextDemons: DemonsState = {
        ...state.demons,
        rentPaid: state.demons.rentPaid ? keepReference(state.demons.rentPaid, demonsPaid) : demonsPaid,
      };

      // Аналитик: совет по окупаемости, только пока аренда оплачена. Пересчёт раз в секунду
      // (tickSchedule) — между запусками держится прошлый совет. Первый оплаченный тик считает
      // сразу: иначе до секунды после включения карточка показывала бы «советовать нечего».
      // Кандидаты — только то, что можно поставить на базе прямо сейчас (oracleAdvice.ts):
      // раньше он советовал здания за неизученной технологией и добытчик без свободной жилы.
      if (demonsPaid.oracle) {
        if (slowRuns.oracle.due || !state.demons.rentPaid?.oracle) {
          const oracleGate: OracleGate = { ...buildingGateOf(state), freeDeposits: freeDepositTypes(state.grid) };
          // Множитель политик один на весь каталог — не пересчитывать его в calculateCost на каждое здание.
          const policyCostMult = buildingCostMultiplierOf(state);
          const advice = pickFastestPayback(
            state.buildings,
            (b) => isOracleCandidate(b, oracleGate),
            (b) => ({ ...calculateCost(b, policyCostMult), credits: calculateCreditCost(b, policyCostMult) }),
            fullResources(state.resources, energyNet(state)),
          );
          nextDemons = {
            ...nextDemons,
            oracleRecommendationId: advice?.buildingId ?? null,
            oracleRecommendationRoiSeconds: advice?.roiSeconds ?? null,
          };
        }
      } else if (state.demons.oracleRecommendationId || state.demons.oracleRecommendationRoiSeconds) {
        nextDemons = { ...nextDemons, oracleRecommendationId: null, oracleRecommendationRoiSeconds: null };
      }
      nextDemons = keepReference(state.demons, nextDemons);

      // Combat update (Phase 3)
      let nextCombat: CombatState = state.combat;
      /*
       * Убитые за этот тик враги — и у базы, и на платформах. Считаем числом, а квесты
       * трогаем один раз в конце: обход activeQuests на каждом попадании при 20 Гц был бы
       * лишней работой на пустом месте (в большинстве тиков убийств просто нет).
       */
      let enemyKillsThisTick = 0;
      /*
       * Кумулятивные счётчики событий (bigplan.md, пункты 11 и 26). Накапливаем локально за тик
       * и один раз прибавляем к state.stats в конце — по тем же причинам, что и enemyKills:
       * трогать stats на каждом попадании при 20 Гц значит пересоздавать объект впустую.
       */
      let bossKillsThisTick = 0;
      let attacksDefendedThisTick = 0;
      let platformAttacksDefendedThisTick = 0;
      const platformsLostThisTick: import('../core/gameTypes').LostPlatform[] = [];
      let caravansDeliveredThisTick = 0;
      /*
       * ОПОВЕЩЕНИЯ ОБ АТАКЕ НА БАЗУ (bigplan 39).
       *
       * Про нападение на ПЛАТФОРМУ игра писала уведомление, а про нападение на саму базу —
       * нет: волна начиналась молча, база теряла HP, а игрок узнавал об этом по просевшему
       * производству (штраф до −50% за повреждения). Копим текст здесь, а отправляем ниже,
       * там где объявлен newNotifications — он объявлен уже после боевого блока.
       */
      const baseWaveNotices: Array<Omit<import('../core/gameTypes').Notification, 'id' | 'timestamp' | 'read'>> = [];
      // Флот на этот шаг: один на бой базы, платформ и караванов (core/systems/fleetBattle.ts, п. 147).
      const fleet = new FleetSession(state.fleet, specials.damage * galaxyEffects.fleet);
      let baseUnderAttack = false;
      // Награда за отбитую волну (waveThreat.ts): валюты считаются ниже, начисляем вместе с ними.
      let waveRewardCredits = D_ZERO;
      // Note: We now process combat even when baseHp <= 0 to handle regen
      {
        let baseHp = state.combat.baseHp;
        let enemies = state.combat.enemies.map((e) => ({ ...e }));
        let nextWaveAt = state.combat.nextWaveAt;
        let waveEndsAt = state.combat.waveEndsAt;
        let nextSpawnAt = state.combat.nextSpawnAt;
        let lastDamageAt = state.combat.lastDamageAt ?? 0;
        // Сила волны и то, чего она стоила корпусу, — core/systems/waveThreat.ts (bigplan 72).
        let { threat, wave, lastWave } = state.combat;

        let defenseEnergyNeedPerSecond = D(0);
        let defenseEnergyUsedPerSecond = D(0);
        let defenseFireRatio = D(0);
        let baseDamageTaken = D(0);
        let baseRegenPerSecond = D(0);

        /*
         * КОЛИЧЕСТВО — ОТ СЕТКИ, ХАРАКТЕРИСТИКИ — ОТ КАТАЛОГА (bigplan.md, пункт 46).
         *
         * Раньше и то, и другое бралось из `state.buildings[].count`, а этот счётчик растёт
         * и при постройке на ОРБИТАЛЬНОЙ ПЛАТФОРМЕ: турель в другой галактике отбивала волну
         * у главной базы и тратила её энергию. Считаем по клеткам базовой сетки — тем же
         * `countBaseDefense`, которым считают плашка тревоги и подсветка обороны на карте.
         * Заодно перестают стрелять строящиеся и выключенные турели: карта их и так не
         * подсвечивала, а симуляция с ней спорила.
         */
        const baseDefenseCounts = countBaseDefense(tiles, tileDisabled);
        const shieldBuilding = state.buildings.find((b) => b.id === BASE_SHIELD_ID);
        const shieldCount = baseDefenseCounts.find((b) => b.id === BASE_SHIELD_ID)?.count ?? 0;
        const shieldDef = shieldBuilding?.defense;

        /*
         * Турели ищем ЗДЕСЬ, а не там, где они стреляют (ниже): по паре «турели + щиты»
         * решается, писать ли игроку «оборона отсутствует» в момент начала волны — а это
         * происходит раньше стрельбы.
         */
        const turret = state.buildings.find((b) => b.id === BASE_TURRET_ID);
        const turretCount = baseDefenseCounts.find((b) => b.id === BASE_TURRET_ID)?.count ?? 0;
        const turretCombat = turret?.combat;
        /*
         * Соседство турелей (радар, перекрёстный огонь — proximityRules.ts). Выпуска у турели
         * нет, поэтому множитель близости, который тик применяет к `production`, до неё не
         * доходил: правила «+25 % урона от радара» были описаны и не действовали. Средний по
         * всем турелям — как и у производства (updateAllProximityMultipliers): суммарный урон
         * тот же, что при подсчёте по каждой.
         */
        const turretProximityMult = buildingsMap.get(BASE_TURRET_ID)?.proximityMultiplier ?? 1;

        // Оборонные политики поднимают потолок щита; текущий HP ниже зажимается по нему,
        // поэтому при снятии политики излишек щита срезается сам собой.
        const shieldMaxHp = shieldDef ? shieldDef.shieldMaxHp.mul(shieldCount).mul(specials.defense) : D(0);
        let shieldHp = state.combat.shieldHp.min(shieldMaxHp).max(D(0));
        let shieldAbsorbed = D(0);
        let shieldEnergyNeedPerSecond = D(0);
        let shieldEnergyUsedPerSecond = D(0);
        let shieldRegenPerSecond = D(0);

        let enemyPressurePerSecond = D(0);
        let enemyPressurePotentialPerSecond = D(0);
        
        // Проверяем модификатор peaceful текущей карты
        const currentMapDef = state.maps?.currentMapId ? getMapDefinition(state.maps.currentMapId) : null;
        const isPeacefulMap = currentMapDef?.modifiers?.includes('peaceful') ?? false;

        /*
         * Волна считается отбитой, если она закончилась (waveEndsAt прошёл), а база жива.
         * Проверяем ровно на переходе «была активна -> уже нет», иначе счётчик рос бы каждый
         * тик после конца волны. Без этого счётчика достижение «Непобедимый» (отбить 50 атак)
         * было недостижимо: игра не знала, сколько волн отбито (bigplan.md, пункт 11).
         */
        const waveWasActiveBefore = state.combat.waveEndsAt > state.lastTick;
        if (waveWasActiveBefore && waveEndsAt <= now && baseHp.gt(0) && !isPeacefulMap) {
          attacksDefendedThisTick += 1;
        }

        // Only process waves and combat if base is alive AND map is not peaceful
        if (baseHp.gt(0) && !isPeacefulMap) {
          /*
           * Оборона уже стоит, а первой волны ещё не было (waveEndsAt === 0 — в этом забеге
           * волн не случалось): десятиминутная отсрочка больше не нужна, волна через обычный
           * интервал. Игрок, поставивший турель на третьей минуте, получает бой, а не ожидание.
           */
          if (
            state.combat.waveEndsAt === 0 &&
            turretCount + shieldCount > 0 &&
            nextWaveAt > now + WAVE_INTERVAL_SECONDS.get() * 1000
          ) {
            nextWaveAt = now + WAVE_INTERVAL_SECONDS.get() * 1000;
            // Отсчёт только что прыгнул с десяти минут на две: без слов это выглядит поломкой (bigplan 73).
            baseWaveNotices.push(
              firstWaveNotice({
                turrets: turretCount,
                seconds: WAVE_INTERVAL_SECONDS.get(),
                share: softWaveShare(isFirstRun(state), state.stats.attacksDefended),
              }),
            );
          }
          // Под окном «С возвращением!» волна не начинается, а после него даёт осмотреться: она приходила в первую же
          // секунду, пока окно ещё закрывало карту (bigplan 77).
          if (state.offlineMining) nextWaveAt = Math.max(nextWaveAt, now + WAVE_INTERVAL_SECONDS.get() * 1000);
          // Start a new wave
          if (now >= nextWaveAt && enemies.length === 0) {
            waveEndsAt = now + WAVE_DURATION_SECONDS.get() * 1000;
            nextSpawnAt = now;
            wave = startWave(state);
            // waveInterval > 1 — нападения реже (пацифистские политики). Длительность самой
            // волны не трогаем: политика обещает более редкие атаки, а не более короткие.
            nextWaveAt = now + WAVE_INTERVAL_SECONDS.get() * 1000 * specials.waveInterval;
          }
        }

        const waveActive = waveEndsAt > now && !isPeacefulMap;

        /*
         * Оповещение ровно на переходе «волны не было -> волна идёт» (bigplan 39). Границу
         * ловим тем же способом, что и счётчик отбитых атак: waveEndsAt меняется один раз за
         * волну, поэтому отдельного «уже предупредили» в состоянии держать не нужно — а
         * значит нечему и разъезжаться с сейвом. Волну, которую оборона держит, тостом не
         * объявляем: о ней говорит строка в шапке (bigplan 73).
         */
        if (!waveWasActiveBefore && waveActive && baseHp.gt(0)) {
          const guards = fleet.force(BASE_POST);
          const fleetLine = guards
            ? `Кораблей у базы: ${guards.count}, берут на себя ${formatPercent(fleetWaveShare(fleet.dps(BASE_POST)), 0)} волны. `
            : fleet.hasReserve
              ? 'Резерв флота вылетает на помощь. '
              : '';
          const energyLine = defenseStarves(state) ? starvedDefenseLine(state) : '';
          const alarm = baseWaveNotice(nextWave(state), { turrets: turretCount, shields: shieldCount, fleetLine, energyLine });
          if (alarm) baseWaveNotices.push(alarm);
        }

        // Shield regen (only during active wave to create an energy conflict)
        if (baseHp.gt(0) && waveActive && shieldCount > 0 && shieldDef && shieldMaxHp.gt(0) && shieldHp.lt(shieldMaxHp) && dt > 0) {
          shieldEnergyNeedPerSecond = shieldDef.energyPerSecond.mul(shieldCount).mul(prestigeMult.energyConsumption * megaEffects.energyConsumption);
          const energyNeed = shieldEnergyNeedPerSecond.mul(dt);
          let ratio = D(1);
          if (energyNeed.gt(0)) {
            const available = getBuf(buffers, baseKey, 'energy');
            if (available.lte(0)) {
              ratio = D(0);
            } else {
              ratio = available.div(energyNeed).min(D(1)).max(D(0));
            }
          }

          if (ratio.gt(0)) {
            const energyConsumed = energyNeed.mul(ratio);
            const cur = getBuf(buffers, baseKey, 'energy');
            buffers = setBuf(buffers, baseKey, 'energy', drainEnergy(cur, energyConsumed));
            if (energyConsumed.gt(0)) {
              energyConsumedTick = energyConsumedTick.add(energyConsumed);
              energyDrainCombatShieldTick = energyDrainCombatShieldTick.add(energyConsumed);
            }
            newResources.energy.amount = getBuf(buffers, baseKey, 'energy').min(stockCeiling(newResources.energy.amount, newResources.energy.max));

            // Apply Shield Boost multiplier to regen
            const regen = shieldDef.shieldRegenPerSecond.mul(combatMult).mul(aegisShieldBoostMult).mul(shieldCount).mul(dt).mul(ratio);
            shieldHp = shieldHp.add(regen).min(shieldMaxHp);

            shieldEnergyUsedPerSecond = shieldEnergyNeedPerSecond.mul(ratio);
            shieldRegenPerSecond = dt > 0 ? regen.div(dt) : D(0);
          }
        }

        // Nano-swarm repair (works whenever shield exists; no energy cost)
        if (shieldMaxHp.gt(0) && shieldHp.lt(shieldMaxHp) && dt > 0) {
          const perSec = computeNanoRepairHpPerSecond(
            state.nanoSwarm.total,
            state.nanoSwarm.allocation.repair ?? 0,
            combatMult,
          );
          const regen = perSec.mul(dt);
          if (regen.gt(0)) {
            shieldHp = shieldHp.add(regen).min(shieldMaxHp);
            shieldRegenPerSecond = shieldRegenPerSecond.add(perSec);
          }
        }

        // Spawn enemies during active wave (only if base is alive and not peaceful map)
        if (baseHp.gt(0) && waveActive) {
          while (now >= nextSpawnAt && enemies.length < 40) {
            // Номер в волне — от её начала: он не зависит ни от длины шага, ни от числа убитых.
            const waveStart = waveEndsAt - WAVE_DURATION_SECONDS.get() * 1000;
            enemies.push(createEnemy(Math.max(0, Math.round((nextSpawnAt - waveStart) / (SPAWN_INTERVAL_SECONDS.get() * 1000))), wave?.power));
            nextSpawnAt += spawnIntervalSeconds(isFirstRun(state), state.stats.attacksDefended) * 1000;
            if (nextSpawnAt > waveEndsAt) break;
          }
        }

        // Move enemies towards base; impact deals damage (only if base is alive)
        if (baseHp.gt(0) && enemies.length > 0) {
          const moved: Enemy[] = [];
          for (const enemy of enemies) {
            const distance = enemy.distance - enemy.speed * dt;
            if (distance <= 0) {
              let dmg = ENEMY_IMPACT_DAMAGE.dec().mul(waveDamageFactor(enemy.power ?? 1));
              if (shieldHp.gt(0)) {
                const absorbed = shieldHp.min(dmg);
                shieldHp = shieldHp.sub(absorbed).max(D(0));
                shieldAbsorbed = shieldAbsorbed.add(absorbed);
                dmg = dmg.sub(absorbed);
              }
              if (dmg.gt(0)) {
                baseHp = baseHp.sub(dmg).max(D(0));
                baseDamageTaken = baseDamageTaken.add(dmg);
                lastDamageAt = now;
              }
              continue;
            }
            moved.push({ ...enemy, distance });
          }
          enemies = moved;
        }

        /*
         * ФЛОТ У БАЗЫ (аудит 12.2026, п. 147). Перехватывает свою долю волны ещё на подлёте; остальные —
         * дело турелей. Сбитый успевает ударить по кораблям тем же, чем ударил бы по базе.
         */
        const fleetDps = enemies.length > 0 && baseHp.gt(0) && dt > 0 ? fleet.dps(BASE_POST) : 0;
        if (fleetDps > 0) {
          const share = fleetWaveShare(fleetDps);
          let damage = D(fleetDps * dt);
          const survivors: Enemy[] = [];
          for (const enemy of enemies) {
            if (damage.lte(0) || !isIntercepted(enemy.order, share)) {
              survivors.push(enemy);
              continue;
            }
            const left = enemy.hp.sub(damage);
            if (left.gt(0)) survivors.push({ ...enemy, hp: left });
            damage = left.gt(0) ? D(0) : left.abs();
          }
          const shot = enemies.length - survivors.length;
          if (shot > 0) {
            const impact = ENEMY_IMPACT_DAMAGE.dec().toNumber() * waveDamageFactor(wave?.power ?? 1);
            enemyKillsThisTick += shot;
            fleet.reward(BASE_POST, shot);
            fleet.hit(BASE_POST, impact * shot, impact);
          }
          enemies = survivors;
        }

        // Turrets fire if enemies exist (energy is only consumed while firing)
        if (turretCount > 0 && turretCombat && enemies.length > 0 && baseHp.gt(0)) {
          defenseEnergyNeedPerSecond = turretCombat.energyPerSecond.mul(turretCount).mul(prestigeMult.energyConsumption * megaEffects.energyConsumption);
          const energyNeed = defenseEnergyNeedPerSecond.mul(dt);
          let ratio = D(1);
          if (energyNeed.gt(0)) {
            const available = getBuf(buffers, baseKey, 'energy');
            if (available.lte(0)) {
              ratio = D(0);
            } else {
              ratio = available.div(energyNeed).min(D(1)).max(D(0));
            }
          }

          defenseFireRatio = ratio;
          defenseEnergyUsedPerSecond = defenseEnergyNeedPerSecond.mul(ratio);

          if (ratio.gt(0)) {
            const energyConsumed = energyNeed.mul(ratio);
            const cur = getBuf(buffers, baseKey, 'energy');
            buffers = setBuf(buffers, baseKey, 'energy', drainEnergy(cur, energyConsumed));
            if (energyConsumed.gt(0)) {
              energyConsumedTick = energyConsumedTick.add(energyConsumed);
              energyDrainCombatTurretsTick = energyDrainCombatTurretsTick.add(energyConsumed);
            }
            newResources.energy.amount = getBuf(buffers, baseKey, 'energy').min(stockCeiling(newResources.energy.amount, newResources.energy.max));

            // Множители — в baseTurretDps: по той же формуле раздел «Бой» считает, выдержит ли база волну.
            let damage = baseTurretDps(turretCombat.dps, turretCount, {
              combat: combatMult,
              proximity: turretProximityMult,
              overdrive: aegisTurretOverdriveMult,
              damage: specials.damage,
              defense: specials.defense,
            }).mul(dt).mul(ratio);
            const nextEnemies: Enemy[] = enemies.map((e) => ({ ...e }));

            while (damage.gt(0) && nextEnemies.length > 0) {
              const idx = smartTargeting ? pickMaxHpEnemyIndex(nextEnemies) : 0;
              if (idx < 0) break;
              const target = nextEnemies[idx];
              const remaining = target.hp.sub(damage);
              if (remaining.lte(0)) {
                damage = remaining.abs();
                nextEnemies.splice(idx, 1);
                continue;
              }
              nextEnemies[idx] = { ...target, hp: remaining };
              damage = D(0);
            }

            // splice выше удаляет добитых — разница длин и есть число убитых турелями.
            enemyKillsThisTick += enemies.length - nextEnemies.length;
            enemies = nextEnemies;
          }
        }

        // Nano-swarm attack (free DPS, scaled by combat multiplier)
        if (enemies.length > 0 && baseHp.gt(0) && dt > 0) {
          let damage = computeNanoAttackDpsPerSecond(
            state.nanoSwarm.total,
            state.nanoSwarm.allocation.attack ?? 0,
            combatMult,
          ).mul(dt).mul(specials.damage); // Рой — тоже оружие игрока, попадает под damage.
          if (damage.gt(0)) {
            const nextEnemies: Enemy[] = enemies.map((e) => ({ ...e }));
            while (damage.gt(0) && nextEnemies.length > 0) {
              const idx = smartTargeting ? pickMaxHpEnemyIndex(nextEnemies) : 0;
              if (idx < 0) break;
              const target = nextEnemies[idx];
              const remaining = target.hp.sub(damage);
              if (remaining.lte(0)) {
                damage = remaining.abs();
                nextEnemies.splice(idx, 1);
                continue;
              }
              nextEnemies[idx] = { ...target, hp: remaining };
              damage = D(0);
            }
            enemyKillsThisTick += enemies.length - nextEnemies.length;
            enemies = nextEnemies;
          }
        }

        // Continuous enemy pressure (creates a real "holding" use-case for shields)
        if (enemies.length > 0 && baseHp.gt(0) && dt > 0) {
          let dmgTotal = D(0);
          for (const enemy of enemies) {
            const traits = ENEMY_TRAITS[enemy.type];
            const factor = enemyDamageFactor(enemy.distance, traits.contactRange);
            if (factor <= 0) continue;

            const raw = traits.dps.mul(dt).mul(D(factor * waveDamageFactor(enemy.power ?? 1)));
            const pierce = raw.mul(D(traits.shieldPierce)).min(raw).max(D(0));
            const toShield = raw.sub(pierce).max(D(0));

            if (toShield.gt(0)) {
              dmgTotal = dmgTotal.add(toShield);
            }
            if (pierce.gt(0)) {
              baseHp = baseHp.sub(pierce).max(D(0));
              baseDamageTaken = baseDamageTaken.add(pierce);
              lastDamageAt = now;
            }
          }

          if (dmgTotal.gt(0)) {
            let dmg = dmgTotal;
            if (shieldHp.gt(0)) {
              const absorbed = shieldHp.min(dmg);
              shieldHp = shieldHp.sub(absorbed).max(D(0));
              shieldAbsorbed = shieldAbsorbed.add(absorbed);
              dmg = dmg.sub(absorbed);
            }
            if (dmg.gt(0)) {
              baseHp = baseHp.sub(dmg).max(D(0));
              baseDamageTaken = baseDamageTaken.add(dmg);
              lastDamageAt = now;
            }
          }
        }

        // Pressure telemetry (computed after turrets so it matches current alive enemies)
        if (enemies.length > 0) {
          for (const enemy of enemies) {
            const traits = ENEMY_TRAITS[enemy.type];
            const f = enemyDamageFactor(enemy.distance, traits.contactRange);
            const dps = traits.dps.mul(waveDamageFactor(enemy.power ?? 1));
            if (f > 0) {
              enemyPressurePerSecond = enemyPressurePerSecond.add(dps.mul(D(f)));
            }
            enemyPressurePotentialPerSecond = enemyPressurePotentialPerSecond.add(dps);
          }
        }

        // Auto Repair (Aegis) - works even during combat
        const baseMaxHp = state.combat.baseMaxHp;
        if (aegisAutoRepairPerSec > 0 && baseHp.gt(0) && baseHp.lt(baseMaxHp) && dt > 0) {
          const autoRepairAmount = D(aegisAutoRepairPerSec).mul(dt);
          baseHp = baseHp.add(autoRepairAmount).min(baseMaxHp);
          baseRegenPerSecond = baseRegenPerSecond.add(aegisAutoRepairPerSec);
        }

        // Base HP regeneration when not in combat (after cooldown)
        const timeSinceLastDamage = now - lastDamageAt;
        const canRegen = enemies.length === 0 && 
                         !waveActive && 
                         timeSinceLastDamage >= BASE_REGEN_COOLDOWN_SECONDS.get() * 1000 &&
                         baseHp.lt(baseMaxHp) &&
                         dt > 0;
        
        if (canRegen) {
          const regenAmount = BASE_REGEN_PER_SECOND.dec().mul(dt);
          baseHp = baseHp.add(regenAmount).min(baseMaxHp);
          baseRegenPerSecond = baseRegenPerSecond.add(BASE_REGEN_PER_SECOND.dec());
        }

        // Clear enemies when base is destroyed
        if (baseHp.lte(0) && enemies.length > 0) {
          enemies = [];
        }

        /*
         * Исход волны — когда улетел последний враг, а не когда кончился её срок: треть врагов долетает
         * уже после него. Пробитый корпус отмечаем сразу: враги исчезли, и дальше терять нечего.
         */
        if (wave) {
          if (baseDamageTaken.gt(0) || baseHp.lte(0)) {
            wave = {
              ...wave,
              hullLost: baseHp.lte(0) ? baseMaxHp.toNumber() : wave.hullLost + baseDamageTaken.toNumber(),
            };
          }
          if (!waveActive && enemies.length === 0) {
            lastWave = closeWave(wave, {
              threat,
              hullMax: baseMaxHp.toNumber(),
              defended: turretCount + shieldCount > 0 || fleet.force(BASE_POST) !== null,
              alive: baseHp.gt(0),
              peakValuePerSec: state.prestige.runPeakValuePerSec ?? D_ZERO,
            });
            waveRewardCredits = lastWave.credits;
            threat = lastWave.threatAfter;
            wave = null;
          }
        }

        // Пустой список прежний: новый массив читался бы как «в бою что-то изменилось» (п. 173).
        if (enemies.length === 0 && state.combat.enemies.length === 0) enemies = state.combat.enemies;

        nextCombat = {
          ...state.combat,
          baseHp,
          shieldMaxHp,
          shieldHp,
          enemies,
          nextWaveAt,
          waveEndsAt,
          nextSpawnAt,
          threat,
          wave,
          lastWave,
          lastDamageAt,
          baseRegenPerSecond,
          defenseEnergyNeedPerSecond,
          defenseEnergyUsedPerSecond,
          defenseFireRatio,
          baseDamageTakenPerSecond: dt > 0 ? baseDamageTaken.div(dt) : D(0),

          shieldEnergyNeedPerSecond,
          shieldEnergyUsedPerSecond,
          shieldRegenPerSecond,
          shieldAbsorbedPerSecond: dt > 0 ? shieldAbsorbed.div(dt) : D(0),

          enemyPressurePerSecond,
          enemyPressurePotentialPerSecond,
        };
        /*
         * В тишине бой прежний, а пока идёт волна — новый КАЖДЫЙ шаг, даже если числа те же
         * (аудит 12.2026, п. 173). Плашка атаки и карта (BaseAttackOverlay, combatRedrawKey)
         * ведут от смены этого объекта отсчёт до конца волны и пульсацию: замри он между
         * спавнами врагов, замерли бы и они. waveWasActiveBefore — шаг, на котором волна
         * кончилась: без него плашка «База под атакой» осталась бы висеть.
         */
        if (!waveActive && !waveWasActiveBefore) nextCombat = keepReference(state.combat, nextCombat);
        // Резерв зовём ниже, после платформ и караванов: их гибель невосполнима, а база отстроится.
        baseUnderAttack = baseHp.gt(0) && (waveActive || enemies.length > 0);
      }

      // Expeditions completion
      let nextExpedition = state.expedition;
      let nextArtifacts = state.artifacts;
      let foundAncient: ReturnType<typeof nextAncientArtifact> = null;
      let expeditionCredits = D_ZERO;
      if (state.expedition.active && now >= state.expedition.endsAt && state.expedition.reward) {
        // Не поместившееся — кредитами, как у остальных наград: вылет один отдавал его впустую (bigplan 77).
        const settled = settleResourceReward(
          Object.fromEntries(Object.entries(state.expedition.reward).map(([r, v]) => [r, D(v)])),
          (r) => ({ held: getBuf(buffers, baseKey, r), cap: newResources[r]?.max ?? D_ZERO }),
        );
        for (const line of settled.lines) {
          buffers = setBuf(buffers, baseKey, line.resource, getBuf(buffers, baseKey, line.resource).add(line.granted));
          countOneOff(line.resource, line.granted);
        }
        expeditionCredits = settled.overflowCredits;

        const bp = 1
          + (state.expedition.anomaly ? 1 : 0)
          + (state.expedition.reward.steel ? 1 : 0)
          + (Math.random() < 0.25 ? 1 : 0);
        if (bp > 0) {
          blueprints = blueprints.add(D(bp));
        }

        /*
         * Древние Артефакты (Scens/15, §9). Единственный их источник: аномалия в
         * экспедиции при открытой Галактике 7 «Древние Руины».
         *
         * ПОЧЕМУ ИМЕННО ЗДЕСЬ. Концовка «Цикл Возрождения» требует все семь, но
         * артефакты в игре выпадали ТОЛЬКО из процедурных галактик, а те открываются
         * после третьего вознесения — то есть заведомо позже самой концовки. Флаг
         * anomaly уже существовал и давал лишь бонусную сталь; руины — единственное
         * место в сеттинге, где древнее и лежит. Порядок выдачи фиксированный, дублей
         * не бывает: nextAncientArtifact отдаёт первый ненайденный.
         */
        if (state.expedition.anomaly && state.galaxies.unlockedGalaxies.includes(ANCIENT_ARTIFACT_GALAXY)) {
          const ancient = nextAncientArtifact(state.artifacts.discovered, now);
          if (ancient) {
            nextArtifacts = {
              ...state.artifacts,
              discovered: [...state.artifacts.discovered, ancient],
              totalFound: state.artifacts.totalFound + 1,
            };
            foundAncient = ancient;
          }
        }

        nextExpedition = {
          ...state.expedition,
          active: false,
          endsAt: 0,
          reward: null,
          anomaly: false,
          foundArtifactId: foundAncient?.id ?? null,
          lastReport: expeditionReport(settled, bp, state.expedition.anomaly === true),
        };
      }

      // Clamp after expedition rewards
      buffers = clampBaseBufferToCaps(buffers, newResources);
      // Объект заменён целиком — клетки в нём снова чужие (см. rebind в tickBuffers).
      bufferAccess.rebind();

      // Sync global resources again (combat may have changed base buffers)
      newResources = syncResourcesFromBase(newResources, buffers);

      /*
       * ГЕНЕРАЦИЯ ВАЛЮТ (bigplan.md, пункт 22) — в core/systems/currencyGeneration.ts.
       *
       * Было четыре независимых блока, каждый со своим `nextCurrency = {...}`. Из-за этого
       * не было видно главного: почти всё здесь умножается на energyEfficiency, и новый
       * источник дохода легко забывал этот множитель — то есть капал на обесточенной базе.
       */
      const supportWork = computeSupportWork({
        buildings: buildingsWithProximity,
        tilesByBuildingId,
        tileDisabled: energyIdleTiles,
        tileStopped: tileDisabled,
        tileLevels,
        share: energySupportShare,
        efficiency: energyEfficiency,
        shedEfficiency: energyBalance.shedEfficiency,
        workOf: (key, id) => workOfTile(energyMeter, key, id),
      });
      const currencyStep = generateCurrencies({
        currency: state.currency,
        tiles: state.grid.tiles,
        placed: { levels: tileLevels, stopped: tileDisabled },
        dt,
        energyEfficiency,
        supportWork: supportWork.work,
        autoSellCredits: autoSellCreditsEarned.add(orderCredits),
        researchMultipliers: {
          artifacts: artifactBonuses.researchSpeed,
          ascension: ascensionResearchMult,
          repeatable: repeatableBonuses.researchSpeedMultiplier,
          policies: policyEffects.research,
          culture: cultureEffects.researchSpeed,
          prestige: prestigeMult.research,
          planet: planet.research,
          megastructures: megaEffects.research,
          guild: guildMultiplier(guildBoosts, 'research', now),
        },
        cultureResearchPerSecond: cultureResearchPerSecond(
          scaleCounts(cultureCounts, supportWork.work),
          state.culture.happiness.productivityMultiplier,
        ),
        policyCreditsPerSecond: policyEffects.creditsPerSecond,
        influenceMultiplier: specials.influence * prestigeMult.influence,
        activePolicies: state.politics.activePolicies,
        // Соседство, районы и политики по зданию для лабораторий, ферм и политцентров (у них нет `production`).
        proximityMultipliers: currencyProximityMultipliers(buildingsWithProximity, policyEffects.buildingTypeMultipliers),
      });
      let nextCurrency = currencyStep.currency;
      if (waveRewardCredits.gt(0)) {
        nextCurrency = { ...nextCurrency, credits: nextCurrency.credits.add(waveRewardCredits) };
      }
      if (expeditionCredits.gt(0)) nextCurrency = { ...nextCurrency, credits: nextCurrency.credits.add(expeditionCredits) };
      if (samplingOutput) baseOutputMeter.research = currencyStep.researchIncome;

      /*
       * ДЕМОН-АРХИВАРИУС: энергия сверх ARCHIVIST_SURPLUS_THRESHOLD ёмкости уходит в очки
       * исследований. Считается ЗДЕСЬ, между генерацией валют и расчётом витрины: списание
       * должно попасть в ту же дельту энергии за секунду, которую увидит игрок, а прибавка
       * к науке — в те же nextCurrency, что и остальные источники.
       *
       * Порог намеренно взят у самого потолка: до него энергия — рабочий запас базы, а выше
       * она всё равно срезается клампом, то есть демон торгует ровно тем, что и так
       * терялось. Потолок ARCHIVIST_MAX_RP_PER_SECOND не даёт поздней энергетике заменить
       * собой лаборатории (см. комментарий в DEMON_BALANCE).
       */
      if (demonsPaid.archivist) {
        const energyCap = newResources.energy.max;
        const threshold = energyCap.mul(D(DEMON_BALANCE.ARCHIVIST_SURPLUS_THRESHOLD));
        const haveEnergy = getBuf(buffers, baseKey, 'energy');
        if (haveEnergy.gt(threshold)) {
          const surplus = haveEnergy.sub(threshold);
          const rp = surplus
            .div(D(DEMON_BALANCE.ARCHIVIST_ENERGY_PER_RP))
            .min(D(DEMON_BALANCE.ARCHIVIST_MAX_RP_PER_SECOND).mul(dt));
          if (rp.gt(0)) {
            const spent = rp.mul(D(DEMON_BALANCE.ARCHIVIST_ENERGY_PER_RP));
            buffers = setBuf(buffers, baseKey, 'energy', haveEnergy.sub(spent).max(D(0)));
            energyConsumedTick = energyConsumedTick.add(spent);
            energyDrainDemonsTick = energyDrainDemonsTick.add(spent);
            newResources = syncResourcesFromBase(newResources, buffers);
            nextCurrency = {
              ...nextCurrency,
              researchPoints: nextCurrency.researchPoints.add(rp),
            };
            // Наука из энергии — тоже приход: шапка писала «+22.1», а очки росли на 25.2 (bigplan 73).
            if (samplingOutput && dt > 0) baseOutputMeter.research += rp.toNumber() / dt;
          }
        }
      }

      // Ставка «±N/с»: изменение склада базы за секунду, без разовых поступлений (netRate.ts).
      if (dt > 0) {
        for (const r of Object.keys(newResources) as ResourceType[]) {
          const production = netRatePerSecond({
            prev: state.resources[r]?.production ?? D_ZERO,
            before: baseBefore[r],
            after: getBuf(buffers, baseKey, r),
            max: newResources[r].max,
            oneOff: oneOffGoods[r],
            dt,
          });
          // Важно: создаем новый объект чтобы Zustand заметил изменение
          newResources[r] = { ...newResources[r], production };
        }
      }

      // Update platforms (autonomous mining and combat)
      const newNotifications: TickNotice[] = [];
      newNotifications.push(...soldOrderOverflow.map((sold) => orderOverflowNotice('истёк', sold)));
      // Ордер исполнился или истёк: игрок узнавал об этом, только открыв вкладку (bigplan 77).
      for (const order of closedOrders) {
        const link = { to: 'market' as const, tab: order.filled ? ('spot' as const) : ('trading' as const), good: order.resource };
        newNotifications.push({ ...closedOrderNotice(order, resourceLabel(order.resource)), routine: true, link });
      }
      // Оповещения об атаке на базу собраны выше, в боевом блоке (bigplan 39).
      if (baseWaveNotices.length > 0) newNotifications.push(...baseWaveNotices);
      if (nextCombat.lastWave && nextCombat.lastWave !== state.combat.lastWave) newNotifications.push(waveNotice(nextCombat.lastWave));
      if (state.expedition.active && !nextExpedition.active && nextExpedition.lastReport) {
        newNotifications.push({ type: 'success', title: 'Экспедиция вернулась', message: nextExpedition.lastReport, section: 'expedition' });
      }
      // Находка стояла последним словом в отчёте вылета: без надетого артефакта она ничего не даёт (bigplan 73).
      if (foundAncient) {
        newNotifications.push({
          type: 'success',
          title: 'Найден древний артефакт',
          message: `«${foundAncient.name}» ждёт в «Артефактах»: действует только надетый.`,
          section: 'artifacts',
        });
      }

      /*
       * Жила кончилась именно сейчас (bigplan.md, пункт 38). Молча вставшая шахта выглядит
       * как баг энергосети, поэтому о разрушении говорим прямо и сразу подсказываем, что с
       * ней делать. Пачкой: на широкой жиле в один тик может кончиться сразу несколько клеток.
       */
      if (depletedTiles.length > 0) {
        const first = depletedTiles[0];
        const firstBuilding = buildingsMap.get(state.grid.tiles[first] ?? '');
        newNotifications.push({
          type: 'warning',
          title: 'Месторождение выработано',
          // Где это — по одному номеру клетки не найти: клик по плашке ведёт карту туда (bigplan 73).
          tile: first,
          message:
            depletedTiles.length === 1
              ? `${firstBuilding?.name ?? 'Добывающее здание'} на клетке ${first} разрушено: жила пуста. Снесите его, чтобы вернуть часть вложенного.`
              : `Выработано месторождений: ${depletedTiles.length}. Постройки на них разрушены — снесите их, чтобы вернуть часть вложенного.`,
        });
      }

      // Влияние на исходе: предупредить заранее, на нуле выключить политики (influenceReserve.ts, п. 165).
      const influenceWatch = watchInfluence(influenceMemo, {
        influence: nextCurrency.influence.toNumber(),
        // Мегаструктуры дают влияние ниже по шагу, но содержание политик покрывают и они.
        income: currencyStep.influenceIncome + megaInfluencePerSecond,
        upkeep: currencyStep.influenceUpkeep,
        activePolicies: state.politics.activePolicies,
      });
      if (influenceWatch.notice) newNotifications.push(influenceWatch.notice);
      if (samplingOutput && baseOutputMeter.away) baseOutputMeter.away.influenceIncome = currencyStep.influenceIncome + megaInfluencePerSecond;

      /** Ресурсы с убитых у платформ: на склад базы кладутся одним разом после обхода. */
      const platformLoot: Partial<Record<ResourceType, Decimal>> = {};
      /** Чьи враги пали на этом шаге: трофеи без имени платформы читались как её добыча (bigplan 77). */
      const looters = new Map<string, { name: string; cleared: boolean }>();
      const updatedPlatforms = state.galaxies.platforms.map(platform => {
        let updatedPlatform = { ...platform };
        const galaxy = GALAXIES[platform.galaxyId];
        
        /*
         * Починка склада старой платформы. Раньше здесь на КАЖДЫЙ ресурс ставился плоский
         * лимит 1000 — и он расходился с лимитами, которые платформа получает при создании
         * (паспортные лимиты ресурса). Теперь и то, и другое считает platformStorageCaps.
         */
        if (!updatedPlatform.resources || Object.keys(updatedPlatform.resources).length === 0) {
          updatedPlatform.resources = platformStorageCaps(
            {} as Record<ResourceType, ResourceState>,
            platform.upgrades?.storage || 0,
          );
        }
        
        // Initialize combat if not present or incomplete
        if (!updatedPlatform.combat || !updatedPlatform.combat.shieldRegenPerSecond) {
          updatedPlatform.combat = {
            underAttack: updatedPlatform.combat?.underAttack || false,
            waveEndsAt: updatedPlatform.combat?.waveEndsAt || 0,
            nextWaveAt: updatedPlatform.combat?.nextWaveAt || (Date.now() + 120000),
            enemies: updatedPlatform.combat?.enemies || [],
            damagePerSecond: updatedPlatform.combat?.damagePerSecond || D(0),
            shieldRegenPerSecond: D(5),
            turretCount: updatedPlatform.combat?.turretCount || 0,
            radarCount: updatedPlatform.combat?.radarCount || 0,
          };
        }
        
        /*
         * Стройка и улучшения на платформе (bigplan.md, пункты 18–19): та же очередь работ,
         * что и на базе, только в platform.grid.tileJobs. Сначала закрываем готовые работы,
         * потом производим — тогда достроившееся здание начинает работать этим же тиком.
         */
        const platformCompleted = collectCompletedJobs(platform.grid.tileJobs, now);
        if (platformCompleted.length > 0) {
          const jobsCopy = { ...platform.grid.tileJobs };
          let platformLevels = platform.grid.tileLevels;
          let platformUpgradeCredits = platform.grid.tileUpgradeCredits;

          for (const key of platformCompleted) {
            const job = jobsCopy[key];
            delete jobsCopy[key];
            if (job.kind === 'upgrade' && job.targetLevel !== undefined) {
              platformLevels = { ...(platformLevels ?? {}), [key]: job.targetLevel };
              platformUpgradeCredits = withUpgradePaid(platformUpgradeCredits, key, job);
            }
            newNotifications.push({
              type: 'success' as const,
              title: job.kind === 'build' ? 'Здание на платформе построено' : 'Улучшение на платформе завершено',
              message: `${platformTitle(platform.name)}: ${buildingsMap.get(job.buildingId)?.name ?? 'здание'}`,
              platformId: platform.id,
              link: { to: 'platform', platformId: platform.id },
              routine: true,
            });
          }

          updatedPlatform = {
            ...updatedPlatform,
            grid: {
              ...updatedPlatform.grid,
              tileJobs: jobsCopy,
              tileLevels: platformLevels,
              tileUpgradeCredits: platformUpgradeCredits,
            },
          };
        }

        /*
         * ПРОИЗВОДСТВО ПЛАТФОРМЫ (bigplan.md, пункт 45).
         *
         * Раньше здесь стоял цикл, который просто прибавлял `building.production`: без
         * входов, без энергии и без уровня клетки. Теперь платформа считается тем же
         * набором правил, что и база, — в чистом модуле `platformProduction`.
         */
        const platformTick = computePlatformTick({
          // Выключенное на платформе здание не ест и не производит — как на базе (аудит 12.2026, п. 49).
          tiles: withoutDisabledTiles(updatedPlatform.grid),
          tileJobs: updatedPlatform.grid.tileJobs,
          tileLevels: updatedPlatform.grid.tileLevels,
          deposits: updatedPlatform.grid.deposits,
          buildingsById: buildingsMap,
          resources: updatedPlatform.resources,
          dt,
          miningBonus: 1 + (platform.upgrades?.mining || 0) * 0.5, // +50% за уровень «Добычи»
          galaxyBonuses: galaxy?.resourceBonuses,
          underAttack: updatedPlatform.combat.underAttack,
          fuelGrace: updatedPlatform.fuelGrace,
        });

        updatedPlatform.resources = platformTick.resources;
        updatedPlatform.status = platformTick.status;
        updatedPlatform.fuelGrace = platformTick.fuelGrace;
        for (const [r, amount] of Object.entries(platformTick.produced)) noteProduced(producedMeter, r as ResourceType, amount);

        /*
         * ОБОРОНА ПЛАТФОРМЫ — ОТ ЕЁ СОБСТВЕННОЙ СЕТКИ (bigplan.md, пункт 46;
         * правила в core/systems/platformDefense.ts).
         *
         * Раньше бой читал `combat.turretCount`, который заполняло действие
         * `updatePlatformDefenses` — а его никто не вызывал. Турели на платформе не стреляли
         * НИКОГДА: платформа держалась только на приписанных кораблях, а панель показывала
         * «Турели: 0» рядом с построенными турелями. Считаем заново каждым тиком, как и всё
         * остальное на платформе: снесённая турель должна замолчать сразу.
         */
        const platformDefense = computePlatformDefense({
          tiles: updatedPlatform.grid.tiles,
          tileJobs: updatedPlatform.grid.tileJobs,
          tileDisabled: updatedPlatform.grid.tileDisabled,
          buildingsById: buildingsMap,
          defenseLevel: updatedPlatform.upgrades?.defense,
          policy: { damage: specials.damage, defense: specials.defense * galaxyEffects.platforms },
        });

        updatedPlatform.combat = {
          ...updatedPlatform.combat,
          turretCount: platformDefense.turretCount,
          radarCount: platformDefense.radarCount,
          shieldRegenPerSecond: platformDefense.shieldRegenPerSecond,
        };
        updatedPlatform.shieldMaxHp = platformShieldMax(
          updatedPlatform.upgrades?.defense ?? 0,
          platformDefense.shieldMaxHp,
        );
        updatedPlatform.shieldHp = D(updatedPlatform.shieldHp).min(updatedPlatform.shieldMaxHp);

        /*
         * Молча вставшая платформа выглядит как баг: ресурсы не растут, а почему — не
         * сказано нигде. Предупреждаем не чаще раза в две минуты и только про самую
         * частую причину — обесточенные здания.
         */
        if (platformTick.status.noPower > 0 && now - lastPlatformPowerWarningAt > 120_000) {
          lastPlatformPowerWarningAt = now;
          newNotifications.push({
            type: 'warning' as const,
            title: 'Платформе не хватает энергии',
            // У станций без топлива новая станция не поможет: она встанет рядом с ними (bigplan 73).
            message: platformTick.status.noFuel > 0
              ? `«${platform.name}»: без энергии стоит зданий — ${platformTick.status.noPower}, у станций нет топлива. ${fuelAdvice(platformTick.status.fuel.filter(isFuelOut))}`
              : `«${platform.name}»: без энергии стоит зданий — ${platformTick.status.noPower}. Постройте на платформе электростанцию или снесите лишние заводы.`,
            platformId: platform.id,
            link: { to: 'platform', platformId: platform.id },
          });
        }

        // Check if it's time to spawn new enemy
        let arrived: { count: number; boss: boolean } | null = null;
        if (galaxy && galaxy.enemyLevelRange && now >= platform.combat.nextWaveAt) {
          const wave = spawnPlatformWave(galaxy, platform.combat.enemies.length);
          const newEnemies = [...platform.combat.enemies, ...wave];
          arrived = { count: wave.length, boss: wave.some((e) => e.isBoss) };
          updatedPlatform = {
            ...updatedPlatform,
            combat: {
              ...updatedPlatform.combat,
              enemies: newEnemies,
              underAttack: newEnemies.length > 0,
              // Та же политика «реже нападают» действует и на орбитальные платформы.
              nextWaveAt: now + PLATFORM_WAVE_INTERVAL_SECONDS.get() * 1000 * specials.waveInterval,
              shieldRegenPerSecond: updatedPlatform.combat.shieldRegenPerSecond || D(5),
              damagePerSecond: updatedPlatform.combat.damagePerSecond || D(0),
            },
          };
        }
        
        // Process combat if there are enemies
        if (updatedPlatform.combat.enemies.length > 0) {
          /*
           * Бой ведут функции platformFight.ts: ими же считает прогноз на карточке, поэтому «Под защитой» и
           * исход волны не расходятся (bigplan 77).
           */
          const force = gatherPlatformForce({
            id: platform.id,
            enemies: updatedPlatform.combat.enemies,
            defense: platformDefense,
            energyEfficiency: platformTick.status.energyEfficiency,
            toughness: updatedPlatform.maxHp.add(updatedPlatform.maxArmor).add(updatedPlatform.shieldMaxHp).toNumber(),
            fleet,
          });

          // Тревога — только когда оборона не успевает; считает её та же функция, что и плашка платформы (bigplan 73).
          if (arrived && arrived.count > 0) {
            const { threat, fuelOut } = platformBattle(updatedPlatform, {
              buildingsById: buildingsMap,
              ships: fleet.ships,
              policy: { damage: specials.damage, defense: specials.defense * galaxyEffects.platforms },
              fleetDamage: specials.damage * galaxyEffects.fleet,
              autoDefend: state.fleet.autoDefend,
              autoRetreat: state.fleet.autoRetreat !== false,
              waveInterval: PLATFORM_WAVE_INTERVAL_SECONDS.get() * specials.waveInterval,
            }, now);
            const alarm = platformWaveNotice(threat, {
              name: platform.name,
              ...arrived,
              turrets: platformDefense.turretCount,
              fleetOpen: isSectionUnlocked('fleet', chapterPrestigeOf(state)),
              fuelOut,
            });
            if (alarm) newNotifications.push({ ...alarm, platformId: platform.id, link: { to: 'platform', platformId: platform.id } });
          }

          const step = stepPlatformFight({
            id: platform.id,
            hull: { shieldHp: updatedPlatform.shieldHp, armor: updatedPlatform.armor, hp: updatedPlatform.hp },
            enemies: updatedPlatform.combat.enemies,
            defense: platformDefense,
            force,
            fleet,
            dt,
          });
          const { alive: aliveEnemies, dead: deadEnemies } = step;
          // Бой на платформе — такой же бой игрока: квест «уничтожьте врага» не должен
          // требовать, чтобы враг дошёл именно до базы.
          enemyKillsThisTick += deadEnemies.length;

          /*
           * Боссы живут только в бою на платформах (у врагов базы в типе нет isBoss). Это
           * единственная точка, где можно узнать, что убит именно босс, — поэтому достижение
           * «Охотник на боссов» без этого счётчика было недостижимо (bigplan.md, пункт 11).
           */
          bossKillsThisTick += deadEnemies.filter(e => e.isBoss).length;

          if (deadEnemies.length > 0) looters.set(platform.id, { name: platform.name, cleared: aliveEnemies.length === 0 });
          for (const enemy of deadEnemies) {
            if (!enemy.loot) continue;
            nextCurrency = { ...nextCurrency, credits: nextCurrency.credits.add(enemy.loot.credits || 0) };
            for (const [resource, amount] of Object.entries(enemy.loot.resources ?? {})) {
              const type = resource as ResourceType;
              if (!newResources[type]) continue;
              platformLoot[type] = (platformLoot[type] ?? D(0)).add(amount);
            }
          }

          const { shieldHp: newShieldHp, armor: newArmor, hp: newHp } = step.hull;
          // Последний враг атаки пал, платформа цела — для «Непобедимого» (аудит 12.2026, п. 167).
          if (aliveEnemies.length === 0 && newHp.gt(0)) platformAttacksDefendedThisTick += 1;
          
          updatedPlatform = {
            ...updatedPlatform,
            hp: newHp,
            armor: newArmor,
            shieldHp: newShieldHp,
            combat: {
              ...updatedPlatform.combat,
              enemies: aliveEnemies,
              underAttack: aliveEnemies.length > 0,
              damagePerSecond: step.damagePerSecond,
              shieldRegenPerSecond: updatedPlatform.combat.shieldRegenPerSecond || D(5),
            },
          };
          
          // Check if platform is destroyed
          if (newHp.lte(0)) {
            const loss: import('../core/gameTypes').LostPlatform = {
              id: platform.id,
              name: platform.name,
              galaxyId: platform.galaxyId,
              at: now,
              turrets: platformDefense.turretCount,
              powered: platformTick.status.energyEfficiency > 0,
            };
            // Плашка гаснет через пять секунд — запись остаётся в панели и в «Журнале» (bigplan 71, А8).
            platformsLostThisTick.push(loss);
            newNotifications.push({
              type: 'warning',
              title: '💥 Платформа уничтожена',
              message: platformLossMessage(loss),
              platformId: platform.id,
              section: 'platforms',
            });
            
            // Mark for removal
            updatedPlatform = {
              ...updatedPlatform,
              _destroyed: true,
            } as any;
          }
        } else {
          // No enemies, regenerate shields
          const newShieldHp = restPlatformShield(
            updatedPlatform.shieldHp,
            updatedPlatform.combat.shieldRegenPerSecond || D(5),
            updatedPlatform.shieldMaxHp,
            dt,
          );
          
          updatedPlatform = {
            ...updatedPlatform,
            shieldHp: newShieldHp,
            combat: {
              ...updatedPlatform.combat,
              underAttack: false,
            },
          };
        }
        
        return updatedPlatform;
      });
      
      // Remove destroyed platforms
      const destroyedPlatformIds = updatedPlatforms.filter((p: any) => p._destroyed).map(p => p.id);
      const survivingPlatforms = updatedPlatforms.filter((p: any) => !p._destroyed);

      /*
       * ДОБЫЧА С ПЛАТФОРМ (аудит 12.2026, п. 64). Ресурсы прибавлялись к `resources[*].amount`, а это
       * зеркало буфера базы: ближайшая синхронизация стирала их тем же шагом, и с пятидесяти рейдеров
       * на склад не приходило ничего. Не поместившееся — кредитами, как у остальных наград.
       */
      const lootKinds = Object.keys(platformLoot);
      if (lootKinds.length > 0) {
        const settled = settleResourceReward(platformLoot, (r) => ({
          held: getBuf(buffers, baseKey, r),
          cap: newResources[r]?.max ?? D(0),
        }));
        for (const line of settled.lines) {
          buffers = setBuf(buffers, baseKey, line.resource, getBuf(buffers, baseKey, line.resource).add(line.granted));
          countOneOff(line.resource, line.granted);
        }
        newResources = syncResourcesFromBase(newResources, buffers);
        nextCurrency = { ...nextCurrency, credits: nextCurrency.credits.add(settled.overflowCredits) };
        // Молчим о рядовой добыче: волны идут каждые две минуты у каждой платформы. Говорим о боссе и о
        // том, что склад полон, — и о последнем не чаще раза в две минуты.
        const spilled = settled.lines.some((l) => l.overflow.gt(0)) && now - lastLootOverflowAt > 120_000;
        if (spilled) lastLootOverflowAt = now;
        if (spilled || bossKillsThisTick > 0) {
          newNotifications.push({
            type: 'success',
            ...platformTrophyText([...looters.values()], describeGrantedReward({}, settled)),
            ...(looters.size === 1 && { link: { to: 'platform', platformId: [...looters.keys()][0] } }),
          });
        }
      }

      // Auto-transport resources from platforms to main station
      let nextGalaxies: GameState['galaxies'] = { 
        ...state.galaxies,
        platforms: [...state.galaxies.platforms], // Create a new array copy for proper updates
        fuelReserve: D(state.galaxies.fuelReserve),
        // Уничтоженной — и пропавшей из старого сейва — платформы на экране быть не может (п. 146).
        activePlatformId: survivingPlatforms.some((p) => p.id === state.galaxies.activePlatformId)
          ? state.galaxies.activePlatformId
          : undefined,
      };
      
      /*
       * АВТО-ТРАНСПОРТ: что увозить, что оставить зданиям платформы и когда платить топливо, решает
       * core/systems/platformExport.ts (bigplan 71, А9). Топливо одно с караванами (bigplan 45).
       */
      const autoTransport = state.galaxies.autoTransportEnabled
        ? stepAutoTransport({
            platforms: survivingPlatforms,
            buildingsById: buildingsMap,
            bringFuel: state.galaxies.autoFuelEnabled,
            base: (r) => ({ amount: getBuf(buffers, baseKey, r), max: newResources[r]?.max ?? D(0) }),
            fuel: {
              reserve: D(state.galaxies.fuelReserve),
              liquidFuel: getBuf(buffers, baseKey, 'liquid_fuel'),
              gasoline: getBuf(buffers, baseKey, 'gasoline'),
            },
            dt,
          })
        : null;
      const finalPlatforms = autoTransport?.platforms ?? survivingPlatforms;

      nextGalaxies = keepReference(state.galaxies, {
        ...nextGalaxies,
        /*
         * Без платформ массив прежний (аудит 12.2026, п. 173). С платформами он новый каждый шаг
         * осознанно: у них идут свой бой и отсчёт до волны, и PlatformBanner живёт от этой смены.
         */
        platforms: finalPlatforms.length === 0 && state.galaxies.platforms.length === 0
          ? state.galaxies.platforms
          : finalPlatforms,
        fuelReserve: autoTransport ? nextGalaxies.fuelReserve.sub(autoTransport.fuelSpent.reserve) : nextGalaxies.fuelReserve,
        lostPlatforms: platformsLostThisTick.length > 0
          ? rememberLostPlatforms(state.galaxies.lostPlatforms, platformsLostThisTick)
          : state.galaxies.lostPlatforms,
      });

      if (autoTransport) {
        /*
         * Привезённое прибавляем, сожжённое вычитаем — по отдельности. Раньше остаток топлива клался
         * поверх склада целиком, и бензин, приехавший тем же рейсом, пропадал.
         */
        const { delivered, taken, fuelSpent } = autoTransport;
        const change = (r: ResourceType, delta: Decimal) => {
          if (!delta.eq(0)) buffers = setBuf(buffers, baseKey, r, getBuf(buffers, baseKey, r).add(delta));
        };
        for (const [r, amount] of Object.entries(delivered)) change(r as ResourceType, amount);
        for (const [r, amount] of Object.entries(taken)) change(r as ResourceType, amount.neg());
        change('liquid_fuel', fuelSpent.liquidFuel.neg());
        change('gasoline', fuelSpent.gasoline.neg());
        // Зеркало склада пересобираем, только если рейс трогал топливо, — как и раньше.
        if (fuelSpent.liquidFuel.gt(0) || fuelSpent.gasoline.gt(0) || Object.keys(taken).length > 0) {
          newResources = syncResourcesFromBase(newResources, buffers);
        }
      }

      /*
       * Топливо кончилось — авто-транспорт стоит. Молчать здесь нельзя: снаружи это выглядит
       * как «платформа перестала присылать ресурсы», и найти причину игроку негде.
       */
      if (autoTransport?.stalled && now - lastTransportFuelWarningAt > 120_000) {
        lastTransportFuelWarningAt = now;
        newNotifications.push({
          type: 'warning' as const,
          title: 'Авто-транспорт остановлен',
          message: 'Кончилось топливо перевозок. Купите топливный резерв за кредиты в разделе «Платформы» или произведите жидкое топливо.',
        });
      }

      /*
       * Случайные научные удачи от политик. Оба шанса заданы «в секунду», поэтому
       * умножаются на dt — иначе при 20 Гц срабатывало бы в 20 раз чаще, чем обещано.
       */
      let nextResearchTechnologies: Record<string, boolean> | null = null;

      if (specials.researchBonusChancePerSecond > 0 &&
          Math.random() < specials.researchBonusChancePerSecond * dt) {
        // Разовый куш соразмерен текущему притоку RP, а не фиксированному числу: иначе он
        // либо ломает ранний баланс, либо к середине игры превращается в пыль.
        const lump = baseResearchPointsPerSecond(state.grid.tiles, undefined, { levels: tileLevels, stopped: tileDisabled }).mul(60).max(D(50));
        nextCurrency = {
          ...nextCurrency,
          researchPoints: nextCurrency.researchPoints.add(lump),
        };
        newNotifications.push({
          type: 'success',
          title: '🔬 Научный прорыв',
          message: `Исследователи наткнулись на неожиданный результат: +${wholeNumber(lump)} очков исследований.`,
          // Политика приносит его раз в минуту-две: на телефоне он не сходил бы с экрана (bigplan 77).
          routine: true,
        });
      }

      if (specials.freeTechChancePerSecond > 0 &&
          Math.random() < specials.freeTechChancePerSecond * dt) {
        const gift = innovationGift(state, currencyStep.researchIncome);
        if (gift && 'technology' in gift) {
          // Гранта в сторе нет: researchTechnology всегда списывает стоимость, поэтому
          // открываем технологию здесь, не трогая researchPoints.
          nextResearchTechnologies = { ...state.research.technologies, [gift.technology]: true };
          newNotifications.push({
            type: 'success',
            title: '💡 Прорыв в лаборатории',
            message: `Технология «${TECHNOLOGIES[gift.technology].name}» открыта бесплатно.`,
          });
        } else if (gift) {
          nextCurrency = { ...nextCurrency, researchPoints: nextCurrency.researchPoints.add(gift.researchPoints) };
          newNotifications.push({
            type: 'success',
            title: '💡 Прорыв в лаборатории',
            message: `Подходящей по цене технологии нет, поэтому +${formatNumber(gift.researchPoints)} очков исследований.`,
          });
        }
      }

      /*
       * ЗАГРЯЗНЕНИЕ (bigplan.md, пункт 22). Подсистема вынесена в core/systems/pollution.ts
       * и запускается РАЗ В СЕКУНДУ, а не 20: мусор копится единицами в секунду, и считать
       * его на каждом кадре — платить за одну и ту же цифру. dt приходит накопленный за
       * интервал, поэтому итог за минуту прежний.
       *
       * Когда не пора — берём предыдущее значение ПО ССЫЛКЕ. Раньше здесь безусловно
       * создавался новый объект, и каждый подписчик загрязнения перерисовывался всегда.
       */
      const pollutionInput = slowRuns.pollution.due
        ? {
            buildings: buildingsWithProximity,
            tiles: state.grid.tiles,
            tileEvolutionLevels: state.grid.tileEvolutionLevels,
            // Тот же множитель скорости, что у остальных производственных расчётов.
            dt: slowRuns.pollution.dt * (dtFacilities / (dt || 1)),
            autoRecycleWaste: policyEffects.specialEffects.has('auto_recycle_waste'),
            cultureWasteMultiplier: cultureEffects.pollutionReduction,
          }
        : null;
      const waste = pollutionInput && wasteFlow(pollutionInput);
      let nextPollution = pollutionInput && waste ? stepPollution(state.pollution, pollutionInput, waste) : state.pollution;
      if (waste && slowRuns.pollution.dt > 0) {
        const perSecond = (amount: Decimal): number => amount.toNumber() / slowRuns.pollution.dt;
        baseOutputMeter.waste = {
          waste: perSecond(waste.waste),
          radioactive: perSecond(waste.radioactive),
          recycled: perSecond(waste.recycled),
          burnsWaste: demonsPaid.scrubber ? DEMON_BALANCE.SCRUBBER_WASTE_PER_SECOND : 0,
          burnsRadioactive: demonsPaid.scrubber ? DEMON_BALANCE.SCRUBBER_RADIOACTIVE_PER_SECOND : 0,
        };
      }

      /*
       * ДЕМОН-САНИТАР. Жжёт накопленные отходы за энергию — то, что иначе делают
       * переработчики, занимая клетки. Идёт ПОСЛЕ шага загрязнения и по тому же расписанию
       * (раз в секунду): жечь мусор 20 раз в секунду незачем, а dt приходит накопленный.
       *
       * Сдельная плата снимается с базового буфера здесь же, а не в блоке аренды: сколько
       * именно демон сожжёт, известно только после того, как посчитан прирост отходов.
       */
      if (demonsPaid.scrubber && slowRuns.pollution.due) {
        const scrub = runScrubber(nextPollution, {
          dt: slowRuns.pollution.dt,
          wastePerSecond: DEMON_BALANCE.SCRUBBER_WASTE_PER_SECOND,
          radioactivePerSecond: DEMON_BALANCE.SCRUBBER_RADIOACTIVE_PER_SECOND,
          energyPerWaste: DEMON_BALANCE.SCRUBBER_ENERGY_PER_WASTE,
          energyPerRadioactive: DEMON_BALANCE.SCRUBBER_ENERGY_PER_RADIOACTIVE,
          energyAvailable: getBuf(buffers, baseKey, 'energy'),
        });
        if (scrub) {
          const curE = getBuf(buffers, baseKey, 'energy');
          buffers = setBuf(buffers, baseKey, 'energy', curE.sub(scrub.energySpent).max(D(0)));
          energyConsumedTick = energyConsumedTick.add(scrub.energySpent);
          energyDrainDemonsTick = energyDrainDemonsTick.add(scrub.energySpent);
          newResources = syncResourcesFromBase(newResources, buffers);
          nextPollution = {
            ...nextPollution,
            wasteAmount: scrub.wasteAmount,
            radioactiveWasteAmount: scrub.radioactiveWasteAmount,
            efficiencyMultiplier: scrub.efficiencyMultiplier,
          };
        }
      }

      /*
       * МЕЖГАЛАКТИЧЕСКИЕ КАРАВАНЫ (bigplan.md, пункт 22).
       *
       * Считаются РАЗ В СЕКУНДУ, а не 20: караван едет минуты, и пересчитывать его прогресс
       * на каждом кадре незачем. `dtLogistics` — накопленное за интервал время, поэтому
       * скорость движения, шанс нападения и урон в бою остаются прежними.
       *
       * Пустой список пропускается ЦЕЛИКОМ, с сохранением исходной ссылки: раньше здесь
       * безусловно копировались объект и массив — две аллокации 20 раз в секунду у игрока,
       * который караванов вообще не отправлял.
       */
      const dtLogistics = slowRuns.logistics.dt;
      const runCaravans = slowRuns.logistics.due && state.intergalacticLogistics.caravans.length > 0;
      const nextIntergalacticLogistics = runCaravans
        ? { ...state.intergalacticLogistics }
        : state.intergalacticLogistics;
      const updatedCaravans = runCaravans ? [...nextIntergalacticLogistics.caravans] : [];
      const caravansToRemove: string[] = [];
      /** Боевая часть рейса на один шаг: засада, перестрелка, охрана, сообщения. */
      const battleStep = (caravan: import('../core/gameTypes').Caravan): import('../core/gameTypes').Caravan => {
        const route = caravanRoute(caravan, state.galaxies.platforms);
        const fighting = caravan.status === 'under_attack';
        if (fighting) {
          fleet.engage(caravan.id, () =>
            dpsToClear((caravan.underAttackBy ?? []).reduce((sum, e) => sum + e.hp.toNumber(), 0)),
          );
        }
        const step = stepCaravanBattle(caravan, {
          dt: dtLogistics,
          now,
          defenseLevel: state.intergalacticLogistics.upgrades.defense,
          escortDps: fighting ? fleet.dps(caravan.id) : 0,
          escortShare: fighting ? fleetFireShare(fleet.force(caravan.id), (caravan.maxDefense ?? caravan.defense).toNumber()) : 0,
        });
        if (step.kills > 0) {
          enemyKillsThisTick += step.kills;
          fleet.reward(caravan.id, step.killedLevels);
        }
        fleet.hit(caravan.id, step.escortDamage, step.enemyPower);
        if (step.event === 'ambush') {
          newNotifications.push({
            type: 'attack',
            title: '🚨 Караван атакован!',
            message: `Караван ${route} попал в засаду. Прочность ${formatNumber(step.caravan.defense)} из ${formatNumber(step.caravan.maxDefense ?? step.caravan.defense)}.`,
            section: 'logistics',
          });
        } else if (step.event === 'destroyed') {
          newNotifications.push({
            type: 'warning',
            title: '💥 Караван уничтожен!',
            message: `Караван ${route} не пережил засаду, груз потерян. Поднимите «Защиту» караванов${
              isSectionUnlocked('fleet', chapterPrestigeOf(state)) ? ' или дайте им охрану из флота' : ''
            }.`,
            section: 'logistics',
          });
          caravansToRemove.push(caravan.id);
        } else if (step.event) {
          newNotifications.push({
            type: 'success',
            title: step.event === 'repelled' ? '⚔️ Засада отбита' : '💨 Караван оторвался от засады',
            message: `Караван ${route} продолжает путь. Прочность ${formatNumber(step.caravan.defense)} из ${formatNumber(step.caravan.maxDefense ?? step.caravan.defense)}.`,
          });
        }
        return step.caravan;
      };

      for (let i = 0; runCaravans && i < updatedCaravans.length; i++) {
        let caravan = { ...updatedCaravans[i] };
        
        if (caravan.status === 'traveling') {
          // Update progress
          const elapsed = now - caravan.departureTime;
          const totalTime = caravan.arrivalTime - caravan.departureTime;
          caravan.progress = Math.min(1, elapsed / totalTime);
          
          // Засада — случайна, исход — нет: прочность, охрана и отрыв (core/systems/caravanBattle.ts, п. 148).
          caravan = battleStep(caravan);
          
          // Check if arrived
          // Прибыть, пока на караване сидит засада, нельзя: сначала он должен от неё оторваться.
          if (caravan.status === 'traveling' && now >= caravan.arrivalTime) {
            caravan.status = 'delivered';
            
            /*
             * Платформу могли удалить или уничтожить, пока караван был в пути (аудит 12.2026,
             * п. 152). Груз тогда пропадал целиком, а игра рапортовала об успешной доставке.
             * Теперь он возвращается на базу, а о потерях на полном складе говорится прямо.
             */
            const platformIndex = nextGalaxies.platforms.findIndex((p) => p.id === caravan.toId);
            const returned = caravan.toId !== 'main_base' && platformIndex === -1;
            // Не начало id: у всех караванов оно одно — «caravan_».
            const route = caravanRoute(caravan, state.galaxies.platforms);
            let overflow = D(0);
            /** Сколько станет на складе после разгрузки; что не влезло — копится в overflow. */
            const unload = (have: Decimal, amount: Decimal, max: Decimal): Decimal => {
              const wanted = have.add(amount);
              // Старый излишек сверх лимита разгрузка не срезает.
              const stored = max.gt(0) ? wanted.min(max.max(have)) : wanted;
              overflow = overflow.add(wanted.sub(stored));
              return stored;
            };
            const cargo = (Object.entries(caravan.cargo) as Array<[ResourceType, Decimal | undefined]>)
              .filter((entry): entry is [ResourceType, Decimal] => !!entry[1]);

            if (platformIndex === -1) {
              /*
               * Приход кладётся В БУФЕР БАЗЫ (bigplan.md, пункт 45). Раньше здесь стояло
               * `resource.amount = resource.amount.add(amount)`: во-первых, это мутация
               * объекта ресурса из ПРЕДЫДУЩЕГО состояния, во-вторых, буфер — источник
               * правды, и после перезагрузки доставленный груз исчезал.
               */
              for (const [res, amount] of cargo) {
                if (!newResources[res]) continue;
                buffers = setBuf(buffers, baseKey, res, unload(getBuf(buffers, baseKey, res), amount, newResources[res].max));
              }
              newResources = syncResourcesFromBase(newResources, buffers);
            } else {
              const platform = nextGalaxies.platforms[platformIndex];
              const stock = { ...platform.resources };
              for (const [res, amount] of cargo) {
                if (stock[res]) stock[res] = { ...stock[res], amount: unload(stock[res].amount, amount, stock[res].max) };
              }
              nextGalaxies.platforms[platformIndex] = { ...platform, resources: stock };
            }

            // Склад полон — часть груза не влезла. Молча терять её нельзя.
            if (overflow.gt(0)) {
              newNotifications.push({
                type: 'warning',
                title: 'Груз не влез на склад',
                message: `Потеряно при разгрузке: ${formatNumber(overflow)} ед. Расширьте ${
                  platformIndex === -1 ? 'хранилища' : `хранилище платформы «${nextGalaxies.platforms[platformIndex].name}»`
                } или разгружайте склад до прибытия каравана.`,
              });
            }

            if (returned) {
              newNotifications.push({
                type: 'warning',
                title: 'Караван вернулся на базу',
                message: `Караван ${route}: платформы назначения больше нет — груз выгружен на базе.`,
              });
            } else {
              // Успешная доставка: без этого счётчика достижение «Мастер караванов»
              // (100 доставок) было недостижимо — игра нигде их не считала.
              caravansDeliveredThisTick += 1;
              if (overflow.lte(0)) {
                newNotifications.push({
                  type: 'success',
                  title: '✅ Караван доставлен',
                  message: `${route}: ${cargo.map(([res, amount]) => `${resourceLabel(res)} ${formatNumber(amount)}`).join(', ')}.`,
                });
              }
            }
            
            // Mark for removal
            caravansToRemove.push(caravan.id);
          }
        } else if (caravan.status === 'under_attack') {
          caravan = battleStep(caravan);
        }
        
        updatedCaravans[i] = caravan;
      }
      
      // Убираем доставленные и уничтоженные. Только если что-то реально изменилось —
      // иначе новый массив на каждом прогоне сбрасывал бы мемоизацию подписчиков.
      if (runCaravans && caravansToRemove.length > 0) {
        nextIntergalacticLogistics.caravans = updatedCaravans.filter(
          (c) => !caravansToRemove.includes(c.id),
        );
      } else if (runCaravans) {
        nextIntergalacticLogistics.caravans = updatedCaravans;
      }

      // =======================================
      // Фаза 8.6: Обработка случайных событий
      // =======================================
      
      // Копия создаётся только теми ветками, которые реально что-то меняют: без этого
      // новый объект уходил в стор каждый тик (bigplan.md, пункт 22).
      let nextRandomEvents = state.randomEvents;
      if (platformsLostThisTick.length > 0) {
        nextRandomEvents = {
          ...nextRandomEvents,
          eventHistory: recordEvents(nextRandomEvents.eventHistory, ...platformsLostThisTick.map((loss) => ({
            type: 'platform_lost' as const,
            timestamp: loss.at,
            title: `${platformTitle(loss.name)} уничтожена`,
            details: platformLossMessage(loss),
          }))),
        };
      }
      let statsAfterEvent = state.stats;
      let eventBoosts = state.signalInterception.activeBoosts;
      
      // Проверяем, пора ли генерировать новое событие
      // После отлучки и под окном «С возвращением!» — не сразу (afterAway.ts).
      const eventDue = nextRandomEvents.eventsEnabled && !state.offlineMining && now >= nextRandomEvents.nextEventAt;
      const eventSettled = eventDue ? dueAfterAway(nextRandomEvents.nextEventAt, now) : null;
      if (eventSettled !== null) {
        nextRandomEvents = { ...nextRandomEvents, nextEventAt: eventSettled };
      } else if (eventDue) {
        // Создаем временное состояние для проверки условий
        const tempState: GameState = {
          ...state,
          resources: newResources,
          grid: { ...state.grid, buffers },
          currency: nextCurrency,
          galaxies: nextGalaxies,
          // С технологией, подаренной политикой в этом же шаге: иначе один подарок стёр бы другой.
          ...(nextResearchTechnologies
            ? { research: { ...state.research, technologies: nextResearchTechnologies } }
            : {}),
        };
        
        // Подарок растёт с базой: по выпуску прошлого шага и без действующего буста, как у сигналов (bigplan 80).
        const boosted = boostEffects(state.signalInterception.activeBoosts, now).production;
        const newEvent = generateRandomEvent(tempState, {
          resources: { ...grossOutput(state, boosted), energy: state.energyProduction.toNumber() / boosted },
          research: baseOutputMeter.research / boosted,
        });
        
        /*
         * Когда назначить следующее событие — в core/systems/randomEventSchedule.ts
         * (bigplan.md, пункт 22). Оба множителя заданы в терминах ЧАСТОТЫ и уходят в
         * знаменатель: перепутать здесь знак — значит перевернуть эффект всех политик
         * на частоту событий, и заметить это можно только секундомером.
         */
        const adjustedInterval = nextEventDelay(
          Math.random(),
          { min: BASE_EVENT_INTERVAL_MIN, max: BASE_EVENT_INTERVAL_MAX },
          nextRandomEvents.eventFrequencyMultiplier,
          specials.eventFrequency,
        );
        
        if (newEvent) {
          // Автоматически применяем эффекты события при его генерации
          const { state: stateWithEffects, note } = applyEventEffects(tempState, newEvent);
          /*
           * Технология и буст терялись здесь же: шаг забирал из события только ресурсы и валюту
           * (аудит 12.2026, п. 64). Игрок читал «Открыта случайная технология» и не находил её.
           */
          if (stateWithEffects.research !== tempState.research) {
            nextResearchTechnologies = stateWithEffects.research.technologies;
          }
          eventBoosts = stateWithEffects.signalInterception.activeBoosts;
          
          // Копируем обновленные ресурсы и валюту
          newResources = { ...stateWithEffects.resources };
          buffers = stateWithEffects.grid.buffers;
          // Буферы пришли из другого состояния: владение сброшено.
          bufferAccess.rebind();
          nextCurrency = { ...stateWithEffects.currency };
          statsAfterEvent = countEvent(state.stats, newEvent);
          
          const details = eventText(newEvent, note);
          nextRandomEvents = {
            ...nextRandomEvents,
            eventHistory: recordEvents(nextRandomEvents.eventHistory, {
              type: newEvent.type,
              timestamp: Date.now(),
              title: newEvent.title,
              details,
            }),
            nextEventAt: now + adjustedInterval,
          };
          
          // Тон уведомления: список «вредных» событий объявлен в randomEventSchedule.
          newNotifications.push({
            type: eventNotificationType(newEvent.type, newEvent.effects?.repelledAt !== undefined),
            title: newEvent.title,
            message: details,
          });
        } else {
          // Событие пропущено (не подходит условие), просто обновляем время
          nextRandomEvents = {
            ...nextRandomEvents,
            nextEventAt: now + adjustedInterval,
          };
        }
      }
      
      /*
       * Истёкшие события. Новый массив создаётся ТОЛЬКО когда что-то действительно истекло
       * (bigplan.md, пункт 22): раньше map+filter отрабатывали 20 раз в секунду и отдавали
       * новую ссылку даже на пустом списке, из-за чего панель событий перерисовывалась
       * всегда.
       */
      const remainingEvents = dropExpiredEvents(nextRandomEvents.activeEvents, now);
      if (remainingEvents !== nextRandomEvents.activeEvents) {
        nextRandomEvents = {
          ...nextRandomEvents,
          activeEvents: remainingEvents as typeof nextRandomEvents.activeEvents,
        };
      }

      // =======================================
      // Фаза 9: Обработка строительства мегаструктур
      // =======================================
      
      let nextMegastructures = state.megastructures;
      
      /*
       * Единый движок отложенных задач (bigplan.md, пункт 25): прогресс не накапливается
       * в тике, а вычисляется из startedAt + duration. Поэтому мегаструктура достраивается
       * за оффлайн и не замирает в свёрнутой вкладке — как и стройка зданий.
       */
      const megaSplit = splitCompleted(nextMegastructures.constructionQueue, now);
      const completedMegastructures = megaSplit.done;
      const remainingQueue = megaSplit.pending as typeof nextMegastructures.constructionQueue;

      // Перемещаем завершенные мегаструктуры в список построенных
      let newBuiltMegastructures = nextMegastructures.built;
      if (completedMegastructures.length > 0) newBuiltMegastructures = { ...newBuiltMegastructures };
      
      completedMegastructures.forEach(construction => {
        const megastructure = MEGASTRUCTURES[construction.megastructureId];
        if (megastructure) {
          newBuiltMegastructures[construction.megastructureId] = {
            completedAt: now,
            buildProgress: 100,
            active: true,
          };
          
          // Награды за постройку
          const rewards = getMegastructureRewards(construction.megastructureId);
          nextCurrency = {
            ...nextCurrency,
            credits: nextCurrency.credits.add(rewards.credits),
            researchPoints: nextCurrency.researchPoints.add(rewards.researchPoints),
            influence: nextCurrency.influence.add(rewards.influence),
          };
          
          // Уведомление о завершении
          newNotifications.push({
            type: 'success',
            title: `🎉 Мегаструктура построена!`,
            message: `${megastructure.name}: стройка закончена, работает.`,
            link: { to: 'megastructures', tab: 'build' },
          });
        }
      });
      
      // Новая ссылка — только когда мегаструктура реально достроилась.
      if (completedMegastructures.length > 0) {
        const nextFunds = { ...nextMegastructures.funds };
        // Взносы держались ради отмены; стройка окончена — возвращать больше нечего.
        for (const job of completedMegastructures) delete nextFunds[job.megastructureId];
        nextMegastructures = {
          ...nextMegastructures,
          funds: nextFunds,
          built: newBuiltMegastructures,
          constructionQueue: remainingQueue,
        };
      }

      /*
       * Готовые корабли (bigplan.md, пункт 25) — тот же движок и тот же обработчик, что и
       * у мегаструктур. Стоимость списана при постановке в очередь, поэтому здесь только
       * создание корабля.
       *
       * `nextFleet` остаётся ИСХОДНОЙ ссылкой, если ничего не готово: очередь пуста почти
       * всегда, а новая ссылка на fleet каждый тик перерисовывала бы панель флота впустую.
       */
      const shipSplit = splitCompleted(state.fleet.buildQueue, now);
      /*
       * КОНЕЦ БОЯ ДЛЯ ФЛОТА (аудит 12.2026, п. 147). База зовёт резерв последней: платформу и караван
       * потом не отстроить. Вызванные, чей бой кончился, возвращаются; корабли погибшей платформы или
       * доехавшего каравана свободны (п. 146). Чинятся раз в секунду — чаще незачем.
       */
      if (baseUnderAttack) fleet.engage(BASE_POST, baseNeedDps);
      // Логистика шагает раз в секунду, а отзыв — каждый шаг: без этой отметки охрана улетала бы между
      // её шагами и возвращалась обратно.
      if (fleet.ships.length > 0) {
        for (const c of nextIntergalacticLogistics.caravans) if (c.status === 'under_attack') fleet.engaged.add(c.id);
      }
      fleet.standDown([survivingPlatforms, nextIntergalacticLogistics.caravans]);
      const repairedShips = fleet.repair(dtLogistics);
      if (fleet.ships !== state.fleet.ships) {
        newNotifications.push(
          ...fleetNotices({
            lost: fleet.lost,
            endangered: fleet.endangered,
            retreated: fleet.retreated,
            promoted: fleet.promoted,
            repaired: repairedShips,
          }),
        );
      }
      let nextFleet =
        fleet.ships === state.fleet.ships
          ? state.fleet
          : { ...state.fleet, ships: fleet.ships, battlesSurvived: state.fleet.battlesSurvived + fleet.survived };
      let shipsBuiltThisTick = 0;
      if (shipSplit.done.length > 0) {
        const builtShips: import('../core/gameTypes').Ship[] = [];
        for (const job of shipSplit.done) {
          const shipType = job.target as import('../core/gameTypes').ShipType;
          if (!SHIP_DEFINITIONS[shipType]) continue;
          const stats = calculateShipStats(shipType, 1, 0);
          builtShips.push({
            id: `ship_${job.id}`,
            type: shipType,
            name: generateShipName(),
            level: 1,
            maxHp: stats.maxHp,
            hp: stats.maxHp,
            dps: stats.dps,
            armor: stats.armor,
            speed: stats.speed,
            status: 'idle',
            experience: 0,
            upgradeLevel: 0,
          });
          newNotifications.push({
            type: 'success',
            title: '🚀 Корабль готов',
            message: `${SHIP_DEFINITIONS[shipType].name} присоединился к флоту.`,
            section: 'fleet',
          });
        }
        nextFleet = {
          ...nextFleet,
          ships: [...nextFleet.ships, ...builtShips],
          buildQueue: shipSplit.pending as Job[],
        };
        shipsBuiltThisTick = builtShips.length;
      }

      const debugLastFlow = traceFlows
        ? (() => {
            const basePos = getBasePos(state.grid);
            const fromBaseByRes: Record<string, Decimal> = {};
            const totalByRes: Record<string, Decimal> = {};
            const toByTile: Record<string, Decimal> = {};

            for (const t of activeTransports) {
              const r = t.resource;
              totalByRes[r] = (totalByRes[r] ?? D(0)).add(t.amount);

              const toKey = `${t.to.x},${t.to.y}`;
              toByTile[toKey] = (toByTile[toKey] ?? D(0)).add(t.amount);

              if (basePos && t.from.x === basePos.x && t.from.y === basePos.y) {
                fromBaseByRes[r] = (fromBaseByRes[r] ?? D(0)).add(t.amount);
              }
            }

            const drainsSum = energyDrainDemonsTick
              .add(energyDrainMarketImportTick)
              .add(energyDrainBuildingsTick)
              .add(energyDrainCombatShieldTick)
              .add(energyDrainCombatTurretsTick);
            const otherDrain = energyConsumedTick.sub(drainsSum);

            const topConsumption = Object.entries(energySpentByBuilding)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10)
              .map(([id, amt]) => ({ buildingId: id, energy: String(amt) }));

            const topTo = Object.entries(toByTile)
              .sort((a, b) => {
                const av = Number(a[1].toString());
                const bv = Number(b[1].toString());
                return bv - av;
              })
              .slice(0, 8)
              .map(([tile, amt]) => ({ tile, amount: amt.toString() }));

            return {
              at: now,
              dtSeconds: dt,
              energy: {
                start: baseBefore.energy.toString(),
                end: getBuf(buffers, baseKey, 'energy').toString(),
                producedTick: energyProducedTick.toString(),
                consumedTick: energyConsumedTick.toString(),
                clampRemovedTick: energyClampRemoved ? energyClampRemoved.toString() : null,
                drains: {
                  demons: energyDrainDemonsTick.toString(),
                  marketImport: energyDrainMarketImportTick.toString(),
                  buildings: energyDrainBuildingsTick.toString(),
                  combatShield: energyDrainCombatShieldTick.toString(),
                  combatTurrets: energyDrainCombatTurretsTick.toString(),
                  other: otherDrain.toString(),
                },
                topBuildings: topConsumption,
                waveActive: state.combat.waveEndsAt > now,
                enemies: state.combat.enemies.length,
                demonsActive: Object.fromEntries(Object.entries(state.demons.active).filter(([, v]) => !!v)),
              },
              sim: {
                speedMult: String(speedMult),
                boostMult: String(boostMult),
                interferenceMult: String(interferenceMult),
                dtFacilities: String(dtFacilities),
                coldFusionMult: String(coldFusionMult),
              },
              transports: {
                count: activeTransports.length,
                totalByResource: Object.fromEntries(Object.entries(totalByRes).map(([k, v]) => [k, v.toString()])),
                fromBaseByResource: Object.fromEntries(
                  Object.entries(fromBaseByRes).map(([k, v]) => [k, v.toString()])
                ),
                topDestinations: topTo,
              },
            };
          })()
        : null;
      
      // Влияние мегаструктур. Производство, исследования и энергию они дают выше — в своих блоках.
      if (megaInfluencePerSecond > 0) {
        nextCurrency = {
          ...nextCurrency,
          influence: nextCurrency.influence.add(D(megaInfluencePerSecond).mul(dt)),
        };
      }

      // ========================================================================
      // CULTURE & SCIENCE SYSTEM (Phase 7)
      // ========================================================================
      /*
       * КУЛЬТУРА И СЧАСТЬЕ (bigplan.md, пункт 22). Прогоняется РАЗ В 2 СЕКУНДЫ.
       *
       * Раньше блок выполнялся 20 раз в секунду и на каждом прогоне создавал новый объект
       * культуры, новый массив `unlockedCultureBuildings` (полный обход каталога) и полный
       * пересчёт счастья — то есть панель культуры перерисовывалась всегда, даже когда в
       * состоянии не менялось ничего.
       *
       * Замедление здесь безопасно по построению: счастье и так сглажено
       * (smoothHappinessTransition ограничивает шаг по dt и не проскакивает цель), а
       * культура накапливается по `dtCulture` — времени, прошедшему с прошлого прогона,
       * поэтому итог за минуту тот же.
       */
      const runCulture = slowRuns.culture.due;
      const dtCulture = slowRuns.culture.dt;
      const nextCulture = runCulture ? { ...state.culture } : state.culture;
      if (runCulture) {
      
      /*
       * Культура от культурных зданий. Их «наука» сюда больше не копится: она идёт в очки
       * исследований через generateCurrencies (bigplan 52, cultureResearchPerSecond).
       */
      const happinessMult = nextCulture.happiness.productivityMultiplier;
      let cultureProducedTick = D_ZERO;
      for (const building of buildingsWithProximity) {
        if (building.count <= 0 || !isCultureBuilding(building.id)) continue;
        const cultureDef = CULTURE_BUILDINGS[building.id as keyof typeof CULTURE_BUILDINGS];
        if (!cultureDef) continue;
        cultureProducedTick = cultureProducedTick.add(
          cultureDef.culturePerSecond
            .mul(building.count * (supportWork.cultureWork[building.id] ?? 1))
            .mul(dtCulture)
            .mul(happinessMult)
        );
      }
      
      nextCulture.culture = nextCulture.culture.add(cultureProducedTick);
      nextCulture.totalCultureProduced = nextCulture.totalCultureProduced.add(cultureProducedTick);
      nextCulture.culturePerSecond = dtCulture > 0 ? cultureProducedTick.div(dtCulture) : D_ZERO;
      
      // Check for culture level up
      const cultureLevelData = getCultureLevel(nextCulture.culture);
      if (cultureLevelData.level > nextCulture.currentLevel) {
        // Одно уведомление на рост, даже через несколько уровней (cultureLevelUpNotice, bigplan 59).
        const notice = cultureLevelUpNotice(nextCulture.currentLevel, cultureLevelData.level);
        if (notice) newNotifications.push(notice);
        nextCulture.currentLevel = cultureLevelData.level;
      }
      nextCulture.cultureProgress = D(getCultureProgress(nextCulture.culture, nextCulture.currentLevel));
      
      // Calculate happiness
      // Calculate pollution level from waste amounts (0-100 scale)
      const pollutionLevel = nextPollution 
        ? Math.min(100, nextPollution.wasteAmount.add(nextPollution.radioactiveWasteAmount.mul(5)).toNumber() / 1000 * 100)
        : 0;
      
      const happinessInputs = {
        buildings: buildingsWithProximity,
        cultureLevel: nextCulture.currentLevel,
        pollutionLevel: pollutionLevel,
        cleanEnergyShare: energyBalance.cleanShare,
        credits: nextCurrency.credits,
        baseValuePerSecond,
        isInDebt: nextCurrency.credits.lt(0),
        isUnderAttack: nextCombat.enemies.length > 0,
        recentDamage: nextCombat.baseHp.lt(nextCombat.baseMaxHp.mul(0.9)),
        enemyCount: nextCombat.enemies.length,
        workModes: workModeShares(tilesByBuildingId, state.grid.tileSettings, energyIdleTiles),
        temporaryFactors: nextCulture.happiness.factors.filter((f: any) => f.temporary),
      };
      
      const calculatedHappiness = calculateHappiness(happinessInputs);
      const previousHappiness = nextCulture.happiness.current;
      const targetHappiness = calculatedHappiness.current;
      const smoothedHappiness = smoothHappinessTransition(previousHappiness, targetHappiness, dtCulture);
      const trend = calculateHappinessTrend(previousHappiness, smoothedHappiness);
      
      nextCulture.happiness = {
        ...calculatedHappiness,
        current: smoothedHappiness,
        // По показанному счастью, а не по цели: панель писала «Нейтрально» и сразу «−30 %» (п. 163).
        productivityMultiplier: getHappinessTier(smoothedHappiness).productivityMultiplier,
        trend,
        lastUpdated: now,
      };
      
      // Update unlocked buildings based on culture level
      const unlockedBuildings: string[] = [];
      for (const [id, building] of Object.entries(CULTURE_BUILDINGS)) {
        const requiredLevel = (building as any).requiredCultureLevel || 1;
        if (nextCulture.currentLevel >= requiredLevel) {
          unlockedBuildings.push(id);
        }
      }
      nextCulture.unlockedCultureBuildings = unlockedBuildings;
      // ========================================================================
      }
      // END CULTURE SYSTEM
      // ========================================================================

      /*
       * Слияние уведомлений — ОДИН раз и в самом конце тика, после всех производителей.
       *
       * Раньше слияние стояло в середине: всё, что пушилось после него (уведомления
       * случайных событий), молча терялось каждый тик. Караваны и мегаструктуры обходили
       * проблему иначе и хуже — писали push() прямо в nextGalaxies.notifications, то есть
       * в тиках без ранних уведомлений мутировали массив ПРЕДЫДУЩЕГО состояния (ссылка та
       * же), дописывали в конец списка, который UI считает «от новых к старым», и обходили
       * обрезку до 50, из-за чего список рос без предела.
       *
       * Теперь у уведомлений ровно один вход (newNotifications) и один выход (здесь), и
       * порядок кода внутри тика больше не может ничего потерять.
       */
      /*
       * Квесты типа 'combat'. Обработчика у них не было вовсе — quest_defeat_enemy (500 очков
       * исследований) не мог сдвинуться. Срез quests возвращаем только когда он реально
       * изменился: advanceQuests отдаёт исходную ссылку, если ничего не задето.
       */
      const nextQuests = enemyKillsThisTick > 0
        ? advanceQuests(
            state.quests,
            (quest) => quest.type === 'combat' && (quest.target === 'enemy' || quest.target === 'any'),
            enemyKillsThisTick,
          )
        : state.quests;

      /*
       * ЗАВЕРШЕНИЕ СТРОЙКИ И УЛУЧШЕНИЙ (bigplan.md, пункты 18–19).
       *
       * Работы хранят абсолютное время (startedAt + duration), поэтому здесь достаточно
       * сравнить с now — и это же автоматически закрывает оффлайн: после загрузки сейва
       * всё, что успело достроиться, достраивается первым же тиком. Обычно список пуст,
       * и collectCompletedJobs не аллоцирует ничего.
       */
      let nextTileJobs = state.grid.tileJobs;
      let nextTileLevelsAfterJobs = state.grid.tileLevels;
      let nextUpgradeCredits = state.grid.tileUpgradeCredits;
      let questsAfterJobs = nextQuests;
      /*
       * Квест «построить корабль» закрывается по ФАКТУ готовности (bigplan.md, пункт 25),
       * а не по клику: корабль не ставится на сетку, поэтому обработчик построек его не
       * видит, и раньше квест засчитывался за намерение.
       */
      if (shipsBuiltThisTick > 0) {
        questsAfterJobs = advanceQuests(
          questsAfterJobs,
          (quest) => quest.type === 'build' && quest.target === 'ship',
          shipsBuiltThisTick,
        );
      }
      const completedJobKeys = collectCompletedJobs(state.grid.tileJobs, now);

      if (completedJobKeys.length > 0) {
        const jobsCopy = { ...state.grid.tileJobs };
        let levels = state.grid.tileLevels;

        for (const key of completedJobKeys) {
          const job = jobsCopy[key];
          delete jobsCopy[key];

          if (job.kind === 'upgrade' && job.targetLevel !== undefined) {
            levels = { ...(levels ?? {}), [key]: job.targetLevel };
            nextUpgradeCredits = withUpgradePaid(nextUpgradeCredits, key, job);
          } else if (job.kind === 'build') {
            // Квест на постройку закрывается по факту готовности, а не по клику.
            questsAfterJobs = advanceQuests(
              questsAfterJobs,
              (quest) =>
                quest.type === 'build' && (quest.target === job.buildingId || quest.target === 'any'),
            );
          }

          newNotifications.push({
            type: 'success' as const,
            title: job.kind === 'build' ? 'Здание построено' : 'Улучшение завершено',
            tile: key,
            routine: true,
            message:
              job.kind === 'build'
                ? (buildingsMap.get(job.buildingId)?.name ?? job.buildingId)
                : `${buildingsMap.get(job.buildingId)?.name ?? job.buildingId} → ур. ${job.targetLevel ?? '?'}`,
          });
        }

        nextTileJobs = jobsCopy;
        nextTileLevelsAfterJobs = levels;
      }

      /*
       * ПРОДВИЖЕНИЕ СЦЕНАРИЯ (bigplan.md, пункты 20, 29).
       *
       * Проверяем ТОЛЬКО текущий шаг и не чаще раза в секунду: условия читают состояние
       * целиком (обход клеток, подсчёт технологий), и делать это 20 раз в секунду ради
       * подсказки — расточительно. Шаг закрывается сам, когда условие выполнено: игроку не
       * надо ничего нажимать, чтобы «сдать» цель.
       */
      let nextScenario = state.scenario;
      let scenarioReward: ScenarioStep['reward'] | null = null;

      /*
       * Указателем служит completedIds, а не currentIndex: шаги про биржу, контракты,
       * политику и экспансию заперты до своих глав (Scens/15, §5), и жёсткий индекс
       * останавливал бы цепочку на запертом шаге до самого престижа, который его
       * откроет. currentIndex остаётся — но как «сколько сделано» для показа, не как
       * позиция в массиве.
       */
      /*
       * Закрытая подсказка цепочку НЕ останавливает (Scens/19, этап 1.3): шаги открывают разделы
       * и запирают престиж, и остановленная цепочка заморозила бы интерфейс. dismissed — только
       * «не показывать панель».
       */
      if (now - lastScenarioCheckAt >= SCENARIO_CHECK_INTERVAL_MS) {
        lastScenarioCheckAt = now;
        // «Оборона» открывается вместе с предупреждением о волне, а не девятым шагом (аудит 12.2026, п. 143).
        if (!state.scenario.waveNear && state.prestige.prestigeCount === 0 && isFirstWaveNear(state.combat, now)) {
          nextScenario = { ...state.scenario, waveNear: true };
        }
        /*
         * Проверяются ВСЕ доступные невыполненные шаги, а не только текущий (Scens/19, ревью
         * этапа 0.3). Пока цепочка была подсказкой, «первый невыполненный» хватало. Теперь шаги
         * открывают разделы и запирают престиж, и застрявший впереди шаг (у ветерана с закрытой
         * цепочкой — «автоматика» без освоенных подпрограмм) держал бы за собой уже выполненные
         * «оборону» и «масштаб», а с ними — ворота главы. Награды складываются, уведомление —
         * на каждый закрытый шаг.
         */
        const done = new Set(state.scenario.completedIds);
        const completedNow: ScenarioStep[] = [];
        // В песочнице шаги не засчитываются (аудит 12.2026, п. 68): главу, пройденную при выпуске ×10,
        // оплатил бы Quantum Points уже следующий, обычный забег.
        const steps = isSandboxMap(state.maps.currentMapId) ? [] : availableScenarioSteps(storyPrestigeOf(state));
        for (const step of steps) {
          if (done.has(step.id)) continue;
          try {
            if (step.check(state) === true) completedNow.push(step);
          } catch (e) {
            // Условия — авторские данные; ошибка в одном не должна ронять тик.
            console.warn(`[scenario] условие шага "${step.id}" упало:`, e);
          }
        }

        if (completedNow.length > 0) {
          const completedIds = [...state.scenario.completedIds, ...completedNow.map((s) => s.id)];
          nextScenario = {
            ...nextScenario,
            currentIndex: completedIds.length,
            completedIds,
          };
          scenarioReward = completedNow.reduce<NonNullable<ScenarioStep['reward']>>(
            (sum, s) => ({
              credits: (sum.credits ?? 0) + (s.reward?.credits ?? 0),
              researchPoints: (sum.researchPoints ?? 0) + (s.reward?.researchPoints ?? 0),
              influence: (sum.influence ?? 0) + (s.reward?.influence ?? 0),
            }),
            {},
          );
          for (const s of completedNow) {
            newNotifications.push({ type: 'success' as const, title: SCENARIO_DONE_TITLE, message: s.title });
          }
        }
      }

      /*
       * Кумулятивная статистика (bigplan.md, пункты 11 и 26). Объект stats пересоздаём ТОЛЬКО
       * когда за тик реально что-то произошло: иначе подписчики (профиль, достижения) получали
       * бы новую ссылку 20 раз в секунду на пустом месте.
       */
      const lifetimeResourcesProduced = flushProduced(producedMeter, state.stats.lifetimeResourcesProduced, dt);
      // Потеря любой платформы обрывает серию отбитых атак.
      const platformDefenseStreak = destroyedPlatformIds.length > 0
        ? 0
        : state.stats.platformDefenseStreak + platformAttacksDefendedThisTick;
      const statsDelta =
        enemyKillsThisTick + bossKillsThisTick + attacksDefendedThisTick + caravansDeliveredThisTick;
      const statsChanged = statsDelta > 0
        || platformDefenseStreak !== state.stats.platformDefenseStreak
        || lifetimeResourcesProduced !== state.stats.lifetimeResourcesProduced;
      const nextStats = lifetimeStatsOf(state, statsChanged
        ? {
            ...statsAfterEvent,
            enemiesKilled: state.stats.enemiesKilled + enemyKillsThisTick,
            bossKills: state.stats.bossKills + bossKillsThisTick,
            attacksDefended: state.stats.attacksDefended + attacksDefendedThisTick,
            platformDefenseStreak,
            lifetimeResourcesProduced,
            caravansDelivered: state.stats.caravansDelivered + caravansDeliveredThisTick,
          }
        : statsAfterEvent);

      /*
       * Показ энергии (п. 56). Баланс складывается один раз и расходится по стору: шапка, панель
       * энергии и закреплённый ресурс показывали три разных числа. Сдельные траты (закупка сырья,
       * работа подпрограмм) усреднены, иначе число прыгало бы на каждом шаге.
       */
      const energyRent = noteRent(energyMeter, energyDrainDemonsRentTick, energyRentAskedTick, dt);
      const energyRates = {
        energyProduction: keepDecimal(state.energyProduction, energyBalance.production),
        energyConsumption: keepDecimal(state.energyConsumption, energyBalance.consumption),
        energyDemonRent: keepDecimal(state.energyDemonRent, energyRent),
        energyOther: keepDecimal(
          state.energyOther,
          noteOtherEnergy(
            energyMeter,
            energyDrainMarketImportTick.add(energyDrainDemonsTick).sub(energyDrainDemonsRentTick).sub(energyEarnedTick),
            dt,
          ),
        ),
      };
      newResources.energy = { ...newResources.energy, production: energyNet(energyRates) };
      const supportWarning = supportNotice(supportNoticeAt, {
        dt,
        net: newResources.energy.production,
        supportFull: energyBalance.supportFull,
        share: energySupportShare,
        offGrid: supportWork.offGrid,
        buildings: buildingsWithProximity,
        technologies: state.research.technologies,
        outputBoost: energyBalance.outputBoost,
        typeMultipliers: policyEffects.buildingTypeMultipliers,
        fuel: newResources,
      });
      if (supportWarning) newNotifications.push(supportWarning);

      if (newNotifications.length > 0) {
        const addedNotifications = newNotifications.map(notif => ({
          ...notif,
          id: `notif_${now}_${Math.random().toString(36).slice(2, 11)}`,
          timestamp: now,
          read: notif.read ?? false,
        } as import('../core/gameTypes').Notification));

        nextGalaxies = {
          ...nextGalaxies,
          notifications: keepNotices([...addedNotifications, ...nextGalaxies.notifications]),
        };
      }

      // Награда за выполненный шаг сценария начисляется тем же тиком.
      const currencyWithScenario = scenarioReward
        ? {
            ...nextCurrency,
            credits: nextCurrency.credits.add(D(scenarioReward.credits ?? 0)),
            researchPoints: nextCurrency.researchPoints.add(D(scenarioReward.researchPoints ?? 0)),
            influence: nextCurrency.influence.add(D(scenarioReward.influence ?? 0)),
          }
        : nextCurrency;

      return {
        resources: newResources,
        // Здания погибшей платформы больше не удорожают следующую копию (п. 146).
        buildings: uncountBuildings(
          buildingsWithProximity,
          countBuildings(
            state.galaxies.platforms.filter((p) => destroyedPlatformIds.includes(p.id)).map((p) => p.grid.tiles),
          ),
          [state.grid.tiles, ...survivingPlatforms.map((p) => p.grid.tiles)],
        ),
        currency: currencyWithScenario,
        market: nextMarket,
        combat: nextCombat,
        grid: {
          ...state.grid,
          buffers,
          activeTransports: activeTransports.map(t => ({
            ...t,
            amount: t.amount.toString(),
          })),
          // Обе ссылки меняются только когда работа реально стартовала или завершилась,
          // иначе остаются прежними — от этого зависит кэш ставок производства.
          tileJobs: nextTileJobs,
          tileLevels: nextTileLevelsAfterJobs,
          tileUpgradeCredits: nextUpgradeCredits,
          // Запасы месторождений: ссылка меняется только когда добыча реально что-то списала.
          depositReserves,
          lastDtSeconds: dt
        },
        demons: nextDemons,
        // meta — только когда счётчики реально изменились (bigplan.md, пункт 22):
        // безусловная копия подменяла объект 20 раз в секунду.
        ...(lifetimeEnergyProduced !== state.meta.lifetimeEnergyProduced ||
        blueprints !== state.meta.blueprints
          ? { meta: { ...state.meta, lifetimeEnergyProduced, blueprints } }
          : {}),
        expedition: nextExpedition,
        artifacts: nextArtifacts,
        nanoSwarm: state.nanoSwarm,
        productionMatrix: state.productionMatrix,
        galaxies: nextGalaxies,
        // И загрязнение — только когда подсистема отработала и что-то изменила.
        ...(nextPollution !== state.pollution ? { pollution: nextPollution } : {}),
        // Караваны — только когда прогон реально был (bigplan.md, пункт 22).
        ...(nextIntergalacticLogistics !== state.intergalacticLogistics
          ? { intergalacticLogistics: nextIntergalacticLogistics }
          : {}),
        ...(nextRandomEvents !== state.randomEvents ? { randomEvents: nextRandomEvents } : {}),
        ...(eventBoosts !== state.signalInterception.activeBoosts
          ? { signalInterception: { ...state.signalInterception, activeBoosts: eventBoosts } }
          : {}),
        ...(nextMegastructures !== state.megastructures ? { megastructures: nextMegastructures } : {}),
        // Культура — только когда подсистема отработала (bigplan.md, пункт 22).
        ...(nextCulture !== state.culture ? { culture: nextCulture } : {}),
        // Флот — только когда корабль реально достроился (bigplan.md, пункт 25):
        // новая ссылка каждый тик перерисовывала бы панель флота впустую.
        ...(nextFleet !== state.fleet ? { fleet: nextFleet } : {}),
        // research возвращаем только когда политика выдала бесплатную технологию: иначе
        // каждый тик подменял бы объект и заставлял перерисовываться всё дерево технологий.
        ...(nextResearchTechnologies
          ? { research: { ...state.research, technologies: nextResearchTechnologies } }
          : {}),
        // Тот же приём для квестов — см. nextQuests выше.
        ...(questsAfterJobs !== state.quests ? { quests: questsAfterJobs } : {}),
        // И для статистики: новая ссылка только когда счётчики реально изменились.
        ...(nextStats !== state.stats ? { stats: nextStats } : {}),
        // Прогресс сценария — только при реальном продвижении.
        ...(nextScenario !== state.scenario ? { scenario: nextScenario } : {}),
        // Влияние кончилось — политики выключены (influenceReserve.ts); лимит энергии пересчитает следующий шаг.
        ...(influenceWatch.disable ? { politics: { ...state.politics, activePolicies: [] } } : {}),
        // Пик производства забега — только когда вырос (см. runPeak.ts).
        ...(nextPrestige !== state.prestige ? { prestige: nextPrestige } : {}),
        lastTick: now,
        ...energyRates,
        energyEfficiency,
        energySupportShare,
        energyFlow: {
          tiles: keepRecord(state.energyFlow.tiles, energyBalance.tiles),
          work: keepRecord(state.energyFlow.work, supportWork.work),
          cultureWork: keepRecord(state.energyFlow.cultureWork, supportWork.cultureWork),
          supportFull: energyBalance.supportFull,
          supportOffGrid: supportWork.offGrid,
          shed: energyBalance.supportShed > 0 ? energyBalance.shedEfficiency : 1,
          outputBoost: energyBalance.outputBoost,
          cleanShare: energyBalance.cleanShare,
        },
        ...(traceFlows
          ? {
              debug: {
                ...(debugState ?? {}),
                traceFlows: true,
                lastFlow: debugLastFlow,
              },
            }
          : {}),
      };
    });
  },

  /*
   * Записать партию. Правила (когда нельзя, что делать с 409, очередь) — в savePolicy/saveWriter;
   * вызывающий получает результат СВОЕЙ записи, а не «уже пишем».
   */
  saveGame: (reason) => workingSave.flush(toSaveReason(reason)),

  // Создать ручное сохранение с именем
  saveGameManual: async (saveName: string) => {
    /*
     * КОНТРОЛЬНАЯ ТОЧКА, а не смена рабочего сейва (аудит 12.2026, п. 21). Раньше указатель
     * текущего сейва переезжал на новую строку, и следующий автосейв писал поверх неё: «контроль»
     * через полминуты содержал уже другую базу. Рабочая строка остаётся прежней.
     */
    return writeSaveCopy({ name: saveName });
  },

  // Получить список всех сохранений
  getSavesList: async (ofSlot) => {
    try {
      if (!isAuthenticated()) return { ok: false, error: 'NO_USER' };
      
      // Слот — свой: текущий на сервере мог сменить соседняя вкладка, а по этому списку удаляют.
      const slotId = getSaveSession().slotId ?? ofSlot ?? null;
      const response = await fetch(`/api/saves${slotId === null ? '' : `?slotId=${slotId}`}`, {
        headers: getAuthHeaders(),
      });

      const result = await response.json();
      return result;
    } catch (e) {
      console.error('Failed to get saves list', e);
      return { ok: false, error: String(e) };
    }
  },

  /*
   * Открыть сохранённую копию (аудит 12.2026, п. 205). Партию подменяет СЕРВЕР, одной транзакцией с
   * сейфом биржи; вкладка получает уже новый рабочий сейв. Раньше она применяла копию сама и писала её
   * поверх рабочей строки, а сейф о возвращении в прошлое не знал — внесённый ресурс удваивался.
   *
   * Читается ли копия, проверяем до этого: негодная не должна вытеснить настоящую партию.
   *
   * Офлайн-добычу открытие копии не начисляет: иначе за одно и то же отсутствие платили бы столько
   * раз, сколько раз открыли сейв. Время в копии по той же причине переставляет сервер.
   */
  loadGameFromSave: async (saveId, accepted, detail) => {
    if (!isAuthenticated()) return { ok: false, error: 'NO_USER' };
    if (activeLoad) return { ok: false, error: 'LOADING' };
    return runLoad(async () => {
      // Как в loadGame: сейв восстанавливается по каталогу и числам с правками администратора.
      await whenTuningReady(TUNING_WAIT_MS);
      const found = await getSave(saveId);
      if ('error' in found) return { ok: false, error: found.error };
      if (found.body?.ok !== true) return { ok: false, error: String(found.body?.error ?? `HTTP ${found.status}`) };
      const copy = found.body.save?.data;
      if (Number(copy?.saveVersion) > SAVE_VERSION) return { ok: false, error: 'CLIENT_OUTDATED' };
      try {
        prepareLoadedSave(copy);
      } catch (e) {
        console.error('[load] копия не читается', e);
        return { ok: false, error: 'SAVE_UNREADABLE' };
      }

      const { userId, slotId } = getSaveSession();
      const opened = await openSave(saveId, {
        writerId: getWriterId(),
        ...(slotId !== null ? { slotId } : {}),
        ...(accepted ? { accepted } : {}),
        ...(detail ? { detail } : {}),
      });
      if ('error' in opened) return { ok: false, error: opened.error };
      const { body } = opened;
      if (body?.ok !== true) {
        return { ok: false, error: String(body?.error ?? `HTTP ${opened.status}`), changes: body?.changes };
      }
      try {
        applyLoadedSave(body.save.data);
      } catch (e) {
        // На сервере партия уже новая, а в памяти неизвестно что: писать это нельзя.
        console.error('[load] открытая копия не применилась', e);
        patchSaveSession({ loaded: false, saveId: null, revision: null, vaultOp: null });
        return { ok: false, error: 'SAVE_BROKEN' };
      }
      const openedSlotId = body.slotId ?? slotId;
      noteWorkingRow({
        slotId: openedSlotId, saveId: body.save.id, revision: body.save.revision, vaultSeq: body.vaultSeq, fileRun: body.save.fileRun,
      });
      patchSaveSession({ baseWrittenAt: Number(body.save.data.writtenAt) || 0 });
      markSaveLoaded();
      // Страховка на случай сбитых часов: по ним снимок прежней партии мог бы показаться новее копии.
      dropSnapshot(userId, openedSlotId);
      return { ok: true };
    }, { quiet: true });
  },

  // Удалить сохранение
  deleteSave: async (saveId: number) => {
    try {
      if (!isAuthenticated()) return { ok: false, error: 'NO_USER' };
      
      const response = await fetch(`/api/saves/${saveId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });

      return await response.json();
    } catch (e) {
      console.error('Failed to delete save', e);
      return { ok: false, error: String(e) };
    }
  },

  // Перезаписать существующее сохранение
  overwriteSave: async (saveId: number, saveName: string, revision?: number) => {
    return writeSaveCopy({
      name: saveName,
      saveId,
      // Версия из списка: копию могли переписать с другого устройства, пока список был открыт.
      ...(typeof revision === 'number' ? { baseRevision: revision } : {}),
    });
  },

  loadGame: () => runLoad(async () => {
    /*
     * Правки баланса обязаны приехать ДО восстановления сейва и офлайн-прогресса: иначе часы
     * отсутствия пересчитались бы по коду, а следующая секунда — по правке. Ждём параллельно
     * с запросом сейва, не дольше TUNING_WAIT_MS; сервер конфигурации молчит — играем по коду.
     * whenTuningReady не бросает.
     */
    const tuningReady = whenTuningReady(TUNING_WAIT_MS);
    if (!isAuthenticated()) return { ok: false, error: 'NOT_AUTHENTICATED' };

    const before = getSaveSession();
    // F5 открывает игру ЭТОЙ вкладки, а не последнюю на аккаунте: рядом могли открыть другую (bigplan 77).
    const tabSlotId = before.loaded ? null : recallTabSlot();
    let found = await fetchSlotSave({ expectSlotId: before.loaded ? before.slotId : tabSlotId, clientVersion: SAVE_VERSION });
    let tabGameGone = false;
    if (tabSlotId !== null && found.kind === 'failed' && found.error === 'SLOT_NOT_FOUND') {
      forgetTabSlot();
      found = await fetchSlotSave({ expectSlotId: null, clientVersion: SAVE_VERSION });
      tabGameGone = true;
    }
    if (found.kind === 'failed') return { ok: false, error: found.error };
    /** Партию подменили не молча: иначе она выглядит потерянной. */
    const tellIfGone = () => {
      if (!tabGameGone) return;
      get().addNotification({ type: 'warning', title: 'Открыта другая ваша игра', message: 'Ту, что шла в этой вкладке, удалили.' });
    };

    if (found.kind === 'empty') {
      // Быстрая загрузка (F9) в партии, которую ещё не записали: раньше она начинала игру заново.
      if (before.loaded) return { ok: false, error: 'NO_SAVES_FOR_SLOT' };
      // Новая партия тоже по правкам: стартовые кредиты, каталог, прочность базы.
      await tuningReady;
      get().resetGame();
      noteWorkingRow({ slotId: found.slotId, saveId: null, revision: null, vaultSeq: found.vaultSeq });
      markSaveLoaded();
      tellIfGone();
      return { ok: true };
    }

    const save: any = found.data;
    // Слот экран неудачной загрузки должен знать и тогда, когда сейв не применится: из него
    // открывают ручные копии. Строку и версию запоминаем только ПОСЛЕ применения, см. ниже.
    if (!before.loaded) noteWorkingRow({ slotId: found.slotId, saveId: null, revision: null });
    // Перечитываем уже открытую партию (F9): не прочтётся — живая база останется в снимке.
    const openBase = before.loaded && !before.halt ? buildSavePayload() : null;

    // Каталог зданий в состоянии к этому моменту уже пересобран подпиской на правки.
    await tuningReady;

    try {
      // Одна функция на оба пути загрузки; сейв, который не разобрать, она не применяет вовсе.
      applyLoadedSave(save, found.away.shiftMs);

      /*
       * ОФЛАЙН-ДОБЫЧА (см. core/systems/offlineProgress.ts).
       *
       * Считается ЗДЕСЬ, а не в tick: сколько партия пролежала, известно ровно в момент загрузки — от сервера
       * (found.away, bigplan 77). lastTick для этого не годится — строкой выше он переставлен на
       * Date.now(), иначе первый же тик прогнал бы всю ночь одним шагом dt.
       *
       * loadGameFromSave намеренно ничего не начисляет: ручная загрузка старого сейва
       * платила бы за одно и то же отсутствие столько раз, сколько его открыли.
       */
      const { awayMs } = found.away;
      /*
       * Чужой отчёт до этой точки не доживает: он посчитан по ставкам ПРЕДЫДУЩЕГО слота, и
       * «Забрать» после смены слота начислило бы его в новую базу.
       */
      if (get().offlineMining) set({ offlineMining: null });

      // База в памяти настоящая — только теперь вкладке можно писать.
      noteWorkingRow(found);
      patchSaveSession({ baseWrittenAt: Number(save.writtenAt ?? save.savedAt) || 0 });
      markSaveLoaded();
      if (found.vaultOp) workingSave.resumeOp(found.vaultOp);
      tellIfGone();
      try {
        // Нынешний список гильдии мог ещё не прийти, а ставки посчитаны с тем, что действовал при записи.
        get().creditOfflineMining(Date.now() - awayMs, readSavedGuildBoosts(save?.guildBoosts));
      } catch (e) {
        // База уже открыта и цела: сбой в расчёте отсутствия — не повод её не показывать.
        console.error('[offline] доход за отсутствие не посчитан', e);
      }
      if (found.saveId !== null) void saveCurrentSaveIdToServer(found.saveId);
      // Снимок новее сервера или рабочей строки ещё нет — отправляем сразу, а не через полминуты:
      // до первой записи эта база живёт только в браузере.
      return { ok: true, flush: found.fromSnapshot || found.saveId === null };
    } catch (e) {
      console.error("Failed to load save", e);
      /*
       * Что именно успело примениться, неизвестно — пишем только после удачной загрузки. Раньше
       * версия строки к этому моменту была уже известна, и автосейв записывал полупустое
       * состояние без единого конфликта.
       */
      patchSaveSession({ loaded: false, saveId: null, revision: null, vaultOp: null });
      // Не открылся локальный снимок — выбрасываем его: «Повторить» возьмёт версию с сервера.
      if (found.fromSnapshot) dropSnapshot(before.userId, found.slotId);
      if (openBase && before.userId !== null && before.slotId !== null) {
        const { userId, slotId, saveId, revision, vaultSeq, vaultOp } = before;
        writeSnapshot({
          v: 1, userId, slotId, saveId, revision, vaultSeq, vaultOp: vaultOp ?? undefined,
          writerId: getWriterId(), takenAt: Date.now(), data: openBase,
        });
      }
      return { ok: false, error: 'SAVE_BROKEN' };
    }
  }),

  // Galaxy system methods
  switchGalaxy: (galaxyId: import('../core/gameTypes').GalaxyId) => {
    set((state) => {
      // Can only switch to unlocked galaxies
      if (!state.galaxies.unlockedGalaxies.includes(galaxyId)) {
        console.warn(`Galaxy ${galaxyId} is not unlocked yet`);
        return state;
      }
      
      return {
        galaxies: {
          ...state.galaxies,
          currentGalaxyId: galaxyId,
        },
      };
    });
  },

  unlockGalaxy: (galaxyId: import('../core/gameTypes').GalaxyId) => {
    set((state) => {
      /*
       * Технология и цена — та же проверка, что у карты (galaxyUnlockBlock), списание — здесь же,
       * одним set(): раньше стор не проверял ни то, ни другое, а карта требовала «1000 влияния»,
       * которые не списывала (AGENT_SCENARIO_IMPLEMENTATION, P1.1).
       */
      const costMultiplier = calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped).galaxyUnlockCost;
      const block = galaxyUnlockBlock(galaxyId, {
        unlockedGalaxies: state.galaxies.unlockedGalaxies,
        technologies: state.research.technologies,
        credits: state.currency.credits,
        influence: state.currency.influence,
        costMultiplier,
      });
      if (block) return state;
      const cost = galaxyUnlockCost(galaxyId, costMultiplier);

      /*
       * Единственное место, где галактика действительно открывается, — значит и единственная
       * точка для квестов типа 'explore'. Обработчика у них не было вовсе, и quest_unlock_galaxy
       * (1000 очков исследований) был недостижим. Ранний выход выше гарантирует, что повторный
       * вызов с той же галактикой сюда не дойдёт и прогресс не накрутится дважды.
       */
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(cost.credits),
          influence: state.currency.influence.sub(cost.influence),
        },
        galaxies: {
          ...state.galaxies,
          unlockedGalaxies: [...state.galaxies.unlockedGalaxies, galaxyId],
        },
        quests: advanceQuests(
          state.quests,
          (quest) => quest.type === 'explore' && (quest.target === galaxyId || quest.target === 'any'),
        ),
      };
    });
  },

  createPlatform: (galaxyId: import('../core/gameTypes').GalaxyId, name: string) => {
    set((state) => {
      if (!state.galaxies.unlockedGalaxies.includes(galaxyId)) {
        console.warn(`Cannot create platform in locked galaxy ${galaxyId}`);
        return state;
      }

      // Без открытой турели платформы постройка — это 50 000 ₡ и 1 000 влияния, которые первая
      // же волна заберёт через несколько минут (bigplan 58, platformBuildLock).
      if (platformBuildLock(state.research.technologies) !== null) return state;
      
      // Та же цена, что в вопросе перед оплатой (platformCost.ts).
      const cost = {
        credits: D(PLATFORM_CREDIT_COST.get()),
        influence: D(PLATFORM_INFLUENCE_COST.get()),
      };
      
      if (state.currency.credits.lt(cost.credits) || state.currency.influence.lt(cost.influence)) {
        console.warn('Not enough resources to create platform');
        return state;
      }
      
      // Generate deposits based on galaxy's available deposits
      const galaxy = GALAXIES[galaxyId];
      const platformDeposits: Record<string, import('../core/gameTypes').DepositType> = {};
      
      // Generate random deposits from galaxy's available deposits
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const key = `${x},${y}`;
          if (Math.random() < 0.15 && galaxy.availableDeposits) { // 15% chance
            const depositType = galaxy.availableDeposits[Math.floor(Math.random() * galaxy.availableDeposits.length)];
            platformDeposits[key] = depositType;
          }
        }
      }
      
      /*
       * Флаг planet_bonus_resources: новая платформа приезжает не пустой, а со стартовым
       * запасом базового сырья. Даём долю от лимита самой платформы, а не абсолютные числа —
       * тогда бонус автоматически растёт вместе с апгрейдами склада и не переполняет буфер.
       */
      const bonusStock = aggregatePolicyEffects(state.politics.activePolicies)
        .specialEffects.has('planet_bonus_resources');
      const STARTER_RESOURCES: ResourceType[] = ['ore', 'ice', 'carbon', 'steel', 'sand'];
      const starterFill = new Set<ResourceType>(bonusStock ? STARTER_RESOURCES : []);

      const newPlatform: import('../core/gameTypes').SpacePlatform = {
        id: `platform_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        galaxyId,
        name,
        grid: {
          width: 10,
          height: 10,
          selected: null,
          tiles: {},
          deposits: platformDeposits,
          buffers: { base: {} },
          lastDtSeconds: 0,
          selectedBuildId: null,
        },
        buildings: [],
        // Лимиты — через общий platformStorageCaps: у новой платформы апгрейдов ещё нет,
        // но точка расчёта должна быть одна на все три места (см. функцию).
        resources: platformStorageCaps(
          Object.fromEntries(
            Object.entries(INITIAL_RESOURCES).map(([key, res]) => [
              key,
              {
                amount: starterFill.has(key as ResourceType) ? res.max.mul(D('0.25')) : D(0),
                max: res.max,
                production: D(0),
              }
            ])
          ) as Record<ResourceType, ResourceState>,
          0,
        ),
        maxHp: D(NEW_PLATFORM_HULL.hp),
        hp: D(NEW_PLATFORM_HULL.hp),
        armor: D(NEW_PLATFORM_HULL.armor),
        maxArmor: D(NEW_PLATFORM_HULL.armor),
        shieldMaxHp: platformShieldMax(0),
        shieldHp: platformShieldMax(0),
        shieldRegenRate: D(5),
        upgrades: {
          defense: 0,
          mining: 0,
          storage: 0,
        },
        combat: {
          underAttack: false,
          waveEndsAt: 0,
          nextWaveAt: Date.now() + PLATFORM_FIRST_WAVE_SECONDS.get() * 1000,
          enemies: [],
          damagePerSecond: D(0),
          shieldRegenPerSecond: D(5),
          turretCount: 0,
          radarCount: 0,
        },
        // Отсрочка без топлива — только платформам из прежних сохранений (platformFuel.ts).
        fuelGrace: 0,
      };
      
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(cost.credits),
          influence: state.currency.influence.sub(cost.influence),
        },
        galaxies: {
          ...state.galaxies,
          platforms: [...state.galaxies.platforms, newPlatform],
        },
        /*
         * quest_build_platform объявлен как type: 'build', target: 'platform', но обработчик
         * постройки сравнивает target с id ЗДАНИЯ на сетке — платформа туда не попадает
         * никогда. Засчитываем её здесь, где платформа реально создаётся (и уже после списания
         * стоимости, чтобы неудачная попытка не двигала прогресс).
         */
        quests: advanceQuests(
          state.quests,
          (quest) => quest.type === 'build' && quest.target === 'platform',
        ),
      };
    });
  },

  upgradePlatform: (platformId: string, upgradeType: 'defense' | 'mining' | 'storage') => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) {
        console.warn(`Platform ${platformId} not found`);
        return state;
      }
      
      const platform = state.galaxies.platforms[platformIndex];
      const currentLevel = platform.upgrades?.[upgradeType] || 0;
      
      const cost = D(platformUpgradeCost(upgradeType, currentLevel));
      
      if (state.currency.credits.lt(cost)) {
        console.warn('Not enough credits to upgrade platform');
        return state;
      }
      
      const updatedPlatform = {
        ...platform,
        upgrades: {
          ...platform.upgrades,
          [upgradeType]: currentLevel + 1,
        },
      };
      
      // Update stats based on upgrade type
      if (upgradeType === 'defense') {
        updatedPlatform.maxHp = D(platform.maxHp).mul(1.5);
        updatedPlatform.hp = D(platform.hp).mul(1.5);
        updatedPlatform.maxArmor = D(platform.maxArmor).mul(1.4);
        updatedPlatform.armor = D(platform.armor).mul(1.4);
        // «Защита» растит собственный щит платформы; доля генераторов остаётся прежней (п. 150).
        const ownShield = platformShieldMax(currentLevel);
        const grown = platformShieldMax(currentLevel + 1).sub(ownShield);
        updatedPlatform.shieldMaxHp = D(platform.shieldMaxHp).add(grown);
        updatedPlatform.shieldHp = platform.shieldMaxHp.gt(0)
          ? D(platform.shieldHp).mul(updatedPlatform.shieldMaxHp).div(platform.shieldMaxHp)
          : D(platform.shieldHp);
        updatedPlatform.shieldRegenRate = D(platform.shieldRegenRate || 0).mul(1.3);
      }

      /*
       * Апгрейд «Хранилище» РАНЬШЕ НЕ ДЕЛАЛ НИЧЕГО (bigplan.md, пункт 45): он увеличивал
       * счётчик уровня, а лимиты `resources[*].max` пересчитывались только в одной ветке
       * инициализации тика, куда живая платформа не попадает никогда. Игрок платил кредиты
       * за строку «+50% к вместимости», а склад оставался прежним.
       *
       * Пересчёт идёт от ПАСПОРТНОГО лимита ресурса, а не от текущего значения: умножение
       * «текущий × 1.5» на каждом апгрейде дало бы экспоненту вместо обещанных +50% за
       * уровень и разъехалось бы с подписью в панели.
       */
      if (upgradeType === 'storage') {
        updatedPlatform.resources = platformStorageCaps(platform.resources, currentLevel + 1);
      }

      const newPlatforms = [...state.galaxies.platforms];
      newPlatforms[platformIndex] = updatedPlatform;
      
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(cost),
        },
        galaxies: {
          ...state.galaxies,
          platforms: newPlatforms,
        },
      };
    });
  },

  removePlatform: (platformId: string) => {
    set((state) => {
      const removed = state.galaxies.platforms.find((p) => p.id === platformId);
      if (!removed) {
        console.warn(`Platform ${platformId} not found`);
        return state;
      }

      /*
       * С платформой уходит всё, что на неё ссылалось (аудит 12.2026, п. 146). Раньше открытая
       * платформа оставалась «активной» после удаления, и на базе нельзя было ни строить, ни
       * выбирать клетки; корабли числились на защите пустоты, а её здания удорожали новые.
       */
      const platforms = state.galaxies.platforms.filter((p) => p.id !== platformId);
      const ships = releaseOrphanShips(state.fleet.ships, [...platforms, ...state.intergalacticLogistics.caravans]);
      return {
        galaxies: {
          ...state.galaxies,
          platforms,
          activePlatformId:
            state.galaxies.activePlatformId === platformId ? undefined : state.galaxies.activePlatformId,
        },
        buildings: uncountBuildings(state.buildings, countBuildings([removed.grid.tiles]), [
          state.grid.tiles,
          ...platforms.map((p) => p.grid.tiles),
        ]),
        ...(ships !== state.fleet.ships ? { fleet: { ...state.fleet, ships } } : {}),
      };
    });
  },

  toggleAutoTransport: () => {
    set((state) => ({
      galaxies: {
        ...state.galaxies,
        autoTransportEnabled: !state.galaxies.autoTransportEnabled,
      },
    }));
  },

  toggleAutoFuel: () => {
    set((state) => ({ galaxies: { ...state.galaxies, autoFuelEnabled: !state.galaxies.autoFuelEnabled } }));
  },

  buyFuel: (amount: number) => {
    set((state) => {
      const cost = D(amount * 10); // 10 кредитов за единицу топлива
      if (state.currency.credits.lt(cost)) {
        return state;
      }
      
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(cost),
        },
        galaxies: {
          ...state.galaxies,
          fuelReserve: state.galaxies.fuelReserve.add(amount),
        },
      };
    });
  },

  setActivePlatform: (platformId: string | null) => {
    set((state) => {
      if (platformId === null) {
        // Switch back to main base
        return {
          galaxies: {
            ...state.galaxies,
            activePlatformId: undefined,
          },
        };
      }
      
      const platform = state.galaxies.platforms.find(p => p.id === platformId);
      if (!platform) {
        console.warn(`Platform ${platformId} not found`);
        return state;
      }
      
      return {
        galaxies: {
          ...state.galaxies,
          activePlatformId: platformId,
        },
      };
    });
  },

  // Fleet system actions
  buildShip: (shipType: import('../core/gameTypes').ShipType) => {
    set((state) => {
      const def = SHIP_DEFINITIONS[shipType];
      const purse = payFromBase(purseOf(state), def.buildCost);
      if (!purse) return state;

      /*
       * Корабль встаёт В ОЧЕРЕДЬ, а не появляется мгновенно (bigplan.md, пункт 25).
       * `buildTime` лежал в каталоге кораблей с самого начала и не читался никем —
       * то есть время постройки было объявлено, но не существовало.
       *
       * Ресурсы списываются СЕЙЧАС, при постановке в очередь: иначе можно было бы
       * поставить сто кораблей бесплатно и ждать. Возврат — в cancelShipJob.
       *
       * Квест на первый корабль закрывается по ФАКТУ готовности (см. тик), а не по клику:
       * иначе он засчитывался бы за намерение.
       */
      const now = Date.now();
      return {
        ...pursePatch(state, purse),
        fleet: {
          ...state.fleet,
          buildQueue: [
            ...state.fleet.buildQueue,
            createJob({
              id: `shipjob_${now}_${Math.random().toString(36).slice(2, 11)}`,
              kind: 'ship',
              target: shipType,
              durationMs: def.buildTime,
              now,
            }),
          ],
        },
      };
    });
  },

  /**
   * Отмена постройки корабля с возвратом (bigplan.md, пункт 25).
   *
   * Без отмены ошибочный клик по дорогому кораблю замораживал бы ресурсы до конца
   * стройки — ровно та же причина, по которой отмена есть у зданий.
   *
   * Стоимость берётся из каталога, а не из сохранённой копии: она детерминирована по типу
   * корабля, и вторая копия тех же чисел означала бы второе место, где они могут разойтись.
   * Возврат обрезается по вместимости склада — как любой другой доход.
   */
  cancelShipJob: (jobId: string) => {
    set((state) => {
      const job = state.fleet.buildQueue.find((j) => j.id === jobId);
      if (!job) return state;

      const def = SHIP_DEFINITIONS[job.target as import('../core/gameTypes').ShipType];
      if (!def) {
        // Тип корабля исчез из каталога: работу всё равно убираем, иначе она вечная.
        return {
          fleet: { ...state.fleet, buildQueue: state.fleet.buildQueue.filter((j) => j.id !== jobId) },
        };
      }

      return {
        ...pursePatch(state, refundToBase(purseOf(state), def.buildCost)),
        fleet: { ...state.fleet, buildQueue: state.fleet.buildQueue.filter((j) => j.id !== jobId) },
      };
    });
  },

  upgradeShip: (shipId: string) => {
    set((state) => {
      const shipIndex = state.fleet.ships.findIndex(s => s.id === shipId);
      if (shipIndex === -1) return state;
      
      const ship = state.fleet.ships[shipIndex];
      const purse = payFromBase(purseOf(state), calculateShipUpgradeCost(ship.type, ship.upgradeLevel));
      if (!purse) return state;

      // Upgrade ship
      const newUpgradeLevel = ship.upgradeLevel + 1;
      const newStats = calculateShipStats(ship.type, ship.level, newUpgradeLevel);
      
      const updatedShip: import('../core/gameTypes').Ship = {
        ...ship,
        upgradeLevel: newUpgradeLevel,
        maxHp: newStats.maxHp,
        hp: ship.hp.mul(newStats.maxHp).div(ship.maxHp), // Scale current HP
        dps: newStats.dps,
        armor: newStats.armor,
      };
      
      const newShips = [...state.fleet.ships];
      newShips[shipIndex] = updatedShip;
      
      return {
        ...pursePatch(state, purse),
        fleet: {
          ...state.fleet,
          ships: newShips,
        },
      };
    });
  },

  assignShip: (shipId: string, targetId: string) => {
    set((state) => {
      const shipIndex = state.fleet.ships.findIndex(s => s.id === shipId);
      if (shipIndex === -1) return state;
      
      // «Без назначения» приходит пустой строкой: раньше корабль вставал «на защиту» ничего.
      const updatedShip = orderShip(state.fleet.ships[shipIndex], targetId, state.intergalacticLogistics.caravans);
      
      const newShips = [...state.fleet.ships];
      newShips[shipIndex] = updatedShip;
      
      return {
        fleet: {
          ...state.fleet,
          ships: newShips,
        },
      };
    });
  },

  repairShip: (shipId: string) => {
    set((state) => {
      const shipIndex = state.fleet.ships.findIndex(s => s.id === shipId);
      if (shipIndex === -1) return state;
      
      const ship = state.fleet.ships[shipIndex];
      
      // Та же цена, что на карточке корабля (bigplan 71, Б19).
      const purse = payFromBase(purseOf(state), shipRepairCost(ship));
      if (!purse) return state;

      // Чинится на месте и остаётся на своём посту: раньше ремонт молча снимал корабль с защиты.
      const updatedShip = fromDock({ ...ship, hp: ship.maxHp });
      
      const newShips = [...state.fleet.ships];
      newShips[shipIndex] = updatedShip;
      
      return {
        ...pursePatch(state, purse),
        fleet: {
          ...state.fleet,
          ships: newShips,
        },
      };
    });
  },

  scrapShip: (shipId: string) => {
    set((state) => {
      const shipIndex = state.fleet.ships.findIndex(s => s.id === shipId);
      if (shipIndex === -1) return state;
      
      const ship = state.fleet.ships[shipIndex];
      
      // Разбор отдаёт долю ресурсов постройки (её же называет окно подтверждения); кредиты — нет.
      const { credits: _credits, ...parts } = SHIP_DEFINITIONS[ship.type].buildCost;
      return {
        ...pursePatch(state, refundToBase(purseOf(state), scalePrice(parts, SHIP_SCRAP_REFUND_RATE))),
        fleet: {
          ...state.fleet,
          ships: state.fleet.ships.filter(s => s.id !== shipId),
        },
      };
    });
  },

  toggleAutoDefend: () => {
    set((state) => ({
      fleet: {
        ...state.fleet,
        autoDefend: !state.fleet.autoDefend,
      },
    }));
  },

  toggleAutoRetreat: () => {
    set((state) => ({
      fleet: { ...state.fleet, autoRetreat: state.fleet.autoRetreat === false },
    }));
  },

  /** Вывести корабль из боя в док, не дожидаясь порога. */
  retreatShip: (shipId: string) => {
    set((state) => {
      const ships = state.fleet.ships.map((s) => (s.id === shipId ? sendToDock(s) : s));
      return ships.some((s, i) => s !== state.fleet.ships[i]) ? { fleet: { ...state.fleet, ships } } : state;
    });
  },

  repairPlatform: (platformId: string, repairType: 'hull' | 'armor' | 'shield' | 'all') => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) return state;
      
      const platform = state.galaxies.platforms[platformIndex];
      
      // Сумма — та же, что на кнопке ремонта (bigplan 71, Б31).
      const totalCost = platformRepairCost(platform, repairType);
      const repairs = (part: 'hull' | 'armor' | 'shield') => repairType === part || repairType === 'all';

      // Check if player has enough credits
      if (state.currency.credits.lt(totalCost)) {
        console.warn('Not enough credits to repair platform');
        return state;
      }
      
      const updatedPlatforms = [...state.galaxies.platforms];
      updatedPlatforms[platformIndex] = {
        ...platform,
        hp: repairs('hull') ? D(platform.hp).max(D(platform.maxHp)) : D(platform.hp),
        armor: repairs('armor') ? D(platform.armor).max(D(platform.maxArmor)) : D(platform.armor),
        shieldHp: repairs('shield') ? D(platform.shieldHp).max(D(platform.shieldMaxHp)) : D(platform.shieldHp),
      };
      
      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(totalCost),
        },
        galaxies: {
          ...state.galaxies,
          platforms: updatedPlatforms,
        },
      };
    });
  },

  dismissLostPlatforms: () => {
    set((state) => ({ galaxies: { ...state.galaxies, lostPlatforms: [] } }));
  },

  /**
   * Применить админскую выдачу, присланную по realtime-каналу (bigplan.md, пункты 9 и 24).
   *
   * Сервер уже записал патч в сохранение; здесь мы прибавляем ту же дельту к состоянию
   * в памяти, чтобы автосохранение не перезаписало её нулями. Возвращает `false`, если
   * применять нечего или выдача с этим id уже применена.
   */
  applyAdminGrant: (grantId: string, deltas: Record<string, string>) => {
    // Дедупликация: одно и то же событие может прийти в две вкладки одного игрока,
    // и каждая начислила бы себе по разу.
    if (appliedGrantIds.has(grantId)) return false;

    const parsed = parseGrantDeltas(deltas);
    if (isEmptyGrant(parsed)) return false;

    appliedGrantIds.add(grantId);

    set((state) => {
      const nextCurrency = { ...state.currency };
      for (const [key, value] of Object.entries(parsed.currency)) {
        const field = key as 'credits' | 'researchPoints' | 'influence';
        // .max(0): дельта может быть отрицательной (админ отнимает), но в минус не уходим.
        nextCurrency[field] = nextCurrency[field].add(D(value)).max(D(0));
      }

      /*
       * Ресурсы прибавляем в базовый буфер: при загрузке syncResourcesFromBase перетирает
       * resources[*].amount значением из буфера, поэтому патчить только resources бессмысленно —
       * ровно та же причина, по которой это делает и сервер.
       */
      let buffers = state.grid.buffers;
      const nextResources = { ...state.resources };
      for (const [key, value] of Object.entries(parsed.resources)) {
        const rType = key as ResourceType;
        const res = nextResources[rType];
        if (!res) continue;
        const cur = getBuf(buffers, 'base', rType);
        const next = cur.add(D(value)).max(D(0)).min(stockCeiling(cur, res.max));
        buffers = setBuf(buffers, 'base', rType, next);
        nextResources[rType] = { ...res, amount: next };
      }

      return {
        currency: nextCurrency,
        resources: nextResources,
        grid: { ...state.grid, buffers },
      };
    });

    if (parsed.unknown.length > 0) {
      // Не молчим: расхождение формата с сервером означает, что часть выдачи не применена.
      console.warn('[grant] неизвестные поля в выдаче:', parsed.unknown.join(', '));
    }

    return true;
  },

  /**
   * ЗАБРАТЬ ОЧЕРЕДЬ АДМИНСКИХ ВЫДАЧ (bigplan.md, пункт 9).
   *
   * Вызывается после загрузки игры и по подсказке `admin.grant.pending` из realtime-канала.
   * Событие — не доставка, а всего лишь повод заглянуть: не дошло (закрытая вкладка, разрыв,
   * в кластере — другой воркер) — начисление заберётся при следующей загрузке.
   *
   * ПОРЯДОК ШАГОВ ВАЖЕН: применить -> СОХРАНИТЬ -> подтвердить.
   * ack закрывает строку на сервере навсегда. Подтвердить раньше записи значит потерять выдачу,
   * если вкладку закроют между этими шагами. Обратный риск (сохранили, но не подтвердили)
   * безобиден: id уже в сейве, и повторный забор отсечётся по persistedGrantIds.
   */
  drainPendingGrants: async () => {
    // Загрузка заменит состояние целиком: применённая сейчас дельта пропала бы вместе с ним.
    if (grantDrainInFlight || gameLoadInFlight) return;
    /*
     * Начисление идёт только в базу, которую можно записать: незагруженную заменит загрузка, а
     * вкладку с вопросом «партия открыта в другом месте» — тоже. Скрытая вкладка ждёт возвращения:
     * запись из неё сделала бы чужой версию той вкладки, где игрок сейчас играет.
     */
    const session = getSaveSession();
    if (!session.loaded || session.halt) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    grantDrainInFlight = true;
    try {
      const { grants: pending, done } = await fetchPendingGrants();
      // Начислено в сейв, пока игрока не было: оно уже в партии, но без слов запас вырос сам собой (bigplan 77).
      const seen = selectGrantsForSlot(done, getCurrentSlotId());
      for (const { deltas, outcome, note, source } of seen) {
        const message = grantMessage(describeGrant(parseGrantDeltas(deltas), outcome, resourceLabel), note, source);
        if (message) get().addNotification({ type: 'success', title: grantTitle(source), message });
      }
      if (seen.length > 0) void markGrantsSeen(seen.map((g) => g.grantId));
      if (pending.length === 0) return;

      /*
       * Выдача адресована конкретной партии. slotId === null — «в любую» (у игрока не было
       * текущего слота на момент выдачи). Чужие оставляем в очереди: переключится на тот слот —
       * тогда и начислим, а не подмешаем ресурсы не в ту игру.
       */
      const mine = selectGrantsForSlot(pending, getCurrentSlotId());
      if (mine.length === 0) return;

      const freshlyApplied: PendingGrant[] = [];
      for (const grant of mine) {
        const before = grantStock(get());
        if (!get().applyAdminGrant(grant.grantId, grant.deltas)) continue;
        freshlyApplied.push(grant);
        // Замер тут же: между применением и чтением ни один тик пройти не может.
        grantOutcomes.set(grant.grantId, measureGrant(parseGrantDeltas(grant.deltas), before, grantStock(get())));
      }

      if (freshlyApplied.length > 0) {
        const saved = await get().saveGame();
        if (!saved?.ok) {
          // Не подтверждаем: выдача останется в очереди и доедет следующим заходом.
          console.warn('[grant] выдача применена, но сейв не записан — подтверждение отложено');
        }

        // Награда за карту дня — своим сообщением: рядом с выдачей администратора она стала бы его подарком.
        for (const title of new Set(freshlyApplied.map((g) => grantTitle(g.source)))) {
          const same = freshlyApplied.filter((g) => grantTitle(g.source) === title);
          const summary = same
            .map((g) => grantMessage(describeGrant(parseGrantDeltas(g.deltas), grantOutcomes.get(g.grantId)!, resourceLabel), g.note, g.source))
            .filter(Boolean)
            .join(' ');
          const lossy = same.some((g) => grantOutcomes.get(g.grantId)!.clamped.length > 0);
          get().addNotification({
            type: lossy ? 'warning' : 'success',
            title,
            message: summary || 'Администратор проверил ваши запасы: менять было нечего.',
          });
        }
      }

      // Подтверждаем ТОЛЬКО то, что доехало до сейва (включая применённое в прошлый заход,
      // когда запись не удалась, — оно уже в сохранении и подтверждения ещё ждёт).
      const ackable = selectAckableGrants(mine, persistedGrantIds);
      if (ackable.length > 0) {
        await ackGrants(ackable, getSaveSession().saveId, {
          applied: ackable,
          grants: Object.fromEntries(
            ackable.flatMap((id) => {
              const outcome = grantOutcomes.get(id);
              return outcome ? [[id, outcome]] : [];
            }),
          ),
        });
        ackable.forEach((id) => grantOutcomes.delete(id));
      }
    } catch (e) {
      // Очередь переживёт: не подтверждённое начисление заберётся при следующем заходе.
      console.warn('[grant] не удалось забрать очередь выдач:', e);
    } finally {
      grantDrainInFlight = false;
    }
  },

  /**
   * Засчитать отсутствие с `since` до сейчас: начислить, списать и рассказать (offlineProgress.ts, bigplan 77).
   *
   * Двух вызывающих: `loadGame` и возвращение к вкладке (`resumeAfterAway`). Сколько игрока не было, решают они —
   * по часам сервера; здесь это уже готовый отрезок.
   *
   * СНАЧАЛА ОДИН НАСТОЯЩИЙ ШАГ. Он достраивает всё, чему пришёл срок, и записывает ставки в измеритель — те же, по
   * которым считают «Цепочки». Бусты на него снимаем: у «бесплатной энергии» спрос зданий — ноль, и вернуть его
   * по сроку было бы не из чего. Действие бустов расчёт отлучки накладывает сам, до их конца.
   *
   * НАЧИСЛЯЕТСЯ СРАЗУ И В БАЗОВЫЙ БУФЕР: `resources[*].amount` ближайший шаг перетирает.
   *
   * @returns есть о чём рассказать: показано окно, в «Журнале» запись
   */
  creditOfflineMining: (since: number, guildBoosts) => {
    const before = get();
    const now = Date.now();
    const awayMs = now - since;
    if (!(since > 0) || !(awayMs >= 1000)) return false;
    noteSimulated(awayClock, awayMs);

    const { activeBoosts } = before.signalInterception;
    const withBoosts = (list: typeof activeBoosts) =>
      set((s) => ({ signalInterception: { ...s.signalInterception, activeBoosts: list } }));
    resetOutputMeter(baseOutputMeter);
    if (activeBoosts.length > 0) withBoosts([]);
    try {
      get().tick(AWAY_MEASURE_STEP);
    } finally {
      if (activeBoosts.length > 0) withBoosts(activeBoosts);
    }

    const outcome = computeOfflineMining({
      before,
      after: get(),
      meter: baseOutputMeter,
      awayMs,
      now,
      calendarNow: trustedNow(awayClock, now),
      guildBoosts: guildBoosts ?? guildBoostsOf(before),
      ...(before.demons.active.night_shift
        ? { nightShift: { rentPerSecond: DEMON_BALANCE.NIGHT_SHIFT_ENERGY_PER_SECOND, efficiency: DEMON_BALANCE.NIGHT_SHIFT_EFFICIENCY } }
        : {}),
    });
    if (!outcome) return false;
    const { report } = outcome;
    const tell = isWorthTelling(report);
    const nameOf = (id: string) => before.buildings.find((b) => b.id === id)?.name ?? 'Здание';

    set((state) => {
      let buffers = state.grid.buffers;
      const resources = { ...state.resources };
      for (const key of Object.keys(outcome.delta) as ResourceType[]) {
        const res = resources[key];
        if (!res) continue;
        const cur = getBuf(buffers, 'base', key);
        const next = cur.add(outcome.delta[key]!).max(D(0)).min(stockCeiling(cur, res.max));
        buffers = setBuf(buffers, 'base', key, next);
        resources[key] = { ...res, amount: next };
      }
      const { energy: _energy, ...goods } = outcome.made;
      return {
        resources,
        grid: { ...state.grid, buffers },
        currency: { ...state.currency, influence: state.currency.influence.sub(outcome.influenceSpent).max(D(0)) },
        // База работала и без игрока: её выпуск — такой же произведённый (producedTotals.ts).
        stats: lifetimeStatsOf(state, {
          ...state.stats,
          lifetimeResourcesProduced: addProduced(state.stats.lifetimeResourcesProduced, goods),
        }),
        // Короткая отлучка окна не открывает, но и открытое не закрывает: его ещё не прочитали.
        ...(tell
          ? {
              offlineMining: report,
              galaxies: {
                ...state.galaxies,
                notifications: withAwayNotice(state.galaxies.notifications, before.galaxies.notifications, awayNotice(tellAway(report, nameOf)), now),
              },
            }
          : {}),
      };
    });
    return tell;
  },

  /*
   * Вкладка не считалась `gapMs` по часам компьютера. Сколько прошло на самом деле, скажет сервер (awayClock.ts),
   * а до тех пор база стоит: сроки уезжают вместе с часами. Начало сеанса — тоже, и уже насовсем: «Время в игре»
   * не должно считать сон ноутбука.
   */
  freezeTimers: (gapMs: number) =>
    set((s) => ({
      ...shiftTimers(s, gapMs),
      stats: { ...s.stats, currentSessionStart: s.stats.currentSessionStart > 0 ? s.stats.currentSessionStart + gapMs : 0 },
    })),

  /** База прожила `awayMs` без игрока: сроки подходят, доход начисляется. */
  passAway: (awayMs: number) => {
    set((s) => shiftTimers(s, -awayMs));
    return get().creditOfflineMining(Date.now() - awayMs);
  },

  /** Закрыть окно «С возвращением». Всё, о чём в нём сказано, уже на складе. */
  claimOfflineMining: () => set((s) => (s.offlineMining ? { offlineMining: null } : s)),

  /**
   * Одна реплика ИКАРа, если для неё пришло время (Scens/15, §2).
   *
   * ВЫЗЫВАЕТСЯ ИЗ ИГРОВОГО ЦИКЛА, А НЕ ИЗ `tick`. Это тот же запрет, что и у
   * completeMap и правил зданий: здесь свой `set`, и вызов из апдейтера `tick` был бы
   * вложенным `set` внутри `set` — внешний `return state` вернул бы снимок ДО него и
   * молча откатил бы и реплику, и всё, что тик успел начислить (bigplan, пункт 36).
   *
   * Выбор реплики — чистая функция в core/icarus: здесь только запись результата.
   */
  speakIcarus: () => {
    const state = get();
    const nowMs = Date.now();
    const verbosity = state.icarus.verbosity as IcarusVerbosity;

    // Реплики, которые объяснять уже нечего: помечаем сказанными МОЛЧА.
    const obsolete = obsoleteLines(state, state.icarus.said);
    // Состояние повторяемых реплик сменилось — их снова можно сказать (rearm в lines.ts).
    const rearmed = rearmedKeys(state, state.icarus.said);
    /*
     * Фрагменты архива (Scens/15, §2). Проверяются здесь же, а не своим таймером: условия
     * читают то же состояние, и второй проход по нему ради необязательного текста —
     * расточительство. В лог уходит только ОДНА строка-уведомление: сам текст ждёт в
     * журнале, потому что этот канал игрок вправе не читать.
     */
    const fragments = newArchiveFragments(state, state.icarus.archive);
    const selection = selectIcarusLine({
      state,
      said: state.icarus.said,
      nowMs,
      verbosity,
      lastSpokeAt: state.icarus.lastSpokeAt,
    });
    if (!selection && obsolete.length === 0 && rearmed.length === 0 && fragments.length === 0) return;

    set((s) => {
      const said = { ...s.icarus.said };
      for (const line of obsolete) said[line.id] = nowMs;
      for (const key of rearmed) said[key] = nowMs;

      let log = s.icarus.log;
      let lastSpokeAt = s.icarus.lastSpokeAt;
      if (selection) {
        const fresh = freshSubjects(selection.line, s, said);
        const text = selection.line.dynamicText?.(s, fresh) ?? selection.line.text;
        for (const key of saidKeys(selection.line, fresh)) said[key] = nowMs;
        // Лог обрезается: сейв слота и так пишется целиком при каждом автосохранении.
        const tile = selection.line.subjectsAreTiles ? fresh[0] : undefined;
        log = [...s.icarus.log, { id: selection.line.id, text, at: nowMs, ...(tile ? { tile } : {}) }].slice(-ICARUS_LOG_LIMIT);
        lastSpokeAt = nowMs;
      }

      if (fragments.length > 0) {
        log = [
          ...log,
          ...fragments.map((fragment) => ({
            id: `archive_notice_${fragment.id}`,
            text: `Восстановлен фрагмент архива: ${fragment.title}`,
            at: nowMs,
          })),
        ].slice(-ICARUS_LOG_LIMIT);
        lastSpokeAt = nowMs;
      }

      return {
        icarus: {
          ...s.icarus,
          said,
          log,
          lastSpokeAt,
          archive:
            fragments.length > 0
              ? [...s.icarus.archive, ...fragments.map((fragment) => fragment.id)]
              : s.icarus.archive,
        },
      };
    });
  },

  /**
   * Торговец: знакомство и обновление предложений (Scens/15, §4).
   *
   * ВЫЗЫВАЕТСЯ ИЗ ИГРОВОГО ЦИКЛА — как и speakIcarus, по правилу «побочки не из tick»:
   * здесь свой `set` и добавление реплик в лог.
   *
   * Условие знакомства — чистая функция shouldMeetTrader: сцена не должна зависеть от
   * того, где именно её проверяют.
   */
  updateNpcTrader: () => {
    const state = get();
    const now = Date.now();
    /*
     * Чего нет на карте — считаем ПО ФАКТУ разложенных клеток, а не по описанию карты:
     * стартовое поле генерируется до выбора карты, и maps.currentMapId в этот момент
     * указывает на другую. Ошибка в эту сторону дала бы торговца, который предлагает
     * нефть при работающей нефтяной вышке.
     */
    const absent = absentOnGrid(state.grid.deposits ?? {});
    if (absent.length === 0) return;

    if (!state.npcTrader.met) {
      /*
       * «Взялся за постройку, которой нужен отсутствующий ресурс» — читаем ВЫБРАННОЕ
       * здание, а не перехватываем клик: выбор уже лежит в состоянии, и отдельный хук в
       * selectBuild завёл бы второе место, где сцена может запуститься.
       */
      /*
       * Чем торговец берёт плату — первый кандидат, которого на складе хватает на сделку
       * (Scens/16, §1.5). Раньше это была ровно нефть, и игрок без нефтяной ветки не
       * встречал торговца никогда.
       */
      const wants = pickTraderWants((resource) => getBuf(state.grid.buffers, 'base', resource).toNumber());

      const selectedId = state.grid.selectedBuildId;
      const selected = selectedId ? state.buildings.find((b) => b.id === selectedId) : undefined;
      const selectedBuildingNeedsAbsent = selected
        ? Object.keys(selected.baseCost).some((res) => (absent as string[]).includes(res))
        : false;

      const ready = shouldMeetTrader({
        placedBuildings: Object.keys(state.grid.tiles).length,
        wantsInStock: wants ? getBuf(state.grid.buffers, 'base', wants).toNumber() : 0,
        selectedBuildingNeedsAbsent,
      });
      if (!ready) return;

      // Сцена: две реплики ИКАРа и предложение торговца. Одним набором, а не по одной —
      // это единая сцена, и разрывать её паузами канала нечего.
      const scene = [
        { id: 'trader_discovery', text: TRADER_LINES.discovery, speaker: undefined },
        { id: 'trader_signal', text: TRADER_LINES.signal(wants ?? TRADER_WANTS), speaker: undefined },
        { id: 'trader_offer', text: TRADER_LINES.offer(wants ?? TRADER_WANTS), speaker: TRADER_NAME },
      ];
      // До биржи он — единственный покупатель: говорим последней строкой и плашкой (bigplan 71).
      const onlyBuyer = !isSectionUnlocked('market', chapterPrestigeOf(state));
      if (onlyBuyer) scene.push({ id: 'trader_income', text: TRADER_LINES.income(), speaker: undefined });

      set((s) => ({
        npcTrader: {
          ...s.npcTrader,
          met: true,
          wants: wants ?? TRADER_WANTS,
          deals: [firstDeal(absent[0], wants ?? TRADER_WANTS)],
          refreshAt: now + DEAL_REFRESH_MS,
        },
        icarus: {
          ...s.icarus,
          log: [...s.icarus.log, ...scene.map((line) => ({ ...line, at: now }))].slice(
            -ICARUS_LOG_LIMIT,
          ),
          lastSpokeAt: now,
        },
        ...(onlyBuyer
          ? {
              galaxies: {
                ...s.galaxies,
                notifications: keepNotices([
                  {
                    id: `trader_met_${now}`, type: 'info' as const, title: 'На связи торговец',
                    message: TRADER_LINES.income(), section: 'trader' as const, timestamp: now, read: false,
                  },
                  ...s.galaxies.notifications,
                ]),
              },
            }
          : {}),
      }));
      return;
    }

    // Обучающая сделка не протухает: пока она не закрыта, обновлять нечего.
    if (!state.npcTrader.firstDealDone || now < state.npcTrader.refreshAt) return;

    set((s) => ({
      npcTrader: {
        ...s.npcTrader,
        deals: generateDeals(absent, s.npcTrader.wants ?? TRADER_WANTS),
        // Спрос на кредиты пополняется тем же окном, что и предложения (Scens/17, §4.2).
        demand: freshTraderDemand(),
        refreshAt: now + DEAL_REFRESH_MS,
      },
    }));
  },

  acceptTraderDeal: (dealId: string) => {
    const state = get();
    const deal = state.npcTrader.deals.find((d) => d.id === dealId);
    if (!deal) return;

    // Платим ИЗ БАЗОВОГО БУФЕРА, а не из resources: буфер — единственный владелец запаса,
    // а resources это его отражение (см. syncResourcesFromBase).
    const stock = getBuf(state.grid.buffers, 'base', deal.wants);
    if (stock.lt(D(deal.wantsAmount))) return;

    /*
     * Обмен не должен превращаться в тихую потерю. Ёмкость склада ограничена, и если
     * полученное в неё не влезает, честнее отказать заранее, чем принять нефть и срезать
     * привезённое ближайшим clampBaseBufferToCaps — игрок увидел бы, что заплатил за
     * половину груза, и не понял бы, почему.
     */
    const cap = state.resources[deal.gives]?.max ?? D(0);
    const already = getBuf(state.grid.buffers, 'base', deal.gives);
    if (already.add(D(deal.givesAmount)).gt(cap)) return;

    const now = Date.now();
    set((s) => {
      let buffers = setBuf(s.grid.buffers, 'base', deal.wants, stock.sub(D(deal.wantsAmount)));
      const has = getBuf(buffers, 'base', deal.gives);
      buffers = setBuf(buffers, 'base', deal.gives, has.add(D(deal.givesAmount)));
      // Страховка на случай, если ёмкость успела уменьшиться между проверкой и записью.
      buffers = clampBaseBufferToCaps(buffers, s.resources);

      const resources = syncResourcesFromBase({ ...s.resources }, buffers);

      const firstDealDone = s.npcTrader.firstDealDone || deal.tutorial === true;
      // После обучающей сделки торговец переходит на обычные цены — и говорит об этом.
      const closing = deal.tutorial
        ? [
            { id: 'trader_thanks', text: TRADER_LINES.thanks, speaker: TRADER_NAME, at: now },
            { id: 'trader_lesson', text: TRADER_LINES.lesson, at: now },
          ]
        : [];

      return {
        resources,
        grid: { ...s.grid, buffers },
        npcTrader: {
          ...s.npcTrader,
          firstDealDone,
          deals: deal.tutorial
            ? generateDeals(absentOnGrid(s.grid.deposits ?? {}), s.npcTrader.wants ?? TRADER_WANTS)
            : s.npcTrader.deals.filter((d) => d.id !== dealId),
          refreshAt: deal.tutorial ? now + DEAL_REFRESH_MS : s.npcTrader.refreshAt,
          // Обучающая сделка делает торговца «своим»: с этого момента он и покупает за кредиты.
          demand: deal.tutorial ? freshTraderDemand() : s.npcTrader.demand,
        },
        ...(closing.length > 0
          ? {
              icarus: {
                ...s.icarus,
                log: [...s.icarus.log, ...closing].slice(-ICARUS_LOG_LIMIT),
                lastSpokeAt: now,
              },
            }
          : {}),
      };
    });
  },

  /**
   * Сбыт торговцу за кредиты (Scens/17, §4.2). Как и обмен, платит ИЗ БАЗОВОГО БУФЕРА: буфер —
   * единственный владелец запаса. Продаётся всё, что есть, в пределах остатка спроса окна.
   */
  sellToTrader: (resource: ResourceType) => {
    set((s) => {
      if (!s.npcTrader.met || !s.npcTrader.firstDealDone) return s;
      const stock = getBuf(s.grid.buffers, 'base', resource);
      const left = s.npcTrader.demand?.[resource] ?? 0;
      const quote = quoteTraderSale(resource, stock.toNumber(), left);
      if (quote.amount <= 0) return s;

      const buffers = setBuf(s.grid.buffers, 'base', resource, stock.sub(D(quote.amount)).max(D(0)));
      return {
        resources: syncResourcesFromBase({ ...s.resources }, buffers),
        grid: { ...s.grid, buffers },
        currency: { ...s.currency, credits: s.currency.credits.add(D(quote.credits)) },
        npcTrader: {
          ...s.npcTrader,
          demand: { ...s.npcTrader.demand, [resource]: left - quote.amount },
        },
        // Продажа торговцу — тоже ручная продажа: мастерство Брокера (Scens/19, этап 5).
        stats: bumpMastery(s.stats, 'manualSales'),
      };
    });
  },

  setIcarusVerbosity: (verbosity: string) => {
    set((s) => (s.icarus.verbosity === verbosity ? s : { icarus: { ...s.icarus, verbosity } }));
  },

  setScenarioCollapsed: (collapsed: boolean) => {
    set((s) => (s.scenario.collapsed === collapsed ? s : { scenario: { ...s.scenario, collapsed } }));
  },

  startDailyRun: (day, seed) => {
    /*
     * КАРТА ДНЯ (Scens/19, этап 7). Новая партия на месте крушения с seed дня: raскладка та же,
     * что у всех. resetGame делает всё остальное (геометрия, финансы, расписание тика), а
     * mapRunPatch с seed заменяет случайные жилы общими. Вызывается в отдельном слоте — основной
     * сейв не трогается (см. DailyMapPanel).
     */
    const mapDef = getMapDefinition(STARTER_MAP_ID);
    if (!mapDef) return;
    // Настройки интерфейса — не преимущество в забеге: вторая попытка их не отбирает.
    const { uiPrefs } = get();
    get().resetGame();
    set((state) => ({
      ...mapRunPatch(state, STARTER_MAP_ID, mapDef, { keepEconomy: false, seed }),
      uiPrefs,
      daily: { day, seed, startedAt: Date.now(), submittedScore: null },
    }));
    // Календарь входа resetGame обнулил вместе с остальным, а заводит его только загрузка
    // страницы (App.tsx): без этого во второй попытке панель наград была бы пустой.
    get().checkAndUpdateDailyLogin();
  },

  startSandboxRun: () => {
    // Песочница отдельной игрой (bigplan 77): раньше попробовать её стоило забега. Разделы открыты сразу — шагов главы,
    // которые их открывают, песочница не засчитывает.
    const mapDef = getMapDefinition(SANDBOX_MAP_ID);
    if (!mapDef) return;
    get().resetGame();
    set((state) => ({
      ...mapRunPatch(state, SANDBOX_MAP_ID, mapDef, { keepEconomy: false }),
      scenario: { ...state.scenario, unlockedAll: true },
    }));
    get().checkAndUpdateDailyLogin();
  },

  markDailySubmitted: (score) => {
    set((s) => (s.daily.submittedScore !== null ? s : { daily: { ...s.daily, submittedScore: score } }));
  },

  dismissScenario: () => {
    /*
     * Разделов это не открывает (bigplan 73): одна кнопка «Открыть всё» и прятала цели, и снимала замок
     * первого забега, и новичок, убирая карточку с карты, терял оба ориентира разом. Запереть его в трёх
     * кнопках нельзя и так: цепочка идёт в тике без карточки, а от неё самой остаётся строка с целью.
     */
    set((s) => (s.scenario.dismissed ? s : { scenario: { ...s.scenario, dismissed: true } }));
  },

  unlockAllSections: () => {
    set((s) => (s.scenario.unlockedAll ? s : { scenario: { ...s.scenario, unlockedAll: true } }));
  },

  restoreScenario: () => {
    set((s) =>
      !s.scenario.dismissed && !s.scenario.collapsed
        ? s
        : { scenario: { ...s.scenario, dismissed: false, collapsed: false } },
    );
  },

  /**
   * Пер-слотовые настройки интерфейса (bigplan.md, пункт 30.2).
   *
   * Нормализация пинов живёт здесь, а не в вызывающем хуке: сейв — внешние данные,
   * и после ручной правки или старой версии в нём может оказаться что угодно.
   * Правила те же, что были в usePinnedResources: только известные ресурсы, без
   * дублей, энергия всегда, не больше лимита.
   *
   * Возвращаем ПРЕЖНЮЮ ссылку, если ничего не изменилось: настройки лежат в том же
   * сторе, что и тик, и лишняя новая ссылка означала бы перерисовку всех подписчиков.
   */
  setUiPrefs: (patch) => {
    set((state) => {
      const current = state.uiPrefs;

      let pinned = current.pinnedResources;
      if (patch.pinnedResources) {
        const next: ResourceType[] = [];
        for (const id of patch.pinnedResources) {
          if (typeof id !== 'string') continue;
          if (!(id in RESOURCE_LABEL)) continue;
          // Запас энергии стоит в первой строке шапки всегда: закреплённая, она занимала второе место (bigplan 73).
          if (id === 'energy') continue;
          if (next.includes(id as ResourceType)) continue;
          next.push(id as ResourceType);
        }
        pinned = next.slice(0, MAX_PINNED_RESOURCES);
      }

      const buildPanel = patch.buildPanel
        ? { ...current.buildPanel, ...patch.buildPanel }
        : current.buildPanel;
      const layout = patch.layout ? { ...current.layout, ...patch.layout } : current.layout;

      const imported =
        patch.accountPinsImported === undefined
          ? current.accountPinsImported
          : patch.accountPinsImported === true;

      const pinnedSame =
        pinned === current.pinnedResources ||
        (pinned.length === current.pinnedResources.length &&
          pinned.every((id, i) => id === current.pinnedResources[i]));
      const panelSame =
        buildPanel === current.buildPanel ||
        (buildPanel.onlyPositive === current.buildPanel.onlyPositive &&
          buildPanel.onlyAffordable === current.buildPanel.onlyAffordable &&
          buildPanel.onlyUnlocked === current.buildPanel.onlyUnlocked &&
          buildPanel.sortBy === current.buildPanel.sortBy &&
          buildPanel.category === current.buildPanel.category);
      const layoutSame =
        layout === current.layout ||
        (layout.icarusLogExpanded === current.layout.icarusLogExpanded &&
          layout.minimapOpen === current.layout.minimapOpen);

      if (pinnedSame && panelSame && layoutSame && imported === current.accountPinsImported) return state;

      return {
        uiPrefs: {
          pinnedResources: pinnedSame ? current.pinnedResources : pinned,
          accountPinsImported: imported,
          buildPanel: panelSame ? current.buildPanel : buildPanel,
          layout: layoutSame ? current.layout : layout,
        },
      };
    });
  },

  addNotification: (notification: Omit<import('../core/gameTypes').Notification, 'id' | 'timestamp' | 'read'>) => {
    set((state) => {
      const newNotification: import('../core/gameTypes').Notification = {
        ...notification,
        id: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        timestamp: Date.now(),
        read: false,
      };
      
      const notifications = keepNotices([newNotification, ...state.galaxies.notifications]);
      
      return {
        galaxies: {
          ...state.galaxies,
          notifications,
        },
      };
    });
  },

  clearNotifications: () => {
    set((state) => ({
      galaxies: {
        ...state.galaxies,
        notifications: [],
      },
    }));
  },

  // Intergalactic logistics actions
  sendCaravan: (fromId, toId, resources) => {
    set((state) => {
      const { intergalacticLogistics, galaxies } = state;
      
      // Determine source and destination galaxies
      let fromGalaxyId: import('../core/gameTypes').GalaxyId = 'galaxy_1_nebula_beginning';
      let toGalaxyId: import('../core/gameTypes').GalaxyId = 'galaxy_1_nebula_beginning';
      
      if (fromId !== 'main_base') {
        const platform = galaxies.platforms.find(p => p.id === fromId);
        if (platform) fromGalaxyId = platform.galaxyId;
      }
      
      if (toId !== 'main_base') {
        const platform = galaxies.platforms.find(p => p.id === toId);
        if (platform) toGalaxyId = platform.galaxyId;
      }
      
      // Calculate travel time based on distance and upgrades
      // Врата между Измерениями: рейс между галактиками — секунда.
      const viaGate = megastructureEffects(state.megastructures.built).instantCaravans;
      const travelTime = caravanSeconds(fromGalaxyId, toGalaxyId, intergalacticLogistics.upgrades.speed, viaGate);
      
      // Отрицательный груз прибавлялся бы к складу отправителя, а топливо — к резерву.
      if (Object.values(resources).some((amount) => amount && !amount.gte(0))) return state;

      // Calculate fuel cost
      let totalCargo = D(0);
      Object.values(resources).forEach(amount => {
        if (amount) totalCargo = totalCargo.plus(amount);
      });
      // «Вместимость» каравана (п. 148). Панель обрезает груз до отправки, это — последний рубеж.
      if (overCapacity(totalCargo, intergalacticLogistics.upgrades.capacity)) return state;
      // «Межгалактическая торговля дешевле на 25%» (trade_routes) удешевляет только
      // межгалактические рейсы: внутри одной галактики скидке нечего удешевлять.
      const isIntergalactic = fromGalaxyId !== toGalaxyId;
      const tradeRouteDiscount = isIntergalactic
        ? aggregatePolicyEffects(state.politics.activePolicies).specials.interTradeCost
        : 1;
      const fuelCost = totalCargo
        .mul(0.01)
        .mul(isIntergalactic ? 3 : 1)
        .mul(D(tradeRouteDiscount));
      
      /*
       * ТОПЛИВО КАРАВАНА (bigplan.md, пункт 45).
       *
       * Раньше караван принимал только `liquid_fuel`/`gasoline` со склада базы. На картах без
       * нефтяной жилы (например, «Бесплодная Луна») их негде взять: спот-рынок торгует
       * четырьмя базовыми ресурсами, а глобальная биржа — это другие игроки. Платформа
       * строилась, добывала и оставалась отрезанной навсегда.
       *
       * Теперь и караван, и авто-транспорт жгут ОДНО топливо: резерв (покупается за кредиты)
       * плюс жидкое топливо и бензин со склада. Правило одно на всю игру — см.
       * core/systems/transportFuel.ts.
       */
      const fuelBefore = {
        reserve: D(galaxies.fuelReserve),
        liquidFuel: getBuf(state.grid.buffers, 'base', 'liquid_fuel'),
        gasoline: getBuf(state.grid.buffers, 'base', 'gasoline'),
      };
      const fuelPayment = payTransportFuel(fuelBefore, fuelCost);

      if (!fuelPayment.paid) {
        console.warn('Not enough fuel for caravan');
        return state;
      }

      // Check if source has enough resources BEFORE deducting
      if (fromId === 'main_base') {
        for (const [resType, amount] of Object.entries(resources)) {
          if (amount) {
            // Источник правды по складу базы — буфер, а не resources[*].amount (см. ниже).
            const available = getBuf(state.grid.buffers, 'base', resType as ResourceType);
            if (available.lt(amount)) {
              console.warn(`Not enough ${resType} for caravan`);
              return state;
            }
          }
        }
      } else {
        const sourcePlatform = galaxies.platforms.find(p => p.id === fromId);
        if (!sourcePlatform) {
          console.warn('Source platform not found');
          return state;
        }
        for (const [resType, amount] of Object.entries(resources)) {
          if (amount) {
            const available = sourcePlatform.resources[resType as import('../core/gameTypes').ResourceType]?.amount || D(0);
            if (available.lt(amount)) {
              console.warn(`Not enough ${resType} on platform for caravan`);
              return state;
            }
          }
        }
      }
      
      /*
       * СПИСАНИЕ ИДЁТ ЧЕРЕЗ БУФЕР БАЗЫ, а не через `resources[*].amount`.
       *
       * Тот же дефект, что был найден в улучшении зданий: `syncResourcesFromBase` при
       * загрузке перетирает `amount` значением из `grid.buffers.base`. Караван списывал
       * только `amount` — и после перезагрузки и груз, и топливо оказывались на месте, а
       * караван всё равно доезжал. Буфер и есть склад.
       */
      let nextBuffers = state.grid.buffers;
      nextBuffers = setBuf(nextBuffers, 'base', 'liquid_fuel', fuelPayment.next.liquidFuel);
      nextBuffers = setBuf(nextBuffers, 'base', 'gasoline', fuelPayment.next.gasoline);

      // Create a copy of galaxies to avoid mutation
      const newGalaxies = {
        ...galaxies,
        platforms: [...galaxies.platforms],
        fuelReserve: fuelPayment.next.reserve,
      };

      // Deduct resources from source
      if (fromId === 'main_base') {
        Object.entries(resources).forEach(([resType, amount]) => {
          if (!amount) return;
          const rType = resType as ResourceType;
          nextBuffers = setBuf(nextBuffers, 'base', rType, getBuf(nextBuffers, 'base', rType).sub(amount).max(D(0)));
        });
      } else {
        // Deduct from platform
        const platformIndex = newGalaxies.platforms.findIndex(p => p.id === fromId);
        if (platformIndex >= 0) {
          const platform = { ...newGalaxies.platforms[platformIndex] };
          const updatedPlatformResources = { ...platform.resources };
          
          Object.entries(resources).forEach(([resType, amount]) => {
            if (amount && updatedPlatformResources[resType as import('../core/gameTypes').ResourceType]) {
              updatedPlatformResources[resType as import('../core/gameTypes').ResourceType] = {
                ...updatedPlatformResources[resType as import('../core/gameTypes').ResourceType]!,
                amount: updatedPlatformResources[resType as import('../core/gameTypes').ResourceType]!.amount.minus(amount),
              };
            }
          });
          
          platform.resources = updatedPlatformResources;
          newGalaxies.platforms[platformIndex] = platform;
        }
      }
      
      // Create new caravan
      const now = Date.now();
      const hull = D(caravanHull(intergalacticLogistics.upgrades.defense));
      const newCaravan: import('../core/gameTypes').Caravan = {
        id: `caravan_${now}_${Math.random().toString(36).substr(2, 9)}`,
        fromId,
        toId,
        fromGalaxyId,
        toGalaxyId,
        cargo: resources,
        status: 'traveling',
        progress: 0,
        departureTime: now,
        arrivalTime: now + travelTime * 1000,
        fuelCost,
        fuelPaid: fuelCost,
        riskLevel: routeRisk(fromGalaxyId, toGalaxyId),
        defense: hull,
        maxDefense: hull,
      };
      
      return {
        ...state,
        resources: syncResourcesFromBase({ ...state.resources }, nextBuffers),
        grid: { ...state.grid, buffers: nextBuffers },
        galaxies: newGalaxies,
        intergalacticLogistics: {
          ...intergalacticLogistics,
          caravans: [...intergalacticLogistics.caravans, newCaravan],
          ...rememberTrip(intergalacticLogistics, { fromId, toId, cargo: resources }),
        },
      };
    });
  },

  upgradeCaravanSystem: (upgradeType) => {
    set((state) => {
      const { intergalacticLogistics, currency } = state;
      const currentLevel = intergalacticLogistics.upgrades[upgradeType];
      
      const cost = D(caravanUpgradeCost(upgradeType, currentLevel));
      
      if (currency.credits.lt(cost)) {
        console.warn('Not enough credits for upgrade');
        return state;
      }
      
      return {
        ...state,
        currency: {
          ...currency,
          credits: currency.credits.minus(cost),
        },
        intergalacticLogistics: {
          ...intergalacticLogistics,
          upgrades: {
            ...intergalacticLogistics.upgrades,
            [upgradeType]: currentLevel + 1,
          },
        },
      };
    });
  },

  // Building level system (Фаза 8.5)
  upgradeBuildingAt: (coord) => {
    if (refuseUpgrade(get(), coord)) return;
    set((state) => queueUpgrade(state, coord, 1));
  },

  upgradeBuildingsAt: (coords, steps) => {
    set((state) => queueUpgrades(state, coords, steps));
  },

  downgradeBuildingAt: (coord) => {
    set((state) => {
      const target = activeGridOf(state);
      const { kind, grid } = target;
      const k = keyOf(coord);
      const building = state.buildings.find((b) => b.id === grid.tiles[k]);
      const level = grid.tileLevels?.[k] ?? 1;
      if (!building || level <= 1) return state;
      /*
       * Пока на клетке идёт работа, понижать нельзя: улучшение поднимет уровень до своего
       * targetLevel в любом случае, и возврат за понижение был бы чистой прибылью (п. 38).
       */
      if (grid.tileJobs?.[k]) return state;

      const { refund, paidLeft } = downgradeRefund(building, level, DOWNGRADE_REFUND_RATE.get(), grid.tileUpgradeCredits?.[k]);
      const purse = refundToBase(purseOf(state), refund);
      const tileLevels = { ...(grid.tileLevels ?? {}), [k]: level - 1 };
      const capsMult = baseCapsMultiplier(state);

      return {
        // ФАЗА 8.5: пониженный склад держит меньше — вместимость пересчитываем сразу.
        resources: recomputeCaps(purse.resources, state.buildings, capsMult, kind === 'base' ? { ...state.grid, tileLevels } : state.grid),
        currency: { ...state.currency, credits: purse.credits },
        ...patchActiveGrid(
          state,
          target,
          { tileLevels, tileUpgradeCredits: withPaidCredits(grid.tileUpgradeCredits, k, paidLeft) },
          purse.buffers,
        ),
      };
    });
  },

  upgradeBuildingById: (_buildingId, _instanceId) => {
    // For future implementation if needed (for buildings not on grid)
    console.warn('upgradeBuildingById not yet implemented');
  },

  downgradeBuildingById: (_buildingId, _instanceId) => {
    // For future implementation if needed (for buildings not on grid)
    console.warn('downgradeBuildingById not yet implemented');
  },

  // Максимальное улучшение здания
  maxUpgradeBuildingAt: (coord: import('../core/gameTypes').GridCoord) => {
    if (refuseUpgrade(get(), coord)) return;
    set((state) => queueUpgrade(state, coord, MAX_BUILDING_LEVEL));
  },

  resetGame: () => {
    const now = Date.now();

    /*
     * Расписание медленных подсистем — с чистого листа (bigplan.md, пункт 22). Иначе новая
     * игра унаследовала бы накопленное время предыдущей и первый же тик прогнал бы всё
     * разом по чужому dt.
     */
    resetTickSchedule();
    resetBuildingRuleCache();
    // Политик, артефактов и галактик в новой партии нет, а эти множители живут рядом со стором.
    setEnergyStorageMult(1);
    setUpgradeCostMult(1);

    /*
     * Финансы живут в отдельном сторе, и resetGame их не трогал — новая игра начиналась
     * с кредитами, долгом и портфелем предыдущей партии.
     */
    resetFinanceState();

    // Каталог и стартовые числа — с правками администратора: loadGame ждёт их до сброса.
    const catalog = getTunedBuildingCatalog();
    const capsMult = computeCapsMultiplier(INITIAL_RESEARCH.levels);
    let resources = recomputeCaps({ ...INITIAL_RESOURCES }, catalog, capsMult, { tiles: {} });
    const buffers = clampBaseBufferToCaps(startingBaseBuffers(), resources);
    resources = syncResourcesFromBase(resources, buffers);

    // Создаём полностью новый grid с чистыми tiles
    const freshDeposits = generateDeposits(DEFAULT_GRID.width, DEFAULT_GRID.height, {
      types: STARTER_MAP_DEPOSITS,
    });
    const freshGrid = {
      ...DEFAULT_GRID,
      tiles: {} as Record<string, string>,
      deposits: freshDeposits.deposits,
      // Новая партия — новые запасы: иначе выработанные жилы прошлой игры остались бы руинами.
      depositReserves: freshDeposits.reserves,
      buffers,
      tileLevels: {} as Record<string, number>,
      tileEvolutionLevels: {} as Record<string, number>,
      tileDisabled: {} as Record<string, boolean>,
      // Незавершённые стройки предыдущей партии не должны переезжать в новую игру.
      // DEFAULT_GRID поля tileJobs не объявляет, поэтому тип берём из GridState.
      tileJobs: {} as NonNullable<import('../core/gameTypes').GridState['tileJobs']>,
      activeTransports: [] as typeof DEFAULT_GRID.activeTransports,
      selected: null,
      selectedBuildId: null,
      highlightedBuildingId: null,
      marketPolicy: {} as typeof DEFAULT_GRID.marketPolicy,
    };

    set({
      resources,
      buildings: catalog,
      currency: startingCurrency(),
      market: {
        ...INITIAL_MARKET,
        prices: baseMarketPricesSnapshot(),
        nextUpdateAt: now + MARKET_UPDATE_SECONDS.get() * 1000,
      },
      combat: {
        ...INITIAL_COMBAT,
        baseHp: BASE_MAX_HP.dec(),
        baseMaxHp: BASE_MAX_HP.dec(),
        enemies: [],
        // Первая волна новой партии — с отсрочкой (Scens/18, §4), а не через минуту.
        nextWaveAt: now + firstWaveDelaySeconds(true) * 1000,
        waveEndsAt: 0,
        nextSpawnAt: 0,
      },
      grid: freshGrid,
      research: INITIAL_RESEARCH,
      demons: INITIAL_DEMONS,
      meta: INITIAL_META,
      expedition: INITIAL_EXPEDITION,
      nanoSwarm: INITIAL_NANO_SWARM,
      ship: INITIAL_SHIP,
      starChart: INITIAL_STAR_CHART,
      aegis: INITIAL_AEGIS,
      productionMatrix: INITIAL_PRODUCTION_MATRIX,
      politics: INITIAL_POLITICS,
      galaxies: INITIAL_GALAXIES,
      fleet: INITIAL_FLEET,
      pollution: INITIAL_POLLUTION,
      intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
      randomEvents: freshRandomEvents(now),
      achievements: INITIAL_ACHIEVEMENTS,
      /*
       * Надстройка над забегами — тоже часть партии. Раньше resetGame её не трогал, и новая
       * партия в той же вкладке начиналась со стартовых бонусов, скидок и открытой биржи
       * прежней (аудит 12.2026, п. 66): «Ещё попытка» на карте дня шла не на равных.
       */
      megastructures: INITIAL_MEGASTRUCTURES,
      endgame: INITIAL_ENDGAME,
      prestige: INITIAL_PRESTIGE,
      ascension: INITIAL_ASCENSION,
      repeatableResearch: INITIAL_REPEATABLE_RESEARCH,
      proceduralGalaxies: INITIAL_PROCEDURAL_GALAXIES,
      artifacts: INITIAL_ARTIFACTS,
      // Сроки — от начала партии, а не от загрузки страницы: INITIAL_* посчитаны вместе с модулем.
      retention: {
        ...INITIAL_RETENTION,
        timeBasedRewards: { ...INITIAL_RETENTION.timeBasedRewards, lastCollectionTime: now },
      },
      signalInterception: { ...INITIAL_SIGNAL_INTERCEPTION, nextSignalAt: now + 3 * 60 * 1000 },
      uiPrefs: structuredClone(INITIAL_UI_PREFS),
      energyProduction: D(0),
      energyConsumption: D(0),
      energyDemonRent: D(0),
      energyOther: D(0),
      energyFlow: EMPTY_ENERGY_FLOW,
      energySupportShare: newRunSupportShare(),
      energyEfficiency: 1.0,
      culture: INITIAL_CULTURE,
      maps: INITIAL_MAPS,
      quests: {
        activeQuests: [...STARTER_QUESTS],
        completedQuests: [],
      },
      /*
       * Статистику сбрасываем вместе с достижениями. Раньше resetGame её не трогал: новая игра
       * начиналась с накопленными убийствами, контрактами и караванами предыдущей партии — и
       * достижения, только что сброшенные строкой выше, тут же выдавались снова.
       */
      stats: { ...INITIAL_PLAYER_STATS, sessionsCount: 1, currentSessionStart: now },
      // Новая игра — новый сценарий: цели вроде «постройте склад» снова актуальны.
      scenario: { ...INITIAL_SCENARIO },
  daily: { ...INITIAL_DAILY },
  icarus: { ...INITIAL_ICARUS, said: {}, log: [], archive: [] },
  npcTrader: { ...INITIAL_NPC_TRADER, deals: [] },
      // Непринятая офлайн-добыча принадлежала прошлой партии — в новую она не переезжает.
      offlineMining: null,
      lastTick: now,
    });
  },

  // =======================================
  // Фаза 8.6: Random Events System
  // =======================================
  
  resolveEvent: (eventId, _choiceId) => {
    set((state) => {
      const event = state.randomEvents.activeEvents.find(e => e.id === eventId);
      if (!event || event.status !== 'pending') return state;
      
      // Применяем эффекты события
      const { state: updatedState, note } = applyEventEffects(state, event);
      
      // Обновляем статус события
      const updatedEvents = state.randomEvents.activeEvents.map(e =>
        e.id === eventId ? { ...e, status: 'resolved' as const } : e
      );
      
      const eventHistory = recordEvents(state.randomEvents.eventHistory, {
        type: event.type,
        timestamp: Date.now(),
        title: event.title,
        details: eventText(event, note),
      });

      const nextStats = lifetimeStatsOf(state, countEvent(state.stats, event));

      return {
        ...updatedState,
        randomEvents: {
          ...updatedState.randomEvents,
          activeEvents: updatedEvents.filter(e => e.status !== 'resolved'),
          eventHistory,
        },
        ...(nextStats !== state.stats ? { stats: nextStats } : {}),
      };
    });
  },
  
  
  toggleRandomEvents: () => {
    set((state) => ({
      randomEvents: {
        ...state.randomEvents,
        eventsEnabled: !state.randomEvents.eventsEnabled,
      },
    }));
  },

  // Фаза 8.7: Система достижений
  unlockAchievement: (achievementId: string) => {
    get().unlockAchievements([achievementId]);
  },

  /**
   * Выдать сразу несколько достижений одним обновлением состояния (bigplan.md, пункт 27).
   *
   * Раньше checkAchievements вызывал unlockAchievement в цикле по 50+ достижениям: каждое
   * давало отдельный set(), причём из УСТАРЕВШЕГО снимка state, полученного до первого из них.
   * При одновременной выдаче нескольких (например, после долгого оффлайна) каждое следующее
   * считало награды от старого currency и перетирало предыдущие начисления.
   */
  unlockAchievements: (achievementIds: string[]) => {
    // Песочница достижений не засчитывает (SANDBOX_RULES, bigplan 73): отметка пережила бы выход из неё,
    // а заработана она при выпуске ×10. Счётчики, по которым они открываются, держит lifetimeStatsOf.
    if (achievementIds.length === 0 || isSandboxMap(get().maps.currentMapId)) return;

    set((state) => {
      const now = Date.now();

      // Свежая проверка: между сбором списка и этим set достижение могло уже открыться.
      const fresh = achievementIds.filter((id) => !state.achievements.unlocked[id]);
      if (fresh.length === 0) return state;

      const newUnlocked = { ...state.achievements.unlocked };
      const newRecentlyUnlocked = [...state.achievements.recentlyUnlocked];
      const newCurrency = { ...state.currency };
      const notifications: import('../core/gameTypes').Notification[] = [
        ...state.galaxies.notifications,
      ];

      for (const achievementId of fresh) {
        newUnlocked[achievementId] = now;
        newRecentlyUnlocked.push({ achievementId, unlockedAt: now });

        // Apply achievement rewards
        const achievement = getAchievementById(achievementId);
        if (achievement?.reward) {
          if (achievement.reward.credits) {
            newCurrency.credits = newCurrency.credits.add(achievement.reward.credits);
          }
          if (achievement.reward.researchPoints) {
            newCurrency.researchPoints = newCurrency.researchPoints.add(achievement.reward.researchPoints);
          }
          if (achievement.reward.influence) {
            newCurrency.influence = newCurrency.influence.add(achievement.reward.influence);
          }
        }

        // Уведомления лежат от новых к старым, как в тике: приписанное в конец считалось самым
        // старым, а обрезка с конца выбрасывала при этом самые свежие (аудит 12.2026, п. 193).
        notifications.unshift({
          id: `achievement_${achievementId}_${now}`,
          type: 'success' as const,
          title: `🎉 ${achievement?.name || achievementId}`,
          // Тысячи очков и влияние приходили без единого слова (bigplan 73).
          message: `Достижение открыто${achievement?.reward ? `. Награда: ${rewardLabel(achievement.reward)}` : ''}`,
          timestamp: now,
          read: false,
        });
      }

      return {
        achievements: {
          ...state.achievements,
          unlocked: newUnlocked,
          recentlyUnlocked: newRecentlyUnlocked,
        },
        currency: newCurrency,
        galaxies: {
          ...state.galaxies,
          // Список уведомлений ограничен, как и в тике: иначе пачка достижений после
          // оффлайна вытеснит всё остальное и будет расти без предела.
          notifications: keepNotices(notifications),
        },
      };
    });
  },

  // === ФАЗА 9: МЕГАСТРУКТУРЫ И ЭНДГЕЙМ ===

  // Внести часть цены (аудит 12.2026, п. 44). Внесено всё — стройка начинается этим же действием.
  fundMegastructure: (megastructureId, want) => {
    set((state) => {
      if (!canFundMegastructure(megastructureId, megastructureGateOf(state, megastructureId)).ok) return state;

      const funds = state.megastructures.funds[megastructureId];
      const purse = purseOf(state);
      const payment = planContribution(megastructureId, funds, (key) => megastructureStock(state, key), want);
      if (Object.keys(payment).length === 0) return state;

      const { researchPoints = D(0), influence = D(0), ...price } = payment;
      const paid = payFromBase(purse, price);
      if (!paid) return state;

      const patch = pursePatch(state, paid);
      const next = {
        ...patch,
        // Очки исследований и влияние в кассу базы не входят: у них нет склада.
        currency: {
          ...patch.currency,
          researchPoints: state.currency.researchPoints.sub(researchPoints),
          influence: state.currency.influence.sub(influence),
        },
        megastructures: {
          ...state.megastructures,
          funds: { ...state.megastructures.funds, [megastructureId]: addFunds(funds, payment) },
        },
      };
      return isFullyFunded(megastructureId, next.megastructures.funds[megastructureId])
        ? { ...next, ...megastructureStartPatch({ ...state, ...next }, megastructureId) }
        : next;
    });
  },

  // Забрать взносы — ровно внесённое, тем же путём, что и остальные возвраты (касса базы).
  withdrawMegastructureFunds: (megastructureId) => {
    set((state) => {
      const funds = state.megastructures.funds[megastructureId];
      // Во время стройки взносы заняты: сначала отмена.
      if (!funds || state.megastructures.constructionQueue.some((job) => job.megastructureId === megastructureId)) {
        return state;
      }
      const { back, stay } = withdrawalOf(megastructureId, state);
      const { researchPoints = D(0), influence = D(0), ...refund } = back;
      const patch = pursePatch(state, refundToBase(purseOf(state), refund));
      const { [megastructureId]: _withdrawn, ...otherFunds } = state.megastructures.funds;
      const left = Object.keys(stay).length > 0;
      const now = Date.now();
      return {
        ...patch,
        currency: {
          ...patch.currency,
          researchPoints: state.currency.researchPoints.add(researchPoints),
          influence: state.currency.influence.add(influence),
        },
        megastructures: {
          ...state.megastructures,
          funds: left ? { ...otherFunds, [megastructureId]: stay } : otherFunds,
        },
        galaxies: left
          ? {
              ...state.galaxies,
              notifications: [
                ...state.galaxies.notifications,
                {
                  id: `megastructure_refund_${megastructureId}_${now}`,
                  type: 'warning' as const,
                  title: 'Вернулись не все взносы',
                  message: `${MEGASTRUCTURES[megastructureId].name}: на складе нет места, остаток лежит во взносах. Освободите склад и заберите ещё раз.`,
                  timestamp: now,
                  read: false,
                },
              ],
            }
          : state.galaxies,
      };
    });
  },

  // Начать стройку, когда всё уже внесено: цену снизили в редакторе или стройку отменяли.
  startMegastructure: (megastructureId: MegastructureId) => {
    set((state) =>
      canStartMegastructure(megastructureId, megastructureGateOf(state, megastructureId))
        ? megastructureStartPatch(state, megastructureId)
        : state,
    );
  },

  /*
   * Остановить стройку. Взносы остаются внесёнными — отсюда их можно забрать или начать заново.
   * Без записи о взносах (стройка из старого сейва, оплаченная целиком) отмена сожгла бы всё
   * уплаченное, поэтому там её нет.
   */
  cancelMegastructure: (megastructureId) => {
    set((state) => {
      const { funds, constructionQueue } = state.megastructures;
      if (!hasFunds(funds[megastructureId])) return state;
      const rest = constructionQueue.filter((job) => job.megastructureId !== megastructureId);
      if (rest.length === constructionQueue.length) return state;
      return { megastructures: { ...state.megastructures, constructionQueue: rest } };
    });
  },

  // Включить/выключить мегаструктуру
  toggleMegastructure: (megastructureId: MegastructureId, active: boolean) => {
    set((state) => {
      const built = state.megastructures.built[megastructureId];
      if (!built) return state;

      const newBuilt = {
        ...state.megastructures.built,
        [megastructureId]: {
          ...built,
          active,
        },
      };

      return {
        megastructures: {
          ...state.megastructures,
          built: newBuilt,
        },
      };
    });
  },

  // Проверить требования для концовки
  checkEndingRequirements: (endingId: EndingId) => {
    set((state) => {
      /*
       * Сборка состояния переехала в endingCheckStateFrom (constants/megastructures.ts):
       * те же данные нужны панели концовок, а она собирала их по-своему и с нулями.
       * Здесь раньше были захардкожены `[]` и `0`, из-за чего «Император» и «Освободитель»
       * были математически недостижимы.
       */
      const result = checkEndingRequirements(endingId, endingCheckStateFrom(state));

      // Обновить прогресс концовки
      const newProgress = {
        ...state.endgame.currentEndingProgress,
        [endingId]: result.progress,
      };

      return {
        endgame: {
          ...state.endgame,
          currentEndingProgress: newProgress,
        },
      };
    });
  },

  // Достичь концовки
  achieveEnding: (endingId: EndingId) => {
    set((state) => {
      const endingData = GAME_ENDINGS[endingId];
      // Достигнутая концовка не повторяется: второй клик снова показывал сцену и слал уведомление (bigplan 71).
      if (!endingData || state.endgame.endings[endingId]?.unlocked) return state;

      // Проверить, выполнены ли требования
      /*
       * Сборка состояния переехала в endingCheckStateFrom (constants/megastructures.ts):
       * те же данные нужны панели концовок, а она собирала их по-своему и с нулями.
       * Здесь раньше были захардкожены `[]` и `0`, из-за чего «Император» и «Освободитель»
       * были математически недостижимы.
       */
      const result = checkEndingRequirements(endingId, endingCheckStateFrom(state));

      if (!result.met) {
        // Показать недостающие требования
        const notifications: import('../core/gameTypes').Notification[] = [
          ...state.galaxies.notifications,
          {
            id: `ending_requirements_${endingId}_${Date.now()}`,
            type: 'warning' as const,
            title: `Недостающие требования`,
            message: `${result.missingRequirements.join(', ')}`,
            timestamp: Date.now(),
            read: false,
          },
        ];

        return {
          galaxies: {
            ...state.galaxies,
            notifications,
          },
        };
      }

      // Разблокировать концовку
      const now = Date.now();
      const newEnding: import('../core/gameTypes').GameEnding = {
        ...endingData,
        unlocked: true,
        achievedAt: now,
      };

      const newEndings = {
        ...state.endgame.endings,
        [endingId]: newEnding,
      };

      // Уведомление о победе
      const notifications: import('../core/gameTypes').Notification[] = [
        ...state.galaxies.notifications,
        {
          id: `ending_achieved_${endingId}_${now}`,
          type: 'success' as const,
          title: `🎉 КОНЦОВКА ДОСТИГНУТА!`,
          message: `«${endingData.name}». Игра продолжается, а награда — на вкладке «Концовки».`,
          link: { to: 'megastructures' as const, tab: 'endings' as const },
          timestamp: now,
          read: false,
        },
      ];

      return {
        endgame: {
          ...state.endgame,
          endings: newEndings,
          victoryAchieved: true,
          victoryEndingId: endingId,
          // Сцена концовки (Scens/16, §6): модалка читает это поле и гасит его по «Продолжить».
          pendingScene: endingId,
        },
        /*
         * В пожизненный список — сразу, а не при следующем престиже: награда тира 4 и счётчик
         * «Концовок» в панели престижа читают его, и до престижа концовки там «не было».
         */
        prestige: state.prestige.stats.endingsAchieved.includes(endingId)
          ? state.prestige
          : {
              ...state.prestige,
              stats: {
                ...state.prestige.stats,
                endingsAchieved: [...state.prestige.stats.endingsAchieved, endingId],
              },
            },
        galaxies: {
          ...state.galaxies,
          notifications,
        },
      };
    });
  },

  /**
   * Купить квантовый чертёж (Scens/18, §6). Проверка — чистая blueprintPurchaseBlock: те же
   * причины, что видит панель. Чертежи живут в prestige и переживают престиж вместе с улучшениями.
   */
  buyBlueprint: (blueprintId: string) => {
    set((state) => {
      const bp = getBlueprint(blueprintId);
      if (!bp) return state;
      if (blueprintPurchaseBlock(bp, state, chapterPrestigeOf(state)) !== null) return state;
      return {
        prestige: {
          ...state.prestige,
          availableQuantumPoints: state.prestige.availableQuantumPoints - bp.cost,
          blueprints: [...(state.prestige.blueprints ?? []), bp.id],
        },
      };
    });
  },

  /** Игрок закрыл сцену концовки. Поле не сохраняется в сейв, но гасим явно, чтобы модалка не висела. */
  dismissEndingScene: () => {
    set((state) =>
      state.endgame.pendingScene ? { endgame: { ...state.endgame, pendingScene: null } } : state,
    );
  },

  /** Игрок закрыл окно новой главы. */
  dismissChapterIntro: () => {
    set((state) =>
      state.scenario.introChapter ? { scenario: { ...state.scenario, introChapter: undefined } } : state,
    );
  },

  // === ФАЗА 9.3: ПРЕСТИЖ-СИСТЕМА ===

  // Рассчитать сколько Quantum Points игрок получит при престиже
  calculatePrestigeGain: () => {
    // Вход формулы и множители — в quantumPointsInputOf / prestigeGainMultiplier (их же
    // читает экран перезапуска, Scens/19 этап 4.2): расчёт обязан быть один.
    const state = get();
    return Math.floor(quantumPointBreakdown(quantumPointsInputOf(state)).total * prestigeGainMultiplier(state));
  },

  // Выполнить престиж (сброс прогресса с сохранением улучшений)
  performPrestige: (targetMapId) => {
    /*
     * ВОРОТА ГЛАВЫ (Scens/19, этап 0.3): престиж — финал главы. Пока её шаги не пройдены,
     * перезапуска нет, сколько бы QP ни обещала формула. Панель показывает те же шаги.
     */
    const leavingSandbox = isSandboxMap(get().maps.currentMapId); // без ворот и QP — см. sandboxExitPrestige
    if (!leavingSandbox && chapterStepsRemaining(storyPrestigeOf(get()), get().scenario.completedIds).length > 0) return;
    // Планета следующего забега — по состоянию ДО сброса (см. resolveRunMap).
    const runMapId = resolveRunMap(get(), targetMapId);
    const prestigeBefore = get().prestige;
    set((state) => {
      // Рассчитать получаемые Quantum Points
      const quantumGain = get().calculatePrestigeGain();
      
      if (quantumGain <= 0 && !leavingSandbox) {
        // Недостаточно прогресса для престижа
        return state;
      }

      // Сохраняем статистику
      const now = Date.now();
      const playTime = (now - state.lastTick) / 1000;
      const endingsAchieved = Object.values(state.endgame.endings)
        .filter(e => e.unlocked)
        .map(e => e.id);
      
      // Обновляем престиж-статистику
      const newPrestige: import('../core/gameTypes').PrestigeState = {
        ...state.prestige,
        lifetimeQuantumPoints: state.prestige.lifetimeQuantumPoints + quantumGain,
        availableQuantumPoints: state.prestige.availableQuantumPoints + quantumGain,
        prestigeCount: state.prestige.prestigeCount + 1,
        // Отмечаем только заплатившую главу: её награда уже в quantumGain (chapterReward).
        paidChapters: chapterReward(state) === 'due'
          ? [...(state.prestige.paidChapters ?? []), currentChapter(storyPrestigeOf(state)).number]
          : state.prestige.paidChapters ?? [],
        // Их QP тоже уже в quantumGain: престиж без QP сюда не доходит (выше ранний выход).
        paidGalaxies: [...(state.prestige.paidGalaxies ?? []), ...unpaidGalaxies(state)],
        // Пик — прогресс ЭТОГО забега; следующий начинает с нуля (runPeak.ts).
        runPeakValuePerSec: D(0),
        stats: {
          totalPlaytime: state.prestige.stats.totalPlaytime + playTime,
          totalCreditsEarned: state.prestige.stats.totalCreditsEarned.add(state.currency.credits),
          totalResearchPoints: state.prestige.stats.totalResearchPoints.add(state.currency.researchPoints),
          maxBuildingsBuilt: Math.max(
            state.prestige.stats.maxBuildingsBuilt,
            Object.keys(state.grid.tiles).length
          ),
          endingsAchieved: Array.from(new Set([...state.prestige.stats.endingsAchieved, ...endingsAchieved])),
        },
        ...(leavingSandbox ? sandboxExitPrestige(state.prestige) : {}),
      };

      // Получаем бонусы престижа
      const bonuses = getTotalPrestigeBonuses(newPrestige);
      
      /*
       * «Квантовая Память»: доля склада переходит в новый забег. Кладётся в БУФЕР базы — он и
       * есть склад, а `resources[].amount` его копия. Раньше доля писалась только в копию, и
       * строкой ниже её затирал стартовый буфер: улучшение не сохраняло ничего (аудит 12.2026,
       * п. 60). Складов у новой базы ещё нет, поэтому лишнее лежит запасом сверх лимита.
       */
      const startBuffers = startingBaseBuffers();
      const freshBase = { ...startBuffers.base };
      const freshResources = { ...INITIAL_RESOURCES };
      // Из песочницы склад не уносят: добытое при ×10 ушло бы в обычный забег, а оттуда — на биржу. Из партии чужого файла
      // тоже: престиж снимает с неё замок сейфа, и вместе с замком ушла бы половина задвоенного склада (bigplan 77).
      if (bonuses.resourceRetention > 0 && !leavingSandbox && !getSaveSession().fileRun) {
        const retentionRate = bonuses.resourceRetention / 100;
        for (const res of Object.keys(freshResources) as ResourceType[]) {
          const kept = state.resources[res].amount.mul(retentionRate);
          if (kept.lte(0)) continue;
          const total = D(freshBase[res] ?? 0).add(kept);
          freshBase[res] = total.toString();
          freshResources[res] = stockWithReserve(INITIAL_RESOURCES[res], total, BASE_RESOURCE_MAX[res]);
        }
      }
      const freshBuffers = { ...startBuffers, base: freshBase };

      // Применяем стартовые бонусы (prestige + ascension). Те же значения вычитает
      // calculatePrestigeGain, считая прогресс забега, — расчёт обязан быть один.
      const runStart = runStartOf(newPrestige, state.ascension);
      newPrestige.runStart = runStart;
      const startingCredits = runStart.credits;
      const startingInfluence = runStart.influence;
      const startingResearchPoints = runStart.researchPoints;

      // Разблокируем технологии Эры 1-3 если куплено улучшение
      const unlockedTechs = { ...INITIAL_RESEARCH.technologies };
      if (newPrestige.upgrades['quantum_tech_unlock']) {
        // Автоматически разблокировать технологии Эры 1-3
        Object.values(TECHNOLOGIES).forEach(tech => {
          if (tech.era <= 3) {
            unlockedTechs[tech.id] = true;
          }
        });
      }

      // Уведомление о престиже
      const notifications: import('../core/gameTypes').Notification[] = [
        {
          id: `prestige_${now}`,
          type: 'success' as const,
          title: leavingSandbox ? 'Песочница закончена' : `✨ ПРЕСТИЖ!`,
          message: leavingSandbox
            ? 'Новый забег начат. Quantum Points и счётчик престижей не изменились.'
            : `Вы получили ${formatPoints(quantumGain)} Quantum Points! Престиж #${newPrestige.prestigeCount}`,
          timestamp: now,
          read: false,
        },
        // «Журнал» — летопись станции, а не забега: с ним терялось и прочитанное, и пропущенное (bigplan 77).
        ...noticesOfPastRun(state.galaxies.notifications),
      ];

      const reset = {
        // Сброс основных систем
        resources: syncResourcesFromBase(freshResources, freshBuffers),
        buildings: getTunedBuildingCatalog().map(b => ({ ...b, count: 0 })),
        currency: {
          ...startingCurrency(),
          credits: startingCredits,
          influence: startingInfluence,
          researchPoints: startingResearchPoints,
        },
        market: { ...INITIAL_MARKET, prices: baseMarketPricesSnapshot() },
        combat: {
          ...INITIAL_COMBAT,
          // Прочность и отсрочка — с правками: INITIAL_COMBAT посчитан при загрузке модуля,
          // и без переустановки волна шла в первую секунду забега.
          baseMaxHp: BASE_MAX_HP.dec(),
          baseHp: BASE_MAX_HP.dec(),
          nextWaveAt: now + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
          waveEndsAt: 0,
          nextSpawnAt: 0,
          enemies: [],
        },
        grid: { ...startingGrid(), buffers: freshBuffers },
        research: {
          ...INITIAL_RESEARCH,
          technologies: unlockedTechs,
        },
        demons: INITIAL_DEMONS,
        meta: INITIAL_META,
        expedition: INITIAL_EXPEDITION,
        nanoSwarm: INITIAL_NANO_SWARM,
        ship: INITIAL_SHIP,
        starChart: INITIAL_STAR_CHART,
        aegis: INITIAL_AEGIS,
        productionMatrix: INITIAL_PRODUCTION_MATRIX,
        politics: INITIAL_POLITICS,
        galaxies: {
          ...INITIAL_GALAXIES,
          notifications,
        },
        fleet: INITIAL_FLEET,
        pollution: INITIAL_POLLUTION,
        intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
        randomEvents: freshRandomEvents(now),
        /*
         * Достижения ПЕРЕЖИВАЮТ престиж. Их условия читают пожизненную статистику (`stats`:
         * убитые враги, отражённые атаки), которую престиж не сбрасывает, — поэтому сброшенные
         * достижения открывались заново через секунду после престижа и снова платили награду.
         * «Непобедимый» (+5000 влияния) и «Убийца демонов» (+1000) — это 6 QP сырого прогресса,
         * то есть кнопка «Престиж» снова становилась активной, и её можно было жать бесконечно.
         */
        achievements: state.achievements,
        megastructures: INITIAL_MEGASTRUCTURES,
        endgame: INITIAL_ENDGAME,
        
        /*
         * ГОЛОС ИКАРА ПРИ ПРЕСТИЖЕ (Scens/15, §6).
         *
         * Сбрасывается только «что уже сказано» и лог: пролог должен прозвучать заново, и
         * ровно в этом весь смысл сцены — текст повторяется слово в слово, а одна строка
         * меняется («Кто здесь? — Мы уже знакомы»). Без сброса `said` реприза не играла бы
         * никогда, потому что реплики пролога помечены сказанными навсегда.
         *
         * Журнал архива и плотность речи ПЕРЕЖИВАЮТ престиж: сохраняется личность ИКАРа, а
         * не станция. Восстановленные фрагменты — его память, а плотность — выбор игрока,
         * и отбирать их при сбросе значит наказывать за прохождение.
         */
        icarus: {
          ...INITIAL_ICARUS,
          archive: state.icarus.archive,
          verbosity: state.icarus.verbosity,
        },
        /*
         * Торговец остаётся знакомым. Он часть той же памяти ИКАРа, что и архив, а
         * повторять сцену знакомства каждый забег — ровно та надоедливость, от которой
         * уходит весь §2. Предложения обнуляются: их выдаст updateNpcTrader заново.
         */
        npcTrader: { ...state.npcTrader, deals: [], refreshAt: 0 },
        // Шаги новой главы считают сделанное в ней, а сама глава представляется окном.
        scenario: scenarioAfterPrestige(state, newPrestige),

        // Сохраняем престиж
        prestige: newPrestige,
        lastTick: now,
        energyProduction: D(0),
        energyConsumption: D(0),
        energyDemonRent: D(0),
        energyOther: D(0),
        energyFlow: EMPTY_ENERGY_FLOW,
        energySupportShare: nextRunSupportShare(state.energySupportShare),
        energyEfficiency: 1.0,
      };

      /*
       * Где начинается новый забег (Scens/17, §4.7). Перелёт на другую планету — часть
       * перезапуска протокола, а не отдельный второй сброс рядом с ним. Стартовая планета —
       * то самое поле DEFAULT_GRID; но и тогда карта ставится явно: раньше престиж с другой
       * карты оставлял чужой currentMapId на стартовом поле.
       */
      if (runMapId === STARTER_MAP_ID) {
        return {
          ...reset,
          maps: {
            ...state.maps,
            currentMapId: STARTER_MAP_ID,
            activeMapData: null,
            currentEvent: null,
          },
        };
      }
      const runMap = getMapDefinition(runMapId)!;
      return {
        ...reset,
        ...mapRunPatch({ ...state, ...reset } as GameState, runMapId, runMap, { keepEconomy: true }),
      };
    });
    /*
     * Банк, вклады, бумаги и долги — часть забега (аудит 12.2026, п. 135; решение владельца):
     * раньше деньги прятали на вклад и начинали новый забег богатыми. Финансы — отдельный стор,
     * поэтому сброс после `set`, а не внутри него, и только если забег начат заново. Признак —
     * новая запись о престиже, а не выросший счётчик: выход из песочницы счётчик не двигает.
     */
    if (get().prestige !== prestigeBefore) resetRunFinance();
  },

  // Купить улучшение престижа
  buyPrestigeUpgrade: (upgradeId: PrestigeUpgradeId, want = 1) => {
    set((state) => {
      /*
       * Проверка — та же, что у кнопки панели, включая награды за концовки: каждая открывается
       * СВОЕЙ концовкой из этого цикла вознесения (achievedEndingIds). Раньше здесь стояло
       * «достаточно любой открытой концовки в текущем забеге» — одна концовка давала все
       * четыре награды, а после престижа не давала ни одной (bigplan 59).
       */
      const check = canBuyPrestigeUpgrade(upgradeId, state.prestige, achievedEndingIds(state));
      if (!check.canBuy) return state;

      const currentLevel = state.prestige.upgrades[upgradeId] || 0;
      const { levels, cost } = prestigeLevelsFor(upgradeId, state.prestige, want);
      if (levels === 0) return state;

      const newUpgrades = {
        ...state.prestige.upgrades,
        [upgradeId]: currentLevel + levels,
      };

      const prestige = {
        ...state.prestige,
        availableQuantumPoints: state.prestige.availableQuantumPoints - cost,
        upgrades: newUpgrades,
        // ×2 — сразу: минусов у режима нет, а купленное за 20 QP стояло выключенным (bigplan 77).
        fastModeEnabled: state.prestige.fastModeEnabled || upgradeId === 'quantum_fast_mode',
      };
      return boughtUpgrades(state, prestige);
    });
  },

  // Переключить быстрый режим
  toggleFastMode: () => {
    set((state) => {
      // Проверяем, куплено ли улучшение
      if (!state.prestige.upgrades['quantum_fast_mode']) {
        return state;
      }

      return {
        prestige: {
          ...state.prestige,
          fastModeEnabled: !state.prestige.fastModeEnabled,
        },
      };
    });
  },

  // ============================================================================
  // Ascension System Methods (infinitely.md Phase 2)
  // ============================================================================

  // Проверить требования для Ascension
  // Правило — в constants/ascension.ts: его же показывает панель.
  // В песочнице мегаструктуры строятся при выпуске ×10: вознесение за них — тот же бесплатный прогресс,
  // что и QP (аудит 12.2026, п. 68).
  checkAscensionRequirements: () =>
    !isSandboxMap(get().maps.currentMapId) && ascensionStatus(get()).met,

  // Купить уровень улучшения за Ascension Points (аудит 12.2026, п. 74).
  buyAscensionUpgrade: (upgradeId) => {
    set((state) => {
      const upgrade = ASCENSION_UPGRADES[upgradeId];
      if (!upgrade || state.ascension.ascensionPoints < upgrade.cost) return state;
      return {
        ascension: {
          ...state.ascension,
          ascensionPoints: state.ascension.ascensionPoints - upgrade.cost,
          upgrades: { ...state.ascension.upgrades, [upgradeId]: (state.ascension.upgrades[upgradeId] ?? 0) + 1 },
        },
      };
    });
  },

  // Рассчитать получаемые Ascension Points
  calculateAscensionGain: () => {
    const state = get();
    // Та же сумма, что в требовании: заработанное плюс то, что дал бы престиж сейчас (bigplan 72).
    const totalQP = ascensionStatus(state).quantumPoints.have;
    
    // Get artifact bonuses
    const artifactBonuses = calculateArtifactBonuses(
      state.artifacts.discovered,
      state.artifacts.equipped
    );

    return ascensionGain(totalQP, state.ascension.ascensionCount, artifactBonuses.ascensionPoints);
  },

  // Выполнить Ascension
  performAscension: () => {
    const ascensionsBefore = get().ascension.ascensionCount;
    set((state) => {
      // Проверяем требования
      if (!get().checkAscensionRequirements()) {
        return state;
      }
      
      const apGain = get().calculateAscensionGain();
      const now = Date.now();
      
      // Обновляем состояние Ascension
      const newAscensionCount = state.ascension.ascensionCount + 1;
      const newAscension: import('../core/gameTypes').AscensionState = {
        ...state.ascension,
        ascensionCount: newAscensionCount,
        ascensionPoints: state.ascension.ascensionPoints + apGain,
        lifetimeAscensionPoints: state.ascension.lifetimeAscensionPoints + apGain,
        
        // Прибавки и открытия — из каталога: их же называют окно вопроса, вкладка и окно нового круга (bigplan 73).
        multipliers: ascensionMultipliersFor(newAscensionCount),
        unlocks: ascensionUnlocksFor(newAscensionCount),
        
        stats: {
          totalAscensionTime: state.ascension.stats.totalAscensionTime + state.prestige.stats.totalPlaytime,
          fastestAscension: state.ascension.stats.fastestAscension === 0 
            ? state.prestige.stats.totalPlaytime
            : Math.min(state.ascension.stats.fastestAscension, state.prestige.stats.totalPlaytime),
          // Вместе с QP этого забега: вознесение засчитало их, хотя на счёт они не приходили.
          totalQuantumPointsEarned: state.ascension.stats.totalQuantumPointsEarned + ascensionStatus(get()).quantumPoints.have,
        },
      };
      
      // Уведомление
      const notifications: import('../core/gameTypes').Notification[] = [
        {
          id: `ascension_${now}`,
          type: 'success' as const,
          title: `🌟 ВОЗНЕСЕНИЕ!`,
          message: `Вы вознеслись! Получено ${formatPoints(apGain)} Ascension Points. Вознесение #${newAscensionCount}`,
          timestamp: now,
          read: false,
        },
        ...noticesOfPastRun(state.galaxies.notifications),
      ];
      
      /*
       * Полный сброс к начальному состоянию. Правила те же, что у performPrestige: вознесение
       * — тоже новый забег, а правки престижа до него не доходили (аудит 12.2026, п. 65).
       */
      return {
        resources: syncResourcesFromBase(INITIAL_RESOURCES, startingBaseBuffers()),
        buildings: getTunedBuildingCatalog().map(b => ({ ...b, count: 0 })),
        // Стартовые кредиты вознесения: множитель обещан панелью и вычитается из QP как
        // подарок (quantumPointsInputOf), а сам сброс их не выдавал.
        currency: getRunStartCurrency(INITIAL_PRESTIGE, newAscension),
        market: { ...INITIAL_MARKET, prices: baseMarketPricesSnapshot() },
        combat: {
          ...INITIAL_COMBAT,
          baseMaxHp: BASE_MAX_HP.dec(),
          baseHp: BASE_MAX_HP.dec(),
          // Отсрочка первой волны — от вознесения, а не от загрузки страницы (см. performPrestige).
          nextWaveAt: now + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
          waveEndsAt: 0,
          nextSpawnAt: 0,
          enemies: [],
        },
        grid: startingGrid(),
        // Поле — стартовое, значит и карта стартовая: чужой currentMapId оставлял на нём
        // модификаторы и бонусы прежней планеты.
        maps: {
          ...state.maps,
          currentMapId: STARTER_MAP_ID,
          activeMapData: null,
          currentEvent: null,
        },
        research: INITIAL_RESEARCH,
        demons: INITIAL_DEMONS,
        meta: INITIAL_META,
        expedition: INITIAL_EXPEDITION,
        nanoSwarm: INITIAL_NANO_SWARM,
        ship: INITIAL_SHIP,
        starChart: INITIAL_STAR_CHART,
        aegis: INITIAL_AEGIS,
        productionMatrix: INITIAL_PRODUCTION_MATRIX,
        politics: INITIAL_POLITICS,
        galaxies: {
          ...INITIAL_GALAXIES,
          notifications,
        },
        fleet: INITIAL_FLEET,
        pollution: INITIAL_POLLUTION,
        intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
        randomEvents: freshRandomEvents(now),
        // Достижения переживают и вознесение — по той же причине, что и престиж (см. performPrestige).
        achievements: state.achievements,
        megastructures: INITIAL_MEGASTRUCTURES,
        endgame: INITIAL_ENDGAME,
        
        // Пролог звучит заново, память и плотность речи ИКАРа остаются — как при престиже.
        icarus: {
          ...INITIAL_ICARUS,
          archive: state.icarus.archive,
          verbosity: state.icarus.verbosity,
        },
        // Торговец остаётся знакомым, предложения прошлого забега — нет.
        npcTrader: { ...state.npcTrader, deals: [], refreshAt: 0 },

        // Главы круга проходят заново, поэтому и цели — с первой: на пустом поле карточка писала
        // «Цели этой главы пройдены» (bigplan 71).
        scenario: scenarioAfterAscension(state),

        // Сбрасываем престиж (но не Ascension!). Вместе с ним — и список оплаченных глав:
        // новый цикл платит за них снова (аудит 12.2026, п. 45).
        prestige: { ...INITIAL_PRESTIGE, runStart: runStartOf(INITIAL_PRESTIGE, newAscension) },
        
        // Сохраняем Ascension
        ascension: newAscension,
        
        // Сбрасываем повторяемые исследования, но сохраняем историю
        repeatableResearch: {
          researches: {},
          funds: {},
          totalLevelsThisAscension: 0,
          stats: {},
          history: [
            ...state.repeatableResearch.history,
            {
              ascensionNumber: state.ascension.ascensionCount,
              timestamp: now,
              researches: { ...state.repeatableResearch.researches },
              totalLevels: Object.values(state.repeatableResearch.researches).reduce((sum, level) => sum + level, 0),
              stats: { ...state.repeatableResearch.stats },
            },
          ],
        },
        
        // Сохраняем процедурные галактики
        proceduralGalaxies: state.proceduralGalaxies,
        
        // Обновляем артефакты (увеличиваем слоты)
        artifacts: (() => {
          const newMaxSlots = calculateMaxSlots(newAscensionCount);
          const currentUsed = calculateUsedSlots(state.artifacts.discovered, state.artifacts.equipped);
          
          return {
            ...state.artifacts,
            maxSlots: newMaxSlots,
            usedSlots: currentUsed,
          };
        })(),
        
        lastTick: now,
        energyProduction: D(0),
        energyConsumption: D(0),
        energyDemonRent: D(0),
        energyOther: D(0),
        energyFlow: EMPTY_ENERGY_FLOW,
        energySupportShare: nextRunSupportShare(state.energySupportShare),
        energyEfficiency: 1.0,
      };
    });
    // Банк и долги сгорают, как при престиже (см. performPrestige).
    if (get().ascension.ascensionCount > ascensionsBefore) resetRunFinance();
  },

  // ============================================================================
  // Repeatable Research Methods (infinitely.md Phase 3)
  // ============================================================================

  /*
   * Взнос на следующий уровень (bigplan 72). Покупка целиком требовала тысячи складов, а кредиты и QP
   * кнопка искала среди ресурсов и не находила. Правила взносов — repeatableFunding.ts.
   */
  fundRepeatableResearch: (researchId, want) => {
    let raisedTo: number | null = null;
    set((state) => {
      raisedTo = null;
      if (!canFundRepeatable(researchId, state).ok) return state;

      const payment = planRepeatablePayment(
        repeatableLines(state.repeatableResearch, researchId),
        (key) => repeatableStock(state, key),
        want,
      );
      const outcome = payRepeatable(state.repeatableResearch, researchId, payment);
      if (!outcome) return state;

      const { quantumPoints = D(0), ...price } = payment;
      const paid = payFromBase(purseOf(state), price);
      if (!paid) return state;

      raisedTo = outcome.raisedTo;
      return {
        ...pursePatch(state, paid),
        // Заработанное за всё время не трогаем: потраченные очки вознесение тоже засчитывает.
        prestige: {
          ...state.prestige,
          availableQuantumPoints: state.prestige.availableQuantumPoints - quantumPoints.toNumber(),
        },
        repeatableResearch: outcome.next,
      };
    });

    // Уведомление — после set(), а не внутри него.
    if (raisedTo !== null) {
      get().addNotification({
        type: 'success',
        title: '🔬 Исследование завершено',
        message: `«${REPEATABLE_RESEARCHES[researchId].name}»: уровень ${raisedTo}.`,
      });
    }
  },

  // Несколько уровней одним нажатием (bigplan 77): сколько выйдет и во что обойдётся, решает repeatableBulk.
  raiseRepeatableResearch: (researchId, want) => {
    let raisedTo: number | null = null;
    set((state) => {
      raisedTo = null;
      if (!canFundRepeatable(researchId, state).ok) return state;
      const { levels, cost, next } = repeatableBulk(state, researchId, (key) => repeatableStock(state, key), want);
      const { quantumPoints = D(0), ...price } = cost;
      const paid = levels > 0 ? payFromBase(purseOf(state), price) : null;
      if (!paid) return state;
      raisedTo = next.researches[researchId] ?? null;
      return {
        ...pursePatch(state, paid),
        prestige: {
          ...state.prestige,
          availableQuantumPoints: state.prestige.availableQuantumPoints - quantumPoints.toNumber(),
        },
        repeatableResearch: next,
      };
    });
    if (raisedTo !== null) {
      get().addNotification({
        type: 'success',
        title: '🔬 Исследование завершено',
        message: `«${REPEATABLE_RESEARCHES[researchId].name}»: уровень ${raisedTo}.`,
      });
    }
  },

  // ============================================================================
  // Building Evolution Methods (infinitely.md Phase 4)
  // ============================================================================

  evolveBuildingAt: (coord: GridCoord) => {
    const state = get();
    
    // 1. Проверяем, разблокирована ли эволюция зданий
    if (!state.ascension.unlocks.buildingEvolution) {
      console.warn('Building evolution not unlocked yet');
      return;
    }
    
    const k = keyOf(coord);

    /*
     * grid.tiles — это Record<string, string>: значение и есть id здания. Прежний код читал
     * его как объект тайла (`tile.type !== 'building'`, затем `tile.buildingId`): у строки
     * нет свойства `type`, поэтому условие срабатывало всегда и эволюция обрывалась здесь
     * же — функция не работала ни разу. Никакого «типа тайла» в модели нет; пустая клетка
     * просто отсутствует в словаре.
     */
    const buildingId = state.grid.tiles[k];

    if (!buildingId) {
      console.error('No building at this coordinate');
      return;
    }

    // Руину не развивают: она не заработает и после (bigplan 73).
    if (isTileRuined(requiredDepositForBuilding(buildingId), state.grid.depositReserves, k)) {
      refuseUpgrade(state, coord);
      return;
    }

    // 3. Получить определения эволюции
    const evolution = BUILDING_EVOLUTIONS[buildingId];
    
    if (!evolution) {
      console.log('No evolution available for this building');
      return;
    }
    
    // 4. Получить текущий уровень здания и уровень эволюции
    const buildingLevel = state.grid.tileLevels?.[k] || 1;
    const currentEvolutionLevel = state.grid.tileEvolutionLevels?.[k] || 0;
    
    // 5. Найти следующую доступную эволюцию
    const nextEvolution = getNextEvolution(buildingId, currentEvolutionLevel);
    
    if (!nextEvolution) {
      console.log('Max evolution tier reached');
      return;
    }
    
    // 6. Проверить достигнут ли требуемый уровень
    if (buildingLevel < nextEvolution.level) {
      console.log(`Building level ${buildingLevel} is below required ${nextEvolution.level}`);
      return;
    }
    
    // 7. Проверить стоимость эволюции (если она есть)
    if (nextEvolution.cost) {
      const { credits, quantum_points } = nextEvolution.cost;
      
      if (credits && state.currency.credits.lt(credits)) {
        console.log(`Not enough credits for evolution (need ${credits.toString()})`);
        return;
      }
      
      // Quantum Points живут в state.prestige.availableQuantumPoints (число), а не в
      // несуществующем state.quantumPoints (Decimal). Прежний код читал undefined.lt(...)
      // и падал с TypeError до списания — эволюция за QP была недоступна вообще.
      if (quantum_points && state.prestige.availableQuantumPoints < Number(quantum_points)) {
        console.log(`Not enough quantum points for evolution (need ${quantum_points.toString()})`);
        return;
      }
    }

    /*
     * 8. Применить эволюцию.
     *
     * Раньше здесь был `set((draft) => { ...мутации draft...; })` без return. В этом сторе нет
     * immer-мидлвари, поэтому draft — это сам живой объект состояния: стрелка возвращала
     * undefined, Zustand делал Object.assign({}, state, undefined), и идентичности вложенных
     * срезов не менялись — подписчики на state.grid / state.currency не перерисовывались.
     * Плюс draft.eventLog и draft.buildingEvolutionStats не существуют в GameState, так что
     * eventLog.unshift(...) бросал TypeError уже ПОСЛЕ списания кредитов.
     * Теперь это нормальное иммутабельное обновление, а событие уходит в существующую
     * систему уведомлений.
     */
    set((state) => {
      const cost = nextEvolution.cost;

      const nextCurrency = cost?.credits
        ? { ...state.currency, credits: state.currency.credits.sub(cost.credits) }
        : state.currency;

      const nextPrestige = cost?.quantum_points
        ? {
            ...state.prestige,
            availableQuantumPoints:
              state.prestige.availableQuantumPoints - Number(cost.quantum_points),
          }
        : state.prestige;

      const levels = { ...(state.grid.tileEvolutionLevels ?? {}) };
      levels[k] = (levels[k] ?? 0) + 1;

      return {
        currency: nextCurrency,
        prestige: nextPrestige,
        grid: { ...state.grid, tileEvolutionLevels: levels },
      };
    });

    get().addNotification({
      type: 'success',
      title: 'Эволюция здания',
      message: `🌟 ${nextEvolution.nameRu || nextEvolution.name}! Множитель ×${nextEvolution.multiplier}`,
    });

    console.log(`✨ Building evolved to: ${nextEvolution.name} (×${nextEvolution.multiplier})`);
  },

  // ============================================================================
  // Building Management Methods (Phase 11: Building Disable/Enable)
  // ============================================================================

  toggleBuildingDisabled: (coord: GridCoord) => {
    // Одно место на поштучное и массовое выключение: оба касаются той сетки, что на экране.
    const disabled = activeGridOf(get()).grid.tileDisabled?.[keyOf(coord)] === true;
    get().setBuildingsDisabled([coord], !disabled);
  },

  // ============================================================================
  // Procedural Galaxies Methods (infinitely.md Phase 5)
  // ============================================================================

  generateProceduralGalaxy: () => {
    set((state) => {
      // Проверяем, разблокированы ли процедурные галактики
      if (!state.ascension.unlocks.proceduralGalaxies) {
        return state;
      }
      // Из песочницы галактику не выносят: она переживает забег, а бонус у неё навсегда (bigplan 73).
      if (isSandboxMap(state.maps.currentMapId)) return state;
      
      // Определяем номер следующей галактики
      const nextGalaxyNumber = 8 + state.proceduralGalaxies.galaxies.length;
      
      // Проверяем стоимость открытия
      const cost = getDiscoveryCost(
        nextGalaxyNumber,
        calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped).galaxyUnlockCost,
      );
      if (state.currency.credits.lt(cost)) {
        return state; // Недостаточно кредитов
      }
      
      // Генерируем новую галактику
      const newGalaxy = generateGalaxy(state.proceduralGalaxies.currentSeed, nextGalaxyNumber);
      
      // Вычитаем стоимость
      const newCredits = state.currency.credits.sub(cost);
      
      return {
        ...state,
        currency: {
          ...state.currency,
          credits: newCredits,
        },
        proceduralGalaxies: {
          ...state.proceduralGalaxies,
          galaxies: [...state.proceduralGalaxies.galaxies, newGalaxy],
        },
      };
    });
  },

  exploreProceduralGalaxy: (galaxyNumber: number) => {
    // Collected inside set() and dispatched after it — addNotification inside a Zustand
    // updater would be setState-during-setState.
    const queued: Array<{ type: 'success' | 'info'; title: string; message: string }> = [];

    set((state) => {
      // Находим галактику
      const galaxyIndex = state.proceduralGalaxies.galaxies.findIndex(
        g => g.galaxyNumber === galaxyNumber
      );
      
      if (galaxyIndex === -1 || state.proceduralGalaxies.galaxies[galaxyIndex].discovered) {
        return state; // Галактика не найдена или уже открыта
      }
      if (isSandboxMap(state.maps.currentMapId)) return state; // как и при создании
      
      // Отмечаем галактику как открытую
      const updatedGalaxies = [...state.proceduralGalaxies.galaxies];
      updatedGalaxies[galaxyIndex] = {
        ...updatedGalaxies[galaxyIndex],
        discovered: true,
      };
      
      // Проверяем шанс выпадения артефакта
      let newArtifacts = state.artifacts;
      // Обещанный галактикой артефакт (у руин он есть всегда) приходит наверняка: раньше обещание
      // стояло на карточке, а решал отдельный бросок на 5–20 % (bigplan 73).
      const shouldDrop = !!updatedGalaxies[galaxyIndex].rewards.artifactId || shouldDropArtifactFromGalaxy(galaxyNumber);
      
      if (shouldDrop) {
        const artifact = generateGalaxyArtifact(galaxyNumber);
        newArtifacts = {
          ...state.artifacts,
          discovered: [...state.artifacts.discovered, artifact],
          totalFound: state.artifacts.totalFound + 1,
        };
        
        // `state.eventLog` does not exist on GameState, so this threw a TypeError and the
        // whole galaxy-exploration update was abandoned mid-flight: the artifact was rolled
        // but neither it nor the galaxy discovery was ever committed.
        queued.push({
          type: 'success' as const,
          title: 'Артефакт найден',
          message: `🎁 Галактика ${galaxyNumber}: ${artifact.name}!`,
        });
      }
      
      const gained = galaxyBonusReport(updatedGalaxies).contributions.get(galaxyNumber) ?? [];
      queued.push({
        type: 'info' as const,
        title: 'Галактика исследована',
        message: [
          `🌌 ${localizeGeneratedName(updatedGalaxies[galaxyIndex].generated.name)}`,
          ...(gained.length > 0 ? [`Навсегда прибавилось: ${gained.map((line) => line.text).join(', ')}`] : []),
        ].join('. '),
      });
      
      return {
        ...state,
        proceduralGalaxies: {
          ...state.proceduralGalaxies,
          galaxies: updatedGalaxies,
          totalDiscovered: state.proceduralGalaxies.totalDiscovered + 1,
        },
        artifacts: newArtifacts,
      };
    });

    for (const n of queued) get().addNotification(n);
  },

  // ============================================================================
  // Artifact System Methods (infinitely.md Phase 6)
  // ============================================================================
  
  /*
   * Здесь и во всех действиях ниже (артефакты, daily rewards, сигналы) был один и тот же
   * дефект: внутри `set((state) => ...)` вызывался вложенный `set({...})`, а внешний апдейтер
   * возвращал `return state` — то есть снимок ДО вложенного set. Для синхронных случаев это
   * молча откатывало всё начисление (см. collectTimeBasedReward, claimSignal, spawnNewSignal,
   * updateSignals), для асинхронных (`import(...).then`) — записывало устаревший snapshot
   * currency/grid поверх результата тиков, который идёт 20 раз в секунду.
   *
   * Правильная форма: читать состояние через get(), а применять одним функциональным
   * `set((s) => ...)`, который видит свежий стейт. Сайд-эффекты (тосты) — после set,
   * а не внутри апдейтера.
   */
  equipArtifact: (artifactId: string) => {
    const state = get();
    const artifact = state.artifacts.discovered.find(a => a.id === artifactId);
    if (!artifact) return;

    // Проверяем, не экипирован ли уже
    if (state.artifacts.equipped.includes(artifactId)) return;

    // Проверяем доступность слотов
    const currentUsed = calculateUsedSlots(state.artifacts.discovered, state.artifacts.equipped);
    if (currentUsed + artifact.slotsRequired > state.artifacts.maxSlots) {
      state.addNotification({
        // Здесь и ниже: 'error' в union'е Notification нет (attack/warning/success/info),
        // ближайший по смыслу уровень — 'warning'. Красный тост с 'error' живёт в другой
        // системе (utils/notifications), у неё свой набор типов.
        type: 'warning',
        title: 'Недостаточно слотов',
        message: `Артефакту нужно ${artifact.slotsRequired} ${plural(artifact.slotsRequired, 'место', 'места', 'мест')}, свободно ${state.artifacts.maxSlots - currentUsed}`,
      });
      return;
    }

    set((s) => {
      if (s.artifacts.equipped.includes(artifactId)) return s;
      const equipped = [...s.artifacts.equipped, artifactId];
      return {
        artifacts: {
          ...s.artifacts,
          equipped,
          usedSlots: calculateUsedSlots(s.artifacts.discovered, equipped),
        },
      };
    });
  },

  unequipArtifact: (artifactId: string) => {
    if (!get().artifacts.discovered.some(a => a.id === artifactId)) return;

    set((s) => {
      const newEquipped = s.artifacts.equipped.filter(id => id !== artifactId);
      return {
        artifacts: {
          ...s.artifacts,
          equipped: newEquipped,
          usedSlots: calculateUsedSlots(s.artifacts.discovered, newEquipped),
        },
      };
    });
  },

  upgradeArtifact: (artifactId: string) => {
    const state = get();
    const artifactIndex = state.artifacts.discovered.findIndex(a => a.id === artifactId);
    if (artifactIndex === -1) return;

    const artifact = state.artifacts.discovered[artifactIndex];

    // Проверяем макс уровень
    if (artifact.level >= artifact.maxLevel) {
      state.addNotification({
        type: 'warning',
        title: 'Максимальный уровень',
        message: 'Артефакт достиг максимального уровня',
      });
      return;
    }

    const cost = getUpgradeCost(artifact);

    // Проверяем стоимость
    if (state.currency.credits.lt(cost.credits)) {
      state.addNotification({
        type: 'warning',
        title: 'Недостаточно кредитов',
        message: `Требуется ${cost.credits.toFixed(0)} кредитов`,
      });
      return;
    }

    if (cost.qp && state.prestige.availableQuantumPoints < cost.qp.toNumber()) {
      state.addNotification({
        type: 'warning',
        title: 'Недостаточно QP',
        message: `Требуется ${cost.qp.toFixed(0)} квантовых очков`,
      });
      return;
    }

    if (cost.ap && state.ascension.ascensionPoints < cost.ap.toNumber()) {
      state.addNotification({
        type: 'warning',
        title: 'Недостаточно AP',
        message: `Требуется ${cost.ap.toFixed(0)} очков вознесения`,
      });
      return;
    }

    let upgraded = false;

    set((s) => {
      // Повторная проверка по свежему стейту: между get() и set мог пройти тик или второй клик.
      const idx = s.artifacts.discovered.findIndex(a => a.id === artifactId);
      if (idx === -1) return s;
      const current = s.artifacts.discovered[idx];
      if (current.level >= current.maxLevel) return s;
      if (s.currency.credits.lt(cost.credits)) return s;
      if (cost.qp && s.prestige.availableQuantumPoints < cost.qp.toNumber()) return s;
      if (cost.ap && s.ascension.ascensionPoints < cost.ap.toNumber()) return s;

      const updatedArtifacts = [...s.artifacts.discovered];
      updatedArtifacts[idx] = { ...current, level: current.level + 1 };
      upgraded = true;

      return {
        currency: {
          ...s.currency,
          credits: s.currency.credits.sub(cost.credits),
        },
        prestige: cost.qp ? {
          ...s.prestige,
          availableQuantumPoints: s.prestige.availableQuantumPoints - cost.qp.toNumber(),
        } : s.prestige,
        ascension: cost.ap ? {
          ...s.ascension,
          ascensionPoints: s.ascension.ascensionPoints - cost.ap.toNumber(),
        } : s.ascension,
        artifacts: {
          ...s.artifacts,
          discovered: updatedArtifacts,
          totalUpgraded: s.artifacts.totalUpgraded + 1,
        },
      };
    });

    if (upgraded) {
      get().addNotification({
        type: 'success',
        title: 'Артефакт улучшен',
        message: `${artifact.name} улучшен до уровня ${artifact.level + 1}`,
      });
    }
  },

  // ============================================================================
  // Daily Rewards & Retention Methods (infinitely.md - Retention Mechanics)
  // ============================================================================

  // Проверить и обновить daily login при загрузке
  checkAndUpdateDailyLogin: () => {
    set((s) => {
      let dailyLogin = s.retention.dailyLogin;

      // Первый вход - создаём календарь
      if (dailyLogin.rewards.length === 0) {
        dailyLogin = {
          ...dailyLogin,
          rewards: generateDailyRewardsCalendar(),
          lastLoginDate: '',
        };
      }

      // Обновляем daily login
      dailyLogin = updateDailyLogin(dailyLogin, trustedNow(awayClock, Date.now()));

      // Обновляем time-based rewards
      const timeBasedRewards = updateTimeBasedRewards(s.retention.timeBasedRewards, Date.now());

      return {
        retention: {
          dailyLogin,
          timeBasedRewards,
          // Обновляем статистику
          stats: {
            ...s.retention.stats,
            sessionsCount: s.retention.stats.sessionsCount + 1,
            currentSessionStart: Date.now(),
          },
        },
      };
    });
  },

  /*
   * Новый день и новые контейнеры, пока вкладка открыта (аудит 12.2026, п. 48): раньше и то и
   * другое наступало только при загрузке страницы. Отдельно от checkAndUpdateDailyLogin —
   * та считает вход и начинает сессию заново. Зовётся по таймеру игрового цикла, поэтому без
   * изменений возвращает тот же state и никого не перерисовывает.
   */
  refreshRetention: () => {
    set((s) => {
      const { dailyLogin, timeBasedRewards } = s.retention;
      // Календаря ещё нет — сейв не загружен, первый вход оформит checkAndUpdateDailyLogin.
      if (dailyLogin.rewards.length === 0) return s;
      const now = Date.now();
      const nextLogin = updateDailyLogin(dailyLogin, trustedNow(awayClock, now));
      const nextContainers = updateTimeBasedRewards(timeBasedRewards, now);
      if (nextLogin === dailyLogin && nextContainers === timeBasedRewards) return s;
      return { retention: { ...s.retention, dailyLogin: nextLogin, timeBasedRewards: nextContainers } };
    });
  },

  // Собрать награду за день
  claimDailyReward: (day: number) => {
    const state = get();

    if (!canClaimDailyReward(state.retention.dailyLogin, day)) {
      state.addNotification({
        type: 'warning',
        title: 'Недоступно',
        message: 'Эта награда уже собрана или ещё недоступна',
      });
      return;
    }

    if (!state.retention.dailyLogin.rewards.some(r => r.day === day)) return;

    let claimedStreak: number | null = null;
    let message = '';

    set((s) => {
      // Свежая проверка: между get() и set мог пройти второй клик по той же награде.
      if (!canClaimDailyReward(s.retention.dailyLogin, day)) return s;
      const reward = s.retention.dailyLogin.rewards.find(r => r.day === day);
      if (!reward) return s;

      // Начисляем награды
      const newCurrency = { ...s.currency };

      if (reward.rewards.credits) {
        newCurrency.credits = newCurrency.credits.add(reward.rewards.credits);
      }
      if (reward.rewards.researchPoints) {
        newCurrency.researchPoints = newCurrency.researchPoints.add(reward.rewards.researchPoints);
      }
      if (reward.rewards.influence) {
        newCurrency.influence = newCurrency.influence.add(reward.rewards.influence);
      }

      // Ресурсы: сколько поместится, остаток — кредитами
      const { grid, settled } = grantResourceReward(s, reward.rewards.resources);
      newCurrency.credits = newCurrency.credits.add(settled.overflowCredits);

      // Обновляем статус награды
      const updatedDailyLogin = applyDailyRewardClaim(s.retention.dailyLogin, day);
      claimedStreak = updatedDailyLogin.currentStreak;
      message = describeGrantedReward(reward.rewards, settled);

      return {
        currency: newCurrency,
        grid,
        retention: {
          ...s.retention,
          dailyLogin: updatedDailyLogin,
        },
      };
    });

    if (claimedStreak !== null) {
      get().addNotification({
        type: 'success',
        title: `Награда за день ${day} получена!`,
        message: `${message} Дней подряд: ${claimedStreak}.`,
      });
    }
  },

  // После ночи всегда лежат три награды: три одинаковых «Забрать» подряд каждый день (bigplan 77).
  claimAllRewards: () => {
    let message = '';
    set((s) => {
      const { dailyLogin, timeBasedRewards } = s.retention;
      const day = dailyLogin.currentDay;
      const today = canClaimDailyReward(dailyLogin, day) ? dailyLogin.rewards.filter((r) => r.day === day) : [];
      const containers = timeBasedRewards.containers.filter((c) => !c.collected);
      if (today.length + containers.length === 0) return s;
      const total = sumRewards([...today, ...containers].map((r) => r.rewards));
      const { grid, settled } = grantResourceReward(s, total.resources);
      message = describeGrantedReward(total, settled);
      const now = Date.now();
      return {
        currency: {
          ...s.currency,
          credits: s.currency.credits.add(total.credits ?? D_ZERO).add(settled.overflowCredits),
          researchPoints: s.currency.researchPoints.add(total.researchPoints ?? D_ZERO),
          influence: s.currency.influence.add(total.influence ?? D_ZERO),
        },
        grid,
        retention: {
          ...s.retention,
          dailyLogin: today.length > 0 ? applyDailyRewardClaim(dailyLogin, day) : dailyLogin,
          timeBasedRewards: containers.reduce((state, c) => collectContainer(state, c.id, now), timeBasedRewards),
        },
      };
    });
    if (message) get().addNotification({ type: 'success', title: 'Награды получены', message, section: 'rewards' });
  },

  // Собрать time-based reward
  collectTimeBasedReward: (rewardId: string) => {
    let collected = false;
    let message = '';

    set((s) => {
      const reward = s.retention.timeBasedRewards.containers.find(r => r.id === rewardId);
      if (!reward || reward.collected) return s;

      // Начисляем награды
      const newCurrency = { ...s.currency };

      if (reward.rewards.credits) {
        newCurrency.credits = newCurrency.credits.add(reward.rewards.credits);
      }
      if (reward.rewards.researchPoints) {
        newCurrency.researchPoints = newCurrency.researchPoints.add(reward.rewards.researchPoints);
      }

      // Ресурсы: сколько поместится, остаток — кредитами
      const { grid, settled } = grantResourceReward(s, reward.rewards.resources);
      newCurrency.credits = newCurrency.credits.add(settled.overflowCredits);
      message = describeGrantedReward(reward.rewards, settled);

      collected = true;

      return {
        currency: newCurrency,
        grid,
        retention: {
          ...s.retention,
          timeBasedRewards: collectContainer(s.retention.timeBasedRewards, rewardId, Date.now()),
        },
      };
    });

    if (collected) {
      get().addNotification({
        type: 'success',
        title: 'Контейнер получен!',
        message,
      });
    }
  },

  // ============================================================================
  // Signal Interception Methods (infinitely.md - Active Play Bonuses)
  // ============================================================================
  
  /**
   * Обрабатывает спавн нового сигнала
   */
  spawnNewSignal: () => {
    set((s) => {
      // Под окном «С возвращением!» до сигнала не дотянуться, а сразу после отлучки игроку не до него (bigplan 77).
      if (!shouldSpawnSignal(s.signalInterception) || s.offlineMining) {
        return s;
      }
      const settled = dueAfterAway(s.signalInterception.nextSignalAt, Date.now());
      if (settled !== null) return { signalInterception: { ...s.signalInterception, nextSignalAt: settled } };

      // Награда — минуты обычного выпуска: без действующего буста и без полных складов (signalReward.ts).
      const boosted = boostEffects(s.signalInterception.activeBoosts, Date.now()).production;
      const output = ordinaryOutput(s, boosted);
      const spawn = (without?: SignalType) => {
        const signal = spawnSignal(output, currentChapter(storyPrestigeOf(s)).number, baseOutputMeter.research / boosted, without);
        if (!signal.reward.resources) return signal;
        // Энергии — не больше, чем примет накопитель; остальному остаток возместят кредитами.
        const resources = energyWithinRoom(signal.reward.resources, {
          held: getBuf(s.grid.buffers, 'base', 'energy'),
          cap: s.resources.energy.max,
        });
        return { ...signal, reward: { ...signal.reward, resources } };
      };
      let signal = spawn();
      // Пустой контейнер не показываем: нажатие не дало бы ничего. Вместо него — другой сигнал.
      if (signal.type === 'resource_cache' && Object.keys(signal.reward.resources ?? {}).length === 0) signal = spawn(signal.type);

      return {
        signalInterception: {
          ...s.signalInterception,
          activeSignal: signal,
          nextSignalAt: calculateNextSignalTime(),
        },
      };
    });
  },
  
  /**
   * Обрабатывает клик по сигналу
   */
  claimSignal: (signalId: string) => {
    const signal = get().signalInterception.activeSignal;

    if (!signal || signal.id !== signalId || signal.claimed) {
      return;
    }

    // Проверяем, не истёк ли сигнал
    if (isSignalExpired(signal)) {
      // Сигнал истёк - не получаем награду
      set((s) => ({
        signalInterception: {
          ...s.signalInterception,
          activeSignal: null,
          totalSignalsMissed: s.signalInterception.totalSignalsMissed + 1,
        },
      }));

      get().addNotification({
        type: 'warning',
        title: 'Сигнал потерян!',
        message: 'Вы не успели перехватить сигнал 😢',
      });

      return;
    }

    const { reward } = signal;
    let claimed = false;
    let message = getSignalRewardDescription(reward);

    set((s) => {
      // Свежая проверка: защита от двойного клика по одному сигналу.
      const current = s.signalInterception.activeSignal;
      if (!current || current.id !== signalId || current.claimed) return s;

      // Применяем награду
      const newCurrency = { ...s.currency };
      let newGrid = s.grid;
      let newBoosts = s.signalInterception.activeBoosts;

      // Мгновенные награды
      if (reward.type === 'resources' || reward.type === 'instant') {
        if (reward.credits) {
          newCurrency.credits = newCurrency.credits.add(reward.credits);
        }
        if (reward.researchPoints) {
          newCurrency.researchPoints = newCurrency.researchPoints.add(reward.researchPoints);
        }
        /*
         * Тёмная материя — ресурс (dark_matter в буфере базы), а не валюта: в CurrencyState
         * есть только credits/researchPoints/influence. Прежняя строка читала undefined и
         * роняла выдачу награды на .add() ещё до того, как сигнал закрывался.
         */
        const { grid, settled } = grantResourceReward(s, {
          ...reward.resources,
          ...(reward.darkMatter ? { dark_matter: reward.darkMatter.add(reward.resources?.dark_matter ?? 0) } : {}),
        });
        newGrid = grid;
        newCurrency.credits = newCurrency.credits.add(settled.overflowCredits);
        message = describeGrantedReward(reward, settled) || message;
      }

      // Бусты
      if (reward.type === 'boost') {
        const boost = createBoostFromReward(signal);
        if (boost) newBoosts = addBoost(newBoosts, boost, Date.now());
      }

      claimed = true;

      // Обновляем состояние
      return {
        currency: newCurrency,
        grid: newGrid,
        signalInterception: {
          ...s.signalInterception,
          /*
           * Взятый сигнал уходит сразу. Раньше он оставался с пометкой «взят» и гас по таймеру через
           * секунду: закрытая в эту секунду вкладка сохраняла его навсегда, а пока сигнал есть, новый не
           * приходит (аудит 12.2026, п. 61). Показывать его после клика никто не показывал.
           */
          activeSignal: null,
          activeBoosts: newBoosts,
          totalSignalsCaught: s.signalInterception.totalSignalsCaught + 1,
        },
      };
    });

    if (!claimed) return;

    get().addNotification({
      type: 'success',
      title: 'Сигнал перехвачен! 🎯',
      message,
    });
  },
  
  /**
   * Обновляет состояние сигналов (удаляет истёкшие бусты и сигналы)
   */
  updateSignals: () => {
    set((s) => {
      // Удаляем истёкшие бусты
      const activeBoosts = removeExpiredBoosts(s.signalInterception.activeBoosts);

      // Проверяем истёкший сигнал
      let activeSignal = s.signalInterception.activeSignal;
      let totalMissed = s.signalInterception.totalSignalsMissed;

      // Взятый сигнал из сейва, записанного до п. 61: он висел вечно и не пускал новые.
      if (activeSignal?.claimed) activeSignal = null;

      if (activeSignal && isSignalExpired(activeSignal)) {
        // Сигнал истёк и не был собран
        activeSignal = null;
        totalMissed += 1;
      }

      // Вызывается каждую секунду из игрового цикла. removeExpiredBoosts всегда возвращает
      // новый массив (filter), поэтому сравниваем длину: без этого каждый вызов подсовывал
      // подписчикам SignalOverlay новую ссылку и ререндерил его раз в секунду впустую.
      if (
        activeSignal === s.signalInterception.activeSignal &&
        activeBoosts.length === s.signalInterception.activeBoosts.length
      ) {
        return s;
      }

      return {
        signalInterception: {
          ...s.signalInterception,
          activeSignal,
          activeBoosts,
          totalSignalsMissed: totalMissed,
        },
      };
    });
  },
  
  /**
   * Переключает систему сигналов
   */
  toggleSignals: (enabled: boolean) => {
    set((state) => ({
      signalInterception: {
        ...state.signalInterception,
        signalsEnabled: enabled,
      },
    }));
  },

  // =======================================
  // Quest System
  // =======================================
  

  claimQuestReward: (questId: string) => {
    let message = '';
    set((state) => {
      const quest = state.quests.activeQuests.find(q => q.id === questId);
      if (!quest || !quest.isCompleted) return state;
      // Награда — из определения поручения, а не из сейва (см. questReward).
      const reward = questReward(quest);

      // Выдаем награды
      let newState = { ...state };
      
      if (reward.credits) {
        newState.currency = {
          ...newState.currency,
          credits: newState.currency.credits.add(D(reward.credits)),
        };
      }
      
      if (reward.researchPoints) {
        newState.currency = {
          ...newState.currency,
          researchPoints: newState.currency.researchPoints.add(D(reward.researchPoints)),
        };
      }
      
      if (reward.influence) {
        newState.currency = {
          ...newState.currency,
          influence: newState.currency.influence.add(D(reward.influence)),
        };
      }
      
      let resources: SettledReward = { lines: [], overflowCredits: D_ZERO };
      if (reward.resources) {
        // Остаток сверх склада приходит кредитами, как у остальных наград (аудит 12.2026, п. 138).
        const { grid, settled } = grantResourceReward(newState, reward.resources);
        resources = settled;
        newState = {
          ...newState,
          grid,
          resources: syncResourcesFromBase(newState.resources, grid.buffers),
          currency: {
            ...newState.currency,
            credits: newState.currency.credits.add(settled.overflowCredits),
          },
        };
      }
      
      message = describeGrantedReward(
        { credits: D(reward.credits ?? 0), researchPoints: D(reward.researchPoints ?? 0), influence: D(reward.influence ?? 0) },
        resources,
      );

      // Убираем квест из активных и добавляем в завершенные
      return {
        ...newState,
        quests: {
          activeQuests: newState.quests.activeQuests.filter(q => q.id !== questId),
          completedQuests: [...newState.quests.completedQuests, questId],
        },
      };
    });
    // Карточка просто исчезала: пришла ли награда, приходилось проверять по шапке (bigplan 77).
    if (message) get().addNotification({ type: 'success', title: 'Награда за поручение', message, section: 'quests' });
  },

  /*
   * Map system actions (Phase 4)
   *
   * selectMap здесь больше нет. Он ставил currentMapId — и только: без генерации карты,
   * без стартовых ресурсов, без переключения геометрии сетки. Любой его вызов оставлял игру
   * в состоянии «поле рисуется по одной карте, данные от другой». Точка входа на карту одна —
   * startMap.
   */
  startMap: (mapId: MapId) => {
    set((state) => {
      const mapDef = getMapDefinition(mapId);
      if (!mapDef) return state;

      /*
       * Разблокировка карты — это ВЫПОЛНЕННОЕ ТРЕБОВАНИЕ (технология, вознесение, наигранное
       * время), ровно то же правило, по которому карта показана доступной на экране выбора.
       *
       * Раньше здесь проверялся только массив maps.unlockedMaps, а он пополняется единственным
       * местом — completeMap, которое ниоткуда не вызывается. То есть массив навсегда оставался
       * стартовой парой квадратных карт: игрок исследовал полупроводники, видел «Кристальные
       * Пещеры» доступными, нажимал «Начать игру» — и не происходило НИЧЕГО, startMap молча
       * возвращал состояние. Все гексагональные карты закрыты требованиями, поэтому гексы
       * нельзя было увидеть вообще.
       *
       * Массив остаётся: он хранит карты, открытые не требованием, а событием или прошлым забегом.
       * Его читает само правило (isMapUnlocked), поэтому запущенная однажды карта открыта и дальше.
       */
      if (!isMapUnlocked(mapDef, mapUnlockProgressOf(state))) {
        return state;
      }

      return mapRunPatch(state, mapId, mapDef, { keepEconomy: false });
    });
  },

  /**
   * Засчитать прохождение текущей карты.
   *
   * ЧТО ИЗМЕНИЛОСЬ. Раньше эта функция не вызывалась НИОТКУДА: `mapProgress` не рос,
   * `unlockedMaps` навсегда оставался стартовой парой карт, а понятия «пройти карту» в
   * игре не существовало. Теперь критерий определён явно (mapCompletionGoal — развёрнутая
   * база, число зданий по сложности) и проверяется в тике.
   *
   * Прохождение НЕ заканчивает партию: `activeMapData` остаётся на месте, игрок продолжает
   * строить здесь же. Раньше здесь стояло `activeMapData: null`, что для бесконечной игры
   * означало бы «карта исчезла из-под ног» ровно в момент успеха.
   *
   * Порядок карт берётся из каталога (`nextMapAfter`), а не из захардкоженного списка id:
   * новая карта в каталоге раньше в этот список не попадала, и цепочка молча обрывалась.
   */
  completeMap: () => {
    set((state) => {
      const { currentMapId, mapProgress, activeMapData } = state.maps;
      if (!currentMapId) return state;
      // Повторный вызов за ту же партию ничего не делает: критерий проверяется каждый
      // прогон тика, и без этого счётчик прохождений рос бы бесконечно.
      if (activeMapData?.completedAt) return state;

      const progress = mapProgress[currentMapId] ?? {
        completions: 0,
        bestTime: null,
        discovered: true,
      };

      const now = Date.now();
      const elapsed = activeMapData?.startedAt ? now - activeMapData.startedAt : null;
      const bestTime =
        elapsed !== null && (progress.bestTime === null || elapsed < progress.bestTime)
          ? elapsed
          : progress.bestTime;

      const nextMapId = nextMapAfter(currentMapId);
      const unlocksNext =
        nextMapId !== null &&
        !state.maps.unlockedMaps.includes(nextMapId as import('../core/gameTypes.maps').MapId);

      /*
       * Отметка «засчитано» нужна и тогда, когда записи о партии нет. Её нет на месте крушения:
       * новая игра и престиж ставят туда `activeMapData: null`. Без записи отметку было некуда
       * поставить, проверка раз в 2 секунды снова видела «цель достигнута», и прохождение
       * засчитывалось заново — со счётчиком (в живом сейве 1143 прохождения одной карты) и
       * уведомлением «Карта пройдена» каждые две секунды.
       */
      const mapDef = getMapDefinition(currentMapId);
      const runRecord: GeneratedMapData = activeMapData ?? {
        mapId: currentMapId,
        startedAt: now,
        gridDimensions: { width: state.grid.width, height: state.grid.height },
        modifiers: mapDef?.modifiers ?? [],
        activeEvents: [],
        discoveredArtifacts: [],
        stats: { buildingsPlaced: 0, resourcesProduced: 0, enemiesDefeated: 0, eventsTriggered: 0 },
      };

      return {
        maps: {
          ...state.maps,
          mapProgress: {
            ...mapProgress,
            [currentMapId]: {
              ...progress,
              completions: progress.completions + 1,
              bestTime,
            },
          },
          unlockedMaps: unlocksNext
            ? [...state.maps.unlockedMaps, nextMapId as import('../core/gameTypes.maps').MapId]
            : state.maps.unlockedMaps,
          activeMapData: { ...runRecord, completedAt: now },
        },
      };
    });

    // Уведомление — ПОСЛЕ set: сайд-эффект внутри апдейтера уже однажды стоил проекту
    // потерянных начислений (пункт 36).
    const { currentMapId } = get().maps;
    const mapDef = currentMapId ? getMapDefinition(currentMapId) : null;
    const nextId = currentMapId ? nextMapAfter(currentMapId) : null;
    const nextDef = nextId ? getMapDefinition(nextId) : null;
    // Пока раздела карт нет (пятая глава), «открыта карта» — сообщение о том, чего игрок
    // не видит. До неё веха — просто веха.
    const mapsVisible = isFeatureUnlocked('maps', chapterPrestigeOf(get()));
    get().addNotification({
      type: 'success',
      title: '🏁 Карта пройдена',
      message: !mapsVisible
        ? `${mapDef?.name ?? 'Карта'} освоена: станция выросла до отметки, веха записана.`
        : nextDef
          ? `${mapDef?.name ?? 'Карта'} освоена. Открыта карта «${nextDef.name}».`
          : `${mapDef?.name ?? 'Карта'} освоена. Это последняя карта в списке.`,
    });
  },

  // ═══════════════════════════════════════════════════════════════
  // ФАЗА 5: ПРОДВИНУТЫЕ НАСТРОЙКИ ЗДАНИЙ
  // ═══════════════════════════════════════════════════════════════

  /**
   * Обновить настройки тайла
   */
  updateTileSettings: (tileKey: string, updates: Partial<TileBuildingSettings>) => {
    set((state) => {
      const buildingId = state.grid.tiles[tileKey];
      if (!buildingId) return state;

      const existing = state.grid.tileSettings?.[tileKey] 
        ?? createDefaultTileSettings(tileKey, buildingId);

      return {
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              ...updates,
            },
          },
        },
      };
    });
  },

  /**
   * Установить режим работы здания
   */
  setBuildingMode: (tileKey: string, mode: BuildingMode) => {
    const updateTileSettings = get().updateTileSettings;
    updateTileSettings(tileKey, { mode });
  },

  // Режим и настройки сразу многим зданиям (bigplan 77): какие клетки меняются, решает bulkSettings.ts.
  setBuildingsMode: (tileKeys, mode) => {
    const { settings, changed } = spreadMode(get().grid, tileKeys, mode);
    if (changed === 0) return;
    set((state) => ({ grid: { ...state.grid, tileSettings: settings } }));
    get().addNotification(bulkSettingsNotice('mode', tileKeys.filter((key) => hasWorkMode(get().grid.tiles[key])).length, mode));
  },

  copyTileSettings: (tileKey, part) => {
    const { grid } = get();
    const { settings, changed } = copySettings(grid, tileKey, part);
    if (changed === 0) return;
    set((state) => ({ grid: { ...state.grid, tileSettings: settings } }));
    // Считаем и само здание: «Режим «Экономия»: 15 зданий» — столько же, сколько на кнопке.
    get().addNotification(bulkSettingsNotice(part, siblingsOf(grid.tiles, tileKey).length + 1, modeOf(settings, tileKey)));
  },

  /**
   * Добавить/обновить конфигурацию авто-продажи
   */
  updateAutoSell: (tileKey: string, config: AutoSellConfig) => {
    set((state) => {
      const buildingId = state.grid.tiles[tileKey];
      if (!buildingId) return state;

      const existing = state.grid.tileSettings?.[tileKey] 
        ?? createDefaultTileSettings(tileKey, buildingId);

      // Ищем существующий конфиг для этого ресурса
      const autoSell = [...existing.autoSell];
      const idx = autoSell.findIndex(c => c.resource === config.resource);
      
      if (idx >= 0) {
        autoSell[idx] = config;
      } else {
        autoSell.push(config);
      }

      return {
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              autoSell,
            },
          },
        },
      };
    });
  },

  /**
   * Добавить или заменить правило автоматизации (upsert по id).
   *
   * Правила ЛЕНИВО переносятся из старых `conditions` при первой же записи: сейв мог быть
   * сделан до появления конструктора, и редактор должен показать то, что игрок набирал.
   */
  upsertBuildingRule: (tileKey: string, rule: BuildingRule) => {
    set((state) => {
      const buildingId = state.grid.tiles[tileKey];
      if (!buildingId) return state;

      const existing = state.grid.tileSettings?.[tileKey]
        ?? createDefaultTileSettings(tileKey, buildingId);

      const rules = rulesOf(existing);
      const idx = rules.findIndex(r => r.id === rule.id);
      const nextRules = [...rules];
      if (idx >= 0) nextRules[idx] = rule;
      else nextRules.push(rule);

      return {
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              rules: nextRules,
              conditions: undefined,
            },
          },
        },
      };
    });
  },

  /**
   * Удалить правило автоматизации
   */
  removeBuildingRule: (tileKey: string, ruleId: string) => {
    set((state) => {
      const existing = state.grid.tileSettings?.[tileKey];
      if (!existing) return state;

      return {
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              rules: rulesOf(existing).filter(r => r.id !== ruleId),
              conditions: undefined,
            },
          },
        },
      };
    });
  },

  /**
   * Прогнать правила автоматизации по всей базе (bigplan 42).
   *
   * Вызывается ИГРОВЫМ ЦИКЛОМ раз в секунду, а не из `tick`: правила выдают уведомления,
   * то есть побочный эффект, а `addNotification` — это отдельный `set`. Вызов из апдейтера
   * `tick` был бы вложенным `set` внутри `set` — ровно тем шаблоном, который в этом проекте
   * уже молча терял начисления (пункт 36). Раз в секунду достаточно: правила читают
   * величины, которые заметно меняются секундами, а не кадрами.
   *
   * Уведомления копятся в локальный массив и раздаются ПОСЛЕ `set`.
   */
  applyBuildingRules: () => {
    const notices: RuleNotice[] = [];

    set((state) => {
      const tileSettings = state.grid.tileSettings;
      if (!tileSettings) return state;

      const keys = Object.keys(tileSettings);
      if (keys.length === 0) return state;

      /*
       * Показания считаются ЛЕНИВО, на первой клетке с правилами: у игрока, который
       * автоматизацией не пользуется, снимок по всем ресурсам и ценам собирался бы каждую
       * секунду впустую.
       */
      let readings: RuleReadings | null = null;
      let nextTileSettings: Record<string, TileBuildingSettings> | null = null;
      let nextTileDisabled: Record<string, boolean> | null = null;

      const isDisabled = (key: string) =>
        (nextTileDisabled ?? state.grid.tileDisabled)?.[key] ?? false;

      for (const tileKey of keys) {
        const settings = tileSettings[tileKey];
        if (!settings) continue;
        // Клетку могли снести, а настройки остаться: правила по пустому месту не гоняем.
        const buildingId = state.grid.tiles[tileKey];
        if (!buildingId) continue;

        const rules = rulesOf(settings);
        if (rules.length === 0) continue;

        if (!readings) readings = collectRuleReadings(state);

        const required = requiredDepositForBuilding(buildingId);
        const tileReadings: RuleTileReadings = {
          depositLeftPercent: required
            ? depositRatio(state.grid.depositReserves, tileKey) * 100
            : null,
        };

        const outcome = evaluateTileRules(
          tileKey,
          rules,
          { disabled: isDisabled(tileKey), mode: settings.mode, autoSell: settings.autoSell ?? [] },
          readings,
          tileReadings,
          buildingRuleFiredCache.get(tileKey),
        );

        buildingRuleFiredCache.set(tileKey, outcome.fired);
        if (outcome.notices.length > 0) notices.push(...outcome.notices);

        if (!outcome.changed) continue;

        /*
         * Остановка идёт в `grid.tileDisabled` — тот же флаг, что переключает кнопка
         * «ОТКЛЮЧИТЬ» в инспекторе и что читают карта с энергобалансом. Здания, которые
         * игра отключать не позволяет (`isBuildingDisableable`), правилам тоже не по зубам:
         * кнопки у них нет, и остановленное правилом здание игрок не смог бы вернуть.
         */
        if (outcome.next.disabled !== isDisabled(tileKey) && isBuildingDisableable(buildingId)) {
          if (!nextTileDisabled) nextTileDisabled = { ...(state.grid.tileDisabled ?? {}) };
          if (outcome.next.disabled) nextTileDisabled[tileKey] = true;
          else delete nextTileDisabled[tileKey];
        }

        if (outcome.next.mode === settings.mode && outcome.next.autoSell === settings.autoSell) continue;

        if (!nextTileSettings) nextTileSettings = { ...tileSettings };
        nextTileSettings[tileKey] = {
          ...settings,
          mode: outcome.next.mode,
          autoSell: outcome.next.autoSell,
        };
      }

      /*
       * Ни одно правило ничего не поменяло — возвращаем ТОТ ЖЕ state. Новые объекты
       * `tileSettings`/`tileDisabled` каждую секунду сбрасывали бы кэш ставок производства
       * (он сравнивает обе ссылки) и заставляли бы пересчитывать всю базу впустую.
       */
      if (!nextTileSettings && !nextTileDisabled) return state;

      return {
        grid: {
          ...state.grid,
          ...(nextTileSettings ? { tileSettings: nextTileSettings } : {}),
          ...(nextTileDisabled ? { tileDisabled: nextTileDisabled } : {}),
        },
      };
    });

    for (const notice of notices) {
      get().addNotification({
        type: 'info',
        title: 'Правило сработало',
        message: `${notice.tileKey}: ${notice.message}`,
      });
    }
  },

}));

/*
 * Мост «кредиты игры <-> финансы». Кредиты (займы) — инструмент игровых кредитов: тело
 * приходит в currency.credits, платежи списываются оттуда же. financeStore не может
 * импортировать gameStore напрямую (gameStore уже импортирует financeStore — был бы цикл),
 * поэтому доступ инжектируется здесь, при инициализации модуля.
 */
registerGameCreditsAdapter({
  read: () => useGameStore.getState().currency.credits,
  add: (amount) => {
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: s.currency.credits.add(amount) },
    }));
  },
  spend: (amount) => {
    // Проверка и списание в одном set: между чтением и записью проходит тик, который
    // тоже меняет credits, и раздельная проверка позволила бы уйти в минус.
    let ok = false;
    useGameStore.setState((s) => {
      if (s.currency.credits.lt(amount)) return s;
      ok = true;
      return {
        currency: { ...s.currency, credits: s.currency.credits.sub(amount) },
      };
    });
    return ok;
  },
  notice: (notice) => useGameStore.getState().addNotification(notice),
});

// Множитель и формула цены — в ядре: ими же ИКАР решает, влезет ли турель в накопитель (bigplan 71).
export { DOWNGRADE_REFUND_RATE, buildingCostMultiplierOf };

/**
 * Cost of the next copy of a building.
 *
 * `buildingCostMultiplier` is declared on several policies but was never read anywhere, so
 * policies advertising cheaper construction did nothing.
 *
 * The multiplier is read from the store by DEFAULT rather than passed in by each of the eight
 * call sites (five here, three in BuildingList). That is deliberate: if the displayed price and
 * the charged price could diverge, the bug would be worse than the missing feature — the player
 * would see one number and be billed another. Pass `costMultiplier` explicitly only in tests.
 */
export const calculateCost = (
  building: Building,
  costMultiplier?: number,
): Partial<Record<ResourceType, Decimal>> => {
  return nextCopyCost(building, costMultiplier ?? buildingCostMultiplierOf(useGameStore.getState()));
};

/**
 * Кредиты за следующую копию (аудит 12.2026, п. 72): те же политики и те же скидки престижа и
 * планеты, что у ресурсов, плюс множитель из редактора. Отдельно от `calculateCost`, потому что ресурсы берут
 * со склада базы, а кредиты — со счёта: панели сравнивают их с разными остатками.
 */
export const calculateCreditCost = (building: Building, costMultiplier?: number): Decimal =>
  buildCreditCost(building, costMultiplier ?? buildingCostMultiplierOf(useGameStore.getState()));

/**
 * Цена копии для СНОСА (аудит 12.2026, п. 128): без политик, но со скидкой престижа и планеты.
 *
 * Политику включают и выключают на минуту: «Приоритет энергии» удваивал возврат за здания,
 * купленные по обычной цене. Скидка престижа другая — она постоянная, и здание куплено уже по
 * ней: без неё снос при скидке глубже 25% приносил бы больше уплаченного. Планету посреди забега
 * тоже не сменить, а на «Творческом режиме» скидка 99% — снос возвращал бы 75-кратную цену.
 */
export const demolitionCostOf = (building: Building): Partial<Record<ResourceType, Decimal>> =>
  calculateCost(building, runCostMultiplierOf(useGameStore.getState()));

/**
 * Всё, что план сноса должен знать об активной сетке. Одно место на стор и панель выделения:
 * иначе показанный возврат разошёлся бы с начисленным.
 */
export function demolitionOptionsOf(
  state: GameState,
): NonNullable<Parameters<typeof planDemolition>[4]> {
  const { kind, grid } = activeGridOf(state);
  return {
    // Ядро есть только у базы; на платформе центр — обычная клетка, и старое здание там можно снести.
    baseKey: kind === 'base' ? keyOf(getBasePos(grid)) : undefined,
    tileJobs: grid.tileJobs,
    allTileJobs: allTileJobsOf(state),
    tileLevels: grid.tileLevels,
    tilePaidCredits: grid.tilePaidCredits,
    tileUpgradeCredits: grid.tileUpgradeCredits,
    isRuined: (key) =>
      requiredDepositForBuilding(grid.tiles[key]) !== null && isDepositExhausted(grid.depositReserves, key),
    maxRate: cheapestPolicyBuildingCost(),
  };
}

/** Самая большая скидка, которую вообще можно собрать политиками: ниже неё ничего не куплено. */
const cheapestPolicyBuildingCost = (): number =>
  Object.values(POLICIES).reduce((min, p) => min * Math.min(1, p.effects?.buildingCostMultiplier ?? 1), 1);

/*
 * ПРАВКИ АДМИНИСТРАТОРА ПОСРЕДИ ИГРЫ (core/tuning).
 *
 * Числа баланса читаются в момент использования и новых действий не требуют. Каталог зданий —
 * другое дело: определения лежат в state.buildings (цены, выработка, склады), поэтому при
 * смене правок здания пересобираются по каталогу с правками, а счётчики и прочие поля
 * состояния сохраняются (retuneBuildings). Лимиты складов пересчитываются тут же: тик сделал
 * бы это на следующем шаге, но в свёрнутой вкладке шага нет, а панель склада видна.
 *
 * Платформы (`galaxies.platforms[].buildings`) не трогаем: этот массив пуст у каждой платформы
 * — постройка на платформенной сетке в него не пишет, а производство и оборона платформ
 * берут определения из того же state.buildings (см. computePlatformTick/computePlatformDefense).
 *
 * Одна запись в стор, без вложенных set: состояние читается и пишется в одном синхронном
 * шаге, между ними ничего выполниться не может.
 */
subscribeTuning(() => {
  const state = useGameStore.getState();
  const buildings = retuneBuildings(state.buildings, getTunedBuildingCatalog());
  /*
   * Ставки для панели ресурсов закэшированы вместе с множителями политик и режимов — любая
   * правка может их сдвинуть, а кэш о ней не узнает. Один пересчёт на публикацию правок.
   */
  productionRatesCache.rates = null;
  // Те же множители, что у тика, — иначе склад мигнул бы вниз.
  setEnergyStorageMult(energyStorageFrom(state.politics.activePolicies, state.artifacts));
  setUpgradeCostMult(galaxyEffectsOf(state.proceduralGalaxies.galaxies).upgradeCost);
  const capsMult = baseCapsMultiplier(state);
  const resources = recomputeCaps(
    { ...state.resources },
    buildings,
    capsMult,
    state.grid,
  );
  /*
   * Правка цвета или текста каталог и склады не трогает — а публикуется так же, на каждое
   * движение ползунка. Новый объект ресурсов в этом случае будил бы все панели склада впустую.
   */
  const capsChanged = (Object.keys(resources) as ResourceType[]).some(
    (r) => !state.resources[r] || !resources[r].max.eq(state.resources[r].max),
  );
  if (buildings === state.buildings && !capsChanged) return;
  useGameStore.setState(buildings === state.buildings ? { resources } : { buildings, resources });
});

/** Сколько каких зданий стоит на этих полях. */
function countPlacedBuildings(grids: ReadonlyArray<{ tiles: Record<string, string> }>): Map<string, number> {
  const placed = new Map<string, number>();
  for (const grid of grids) {
    for (const id of Object.values(grid.tiles)) placed.set(id, (placed.get(id) ?? 0) + 1);
  }
  return placed;
}

/** Уровни клеток: у здания из старого сейва уровня нет вовсе, а тик и панель ждут число. */
function withTileDefaults(
  tiles: Record<string, string>,
  values: Record<string, number> | undefined,
  fallback: number,
): Record<string, number> {
  const out = { ...(values ?? {}) };
  for (const key of Object.keys(tiles)) if (!(key in out)) out[key] = fallback;
  return out;
}

/**
 * ПРИМЕНИТЬ СЕЙВ — единственное место, где загруженные данные становятся состоянием игры.
 *
 * ПОЧЕМУ ОДНА ФУНКЦИЯ
 * Обычная загрузка и кнопка «Загрузить» в списке разбирали сейв каждая своей копией по 500
 * строк, и обе читали СЫРОЙ payload мимо проверенного `deserializeGame`. Копии разошлись:
 * перезагрузка страницы удаляла контракты и ордера вместе с залогом, меняла запасы жил и
 * забывала карту дня, а «Загрузить» замораживала игру и оставляла задания прежней партии
 * (аудит 12.2026, п. 6, 14, 15, 16, 124, 125).
 *
 * ПРАВИЛА
 * 1. Берётся только результат `deserializeGame`; сырой сейв спрашивают лишь о том, БЫЛА ли в
 *    нём секция. Тип `LoadedGameState` перечисляет каждое поле GameState, поэтому новое поле
 *    без восстановления — ошибка компиляции, а не молчаливая потеря.
 * 2. Из текущего состояния не берётся ничего: иначе две партии снова смешаются.
 * 3. Сначала собирается весь патч, потом он применяется одним `setState`. Сейв, который не
 *    разобрать, — исключение, а состояние остаётся прежним.
 */
export function applyLoadedSave(rawSave: unknown, shiftMs?: number): void {
  prepareLoadedSave(rawSave, shiftMs)();
}

/** Разобрать сейв, ничего не меняя. Возвращает «применить»; нечитаемый сейв — исключение здесь. */
function prepareLoadedSave(rawSave: unknown, shiftMs?: number): () => void {
  const migrated = migrateSave(rawSave);
  // Пустой ответ, строка, чужой JSON: deserializeGame честно сделал бы из них новую партию,
  // и автосейв записал бы её поверх настоящей.
  if (!isReadableSave(migrated)) throw new Error('SAVE_UNREADABLE');

  const read = deserializeGame(migrated);
  const now = Date.now();
  // Часы компьютера с тех пор перевели или это другой компьютер: сроки едут вместе с ними (timeShift.ts).
  const shift = shiftMs ?? futureShiftMs(read.lastTick, now);
  const restored = shift === 0 ? read : { ...read, ...shiftTimers(read, shift) };
  const { tiles } = restored.grid;

  /*
   * Счётчики зданий — по клеткам, а не по списку в сейве: от них зависит цена следующей копии.
   * Платформы строятся тем же каталогом и тем же счётчиком (см. mapRunPatch), их клетки
   * считаются наравне с базой.
   */
  const placed = countPlacedBuildings([restored.grid, ...restored.galaxies.platforms.map((p) => p.grid)]);
  const buildings = placed.size > 0
    ? restored.buildings.map((b) => ({ ...b, count: placed.get(b.id) ?? 0 }))
    : restored.buildings;

  /*
   * Лимиты складов — тем же множителем, что и в тике: с ёмкостью артефактов и с политикой
   * аккумуляторов. Без них загрузка считала склад меньше настоящего и срезала накопленное.
   */
  const tileLevels = withTileDefaults(tiles, restored.grid.tileLevels, 1);
  setEnergyStorageMult(energyStorageFrom(restored.politics.activePolicies, restored.artifacts));
  setUpgradeCostMult(galaxyEffectsOf(restored.proceduralGalaxies.galaxies).upgradeCost);
  const capsMult = baseCapsMultiplier(restored);
  const capped = recomputeCaps(restored.resources, buildings, capsMult, { tiles, tileLevels, tileJobs: restored.grid.tileJobs });
  const buffers = clampBaseBufferToCaps(restored.grid.buffers, capped);

  /*
   * Поле. Размер — из сейва; дорастить можно только до «карта + купленные уровни» (runGridSize).
   * Запасы жил досыпаются лишь клеткам, у которых их не было (сейвы до истощения), а сейв без
   * месторождений получает свежую раскладку своей карты. Порядок важен: сначала запасы, потом
   * расширение — новая полоса приносит свои жилы вместе с запасами.
   */
  const mapId = restored.maps.currentMapId;
  let grid: GameState['grid'] = {
    ...restored.grid,
    tileLevels,
    tileEvolutionLevels: withTileDefaults(tiles, restored.grid.tileEvolutionLevels, 0),
    buffers,
    // Живут один шаг и одну наводку мыши: из сейва они приехали бы чужими.
    activeTransports: [],
    highlightedBuildingId: null,
  };
  if (!migrated.grid?.deposits) {
    const field = generateDeposits(grid.width, grid.height, mapDepositOptions(mapId));
    grid = { ...grid, deposits: field.deposits, depositReserves: field.reserves };
  }
  const size = gridSizeForLoadedMap(grid, runGridSize(mapId, restored.research.levels));
  grid = ensureGridSize(withDepositReserves(grid) as typeof DEFAULT_GRID, size.width, size.height, mapId);

  /*
   * Враги у платформ, записанные до правки п. 149: их прочность считалась от первого уровня и в сотни
   * раз выше нынешней. Пересчитываем, иначе старая волна добивала бы платформу и после выкатки.
   */
  const platforms = restored.galaxies.platforms.map((p) => {
    const enemies = normalizePlatformEnemies(p.galaxyId, p.combat.enemies);
    return enemies === p.combat.enemies ? p : { ...p, combat: { ...p.combat, enemies } };
  });

  /*
   * Корабли, приписанные к платформе или каравану, которых больше нет, никого не защищают и заняты
   * (аудит 12.2026, п. 146) — возвращаем их на базу.
   */
  const posts = new Set([
    BASE_POST,
    ...restored.galaxies.platforms.map((p) => p.id),
    ...restored.intergalacticLogistics.caravans.map((c) => c.id),
  ]);
  const ships = restored.fleet.ships.map((ship) => {
    if (!ship.assignedTo || posts.has(ship.assignedTo)) return ship;
    const { assignedTo: _gone, onCall: _call, homePost, ...free } = ship;
    // Караван доехал, пока игрока не было: охранник возвращается на свой пост, как и в игре (bigplan 73).
    if (homePost && posts.has(homePost)) return { ...free, assignedTo: homePost };
    return { ...free, status: ship.status === 'defending' ? ('idle' as const) : ship.status };
  });

  /*
   * Голос ИКАРа (Scens/15, §2). Сейв старее этой секции приходит с пустым `said`, а это признак
   * нового забега, по которому играется пролог. Для застроенной базы он был бы ложью («энергии —
   * на пару построек» при трёх десятках зданий), поэтому помечаем его прозвучавшим молча.
   */
  const icarus = Object.keys(tiles).length > 0 && Object.keys(restored.icarus.said).length === 0
    ? { ...restored.icarus, said: markPrologueSeen(restored.icarus.said, now) }
    : restored.icarus;

  const loaded: LoadedGameState & Pick<GameState, 'uiPrefs' | 'offlineMining' | 'energyDemonRent' | 'energyOther' | 'energyFlow'> = {
    ...restored,
    // Сейв старше этой секции: умолчания, а пины подтянет разовый перенос из аккаунта
    // (accountPinsImported, bigplan.md, пункт 30.2).
    uiPrefs: restored.uiPrefs ?? structuredClone(INITIAL_UI_PREFS),
    resources: syncResourcesFromBase(capped, buffers),
    buildings,
    grid,
    fleet: { ...restored.fleet, ships },
    galaxies: { ...restored.galaxies, platforms },
    icarus,
    demons: {
      ...restored.demons,
      // Аренда за шаг и совет Оракула: их пересчитывает первый же шаг.
      rentPaid: INITIAL_DEMONS.rentPaid,
      oracleRecommendationId: null,
      oracleRecommendationRoiSeconds: null,
    },
    stats: {
      ...restored.stats,
      sessionsCount: restored.stats.sessionsCount + 1,
      currentSessionStart: now, // Новая сессия начинается при загрузке
    },
    // Иначе первый же шаг прогнал бы всё отсутствие одним dt.
    lastTick: now,
    energyDemonRent: D(0),
    energyOther: D(0),
    energyFlow: EMPTY_ENERGY_FLOW,
    // Отчёт прежней базы: «Забрать» начислило бы чужие ставки в только что загруженную.
    offlineMining: null,
  };

  /*
   * Дальше — только применение. Память модулей рядом со стором тоже от прежней базы: фронты
   * правил автоматизации, фаза медленных подсистем, маршруты логистики.
   */
  return () => {
    resetBuildingRuleCache();
    resetTickSchedule();
    logisticsCache.reset();
    /*
     * Финансы живут в отдельном сторе (clearAllUserData стирает finance-storage). Берутся из
     * МИГРИРОВАННОГО сейва: v3 именно там сдувает вклад, раздутый старой ставкой.
     */
    hydrateFinance(migrated.finance);
    // Какие админские выдачи уже начислены в этом сейве — иначе очередь начислит их снова.
    hydrateAppliedGrants(migrated.appliedGrants);
    restartClock(awayClock, readSaveMarks(migrated).simulated ?? 0);
    useGameStore.setState(loaded);
  };
}
