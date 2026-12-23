import { create } from 'zustand';
import type Decimal from 'break_eternity.js';
import type {
  AegisState,
  Building,
  CombatState,
  Contract,
  DemonId,
  DemonsState,
  DepositType,
  Enemy,
  ExpeditionState,
  GameState,
  GridCoord,
  GridState,
  MarketEvent,
  MetaState,
  NanoSwarmChannel,
  ProductionMatrixState,
  ProductionMatrixUpgradeId,
  QuantumNetState,
  QuantumNetUpgradeId,
  RandomEvent,
  RandomEventsState,
  ResearchState,
  ResourceState,
  ResourceType,
  ShipModuleId,
  ShipState,
  StarChartState,
  TradeResourceType,
  TradingOrder,
  MegastructureId,
  EndingId,
} from '../core/gameTypes';
import { D, formatNumber } from '../core/math/format.ts';
import { RESOURCE_LABEL } from '../core/constants/labels';
// NOTE: ./gameSave imports the INITIAL_* constants back from this module, so these two form
// an import cycle. It is safe because every cross-module reference happens inside a function
// body (serializeGame/deserializeGame are called from actions; the INITIAL_* are read inside
// decoders), never at module-evaluation time — ESM live bindings are already initialised by
// the time either side runs.
import { SAVE_VERSION, serializeGame, deserializeGame, migrateSave, type LoadedGameState } from './gameSave';
// Финансы — отдельный store, поэтому их снимок добавляется к payload здесь, а не внутри
// serializeGame (который работает только с GameState).
import { serializeFinance, hydrateFinance, registerGameCreditsAdapter, resetFinanceState } from './financeStore';
import { baseResearchPointsPerSecond, currencyProximityMultipliers } from '../core/production/currencyRates';
import { saveCurrentSaveIdToServer, getAuthHeaders, isAuthenticated, getCurrentSlotId } from '../utils/settingsApi';
import { ackGrants, fetchPendingGrants, type PendingGrant } from '../utils/grantsApi';
import { getSaveSession, getWriterId, markSaveLoaded, noteWorkingRow, patchSaveSession } from './saveRevision';
import { saveProblemText, toSaveReason, unpaidSavedAt } from './savePolicy';
import { createSaveWriter } from './saveWriter';
import { dropSnapshot, putSave, writeSnapshot } from './saveTransport';
import { fetchSlotSave, loadProblemText } from './saveLoader';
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
  computeShipExpeditionDurationMs,
  computeShipRewardMultiplier,
  computeShipSteelBonusChance,
} from '../core/constants/ship';
import {
  STAR_CHART_UPGRADE_DEFS,
  computeStarChartAnomalyChance,
  computeStarChartAnomalySteelBonus,
  computeStarChartDurationMultiplier,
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
import {
  QUANTUM_NET_UPGRADE_DEFS,
  computeChronoShiftStartingBonus,
  computeMemoryPreservationEnabled,
  quantumNetUpgradeCost,
} from '../core/constants/quantumNet';
import { updateAllProximityMultipliers } from '../utils/proximityHelpers';
import { getProximityRulesForBuilding } from '../core/constants/proximityRules';
import { TECHNOLOGIES, canResearchTechnology } from '../core/constants/technologies';
import { getEvolutionMultiplier } from '../core/constants/buildingEvolutions';
import { POLICIES, canActivatePolicy } from '../core/constants/policies';
import { aggregatePolicyEffects } from '../core/production/policyEffects';
import { GALAXIES, galaxyUnlockBlock, galaxyUnlockCost } from '../core/constants/galaxies';
import { SHIP_DEFINITIONS, calculateShipStats, calculateShipUpgradeCost, generateShipName } from '../core/constants/ships';
import { type EnemyType, ENEMY_DEFINITIONS, getBossForLevel, createPlatformEnemy } from '../core/constants/enemies';
import { calculateLogisticsEfficiency } from '../utils/logisticsHelpers';
import { EVENT_CONFIGS, EVENT_EFFECTS, BASE_EVENT_INTERVAL_MIN, BASE_EVENT_INTERVAL_MAX, isRareEvent } from '../core/constants/randomEvents';
import { getAchievementById } from '../core/constants/achievements';
import { MEGASTRUCTURES, GAME_ENDINGS, achievedEndingIds, canBuildMegastructure, getMegastructureRewards, checkEndingRequirements, endingCheckStateFrom } from '../core/constants/megastructures';
import { BASE_ASCENSION_REQUIREMENTS } from '../core/constants/ascension';
import { ANCIENT_ARTIFACT_GALAXY, nextAncientArtifact } from '../core/constants/ancientArtifacts';
import { markPrologueSeen, obsoleteLines, selectIcarusLine, type IcarusVerbosity } from '../core/icarus/icarus';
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
import { canBuyPrestigeUpgrade, getTotalPrestigeBonuses, prestigeRunMultipliers, prestigeUpgradeCost, quantumPointBreakdown, type QuantumPointsInput } from '../core/constants/prestige';
import { calculateArtifactBonuses, calculateMaxSlots, calculateUsedSlots, getUpgradeCost, shouldDropArtifactFromGalaxy, generateGalaxyArtifact } from '../utils/artifactHelpers';
import {
  canClaimDailyReward,
  claimDailyReward as applyDailyRewardClaim,
  collectContainer,
  generateDailyRewardsCalendar,
  updateDailyLogin,
  updateTimeBasedRewards,
} from '../utils/dailyRewardsHelpers';
import { describeGrantedReward, describeOverflow, settleResourceReward, type SettledReward } from '../core/systems/rewardGrant';
import { STARTER_QUESTS, questReward } from '../core/constants/quests';
import { getTotalRepeatableBonuses, getMaxLevelPerAscension, calculateRepeatableCost } from '../utils/repeatableResearchHelpers';
import { shouldSpawnSignal, spawnSignal, calculateNextSignalTime, removeExpiredBoosts, isSignalExpired, getSignalRewardDescription, createBoostFromReward } from '../utils/signalHelpers';
import { REPEATABLE_RESEARCHES } from '../core/constants/repeatableResearch';
import { BUILDING_EVOLUTIONS, getNextEvolution } from '../core/constants/buildingEvolutions';
import { generateGalaxy, getDiscoveryCost } from '../utils/galaxyGenerator';
import { localizeGeneratedName, resourceLabel } from '../core/i18n/label';
import {
  UPGRADE_COST_GROWTH,
  buildDurationSeconds,
  collectCompletedJobs,
  effectiveDisabledTiles,
  upgradeDurationSeconds,
  type TileJob,
} from '../core/systems/construction';
import { createJob, splitCompleted, type Job } from '../core/systems/jobs';
import { scanGrid } from '../core/systems/gridScan';
import { createStorageRouter, expandWarehouseProductionMultipliers } from '../core/systems/storageNetwork';
import { createBufferAccess, deliveryBuffer } from '../core/systems/tickBuffers';
import { expeditionLootLine } from '../core/systems/expeditionLoot';
import { SHIP_SCRAP_REFUND_RATE } from '../core/systems/confirmTexts';
import { computeEnergyBalance, withUnpoweredTiles } from '../core/systems/energyBalance';
import { chapterPrestigeOf, chapterStepsRemaining, currentChapter, isFeatureUnlocked, isSectionUnlocked } from '../core/constants/chapters';
import { blueprintPurchaseBlock, getBlueprint, isBuildingBlueprintOwned, isTechnologyBlueprintOwned } from '../core/constants/blueprints';
import { generateCurrencies } from '../core/systems/currencyGeneration';
import { outputMultiplier } from '../core/systems/productionOutput';
import { advancePeakMeter, createPeakMeter } from '../core/systems/runPeak';
import { netRatePerSecond } from '../core/systems/netRate';
import {
  buyUnitPrice,
  marketQuote,
  sellUnitPrice,
  tradeLinePerSecond,
  tradeTermsFrom,
  tradeTermsOf,
} from '../core/systems/marketPrice';
import { buyOrderCollateral, settleLimitOrders } from '../core/systems/marketOrders';
import { autoSellAmount } from '../core/systems/autoSell';
import { autoSortVictims } from '../core/systems/autoSort';
import { megastructureTechnologies } from '../core/systems/megastructureAccess';
import { EMPTY_MASTERY, bumpMastery, isDemonMastered } from '../core/systems/demonMastery';
import { seededRng } from '../core/math/seededRng';
import { dropExpiredEvents, eventNotificationType, nextEventDelay } from '../core/systems/randomEventSchedule';
import { runScrubber, stepPollution } from '../core/systems/pollution';
import { advanceSchedule, createTickSchedule } from '../core/systems/tickSchedule';
import { countBuildings, isEmptyPlan, planDemolition, uncountBuildings } from '../core/systems/demolition';
import { activeGridOf, clearTiles, patchActiveGrid } from '../core/systems/activeGrid';
import { placementRefusal } from '../core/systems/placement';
import { isUpgradeUseful } from '../core/systems/upgradeUse';
import {
  EXTRACTABLE_DEPOSITS,
  STARTER_MAP_DEPOSITS,
  absentOnGrid,
  drainDeposit,
  ensureReserves,
  generateDepositField,
  depositRatio,
  isDepositExhausted,
  requiredDepositForBuilding,
  rollRuinRefundRate,
  type DepositReserves,
} from '../core/systems/deposits';
import {
  describeGrant,
  measureGrant,
  type GrantOutcome,
  isEmptyGrant,
  parseGrantDeltas,
  selectAckableGrants,
  selectGrantsForSlot,
} from '../core/systems/adminGrant';
import { computeOfflineMining } from '../core/systems/offlineProgress';
import { computePlatformTick } from '../core/systems/platformProduction';
import {
  BASE_SHIELD_ID,
  BASE_TURRET_ID,
  countBaseDefense,
} from '../core/systems/baseDefenseStatus';
import {
  applyPlatformDamage,
  computePlatformDefense,
  platformBuildLock,
  platformDefenseDps,
  platformShieldMax,
  releaseOrphanShips,
} from '../core/systems/platformDefense';
import { canPlaceOnGrid } from '../core/systems/defensePlacement';
import { freeDepositTypes, isOracleCandidate, pickFastestPayback, type OracleGate } from '../core/systems/oracleAdvice';
import { payTransportFuel } from '../core/systems/transportFuel';
import { stockCeiling } from '../core/systems/stockCeiling';
import { playSfx } from '../core/audio/sfx';
import { SCENARIO_DONE_TITLE, availableScenarioSteps, chapterCountersNow, isFirstWaveNear, type ScenarioStep } from '../core/constants/scenario';
import { getTuningOverrides, getTuningVersion, subscribeTuning, whenTuningReady } from '../core/tuning/tuning';
import { applyBuildingTuning, setBaseBuildingCatalog } from '../core/tuning/buildingTuning';
import { balanceDecimal, balanceNumber, resourceName, tuneFields, tuneRecord } from '../core/tuning/balance';
import { marketPriceView } from '../core/constants/market';

/*
 * Когда последний раз проверяли условие текущей цели сценария. Вне стора: это троттлинг,
 * а не игровое состояние, и в сейв ему попадать незачем.
 */
let lastScenarioCheckAt = 0;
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
    ...serializeGame(state),
    // Непринятый отчёт об отсутствии остаётся неоплаченным и в сейве — см. unpaidSavedAt.
    savedAt: unpaidSavedAt(now, state.offlineMining),
    // Когда собран payload. Отдельно от savedAt: тот — точка отсчёта офлайна и может быть сдвинут,
    // а по этому полю локальный снимок решает, новее ли он серверной версии.
    writtenAt: now,
    finance: serializeFinance(),
    appliedGrants: serializeAppliedGrants(),
  };
}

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
});

/** Локальный снимок для закрытия вкладки: сеть в этот момент уже не работает (аудит 12.2026, п. 17). */
export const snapshotWorkingSave = (): boolean => workingSave.snapshot();

/**
 * Отдельная копия партии: новая строка или явная перезапись прежней копии. Рабочую строку и её
 * версию не трогает. `data` — чужой payload (импорт из файла); без него пишется текущая база.
 */
export async function writeSaveCopy(copy: {
  name: string;
  saveId?: number;
  baseRevision?: number;
  data?: Record<string, unknown>;
}): Promise<{ ok: boolean; save?: any; error?: string }> {
  if (!isAuthenticated()) return { ok: false, error: 'NOT_AUTHENTICATED' };
  const { loaded, slotId } = getSaveSession();
  // Копия стартовой заглушки базу не сотрёт, но игрок примет её за свою контрольную точку.
  if (!loaded && !copy.data) return { ok: false, error: 'NOT_LOADED' };

  const reply = await putSave({
    saveType: 'manual',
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

type LoadResult = { ok: true; flush?: boolean } | { ok: false; error: string };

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
 */
function runLoad(body: () => Promise<LoadResult>): Promise<LoadResult> {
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
    patchSaveSession({ loading: false, loadError: result.ok || opened ? null : result.error });
    if (!result.ok && opened) {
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
 * Остановить или запустить клетку — ЕДИНСТВЕННОЕ место, где меняется `grid.tileDisabled`
 * поштучно (bigplan 42). Возвращает частичное состояние для `set`.
 *
 * Возвращает ПУСТОЙ патч, если значение не меняется: кэш ставок производства сравнивает
 * `tileDisabledRef` по ссылке (см. `core/systems/construction.ts`), и новый объект на каждую
 * секундную проверку правил сбрасывал бы пересчёт всей базы.
 */
function setTileDisabled(state: GameState, tileKey: string, disabled: boolean): Partial<GameState> {
  const current = state.grid.tileDisabled?.[tileKey] ?? false;
  if (current === disabled) return {};

  const tileDisabled = { ...(state.grid.tileDisabled ?? {}) };
  if (disabled) tileDisabled[tileKey] = true;
  // Ложь не храним: запись `false` для каждой когда-либо выключенной клетки — мусор в сейве.
  else delete tileDisabled[tileKey];

  return { grid: { ...state.grid, tileDisabled } };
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
    energyConsumption: state.energyConsumption?.toNumber() ?? 0,
    credits: state.currency.credits.toNumber(),
    // efficiencyMultiplier — доля СОХРАНЁННОГО производства, игрок же думает про штраф.
    pollutionPenalty: Math.max(0, (1 - (state.pollution?.efficiencyMultiplier ?? 1)) * 100),
    happiness: state.culture?.happiness?.current ?? 100,
  };
}
import { getMapDefinition, isMapUnlocked, nextMapAfter, type MapUnlockProgress } from '../core/constants/maps';
import {
  CULTURE_BUILDINGS,
  isCultureBuilding,
  isCultureBuildingAvailable,
  aggregateCultureEffects,
  countCultureBuildings,
  cultureGridBuildings,
  cultureResearchPerSecond,
} from '../core/constants/cultureBuildings';
import { getCultureLevel, getCultureProgress } from '../core/constants/cultureLevels';
import { cultureLevelUpNotice } from '../core/systems/cultureLevelSignal';
import { calculateHappiness, calculateHappinessTrend, smoothHappinessTransition } from '../utils/happinessCalculator';
import type { PrestigeUpgradeId } from '../core/gameTypes';
import type { GeneratedMapData, MapId } from '../core/gameTypes.maps';
import type { Quest, QuestState } from '../core/gameTypes.tutorial';
import type {
  TileBuildingSettings,
  BuildingMode,
  ResourcePriority,
  AutoSellConfig,
  StorageLimit,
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

/*
 * ЧИСЛА БАЛАНСА — ПАРАМЕТРЫ РЕДАКТОРА (core/tuning). Константы этого файла стали объявлениями
 * `balanceNumber`/`balanceDecimal`: значение по умолчанию прежнее, администратор меняет его из
 * админ-панели, правка приходит по SSE. Читать — `.get()` (`.dec()` для Decimal) В МОМЕНТ
 * ИСПОЛЬЗОВАНИЯ: копия в модульной константе правку посреди игры не увидела бы.
 */
const MARKET_UPDATE_SECONDS = balanceNumber({
  key: 'market.update_seconds',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Интервал обновления цен биржи',
  unit: 'с',
  default: 30,
  // Чаще секунды тик пересчитывал бы рынок на каждом шаге без всякого смысла для игрока.
  min: 1,
  max: 3600,
  step: 1,
});
const MARKET_VOLATILITY = balanceNumber({
  key: 'market.volatility',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Разброс цены за одно обновление',
  hint: 'Доля: 0.05 — цена гуляет в пределах ±5%',
  default: 0.05,
  min: 0,
  max: 0.9,
  step: 0.01,
});
const MARKET_PULL_TO_BASE = balanceNumber({
  key: 'market.pull_to_base',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Притяжение цены к базовой за обновление',
  hint: 'Доля: 0.1 — цена сдвигается на 10% пути к базовой',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.01,
});
const MARKET_MIN_PRICE = balanceNumber({
  key: 'market.min_price',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Нижняя граница цены',
  unit: '₡',
  default: 0.05,
  min: 0.0001,
  max: 1e6,
  step: 0.01,
});
const MARKET_MAX_PRICE = balanceNumber({
  key: 'market.max_price',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Верхняя граница цены',
  unit: '₡',
  default: 999999,
  min: 1,
  max: 1e15,
  step: 1000,
});
const MARKET_NORMAL_EVENT_CHANCE = balanceNumber({
  key: 'market.normal_event_chance',
  group: 'Рынок',
  section: 'События рынка',
  label: 'Шанс обычного рынка при смене события',
  hint: 'Доля: 0.5 — в половине случаев без особого события',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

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
const MAX_ACTIVE_CONTRACTS = balanceNumber({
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

type ContractTier = 'easy' | 'medium' | 'hard' | 'epic';

const CONTRACT_TIER_LABEL: Record<ContractTier, string> = {
  easy: 'Лёгкий',
  medium: 'Средний',
  hard: 'Сложный',
  epic: 'Эпический',
};

/**
 * Требования и награды контракта по сложности. Таблица, а не четыре литерала по месту: так
 * её поля становятся параметрами редактора (группа «Контракты», подгруппа — сложность).
 */
const CONTRACT_TIERS: Record<
  ContractTier,
  {
    requirementScale: number;
    resourceCount: number;
    credits: number;
    researchPoints: number;
    influence: number;
    durationSeconds: number;
  }
> = {
  easy: { requirementScale: 50, resourceCount: 1, credits: 100, researchPoints: 5, influence: 1, durationSeconds: 180 },
  medium: { requirementScale: 200, resourceCount: 2, credits: 500, researchPoints: 20, influence: 5, durationSeconds: 240 },
  hard: { requirementScale: 800, resourceCount: 3, credits: 2500, researchPoints: 100, influence: 25, durationSeconds: 300 },
  epic: { requirementScale: 3000, resourceCount: 4, credits: 15000, researchPoints: 500, influence: 150, durationSeconds: 420 },
};

for (const tier of Object.keys(CONTRACT_TIERS) as ContractTier[]) {
  tuneFields(CONTRACT_TIERS[tier], {
    prefix: `contracts.${tier}`,
    group: 'Контракты',
    section: `Сложность: ${CONTRACT_TIER_LABEL[tier]}`,
    fields: {
      requirementScale: {
        label: 'Объём поставки на ресурс',
        hint: 'Каждое требование — от половины до полутора этого числа',
        min: 1,
        max: 1e9,
        step: 10,
      },
      resourceCount: {
        label: 'Сколько разных ресурсов требуется',
        hint: 'Из руды, льда, углерода и стали — не больше четырёх',
        min: 1,
        max: 4,
        int: true,
      },
      credits: { label: 'Награда: кредиты', unit: '₡', min: 0, max: 1e12, step: 10 },
      researchPoints: { label: 'Награда: очки исследований', min: 0, max: 1e9, step: 1 },
      influence: { label: 'Награда: влияние', min: 0, max: 1e9, step: 1 },
      durationSeconds: { label: 'Срок контракта', unit: 'с', min: 10, max: 86400, step: 10 },
    },
  });
}

const CONTRACT_SPEED_BONUS_SHARE = balanceNumber({
  key: 'contracts.speed_bonus_share',
  group: 'Контракты',
  section: 'Выдача',
  label: 'Бонус за скорость',
  hint: 'Доля награды сверху, если уложиться в половину срока: 0.5 — +50%',
  default: 0.5,
  min: 0,
  max: 10,
  step: 0.05,
});

/*
 * Таймер выдачи живёт в модуле, а не в MarketState, по двум причинам: в срезе нет такого
 * поля (тип общий с сервером), и таймер НЕ должен переживать перезагрузку — иначе после
 * ночи офлайна накопился бы «долг» и контракты высыпались бы пачкой.
 * Значение всегда выставляется как now + интервал (не += ), поэтому серия догоняющих
 * шагов тика в одном кадре не может выдать больше одного контракта.
 */
let nextContractAt = 0;

/**
 * Единственная фабрика контрактов: и ручной generateContract, и автовыдача в тике идут
 * через неё. Раньше существовали две разошедшиеся копии — у той, что в тике, не было ни
 * speedBonus, ни acceptedAt, ни зависящего от сложности срока.
 */
function createContract(now: number): Contract {
  const tiers = ['easy', 'medium', 'hard', 'epic'] as const;
  const tier = tiers[Math.floor(Math.random() * tiers.length)];
  // Таблица читается в момент выдачи: правка администратора действует на следующий контракт.
  const spec = CONTRACT_TIERS[tier];

  // Требования по ресурсам зависят от сложности
  const mult = spec.requirementScale;

  const resources: TradeResourceType[] = ['ore', 'ice', 'carbon', 'steel'];
  const reqCount = spec.resourceCount;
  // sort() перемешивает копию, а не сам массив-константу: иначе порядок утекал бы между вызовами.
  const selectedResources = [...resources].sort(() => Math.random() - 0.5).slice(0, reqCount);

  const requirements: Partial<Record<ResourceType, Decimal>> = {};
  selectedResources.forEach(res => {
    requirements[res] = D(mult * (0.5 + Math.random()));
  });

  const bonusShare = CONTRACT_SPEED_BONUS_SHARE.get();

  return {
    id: `contract_${now}_${Math.random().toString(36).slice(2, 11)}`,
    title: `Контракт уровня ${CONTRACT_TIER_LABEL[tier]}`,
    description: `Доставьте необходимые ресурсы`,
    requirements,
    rewards: {
      credits: D(spec.credits),
      researchPoints: D(spec.researchPoints),
      influence: D(spec.influence),
    },
    // Бонус за скорость: +50% наград, если уложиться в половину срока
    speedBonus: {
      credits: D(spec.credits * bonusShare),
      researchPoints: D(spec.researchPoints * bonusShare),
      influence: D(spec.influence * bonusShare),
    },
    acceptedAt: now, // контракт считается принятым в момент выдачи
    // Срок жизни в миллисекундах: 3, 4, 5 и 7 минут по умолчанию
    expiresAt: now + spec.durationSeconds * 1000,
    tier,
  };
}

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
}

/*
 * 120, а не 60 (Scens/17 §4.1, Scens/18): при волне в 18 с минутный интервал держал базу в бою
 * 30 % времени — для фабричной игры много. «Мирное сосуществование» удваивает до 240.
 */
const WAVE_INTERVAL_SECONDS = balanceNumber({
  key: 'combat.wave_interval_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Интервал между волнами',
  hint: 'Политики «мирного» толка умножают его',
  unit: 'с',
  default: 120,
  // Меньше секунды волна начиналась бы, не успев закончиться предыдущая.
  min: 1,
  max: 86400,
  step: 5,
});
/*
 * Первая волна забега — не раньше десяти минут (Scens/18, §4). Раньше она шла на 60-й секунде,
 * а первую турель игрок физически мог поставить минут через 15–25 (сталь → технология →
 * плавильня, плюс 550 ⚡ при ёмкости 500): база стояла на 0 HP и работала на половину всё
 * это время. Если оборона появилась раньше — ждать незачем, волна через обычный интервал
 * (см. тик: waveEndsAt === 0 означает «волн в этом забеге ещё не было»).
 */
const FIRST_WAVE_DELAY_SECONDS = balanceNumber({
  key: 'combat.first_wave_delay_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Отсрочка первой волны забега',
  hint: 'Если оборона построена раньше — волна через обычный интервал',
  unit: 'с',
  default: 600,
  min: 0,
  max: 86400,
  step: 30,
});
const WAVE_DURATION_SECONDS = balanceNumber({
  key: 'combat.wave_duration_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Длительность волны',
  unit: 'с',
  default: 18,
  min: 1,
  max: 3600,
  step: 1,
});
const SPAWN_INTERVAL_SECONDS = balanceNumber({
  key: 'combat.spawn_interval_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Интервал появления врагов в волне',
  hint: 'Одновременно на поле не больше 40 врагов',
  unit: 'с',
  default: 1.8,
  // Ноль зациклил бы спавн в одном тике (next += 0).
  min: 0.05,
  max: 600,
  step: 0.1,
});
const BASE_MAX_HP = balanceDecimal({
  key: 'combat.base_max_hp',
  group: 'Бой',
  section: 'База',
  label: 'Прочность базы',
  hint: 'Для нового забега: у идущего прочность лежит в сейве и меняется со следующим сбросом',
  unit: 'HP',
  default: 100,
  min: 1,
  max: 1e12,
  step: 10,
});
const ENEMY_IMPACT_DAMAGE = balanceDecimal({
  key: 'combat.enemy_impact_damage',
  group: 'Бой',
  section: 'Волны',
  label: 'Урон врага, дошедшего до базы',
  unit: 'HP',
  default: 12,
  min: 0,
  max: 1e12,
  step: 1,
});

// Base HP mechanics
const BASE_REGEN_PER_SECOND = balanceDecimal({
  key: 'combat.base_regen_per_second',
  group: 'Бой',
  section: 'База',
  label: 'Восстановление базы вне боя',
  unit: 'HP/с',
  default: 0.5,
  min: 0,
  max: 1e9,
  step: 0.1,
}); // HP восстановление вне боя
const BASE_REGEN_COOLDOWN_SECONDS = balanceNumber({
  key: 'combat.base_regen_cooldown_seconds',
  group: 'Бой',
  section: 'База',
  label: 'Задержка восстановления после удара',
  unit: 'с',
  default: 5,
  min: 0,
  max: 3600,
  step: 1,
}); // Задержка после атаки перед регеном
const BASE_DAMAGE_PRODUCTION_PENALTY_MAX = balanceNumber({
  key: 'combat.damage_production_penalty_max',
  group: 'Бой',
  section: 'База',
  label: 'Штраф производства при разрушенной базе',
  hint: 'Доля при 0 HP: 0.5 — производство вдвое ниже; растёт линейно с уроном',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
}); // Максимальный штраф производства (50%) при HP = 0
const EMERGENCY_REPAIR_COST_ENERGY = balanceDecimal({
  key: 'combat.emergency_repair_cost_energy',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Цена ремонта: энергия',
  unit: '⚡',
  default: 500,
  min: 0,
  max: 1e12,
  step: 10,
}); // Стоимость экстренного ремонта
const EMERGENCY_REPAIR_COST_STEEL = balanceDecimal({
  key: 'combat.emergency_repair_cost_steel',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Цена ремонта: сталь',
  default: 50,
  min: 0,
  max: 1e12,
  step: 5,
});
const EMERGENCY_REPAIR_HP = balanceDecimal({
  key: 'combat.emergency_repair_hp',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Сколько прочности возвращает ремонт',
  unit: 'HP',
  default: 50,
  min: 0,
  max: 1e12,
  step: 5,
}); // Сколько HP восстанавливает экстренный ремонт

/** Доля цены последнего улучшения, которую возвращает понижение уровня здания. */
export const DOWNGRADE_REFUND_RATE = balanceNumber({
  key: 'construction.downgrade_refund_rate',
  group: 'Стройка',
  section: 'Цена улучшения',
  label: 'Возврат при понижении уровня',
  hint: 'Доля цены последнего улучшения: 0.5 — половина',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

// ОПТИМИЗАЦИЯ: Кэшированные Decimal константы (избегаем создания новых объектов каждый тик)
const D_ZERO = D(0);

// LOGISTICS CACHE: Persists between ticks to avoid O(N^2) calculations
// Stores pre-calculated sorted lists of sources for each consumer
const logisticsCache: {
  tilesCount: number; // Количество тайлов для быстрой проверки
  tilesKeys: string; // Сериализованные ключи для точной проверки (строится редко)
  routes: Record<string, Partial<Record<ResourceType, string[]>>>;
} = {
  tilesCount: 0,
  tilesKeys: '',
  routes: {}
};

/*
 * Множитель ёмкости энергохранилищ от политик (specials.energyStorage).
 *
 * Живёт модульной переменной, а не параметром recomputeCaps, потому что вызовов у неё 19
 * (постройка, продажа, апгрейд, загрузка сейва, тик...), и любой пропущенный вызов молча
 * потерял бы бонус: лимит энергии прыгал бы вниз и обратно. Единое значение исключает такое
 * расхождение между вызовами.
 */
let policyEnergyStorageMult = 1;

/** Обновляется из тика и из активации/деактивации политик, чтобы caps не отставали на тик. */
const setPolicyEnergyStorageMult = (mult: number) => {
  policyEnergyStorageMult = Number.isFinite(mult) && mult > 0 ? mult : 1;
};

// Вспомогательная функция для проверки изменений в tiles
function tilesChangedForLogistics(tiles: Record<string, string>): boolean {
  const count = Object.keys(tiles).length;
  // Быстрая проверка по количеству
  if (count !== logisticsCache.tilesCount) return true;
  // Если количество совпадает, проверяем ключи (дорого, но редко)
  const keys = Object.keys(tiles).sort().join(',');
  return keys !== logisticsCache.tilesKeys;
}

// PRODUCTION RATES CACHE: Пересчитываем только при изменении сетки/зданий
/*
 * Расписание медленных подсистем (bigplan.md, пункт 22). Живёт РЯДОМ со стором, а не в нём:
 * это состояние планировщика, а не игры — в сейв ему незачем, а подписчикам стора незачем
 * узнавать о нём 20 раз в секунду.
 */
const tickSchedule = createTickSchedule();

/** Измеритель пика производства — рядом со стором по той же причине (см. runPeak.ts). */
const peakMeter = createPeakMeter();

/**
 * Когда игрок последний раз предупреждён, что содержание политик съело всё влияние.
 * Вне стора: это защита от спама, а не игровое состояние, и в сохранение ей незачем.
 */
let lastInfluenceWarningAt = 0;

/**
 * Антиспам для двух подсказок по космосу (bigplan.md, пункт 45): обесточенная платформа и
 * вставший авто-транспорт. Там же, где и предупреждение о влиянии, и по той же причине.
 */
let lastPlatformPowerWarningAt = 0;
let lastTransportFuelWarningAt = 0;

/** Сброс расписания: новая игра или загрузка не должны наследовать фазу предыдущей. */
export function resetTickSchedule(): void {
  const fresh = createTickSchedule();
  for (const key of Object.keys(fresh) as Array<keyof typeof fresh>) {
    tickSchedule[key].accumulated = fresh[key].accumulated;
    tickSchedule[key].period = fresh[key].period;
  }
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

const ENEMY_TRAITS: Record<Enemy['type'], { dps: Decimal; contactRange: number; shieldPierce: number }> = {
  // Быстрый, но не слишком опасный.
  scout: { dps: D(0.9), contactRange: 0.20, shieldPierce: 0 },
  // Мелочь, давит числом: раньше входит в контакт, но слабее.
  swarmer: { dps: D(0.6), contactRange: 0.28, shieldPierce: 0 },
  // Медленный, но опасный: часть урона проходит сквозь щит.
  brute: { dps: D(1.6), contactRange: 0.22, shieldPierce: 0.30 },
};

/*
 * Враги волн базы (не путать с врагами платформ из constants/enemies): прочность, скорость,
 * урон вблизи и доля урона сквозь щит. Параметры группы «Бой», подгруппа — тип врага.
 */
const WAVE_ENEMY_STATS: Record<Enemy['type'], { maxHp: Decimal; speed: number }> = {
  scout: { maxHp: D(18), speed: 0.10 },
  swarmer: { maxHp: D(12), speed: 0.085 },
  brute: { maxHp: D(34), speed: 0.06 },
};

const WAVE_ENEMY_LABEL: Record<Enemy['type'], string> = {
  scout: 'Враг волны: разведчик',
  swarmer: 'Враг волны: роевик',
  brute: 'Враг волны: громила',
};

for (const type of Object.keys(ENEMY_TRAITS) as Array<Enemy['type']>) {
  const section = WAVE_ENEMY_LABEL[type];
  tuneFields(WAVE_ENEMY_STATS[type], {
    prefix: `combat.enemy.${type}`,
    group: 'Бой',
    section,
    fields: {
      maxHp: { label: 'Прочность', unit: 'HP', min: 0.1, max: 1e12, step: 1 },
      speed: {
        label: 'Скорость',
        hint: 'Доля пути до базы в секунду: 0.1 — дойдёт за 10 с',
        min: 0.001,
        max: 10,
        step: 0.005,
      },
    },
  });
  tuneFields(ENEMY_TRAITS[type], {
    prefix: `combat.enemy.${type}`,
    group: 'Бой',
    section,
    fields: {
      dps: { label: 'Урон вблизи базы', unit: 'HP/с', min: 0, max: 1e12, step: 0.1 },
      contactRange: {
        label: 'Дистанция, с которой начинает бить',
        hint: 'Доля пути: 0.2 — последние 20% пути',
        // Ноль недопустим: на него делится расчёт близости.
        min: 0.01,
        max: 1,
        step: 0.01,
      },
      shieldPierce: {
        label: 'Доля урона сквозь щит',
        min: 0,
        max: 1,
        step: 0.05,
      },
    },
  });
}

const WAVE_ENEMY_SPEED_JITTER = balanceNumber({
  key: 'combat.enemy_speed_jitter',
  group: 'Бой',
  section: 'Волны',
  label: 'Случайная прибавка к скорости врага',
  hint: 'Сверху к скорости типа: от нуля до этого числа',
  default: 0.03,
  min: 0,
  max: 10,
  step: 0.005,
});
const WAVE_SCOUT_SHARE = balanceNumber({
  key: 'combat.wave_scout_share',
  group: 'Бой',
  section: 'Волны',
  label: 'Доля разведчиков в волне',
  default: 0.6,
  min: 0,
  max: 1,
  step: 0.05,
});
const WAVE_SWARMER_SHARE = balanceNumber({
  key: 'combat.wave_swarmer_share',
  group: 'Бой',
  section: 'Волны',
  label: 'Доля роевиков в волне',
  hint: 'Остаток после разведчиков и роевиков — громилы',
  default: 0.25,
  min: 0,
  max: 1,
  step: 0.05,
});

const enemyDamageFactor = (distance: number, contactRange: number) => {
  // 0 when far, ramps to 1 when very close.
  const f = (contactRange - distance) / contactRange;
  return Math.max(0, Math.min(1, f));
};

const makeEnemyId = () => `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const rollEnemyType = (): Enemy['type'] => {
  const r = Math.random();
  const scoutShare = WAVE_SCOUT_SHARE.get();
  if (r < scoutShare) return 'scout';
  // 0.6 + 0.25 в double ровно 0.85 — прежний порог без правки не сдвигается.
  if (r < scoutShare + WAVE_SWARMER_SHARE.get()) return 'swarmer';
  return 'brute';
};

const createEnemy = (): Enemy => {
  const type = rollEnemyType();
  // Keep stats modest for MVP.
  const stats = WAVE_ENEMY_STATS[type];
  const maxHp = stats.maxHp;
  return {
    id: makeEnemyId(),
    type,
    maxHp,
    hp: maxHp,
    distance: 1,
    speed: stats.speed + Math.random() * WAVE_ENEMY_SPEED_JITTER.get(),
  };
};

const INITIAL_RESEARCH: ResearchState = {
  levels: {
    kernel_speed: 0,
    logistics_bandwidth: 0,
    storage_caps: 0,
    trade_margin: 0,
    combat_protocols: 0,
    sector_expansion: 0,
  },
  technologies: {
    // Era 1: Starting technology
    basic_mining: true,
    simple_power: false,
    basic_processing: false,
    solar_panels: false,
    // Era 2
    gas_exploration: false,
    oil_drilling: false,
    advanced_processing: false,
    plastics_glass: false,
    semiconductors: false,
    gas_power: false,
    // Era 3
    microchips: false,
    computers: false,
    displays: false,
    robotics: false,
    automation: false,
    // Era 4
    advanced_weapons: false,
    artillery: false,
    defense_systems: false,
    radar_tech: false,
    nuclear_physics: false,
    nuclear_power: false,
    advanced_defense: false,
    // Era 5
    rocket_science: false,
    satellites: false,
    spaceships: false,
    interplanetary: false,
    first_colony: false,
    // Era 6
    intergalactic_gates: false,
    space_stations: false,
    quantum_tech: false,
    advanced_colonies: false,
    galactic_fleet: false,
    // Era 6: Развлечения и Культура - Фаза 3
    entertainment_industry: false,
    digital_media: false,
    cultural_renaissance: false,
    // Era 7
    megastructures: false,
    time_control: false,
    quantum_teleport: false,
    ai_restoration: false,
    galactic_rule: false,
    // Era 7: Социальные сети и Биотех - Фаза 3
    social_engineering: false,
    cloud_computing: false,
    biotechnology: false,
    genetic_engineering: false,
    // Era 8: Мегаструктуры - Фаза 3
    megastructure_engineering: false,
    warp_physics: false,
    antimatter_synthesis: false,
    // Era 9: Трансцендентность - Фаза 3
    singularity_science: false,
    transcendence: false,
  },
};

const INITIAL_DEMONS: DemonsState = {
  active: {
    smart_broker: false,
    overclocker: false,
    oracle: false,
    supplier: false,
    scrubber: false,
    geologist: false,
    archivist: false,
    night_shift: false,
  },
  rentPaid: {
    smart_broker: false,
    overclocker: false,
    oracle: false,
    supplier: false,
    scrubber: false,
    geologist: false,
    archivist: false,
    night_shift: false,
  },
  oracleRecommendationId: null,
  oracleRecommendationRoiSeconds: null,
  brokerExcludeFromAutoSell: {} as Record<TradeResourceType, boolean>,
};

const INITIAL_META: MetaState = {
  qubits: D(0),
  lifetimeEnergyProduced: D(0),
  blueprints: D(0),
};

const INITIAL_CURRENCY = {
  credits: D(1000),
  researchPoints: D(0),
  influence: D(0),
};

/*
 * Стартовые кредиты, очки исследований и влияние — параметры (группа «Старт игры»).
 * INITIAL_CURRENCY остаётся значением из кода: это объект, который уезжает в состояние и
 * служит запасным значением при разборе сейва, и геттеры в нём превратили бы каждое чтение
 * селектора в новое значение. Сбросы берут валюту из startingCurrency().
 */
const START_CREDITS = balanceDecimal(
  {
    key: 'start.credits',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовые кредиты',
    hint: 'Без бонусов престижа и вознесения; планета может поднять до своего минимума',
    unit: '₡',
    default: 1000,
    min: 0,
    max: 1e15,
    step: 100,
  },
  INITIAL_CURRENCY.credits,
);
const START_RESEARCH_POINTS = balanceDecimal(
  {
    key: 'start.research_points',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовые очки исследований',
    default: 0,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_CURRENCY.researchPoints,
);
const START_INFLUENCE = balanceDecimal(
  {
    key: 'start.influence',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовое влияние',
    default: 0,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_CURRENCY.influence,
);

/** Валюта нового забега с правками. Без правок — сам INITIAL_CURRENCY, как и раньше. */
export function startingCurrency(): typeof INITIAL_CURRENCY {
  const credits = START_CREDITS.dec();
  const researchPoints = START_RESEARCH_POINTS.dec();
  const influence = START_INFLUENCE.dec();
  if (
    credits === INITIAL_CURRENCY.credits &&
    researchPoints === INITIAL_CURRENCY.researchPoints &&
    influence === INITIAL_CURRENCY.influence
  ) {
    return INITIAL_CURRENCY;
  }
  return { credits, researchPoints, influence };
}

const INITIAL_EXPEDITION: ExpeditionState = {
  active: false,
  kind: 'recon',
  endsAt: 0,
  reward: null,
  lastReport: null,
  anomaly: false,
};

const INITIAL_SHIP: ShipState = {
  installed: {
    hull: 'hull_mk1',
    engine: 'engine_mk1',
    cargo: 'cargo_mk1',
  },
  unlocked: {
    hull_mk1: true,
    hull_mk2: false,
    engine_mk1: true,
    engine_mk2: false,
    cargo_mk1: true,
    cargo_mk2: false,
  },
};

const INITIAL_STAR_CHART: StarChartState = {
  levels: {
    subspace: 0,
    anomaly: 0,
  },
};

const INITIAL_AEGIS: AegisState = {
  levels: {
    smart_targeting: 0,
    encryption: 0,
    shield_boost: 0,
    turret_overdrive: 0,
    auto_repair: 0,
  },
};

const INITIAL_PRODUCTION_MATRIX: ProductionMatrixState = {
  levels: {
    cold_fusion: 0,
    molecular_stability: 0,
    auto_sort: 0,
  },
};

const INITIAL_QUANTUM_NET: QuantumNetState = {
  levels: {
    chrono_shift: 0,
    memory_preservation: 0,
  },
  preservedBuildingId: null,
};

const INITIAL_POLITICS: import('../core/gameTypes').PoliticsState = {
  activePolicies: [],
  maxActivePolicies: 3, // Start with 3 active policy slots
};

const INITIAL_GALAXIES: import('../core/gameTypes').GalaxiesState = {
  currentGalaxyId: 'galaxy_1_nebula_beginning',
  unlockedGalaxies: ['galaxy_1_nebula_beginning'],
  platforms: [],
  autoTransportEnabled: false,
  fuelReserve: D(1000), // Начальный запас топлива
  notifications: [],
};

const INITIAL_FLEET: import('../core/gameTypes').FleetState = {
  ships: [],
  autoDefend: true,
  buildQueue: [],
};

const INITIAL_POLLUTION: import('../core/gameTypes').PollutionState = {
  wasteAmount: D(0),
  radioactiveWasteAmount: D(0),
  efficiencyMultiplier: 1.0,
  pollutionZones: [],
};

const INITIAL_INTERGALACTIC_LOGISTICS: import('../core/gameTypes').IntergalacticLogisticsState = {
  caravans: [],
  upgrades: {
    speed: 0,
    capacity: 0,
    defense: 0,
  },
  autoSendToMainBase: false,
  autoRoutes: [],
};

const INITIAL_RANDOM_EVENTS: RandomEventsState = {
  activeEvents: [],
  eventHistory: [],
  nextEventAt: Date.now() + BASE_EVENT_INTERVAL_MIN,
  eventsEnabled: true,
  eventFrequencyMultiplier: 1.0,
};

const INITIAL_ACHIEVEMENTS: import('../core/gameTypes').AchievementsState = {
  unlocked: {},
  recentlyUnlocked: [],
};

/**
 * Начальная статистика игрока. Раньше этот объект дублировался в четырёх местах (initial state,
 * resetGame, два места сброса), и добавление счётчика означало правку всех четырёх — так и
 * появлялись пропущенные поля.
 */
/**
 * Начальный прогресс сценария (bigplan.md, пункты 20, 29). Отдельный от обучения: обучение
 * одноразовое, сценарий живёт всю игру и у каждого слота свой.
 */
export const INITIAL_SCENARIO: import('../core/gameTypes.tutorial').ScenarioState = {
  currentIndex: 0,
  completedIds: [],
  // Одна строка по умолчанию (Scens/17, §3.3): подсказка — навигация, а не текст для чтения.
  collapsed: true,
  dismissed: false,
  unlockedAll: false,
};

/** Обычная партия: карты дня нет (Scens/19, этап 7). */
export const INITIAL_DAILY: import('../core/gameTypes').DailyRunState = {
  day: null,
  seed: null,
  startedAt: 0,
  submittedScore: null,
};

/**
 * Начальный голос ИКАРа (Scens/15, §2). Пустой `said` означает, что пролог ещё не звучал:
 * именно это, а не отдельный флаг, — признак нового забега.
 */
export const INITIAL_ICARUS: import('../core/gameTypes.tutorial').IcarusState = {
  said: {},
  log: [],
  archive: [],
  verbosity: 'new',
  lastSpokeAt: 0,
};

/**
 * Сколько реплик держим в логе. Было 30 — ровно под плашку; с вкладкой «Реплики» в архиве
 * (Scens/17, §3.4) лог стал тем местом, где пропущенное можно перечитать, и 30 реплик — это
 * один вечер. Сотня коротких строк в сейве — единицы килобайт.
 */
export const ICARUS_LOG_LIMIT = 100;

/**
 * Торговец до знакомства не существует (Scens/15, §4): ни панели, ни предложений.
 * Пустые deals — не «ещё не загрузились», а «сцена ещё не сыграна».
 */
export const INITIAL_NPC_TRADER: import('../core/constants/npcTrader').NpcTraderState = {
  met: false,
  firstDealDone: false,
  wants: TRADER_WANTS,
  deals: [],
  refreshAt: 0,
  demand: {},
};

/**
 * Настройки интерфейса по умолчанию (bigplan.md, пункт 30.2).
 *
 * Шесть стартовых пинов — те же, что раньше стояли умолчанием в колонке
 * `users.pinned_resources`: список выбран так, чтобы новичок сразу видел энергию и
 * базовое сырьё, а не пустую строку.
 */
/**
 * Сколько ресурсов имеет смысл держать в строке TopBar. Ограничение визуальное:
 * дальше строка переносится и вытесняет валюты.
 */
export const MAX_PINNED_RESOURCES = 14;

export const INITIAL_UI_PREFS: import('../core/gameTypes').UiPrefsState = {
  // Без тёмной материи: экзотика восьмой эры на первом экране новичка ни о чём не говорит.
  pinnedResources: ['energy', 'ore', 'ice', 'carbon', 'steel'],
  accountPinsImported: false,
  buildPanel: {
    onlyPositive: false,
    onlyAffordable: false,
    onlyUnlocked: true,
    sortBy: 'name',
    category: 'all',
  },
  // Главный экран — это карта (Scens/17, §2): лог и мини-карта стартуют свёрнутыми.
  layout: {
    icarusLogExpanded: false,
    minimapOpen: false,
  },
};

export const INITIAL_PLAYER_STATS: import('../core/gameTypes').PlayerStats = {
  totalPlayTime: 0,
  sessionsCount: 0,
  currentSessionStart: 0,
  lifetimeResourcesProduced: {},
  lifetimeResourcesSpent: {},
  lifetimeCreditsEarned: D(0),
  lifetimeCreditsSpent: D(0),
  contractsCompleted: 0,
  // Ручные действия, за которые открываются подпрограммы (Scens/19, этап 5).
  mastery: { ...EMPTY_MASTERY },
  // Счётчики событий (bigplan.md, пункты 11 и 26) — см. комментарий у PlayerStats.
  enemiesKilled: 0,
  bossKills: 0,
  attacksDefended: 0,
  caravansDelivered: 0,
  rareEventRewards: 0,
  chainReactionsSurvived: 0,
  uniquePoliciesActivated: [],
};

const INITIAL_MEGASTRUCTURES: import('../core/gameTypes').MegastructuresState = {
  built: {},
  constructionQueue: [],
};

const INITIAL_ENDGAME: import('../core/gameTypes').EndgameState = {
  endings: {},
  currentEndingProgress: {},
  victoryAchieved: false,
};

const INITIAL_PRESTIGE: import('../core/gameTypes').PrestigeState = {
  lifetimeQuantumPoints: 0,
  availableQuantumPoints: 0,
  prestigeCount: 0,
  upgrades: {},
  blueprints: [],
  paidChapters: [],
  runPeakValuePerSec: D(0),
  stats: {
    totalPlaytime: 0,
    totalCreditsEarned: D(0),
    totalResearchPoints: D(0),
    maxBuildingsBuilt: 0,
    endingsAchieved: [],
  },
  fastModeEnabled: false,
};

// ============================================================================
// Ascension System - Initial State (infinitely.md Phase 2)
// ============================================================================
const INITIAL_ASCENSION: import('../core/gameTypes').AscensionState = {
  ascensionCount: 0,
  ascensionPoints: 0,
  lifetimeAscensionPoints: 0,
  /*
   * Требования вознесения — правила игры, а не прогресс игрока, поэтому берутся из
   * constants/ascension.ts, а не переписываются здесь числом. Копия расходилась:
   * порог престижей опустили с 10 до 6 в константах, а сейв продолжал бы носить 10.
   */
  requirements: { ...BASE_ASCENSION_REQUIREMENTS },
  multipliers: {
    qpGain: 1.0,
    globalProduction: 1.0,
    researchSpeed: 1.0,
    startingCredits: 0,
  },
  unlocks: {
    infiniteResearch: false,
    buildingEvolution: false,
    proceduralGalaxies: false,
  },
  stats: {
    totalAscensionTime: 0,
    fastestAscension: 0,
    totalQuantumPointsEarned: 0,
  },
};

/**
 * Валюта, с которой начинается забег: база плюс стартовые бонусы престижа и вознесения.
 *
 * Одна формула на два места: performPrestige выдаёт ровно эти значения при сбросе, а
 * calculatePrestigeGain вычитает их из текущего баланса, чтобы стартовый бонус не
 * пересчитывался в Quantum Points. Разъедутся эти два расчёта — и престиж снова станет
 * самоокупаемым.
 */
function getRunStartCurrency(
  prestige: import('../core/gameTypes').PrestigeState,
  ascension: import('../core/gameTypes').AscensionState,
): { credits: Decimal; influence: Decimal; researchPoints: Decimal } {
  const bonuses = getTotalPrestigeBonuses(prestige);
  const base = startingCurrency();
  return {
    credits: base.credits
      .add(bonuses.startingCredits)
      .add(ascension.multipliers.startingCredits),
    influence: base.influence.add(bonuses.startingInfluence),
    // «Квантовый Стартер» обещал 1k RP за уровень с самого начала, а выдавал ноль (bigplan 59).
    researchPoints: base.researchPoints.add(bonuses.startingResearchPoints),
  };
}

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
  const runStart = getRunStartCurrency(state.prestige, state.ascension);
  /*
   * Планета тоже даёт стартовые кредиты: престиж с выбором планеты поднимает кредиты до её
   * минимума (mapRunPatch, keepEconomy). У «Творческого режима» это миллион — без этой
   * поправки перезапуск на нём снова и снова приносил бы QP за подаренные кредиты.
   */
  const currentMapDef = state.maps.currentMapId ? getMapDefinition(state.maps.currentMapId) : null;
  const mapStartCredits = D(currentMapDef?.startingCredits ?? 0);
  const runCredits = state.currency.credits.sub(runStart.credits.max(mapStartCredits));
  const runInfluence = state.currency.influence.sub(runStart.influence);
  // Стартовые очки — подарок престижа, а не прогресс забега: в QP их не пересчитываем.
  const runResearch = state.currency.researchPoints.sub(runStart.researchPoints);
  const chapterPrestige = chapterPrestigeOf(state);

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
        !(state.prestige.upgrades['quantum_tech_unlock'] && tech.era <= 3),
    ).length,
    influence: runInfluence.lt(0) ? D(0) : runInfluence,
    megastructuresBuilt: Object.keys(state.megastructures.built).length,
    endingsAchieved: Object.values(state.endgame.endings).filter((e) => e.unlocked).length,
    /*
     * Галактики формула учитывала, а сюда их никто не передавал: обещанные «50 за каждую» не
     * платились (аудит 12.2026, п. 155). Стартовая открыта всегда — она не прогресс забега.
     */
    galaxiesUnlocked: Math.max(0, state.galaxies.unlockedGalaxies.length - INITIAL_GALAXIES.unlockedGalaxies.length),
    /*
     * Награда за главу — когда её шаги пройдены (те же ворота, что и у performPrestige) и пока
     * она не выдана. Глава с последним номером не сменяется следующей, и без второй проверки
     * каждый пустой перезапуск платил за неё снова (аудит 12.2026, п. 45).
     */
    chapterCleared:
      chapterStepsRemaining(chapterPrestige, state.scenario.completedIds).length === 0 &&
      !(state.prestige.paidChapters ?? []).includes(currentChapter(chapterPrestige).number),
    prestigeCount: state.prestige.prestigeCount,
  };
}

/** Множители к QP сверх формулы: артефакты, вознесение, повторяемые исследования. */
export function prestigeGainMultiplier(state: GameState): number {
  const artifactBonuses = calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped);
  const repeatableBonuses = getTotalRepeatableBonuses(state.repeatableResearch.researches);
  return artifactBonuses.prestigeGain * state.ascension.multipliers.qpGain * repeatableBonuses.qpGainMultiplier;
}

// ============================================================================
// Repeatable Research - Initial State (infinitely.md Phase 3)
// ============================================================================
const INITIAL_REPEATABLE_RESEARCH: import('../core/gameTypes').RepeatableResearchState = {
  researches: {},
  totalLevelsThisAscension: 0,
  stats: {},
  history: [],
};

// ============================================================================
// Procedural Galaxies - Initial State (infinitely.md Phase 5)
// ============================================================================
const INITIAL_PROCEDURAL_GALAXIES: import('../core/gameTypes').ProceduralGalaxyState = {
  galaxies: [],
  currentSeed: Date.now(),
  totalDiscovered: 0,
};

// ============================================================================
// Artifacts - Initial State (infinitely.md Phase 6)
// ============================================================================
const INITIAL_ARTIFACTS: import('../core/gameTypes').ArtifactState = {
  discovered: [],
  equipped: [],
  maxSlots: 2,
  usedSlots: 0,
  totalFound: 0,
  totalUpgraded: 0,
};

// Retention - Initial State (infinitely.md - Retention Mechanics)
// ============================================================================
const INITIAL_RETENTION: import('../core/gameTypes').RetentionState = {
  dailyLogin: {
    currentStreak: 0,
    longestStreak: 0,
    lastLoginDate: '',
    totalLogins: 0,
    rewards: [], // Will be generated on first load
    currentDay: 1,
  },
  timeBasedRewards: {
    containers: [],
    lastCollectionTime: Date.now(),
    collectionInterval: 4 * 60 * 60 * 1000, // 4 hours
    maxStoredContainers: 2,
  },
  stats: { ...INITIAL_PLAYER_STATS, currentSessionStart: Date.now() },
};

// Signal Interception - Initial State (infinitely.md - Active Play Bonuses)
// Signal Interception - Initial State (infinitely.md - Active Play Bonuses)
// ============================================================================
const INITIAL_SIGNAL_INTERCEPTION: import('../core/gameTypes').SignalInterceptionState = {
  activeSignal: null,
  activeBoosts: [],
  nextSignalAt: Date.now() + (3 * 60 * 1000), // Первый сигнал через 3 минуты
  totalSignalsCaught: 0,
  totalSignalsMissed: 0,
  signalFrequency: 3.5, // Среднее между 2 и 5 минутами
  signalsEnabled: true,
};

// Maps - Initial State (Phase 4)
// ============================================================================
const INITIAL_MAPS: import('../core/gameTypes.maps').ActiveMapState = {
  // Место крушения, а не мирная тренировочная площадка: у первой главы есть оборона (Scens/18, §0).
  currentMapId: 'map_crash_site',
  unlockedMaps: ['map_crash_site', 'map_training_ground', 'map_barren_moon'],
  mapProgress: {},
  activeMapData: null,
  mapSeed: Date.now(),
  currentEvent: null,
  eventHistory: [],
};

/**
 * Разложить планету под новый забег: геометрия, жилы, стартовые ресурсы, пустое поле.
 *
 * Одна функция на два входа (Scens/17, §4.7): кнопка перелёта (`startMap`) и перезапуск
 * протокола с выбором планеты (`performPrestige`). Раньше это жило только внутри startMap, а
 * престиж ставил поле `DEFAULT_GRID` и не трогал ни `maps.currentMapId`, ни геометрию: престиж
 * с гексагональной карты давал квадратное поле 18×18, которое считалось по гекс-соседству.
 *
 * Разблокировку карты НЕ проверяет — это делает вызывающий, и делает ДО сброса: требования
 * карт читают технологии этого забега, а престиж их обнуляет.
 */
function mapRunPatch(
  state: GameState,
  mapId: MapId,
  mapDef: NonNullable<ReturnType<typeof getMapDefinition>>,
  /** `seed` — карта дня (Scens/19, этап 7): одна раскладка на всех; без него — по часам. */
  opts: { keepEconomy: boolean; seed?: number },
): Pick<GameState, 'maps' | 'grid' | 'resources' | 'currency' | 'combat' | 'buildings'> {
  // Seed карты: заданный (карта дня) или по часам.
  const newSeed = opts.seed ?? Date.now();

  /*
   * Размер поля — карта плюс уже купленные уровни «Сектор: Расширение» (runGridSize). Перелёт
   * исследования не сбрасывает, и раньше новая карта ставилась в паспортном размере, а
   * загрузка сейва потом дорастала её до уровней — то есть поле менялось при перезагрузке.
   * В престиже уровни уже обнулены сбросом, и это просто размер карты.
   */
  const { width, height } = runGridSize(mapId, state.research.levels);

  /*
   * Месторождения карты (bigplan.md, пункт 38).
   *
   * Здесь была третья реализация раскладки: `width*height*density` бросков «случайная
   * клетка ← случайный тип из списка». Она давала ровный шум с равными шансами у руды и
   * урана и не знала ни про запасы, ни про то, что игроку нужны стартовые ресурсы рядом с
   * базой. Теперь это тот же генератор, что и на стартовой карте, — с жилами, весами
   * редкости и иссякаемыми запасами.
   *
   * `depositDensity` карты трактуется как ДОЛЯ занятых клеток. Раньше это же число
   * означало «сколько бросков сделать», то есть с учётом попаданий в занятые клетки
   * фактическое покрытие всегда выходило меньше объявленного.
   */
  // Жилы и густота — по карте (mapDepositOptions): то же правило получит и полоса расширения.
  const depositOptions = mapDepositOptions(mapId);

  const mapField = generateDepositField({
    width,
    height,
    base: getBasePos({ width, height }),
    ratePerSecond: depositRateOf,
    types: depositOptions.types,
    coverage: depositOptions.coverage,
    richness: depositOptions.richness,
    // Карта дня (Scens/19, этап 7): жилы из того же зерна, иначе «одна раскладка на всех» — по часам.
    rng: opts.seed !== undefined ? seededRng(newSeed) : undefined,
  });
  const newDeposits = mapField.deposits;

  /*
   * Ресурсы. Обычный перелёт обнуляет склад и кладёт только стартовые ресурсы карты. Перелёт
   * в составе престижа (keepEconomy) склад НЕ обнуляет: там уже лежит то, что сохранило
   * улучшение «сохранение ресурсов», и стартовые ресурсы карты добавляются сверху.
   */
  const newResources = { ...state.resources };
  const newBuffers: typeof state.grid.buffers = { base: {} };

  for (const resType of Object.keys(newResources) as ResourceType[]) {
    if (!newResources[resType]) continue;
    const kept = opts.keepEconomy ? newResources[resType].amount : D(0);
    // Запас сверх склада прошлой планеты на новую не переезжает: он кладётся здесь заново.
    newResources[resType] = stockWithReserve(newResources[resType], kept, BASE_RESOURCE_MAX[resType]);
    if (kept.gt(0)) newBuffers.base![resType] = kept.toString();
  }

  if (mapDef.startingResources) {
    for (const [resType, amount] of Object.entries(mapDef.startingResources)) {
      const type = resType as ResourceType;
      if (newResources[type]) {
        const startAmount = newResources[type].amount.add(D(amount));
        // Больше склада — остаётся запасом сверх него, иначе первый же шаг срезал бы выданное.
        newResources[type] = stockWithReserve(newResources[type], startAmount, BASE_RESOURCE_MAX[type]);

        newBuffers.base![type] = startAmount.toString();
      }
    }
  }

  /*
   * Кредиты. Обычный перелёт — ровно стартовые кредиты карты (не добавляем к текущим). В
   * престиже стартовые кредиты уже посчитаны улучшениями (getRunStartCurrency), и карта их
   * только поднимает до своего минимума: иначе выбор бедной планеты отнимал бы купленный бонус.
   */
  const newCurrency = {
    ...state.currency,
    credits: opts.keepEconomy
      ? state.currency.credits.max(D(mapDef.startingCredits))
      : D(mapDef.startingCredits),
  };
  
  // Сбрасываем боевое состояние для новой карты
  const isPeaceful = mapDef.modifiers.includes('peaceful');
  const newCombat = {
    ...state.combat,
    enemies: [], // Убираем всех врагов
    waveEndsAt: 0,
    // Новая карта — новая база с нуля: та же отсрочка первой волны, что и у новой партии (Scens/18, §4).
    nextWaveAt: isPeaceful ? Date.now() + 999999999 : Date.now() + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
  };

  /*
   * В state.maps.activeMapData лежит GeneratedMapData — запись о партии: чем игрок сейчас
   * занят и с какими модификаторами. Раньше сюда клали «сырую» карту generateMap целиком, и
   * всё, что читает activeMapData (модификаторы, статистика, события карты), получало
   * undefined. Сама generateMap здесь больше не вызывается (bigplan 50): из её результата
   * брался только тип сетки, а жилы давно раскладывает generateDepositField.
   */
  const activeMapData: GeneratedMapData = {
    mapId,
    startedAt: Date.now(),
    gridDimensions: { width, height },
    modifiers: mapDef.modifiers,
    activeEvents: [],
    discoveredArtifacts: [],
    stats: {
      buildingsPlaced: 0,
      resourcesProduced: 0,
      enemiesDefeated: 0,
      eventsTriggered: 0,
    },
  };

  /*
   * Счётчики каталога сбрасываются ВМЕСТЕ с полем.
   *
   * `building.count` означает «сколько таких зданий стоит СЕЙЧАС»: снос его уменьшает,
   * престиж и вознесение обнуляют, энергобаланс и загрязнение по нему отсеивают здания
   * (`count <= 0`). А цена следующей копии — `baseCost × costFactor^count`.
   *
   * startMap стирал tiles и не трогал count: на новой карте игрок платил цену, набитую
   * на предыдущей, за здание, которого у него больше нет. На «Бесплодной Луне» это давало
   * замкнутый круг — Малый Конденсатор, единственный источник лимита энергии на раннем
   * этапе, стоил под 900 энергии при потолке 500-800, то есть накопить на него было
   * нельзя в принципе. Кредитами тоже: creditCost масштабируется тем же множителем.
   *
   * Не обнуляем, а ПЕРЕСЧИТЫВАЕМ по уцелевшим клеткам: орбитальные платформы
   * (`galaxies.platforms`) карту переживают и строятся из того же каталога тем же
   * счётчиком — их здания остаются на месте, значит и счётчики должны остаться.
   */
  const survivingCounts = new Map<string, number>();
  for (const platform of state.galaxies?.platforms ?? []) {
    for (const buildingId of Object.values(platform.grid?.tiles ?? {})) {
      if (typeof buildingId !== 'string') continue;
      survivingCounts.set(buildingId, (survivingCounts.get(buildingId) ?? 0) + 1);
    }
  }
  const newBuildings = state.buildings.map((b) => ({
    ...b,
    count: survivingCounts.get(b.id) ?? 0,
  }));

  return {
    maps: {
      ...state.maps,
      currentMapId: mapId,
      unlockedMaps: state.maps.unlockedMaps.includes(mapId)
        ? state.maps.unlockedMaps
        : [...state.maps.unlockedMaps, mapId],
      activeMapData,
      mapSeed: newSeed,
      currentEvent: null,
    },
    grid: {
      ...state.grid,
      width,
      height,
      // Новое поле — база в центре; закреплённая клетка прошлой карты здесь чужая.
      basePos: null,
      deposits: newDeposits,
      depositReserves: mapField.reserves,
      tiles: {}, // Очищаем постройки для новой карты
      tileLevels: {},
      tileEvolutionLevels: {},
      tileDisabled: {},
      /*
       * Незавершённые работы тоже принадлежат СТЁРТОМУ полю. Оставшись, они висели бы
       * на координатах новой карты: клетка считается занятой стройкой (effectiveDisabledTiles),
       * а по истечении срока работа «завершается» — с уведомлением о здании, которого нет,
       * и записью уровня на чужую клетку.
       */
      tileJobs: {},
      buffers: newBuffers,
    },
    resources: newResources,
    currency: newCurrency,
    combat: newCombat,
    buildings: newBuildings,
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

/** Стартовая планета: сюда перезапускается протокол, пока другие планеты не открыты главой. */
const STARTER_MAP_ID: MapId = 'map_crash_site';

/**
 * Планета следующего забега (Scens/17, §4.7). Выбор чужой планеты — возможность пятой главы
 * (`FEATURE_CHAPTER.maps`); до неё, и для любой запертой или неизвестной карты, протокол
 * перезапускается там, где упал корабль. Проверяется по состоянию ДО сброса.
 */
function resolveRunMap(state: GameState, target: MapId | undefined): MapId {
  if (!target || target === STARTER_MAP_ID) return STARTER_MAP_ID;
  if (!isFeatureUnlocked('maps', chapterPrestigeOf(state))) return STARTER_MAP_ID;
  const def = getMapDefinition(target);
  if (!def) return STARTER_MAP_ID;
  const unlocked =
    state.maps.unlockedMaps.includes(target) || isMapUnlocked(def, mapUnlockProgressOf(state));
  return unlocked ? target : STARTER_MAP_ID;
}

/**
 * Прогресс игрока в том виде, в каком его читают требования карт.
 *
 * Считается ровно так же, как в App.tsx для экрана выбора карты: наигранное время — это
 * сохранённое плюс текущая сессия, иначе после перезапуска игры карта «за час игры» снова
 * оказалась бы закрытой.
 */
function mapUnlockProgressOf(state: GameState): MapUnlockProgress {
  const stats = state.stats;
  const playtimeSeconds =
    (stats?.totalPlayTime ?? 0) +
    (stats?.currentSessionStart ? Math.floor((Date.now() - stats.currentSessionStart) / 1000) : 0);

  return {
    unlockedTechnologies: new Set(
      Object.entries(state.research?.technologies ?? {})
        .filter(([, isUnlocked]) => isUnlocked)
        .map(([id]) => id),
    ),
    ascensionLevel: state.ascension?.ascensionCount ?? 0,
    playtimeHours: playtimeSeconds / 3600,
  };
}

// Culture - Initial State (Phase 7)
// ============================================================================
const INITIAL_CULTURE: import('../core/gameTypes.culture').CultureState = {
  culture: D(0),
  currentLevel: 1,
  cultureProgress: D(0),
  culturePerSecond: D(0),
  totalCultureProduced: D(0),
  happiness: {
    current: 50,
    factors: [],
    productivityMultiplier: 1.0,
    trend: 'stable',
    lastUpdated: Date.now(),
  },
  unlockedCultureBuildings: [],
};

// Quests - Initial State
// ============================================================================
const INITIAL_QUESTS: import('../core/gameTypes.tutorial').QuestState = {
  activeQuests: [...STARTER_QUESTS],
  completedQuests: [],
};

const pickMaxHpEnemyIndex = (enemies: Enemy[]) => {
  if (enemies.length === 0) return -1;
  let best = 0;
  for (let i = 1; i < enemies.length; i++) {
    if (enemies[i].hp.gt(enemies[best].hp)) best = i;
  }
  return best;
};


const INITIAL_BUILDINGS: Building[] = [
  {
    id: 'generator_mk1',
    name: 'Аварийный Генератор',
    description: "Старый, но надежный генератор. Вырабатывает мало энергии. Радиус покрытия: 3 клетки.",
    /*
     * Без цены в энергии (Scens/18, §1). При дефиците потребители съедают ровно всё
     * произведённое и буфер не растёт; генератор за 5 ⚡ после первого же майнера
     * (1,8 ⚡/с против 1 ⚡/с) становился недостижим — проверено прогоном стора:
     * энергия 0, эффективность 0,56, кредиты лежат. Источник энергии обязан ставиться
     * и при пустом накопителе, иначе из дефицита нет выхода, кроме сноса.
     */
    baseCost: {},
    creditCost: D(50),
    costFactor: 1.15,
    production: { energy: D(1) },
    powerGridRadius: 3,
    count: 0
  },
  {
    id: 'battery_mk1',
    name: 'Малый Конденсатор',
    description: "Увеличивает лимит хранения энергии.",
    baseCost: { energy: D(50) },
    creditCost: D(150),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { energy: D(50) }, // Adds 50 to max energy
    count: 0
  },
  {
    id: 'miner_mk1',
    name: 'Авто-Майнер v1',
    description: "Автоматический бур для добычи железной руды.",
    baseCost: { energy: D(100) },
    creditCost: D(250),
    costFactor: 1.15,
    production: { ore: D(0.6) },
    energyConsumption: D(1.8),
    count: 0
  },
  {
    id: 'ice_extractor_mk1',
    name: 'Экстрактор Льда v1',
    description: "Собирает водяной лед из фрагментов астероидов.",
    baseCost: { energy: D(120) },
    creditCost: D(280),
    costFactor: 1.15,
    production: { ice: D(0.4) },
    energyConsumption: D(1.8),
    count: 0
  },
  {
    id: 'carbon_harvester_mk1',
    name: 'Сборщик Углерода v1',
    description: "Извлекает углерод из пылевых облаков и шлама.",
    baseCost: { energy: D(140) },
    creditCost: D(320),
    costFactor: 1.15,
    production: { carbon: D(0.3) },
    energyConsumption: D(1.5),
    count: 0
  },
  {
    id: 'warehouse_mk1',
    name: 'Складской Модуль',
    description: 'Часть общего склада базы: добавляет вместимость всем ресурсам за уровень (сырьё/переработка/космос/спец.). Здания в радиусе 2 клеток сдают выпуск сюда и берут входы отсюда, без штрафа дальности.',
    baseCost: { energy: D(250), ore: D(25) },
    creditCost: D(500),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { ore: D(500), ice: D(500), carbon: D(500), steel: D(200) },
    energyConsumption: D(0.5),
    logisticsRadius: 2,
    count: 0
  },
  {
    id: 'steel_smelter_mk1',
    name: 'Плавильня: Сталь',
    description: "Переработка: Железная руда + Углерод -> Сталь.",
    baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
    creditCost: D(800),
    costFactor: 1.15,
    consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
    production: { steel: D(0.4) },
    count: 0
  },
  {
    id: 'turret_mk1',
    name: 'Турель Mk.I',
    description: 'Автоматическая турель. Стреляет по Глитчам и потребляет энергию во время боя.',
    /*
     * 450 ⚡, а не 550 (Scens/19, этап 2.2). Стартовый лимит накопителя — 500: турель за 550
     * нельзя было купить в принципе, пока игрок не догадается поставить два конденсатора,
     * о которых цепочка первой главы не говорит ни слова. Проба жадным ботом по цепочке
     * (gameStore.firstSteel.test.ts) упиралась в это молча. Сталь — настоящие ворота, они на месте.
     */
    baseCost: { energy: D(450), steel: D(12) },
    creditCost: D(1200),
    costFactor: 1.18,
    production: {},
    combat: { dps: D(3.0), energyPerSecond: D(0.9) },
    count: 0
  },
  {
    id: 'shield_mk1',
    name: 'Щитовой Модуль Mk.I',
    description: 'Поднимает щит базы. Во время волны регенерирует щит за ⚡ и сначала поглощает урон.',
    baseCost: { energy: D(650), steel: D(18) },
    creditCost: D(1400),
    costFactor: 1.18,
    production: {},
    defense: { shieldMaxHp: D(35), shieldRegenPerSecond: D(1.4), energyPerSecond: D(1.1) },
    count: 0
  },
  {
    id: 'dark_matter_condenser_mk1',
    name: 'Конденсатор Тёмной Материи Mk.I',
    description: 'Экзотическая установка. Конденсирует Тёмную Материю из энергии и углерода.',
    baseCost: { energy: D(1500), steel: D(40) },
    creditCost: D(3000),
    costFactor: 1.20,
    consumption: { energy: D(3.2), carbon: D(0.8) },
    production: { dark_matter: D(0.02) },
    count: 0
  },
  // Фаза 2: Новые добывающие здания
  {
    id: 'gas_well_mk1',
    name: 'Газовая Скважина v1',
    description: 'Добывает природный газ из подземных залежей.',
    baseCost: { energy: D(200), steel: D(15) },
    creditCost: D(500),
    costFactor: 1.15,
    production: { natural_gas: D(0.5) },
    energyConsumption: D(2.0),
    count: 0
  },
  {
    id: 'oil_well_mk1',
    name: 'Нефтяная Скважина v1',
    description: 'Добывает сырую нефть из месторождений.',
    baseCost: { energy: D(250), steel: D(20) },
    creditCost: D(600),
    costFactor: 1.15,
    production: { oil: D(0.35) },
    energyConsumption: D(2.2),
    count: 0
  },
  {
    id: 'sand_quarry_mk1',
    name: 'Карьер Песка v1',
    description: 'Добывает песок для производства стекла.',
    baseCost: { energy: D(150), steel: D(10) },
    creditCost: D(300),
    costFactor: 1.15,
    production: { sand: D(0.6) },
    energyConsumption: D(1.5),
    count: 0
  },
  // Фаза 2.2: Энергетические здания
  {
    id: 'solar_panel_mk1',
    name: 'Солнечная Панель v1',
    description: 'Экологичный источник энергии. Преобразует солнечный свет в электричество. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(20) },
    creditCost: D(400),
    costFactor: 1.15,
    production: { energy: D(3.5) },
    energyConsumption: D(0),
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'gas_power_plant_mk1',
    name: 'Газовая Электростанция v1',
    description: 'Сжигает природный газ для производства большого количества энергии. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(50), plastic: D(30) },
    creditCost: D(1000),
    costFactor: 1.15,
    consumption: { natural_gas: D(2) },
    production: { energy: D(18) },
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'fuel_power_plant_mk1',
    name: 'Бензиновая Электростанция v1',
    description: 'Работает на бензине. Высокая мощность при компактном размере. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(60), plastic: D(25) },
    creditCost: D(1200),
    costFactor: 1.15,
    consumption: { gasoline: D(1.5) },
    production: { energy: D(22) },
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'energy_storage_mk1',
    name: 'Энергохранилище v1',
    description: 'Продвинутое хранилище энергии. Значительно увеличивает лимит.',
    // Медь, а не пластик: здание первой эры, а пластик появляется во второй (аудит 12.2026, п. 51).
    baseCost: { steel: D(80), copper: D(50) },
    creditCost: D(1500),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { energy: D(500) }, // Adds 500 to max energy
    energyConsumption: D(0.3),
    count: 0
  },
  // Фаза 2: Перерабатывающие здания
  {
    id: 'oil_refinery_mk1',
    name: 'Нефтеперерабатывающий Завод v1',
    description: 'Переработка: Нефть -> Бензин + Пластик.',
    baseCost: { energy: D(600), steel: D(50), glass: D(30) },
    creditCost: D(1800),
    costFactor: 1.15,
    consumption: { energy: D(2.0), oil: D(0.5) },
    production: { gasoline: D(0.35), plastic: D(0.2) },
    count: 0
  },
  {
    id: 'glass_factory_mk1',
    name: 'Стекольный Завод v1',
    description: 'Переработка: Песок -> Стекло.',
    baseCost: { energy: D(500), steel: D(30) },
    creditCost: D(1000),
    costFactor: 1.15,
    consumption: { energy: D(1.5), sand: D(0.8) },
    production: { glass: D(0.4) },
    count: 0
  },
  {
    id: 'chemical_plant_mk1',
    name: 'Химический Завод v1',
    description: 'Переработка: Нефть + Природный газ -> Химикаты.',
    baseCost: { energy: D(800), steel: D(60) },
    creditCost: D(2200),
    costFactor: 1.15,
    consumption: { energy: D(2.5), oil: D(0.3), natural_gas: D(0.4) },
    production: { chemicals: D(0.3) },
    count: 0
  },
  // Фаза 2.3: Металлические шахты
  {
    id: 'uranium_mine_mk1',
    name: 'Урановая Шахта v1',
    description: 'Добывает радиоактивный уран из месторождений. Требует особой осторожности.',
    baseCost: { steel: D(100), plastic: D(50) },
    creditCost: D(2000),
    costFactor: 1.15,
    production: { uranium: D(0.18) },
    energyConsumption: D(4.0),
    count: 0
  },
  {
    id: 'chrome_mine_mk1',
    name: 'Хромовая Шахта v1',
    description: 'Добывает хром — редкий металл для высокопрочных сплавов.',
    baseCost: { steel: D(80), plastic: D(40) },
    creditCost: D(1600),
    costFactor: 1.15,
    production: { chrome: D(0.22) },
    energyConsumption: D(3.5),
    count: 0
  },
  {
    id: 'titanium_mine_mk1',
    name: 'Титановая Шахта v1',
    description: 'Добывает титан — лёгкий и прочный металл для космических конструкций.',
    baseCost: { steel: D(90), plastic: D(45) },
    creditCost: D(1800),
    costFactor: 1.15,
    production: { titanium: D(0.2) },
    energyConsumption: D(3.8),
    count: 0
  },
  // Фаза 2.4: Перерабатывающие здания
  {
    id: 'copper_mine_mk1',
    name: 'Медный Рудник v1',
    description: 'Добывает медь — проводящий металл для электроники.',
    baseCost: { steel: D(60), ore: D(80) },
    creditCost: D(1300),
    costFactor: 1.13,
    production: { copper: D(0.25) },
    energyConsumption: D(3.0),
    count: 0
  },
  {
    id: 'gas_refinery_mk1',
    name: 'Газоперерабатывающий Завод v1',
    description: 'Перерабатывает природный газ в бензин.',
    baseCost: { steel: D(85), plastic: D(55), glass: D(40) },
    creditCost: D(1800),
    costFactor: 1.14,
    production: { gasoline: D(0.35) },
    consumption: { natural_gas: D(0.5) },
    energyConsumption: D(4.5),
    count: 0
  },
  {
    id: 'semiconductor_factory_mk1',
    name: 'Завод Полупроводников v1',
    description: 'Производит полупроводники из меди и песка — основа современной электроники.',
    baseCost: { steel: D(120), plastic: D(70), glass: D(60) },
    creditCost: D(3000),
    costFactor: 1.16,
    production: { semiconductors: D(0.15) },
    consumption: { copper: D(0.2), sand: D(0.3) },
    energyConsumption: D(5.5),
    count: 0
  },
  {
    id: 'dynamite_factory_mk1',
    name: 'Динамитная Фабрика v1',
    description: 'Производит динамит из химикатов — мощное взрывчатое вещество.',
    baseCost: { steel: D(95), plastic: D(50), glass: D(35) },
    creditCost: D(1900),
    costFactor: 1.13,
    production: { dynamite: D(0.15) },
    consumption: { chemicals: D(0.25) },
    energyConsumption: D(4.2),
    count: 0
  },
  {
    id: 'fiber_factory_mk1',
    name: 'Завод Волокон v1',
    description: 'Производит высокопрочное волокно из пластика для различных применений.',
    baseCost: { steel: D(75), plastic: D(80) },
    creditCost: D(1600),
    costFactor: 1.12,
    production: { fiber: D(0.18) },
    consumption: { plastic: D(0.28) },
    energyConsumption: D(3.8),
    count: 0
  },
  // Фаза 2.6: Сложные производственные здания
  {
    id: 'ic_factory_mk1',
    name: 'Завод Интегральных Микросхем v1',
    description: 'Производит интегральные микросхемы из полупроводников — основа современной электроники.',
    baseCost: { steel: D(150), plastic: D(90), glass: D(80) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { integrated_circuit: D(0.10) },
    consumption: { semiconductors: D(0.15), copper: D(0.12) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'battery_factory_mk1',
    name: 'Завод Аккумуляторов v1',
    description: 'Производит мощные аккумуляторы для хранения энергии.',
    baseCost: { steel: D(110), plastic: D(70), chemicals: D(60) },
    creditCost: D(2600),
    costFactor: 1.16,
    production: { battery: D(0.12) },
    consumption: { copper: D(0.18), chemicals: D(0.15) },
    energyConsumption: D(6.2),
    count: 0
  },
  {
    id: 'engine_factory_mk1',
    name: 'Завод Двигателей v1',
    description: 'Производит двигатели для различных механизмов.',
    baseCost: { steel: D(180), chrome: D(50), titanium: D(40) },
    creditCost: D(3800),
    costFactor: 1.19,
    production: { engine: D(0.06) },
    consumption: { steel: D(0.25), copper: D(0.15), fiber: D(0.12) },
    energyConsumption: D(8.5),
    count: 0
  },
  {
    id: 'display_factory_mk1',
    name: 'Завод Экранов v1',
    description: 'Производит дисплеи и экраны для различного оборудования.',
    baseCost: { steel: D(130), glass: D(100), plastic: D(80) },
    creditCost: D(2900),
    costFactor: 1.17,
    production: { display: D(0.12) },
    consumption: { glass: D(0.22), semiconductors: D(0.08) },
    energyConsumption: D(6.8),
    count: 0
  },
  {
    id: 'computer_factory_mk1',
    name: 'Компьютерная Фабрика v1',
    description: 'Собирает компьютеры из комплектующих — вершина технологий.',
    baseCost: { steel: D(200), plastic: D(120), glass: D(100) },
    creditCost: D(6000),
    costFactor: 1.22,
    production: { computer: D(0.06) },
    consumption: { integrated_circuit: D(0.12), display: D(0.08), battery: D(0.06) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'liquid_fuel_plant_mk1',
    name: 'Завод Жидкого Топлива v1',
    description: 'Производит высокооктановое жидкое топливо из нефти.',
    baseCost: { steel: D(140), plastic: D(80), glass: D(60) },
    creditCost: D(2800),
    costFactor: 1.15,
    production: { liquid_fuel: D(0.35) },
    consumption: { oil: D(0.4), chemicals: D(0.18) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'chrome_alloy_smelter_mk1',
    name: 'Плавильня Хромовых Сплавов v1',
    description: 'Производит прочные хромовые сплавы из хрома и стали.',
    baseCost: { steel: D(160), ore: D(120) },
    creditCost: D(3000),
    costFactor: 1.17,
    production: { chrome_alloy: D(0.14) },
    consumption: { chrome: D(0.2), steel: D(0.15) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'titanium_alloy_smelter_mk1',
    name: 'Плавильня Титановых Сплавов v1',
    description: 'Производит легкие и прочные титановые сплавы для космических конструкций.',
    baseCost: { steel: D(180), titanium: D(80) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { titanium_alloy: D(0.12) },
    consumption: { titanium: D(0.18), steel: D(0.15) },
    energyConsumption: D(8.5),
    count: 0
  },
  {
    id: 'uranium_enrichment_plant_mk1',
    name: 'Завод Обогащения Урана v1',
    description: 'Обогащает уран для ядерных реакторов — опасная, но необходимая технология.',
    baseCost: { steel: D(250), chrome: D(100), titanium: D(80) },
    creditCost: D(6000),
    costFactor: 1.25,
    production: { enriched_uranium: D(0.04) },
    consumption: { uranium: D(0.15), chemicals: D(0.2) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    /*
     * id БЕЗ суффикса `_mk1`, в отличие от остального каталога: и дерево технологий
     * (nuclear_power.unlocks.buildings), и достижение `nuclear_engineer` ищут ровно
     * `nuclear_power_plant`. Оба сравнивают строки точно, поэтому `_mk1` оставил бы
     * станцию без техгейта (isBuildingUnlocked не нашёл бы технологию и разрешил
     * постройку с нуля) и сделал бы достижение невыполнимым.
     */
    id: 'nuclear_power_plant',
    name: 'Атомная Электростанция',
    description: 'Реактор на обогащённом уране. Огромная выработка энергии ценой радиоактивных отходов. Радиус покрытия: 8 клеток.',
    baseCost: { steel: D(400), chrome_alloy: D(150), titanium: D(120), glass: D(80) },
    creditCost: D(25000),
    costFactor: 1.28,
    consumption: { enriched_uranium: D(0.03) },
    production: { energy: D(180) },
    powerGridRadius: 8,
    count: 0
  },
  // Фаза 2.7: Военные здания
  {
    id: 'weapon_factory_mk1',
    name: 'Оружейный Завод v1',
    description: 'Производит оружие для обороны — стрелковое вооружение и защитные системы.',
    baseCost: { steel: D(140), chrome: D(60), plastic: D(50) },
    creditCost: D(2800),
    costFactor: 1.17,
    production: { weapon: D(0.10) },
    consumption: { steel: D(0.2), chrome: D(0.12), dynamite: D(0.08) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'artillery_factory_mk1',
    name: 'Артиллерийский Завод v1',
    description: 'Производит тяжёлую артиллерию для обороны базы от массированных атак.',
    baseCost: { steel: D(200), chrome_alloy: D(80), titanium: D(60) },
    creditCost: D(4200),
    costFactor: 1.20,
    production: { artillery: D(0.06) },
    consumption: { steel: D(0.25), chrome_alloy: D(0.15), dynamite: D(0.12) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'radar_factory_mk1',
    name: 'Завод Радаров v1',
    description: 'Производит радарные системы для раннего обнаружения угроз.',
    baseCost: { steel: D(160), copper: D(100), semiconductors: D(70) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { radar: D(0.08) },
    consumption: { steel: D(0.18), copper: D(0.15), integrated_circuit: D(0.1) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'nuclear_bomb_factory_mk1',
    name: 'Завод Ядерных Бомб v1',
    description: 'Производит ядерное оружие — последний аргумент в экстремальных ситуациях.',
    baseCost: { steel: D(300), titanium_alloy: D(120), computer: D(50) },
    creditCost: D(10000),
    costFactor: 1.30,
    production: { nuclear_bomb: D(0.02) },
    consumption: { enriched_uranium: D(0.08), titanium_alloy: D(0.12), integrated_circuit: D(0.15) },
    energyConsumption: D(15.0),
    count: 0
  },
  // Фаза 2.8: Космические здания
  {
    id: 'jet_engine_factory_mk1',
    name: 'Завод Реактивных Двигателей v1',
    description: 'Производит мощные реактивные двигатели для космических кораблей.',
    baseCost: { steel: D(250), titanium_alloy: D(150), engine: D(80) },
    creditCost: D(7000),
    costFactor: 1.22,
    production: { jet_engine: D(0.06) },
    consumption: { titanium_alloy: D(0.2), engine: D(0.15), liquid_fuel: D(0.3) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'satellite_factory_mk1',
    name: 'Завод Спутников v1',
    description: 'Производит орбитальные спутники для связи и разведки.',
    baseCost: { steel: D(200), computer: D(60), battery: D(40) },
    creditCost: D(5500),
    costFactor: 1.20,
    production: { satellite: D(0.05) },
    consumption: { steel: D(0.15), computer: D(0.1), integrated_circuit: D(0.18) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'rocket_factory_mk1',
    name: 'Ракетный Завод v1',
    description: 'Производит ракеты-носители для космических запусков.',
    baseCost: { steel: D(300), titanium_alloy: D(180), liquid_fuel: D(200) },
    creditCost: D(8000),
    costFactor: 1.24,
    production: { rocket: D(0.04) },
    consumption: { steel: D(0.25), titanium_alloy: D(0.2), liquid_fuel: D(0.4) },
    energyConsumption: D(14.0),
    count: 0
  },
  {
    id: 'spaceship_factory_mk1',
    name: 'Завод Космических Кораблей v1',
    description: 'Производит звездолёты для дальних космических экспедиций.',
    baseCost: { steel: D(400), titanium_alloy: D(250), jet_engine: D(60), computer: D(80) },
    creditCost: D(10000),
    costFactor: 1.28,
    production: { spaceship: D(0.025) },
    consumption: { titanium_alloy: D(0.3), jet_engine: D(0.08), computer: D(0.12) },
    energyConsumption: D(18.0),
    count: 0
  },
  {
    id: 'console_factory_mk1',
    name: 'Консольный Завод v1',
    description: 'Производит управляющие консоли для космических систем.',
    baseCost: { steel: D(180), computer: D(70), display: D(50) },
    creditCost: D(5500),
    costFactor: 1.18,
    production: { console: D(0.06) },
    consumption: { computer: D(0.12), display: D(0.08), integrated_circuit: D(0.15) },
    energyConsumption: D(7.5),
    count: 0
  },
  {
    id: 'space_station_factory_mk1',
    name: 'Завод Космических Станций v1',
    description: 'Производит орбитальные станции — венец космических технологий.',
    baseCost: { steel: D(500), titanium_alloy: D(300), spaceship: D(40), console: D(60) },
    creditCost: D(15000),
    costFactor: 1.35,
    production: { space_station: D(0.015) },
    consumption: { steel: D(0.4), titanium_alloy: D(0.35), spaceship: D(0.05), console: D(0.08) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'space_colony_mk1',
    name: 'Космическая Колония v1',
    description: 'Самодостаточная колония в космосе. Производит множество ресурсов автономно.',
    // Корабли той же цены вместо станций: станции открываются двумя технологиями позже (аудит 12.2026, п. 51).
    baseCost: { steel: D(800), spaceship: D(20), computer: D(150), battery: D(200) },
    creditCost: D(50000),
    costFactor: 1.40,
    production: { 
      energy: D(60), 
      steel: D(5), 
      computer: D(2),
      liquid_fuel: D(3),
      satellite: D(0.5)
    },
    consumption: { },
    energyConsumption: D(0),
    count: 0
  },
  // Фаза 2.9: Специальные здания
  {
    id: 'robot_factory_mk1',
    name: 'Завод Роботов v1',
    description: 'Производит автоматизированных роботов для ускорения производства.',
    baseCost: { steel: D(350), computer: D(120), engine: D(80), integrated_circuit: D(100) },
    creditCost: D(12000),
    costFactor: 1.25,
    production: { robot: D(0.03) },
    consumption: { steel: D(0.25), computer: D(0.15), engine: D(0.1), integrated_circuit: D(0.12) },
    energyConsumption: D(18.0),
    count: 0
  },
  {
    id: 'resource_accelerator_mk1',
    name: 'Ускоритель Ресурсов v1',
    description: 'Ускоряет добычу: +50% каждому добытчику в радиусе 3 клеток. Второй ускоритель рядом ничего не добавляет.',
    baseCost: { steel: D(500), computer: D(150), battery: D(120), robot: D(20) },
    creditCost: D(20000),
    costFactor: 1.30,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'recycler_mk1',
    name: 'Переработчик Мусора v1',
    description: 'Перерабатывает отходы производства, возвращая часть ресурсов.',
    baseCost: { steel: D(300), computer: D(80), robot: D(15) },
    creditCost: D(12000),
    costFactor: 1.22,
    production: { 
      ore: D(2.0),
      steel: D(1.0),
      plastic: D(0.5),
      copper: D(0.8)
    },
    consumption: { },
    energyConsumption: D(15.0),
    count: 0
  },
  {
    id: 'bitcoin_farm_mk1',
    name: 'Ферма Биткоинов v1',
    description: 'Майнит криптовалюту, конвертируя её в кредиты. Требует огромного количества энергии.',
    baseCost: { steel: D(600), computer: D(200), battery: D(150) },
    creditCost: D(25000),
    costFactor: 1.35,
    production: { },
    consumption: { },
    energyConsumption: D(80.0),
    // Особый эффект: генерирует кредиты напрямую (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'advanced_warehouse_mk1',
    name: 'Продвинутое Хранилище v1',
    description: 'Часть общего склада базы: значительно добавляет вместимость всем ресурсам за уровень. Здания в радиусе 5 клеток сдают выпуск сюда и берут входы отсюда, без штрафа дальности.',
    baseCost: { steel: D(400), titanium_alloy: D(100), robot: D(25) },
    creditCost: D(18000),
    costFactor: 1.20,
    production: { },
    consumption: { },
    energyConsumption: D(8.0),
    logisticsRadius: 5,
    productionMultipliers: {
      ore: D(1000),
      ice: D(1000),
      carbon: D(1000),
      steel: D(500),
      natural_gas: D(800),
      oil: D(800),
      plastic: D(600),
      glass: D(600),
      copper: D(600),
      semiconductors: D(400),
      integrated_circuit: D(300),
      battery: D(350),
      computer: D(250),
      weapon: D(300),
      jet_engine: D(200),
      satellite: D(150),
      spaceship: D(100),
    },
    count: 0
  },
  {
    id: 'logistics_hub_mk1',
    name: 'Логистический Центр v1',
    description: 'Заводы и добытчики в радиусе 4 клеток работают на 15% быстрее. В радиусе 10 клеток убирает штраф дальности.',
    baseCost: { steel: D(450), computer: D(100), robot: D(30) },
    creditCost: D(15000),
    costFactor: 1.28,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    logisticsRadius: 10,
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'power_substation_mk1',
    name: 'Подстанция v1',
    description: 'Расширяет энергосеть: питает здания в радиусе 3 клеток.',
    baseCost: { steel: D(350), copper: D(150), battery: D(100) },
    creditCost: D(16000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(5.0),
    powerGridRadius: 3,
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'cooling_system_mk1',
    name: 'Система Охлаждения v1',
    description: 'Охлаждает соседей в радиусе 2 клеток: плавильня стали +25%, завод полупроводников +30%, ферма биткоинов +40%.',
    baseCost: { steel: D(300), plastic: D(100), liquid_fuel: D(80) },
    creditCost: D(14000),
    costFactor: 1.24,
    production: { },
    consumption: { liquid_fuel: D(0.5) },
    energyConsumption: D(12.0),
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  // Фаза 4: Исследовательские здания
  {
    id: 'research_center_mk1',
    name: 'Исследовательский Центр v1',
    description: 'Генерирует очки исследований (RP) для разблокировки новых технологий.',
    /*
     * Сталь и лёд, а не компьютеры и пластик (Scens/18, §2). Компьютеры — третья эра
     * (~34 000 🔬), а это единственное здание, которое очки исследований производит: первая
     * глава ждала бы лабораторию 60 часов на демоне-Архивариусе. Лёд гарантирован у базы
     * (STARTER_DEPOSITS) — в отличие от меди, которой на конкретной карте может не быть.
     */
    baseCost: { steel: D(200), ice: D(120) },
    creditCost: D(5000),
    costFactor: 1.22,
    production: { },
    consumption: { },
    energyConsumption: D(8.0),
    // Особый эффект: генерирует RP (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'supercomputer_lab_mk1',
    name: 'Лаборатория Супер Компьютеров v1',
    description: 'Продвинутая лаборатория с мощными вычислительными системами. Генерирует больше RP.',
    baseCost: { steel: D(500), computer: D(200), battery: D(150), display: D(100) },
    creditCost: D(15000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(30.0),
    // Особый эффект: генерирует больше RP (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'quantum_lab_mk1',
    name: 'Лаборатория Квантовых Компьютеров v1',
    description: 'Революционная квантовая лаборатория. Максимальное производство RP.',
    baseCost: { steel: D(1000), computer: D(500), enriched_uranium: D(200), titanium_alloy: D(300) },
    creditCost: D(50000),
    costFactor: 1.30,
    production: { },
    consumption: { enriched_uranium: D(0.5) },
    energyConsumption: D(80.0),
    // Особый эффект: генерирует максимальное количество RP (будет реализовано отдельно)
    count: 0
  },
  // Фаза 5: Политический центр
  {
    id: 'political_center_mk1',
    name: 'Политический Центр v1',
    description: 'Центр управления политиками. Генерирует влияние и позволяет активировать политики.',
    baseCost: { steel: D(300), computer: D(100), display: D(50), plastic: D(200) },
    creditCost: D(10000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(15.0),
    // Влияние: ставка — в core/production/currencyRates.ts (INFLUENCE_PER_SECOND), тратится на политики.
    count: 0
  },
  // Фаза 7: Оборонительные здания для платформ
  {
    id: 'defense_turret_mk1',
    name: 'Защитная Турель v1',
    description: 'Автоматическая турель для защиты платформы. Атакует вражеские корабли в радиусе действия.',
    baseCost: { steel: D(400), weapon: D(20), radar: D(5), integrated_circuit: D(30) },
    creditCost: D(8000),
    costFactor: 1.22,
    production: { },
    consumption: { },
    energyConsumption: D(12.0),
    combat: { dps: D(25.0), energyPerSecond: D(8.0) },
    count: 0
  },
  {
    id: 'defense_turret_mk2',
    name: 'Защитная Турель v2',
    description: 'Улучшенная турель с большей мощностью и дальностью стрельбы.',
    baseCost: { steel: D(800), weapon: D(50), artillery: D(15), computer: D(40) },
    creditCost: D(18000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(22.0),
    combat: { dps: D(60.0), energyPerSecond: D(15.0) },
    count: 0
  },
  {
    id: 'radar_station_mk1',
    name: 'Радарная Станция v1',
    description: 'Наведение турелей: на платформе +25% к урону всех её турелей за радар (до двух), на базе +25% к урону турелей в радиусе 3 клеток.',
    baseCost: { steel: D(600), radar: D(30), computer: D(60), display: D(40) },
    creditCost: D(12000),
    costFactor: 1.23,
    production: { },
    consumption: { },
    energyConsumption: D(18.0),
    // Эффект — наведение, а не дальность (bigplan 52): платформа — core/systems/platformDefense.ts,
    // база — правило соседства turret_mk1 в proximityRules.ts.
    count: 0
  },
  {
    id: 'shield_generator_mk1',
    name: 'Щитовой Генератор v1',
    description: 'Создаёт энергетический щит для платформы. Блокирует энергетический урон и регенерирует.',
    // Сплав той же цены вместо обогащённого урана: уран открывает следующая технология, и щит
    // платформы нельзя было построить до неё (аудит 12.2026, п. 51).
    baseCost: { steel: D(700), battery: D(100), integrated_circuit: D(80), titanium_alloy: D(60) },
    creditCost: D(15000),
    costFactor: 1.28,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    defense: { shieldMaxHp: D(500), shieldRegenPerSecond: D(10.0), energyPerSecond: D(20.0) },
    count: 0
  },
  {
    id: 'shield_generator_mk2',
    name: 'Щитовой Генератор v2',
    description: 'Продвинутый щитовой генератор с большей мощностью и скоростью регенерации.',
    baseCost: { steel: D(1500), battery: D(250), computer: D(150), titanium_alloy: D(100) },
    creditCost: D(35000),
    costFactor: 1.32,
    production: { },
    consumption: { },
    energyConsumption: D(50.0),
    defense: { shieldMaxHp: D(1500), shieldRegenPerSecond: D(30.0), energyPerSecond: D(40.0) },
    count: 0
  },
  {
    id: 'armor_plating_mk1',
    name: 'Бронепластины v1',
    description: 'Бронирование орбитальной платформы: гасит 30% урона врагов, каждая следующая пластина — ещё 30% от оставшегося.',
    baseCost: { steel: D(900), chrome_alloy: D(150), titanium_alloy: D(120) },
    creditCost: D(20000),
    costFactor: 1.30,
    production: { },
    consumption: { },
    energyConsumption: D(5.0),
    // Эффект — core/systems/platformDefense.ts (damageTakenMultiplier), bigplan 52.
    count: 0
  },
  // ============================================
  // ФАЗА 3: РАЗВЛЕЧЕНИЯ (Entertainment) - T6
  // ============================================
  {
    id: 'recording_studio_mk1',
    name: 'Студия Звукозаписи v1',
    description: 'Создаёт музыкальные альбомы для развлечения космических колонистов.',
    baseCost: { steel: D(400), computer: D(80), display: D(60) },
    creditCost: D(8000),
    costFactor: 1.22,
    production: { music_album: D(0.05) },
    consumption: { computer: D(0.05), display: D(0.03) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'film_studio_mk1',
    name: 'Киностудия v1',
    description: 'Производит кинофильмы — главное развлечение в далёких колониях.',
    baseCost: { steel: D(600), computer: D(120), display: D(100), fiber: D(50) },
    creditCost: D(15000),
    costFactor: 1.25,
    production: { movie: D(0.02) },
    consumption: { computer: D(0.1), display: D(0.08), fiber: D(0.05) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'game_studio_mk1',
    name: 'Игровая Студия v1',
    description: 'Разрабатывает видеоигры для виртуального досуга колонистов.',
    baseCost: { steel: D(500), computer: D(150), integrated_circuit: D(80), display: D(60) },
    creditCost: D(12000),
    costFactor: 1.24,
    production: { video_game: D(0.03) },
    consumption: { computer: D(0.12), integrated_circuit: D(0.06), display: D(0.04) },
    energyConsumption: D(20.0),
    count: 0
  },
  {
    id: 'streaming_center_mk1',
    name: 'Стриминговый Центр v1',
    description: 'Транслирует контент на все колонии галактики через спутниковую сеть.',
    baseCost: { steel: D(700), computer: D(200), satellite: D(30), fiber: D(80) },
    creditCost: D(25000),
    costFactor: 1.28,
    production: { streaming_service: D(0.01) },
    consumption: { computer: D(0.2), satellite: D(0.05), fiber: D(0.1) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'vr_factory_mk1',
    name: 'Завод VR-Гарнитур v1',
    description: 'Производит устройства виртуальной реальности для полного погружения.',
    baseCost: { steel: D(450), display: D(80), integrated_circuit: D(60), battery: D(40) },
    creditCost: D(10000),
    costFactor: 1.23,
    production: { vr_headset: D(0.04) },
    consumption: { display: D(0.06), integrated_circuit: D(0.04), battery: D(0.03) },
    energyConsumption: D(15.0),
    count: 0
  },
  {
    id: 'ar_factory_mk1',
    name: 'Завод AR-Очков v1',
    description: 'Производит очки дополненной реальности для работы и развлечений.',
    baseCost: { steel: D(400), display: D(60), integrated_circuit: D(50), glass: D(40) },
    creditCost: D(9000),
    costFactor: 1.22,
    production: { ar_glasses: D(0.05) },
    consumption: { display: D(0.04), integrated_circuit: D(0.03), glass: D(0.02) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'console_factory_mk2',
    name: 'Завод Игровых Консолей v1',
    description: 'Производит игровые консоли для домашнего развлечения.',
    baseCost: { steel: D(350), computer: D(80), display: D(40), plastic: D(60) },
    creditCost: D(7500),
    costFactor: 1.20,
    production: { gaming_console: D(0.06) },
    consumption: { computer: D(0.06), display: D(0.03), plastic: D(0.04) },
    energyConsumption: D(10.0),
    count: 0
  },
  {
    id: 'tv_factory_mk1',
    name: 'Завод Умных Телевизоров v1',
    description: 'Производит умные телевизоры со встроенным интерактивным интерфейсом.',
    baseCost: { steel: D(380), display: D(70), computer: D(50), plastic: D(50), glass: D(40) },
    creditCost: D(8500),
    costFactor: 1.21,
    production: { smart_tv: D(0.05) },
    consumption: { display: D(0.05), computer: D(0.03), plastic: D(0.03), glass: D(0.02) },
    energyConsumption: D(11.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: КУЛЬТУРА (Culture) - T6
  // ============================================
  {
    id: 'art_gallery_mk1',
    name: 'Художественная Галерея v1',
    description: 'Создаёт произведения искусства из пластика и стекла — товар на продажу.',
    baseCost: { steel: D(300), plastic: D(100), glass: D(80) },
    creditCost: D(6000),
    costFactor: 1.20,
    production: { artwork: D(0.03) },
    consumption: { plastic: D(0.02), glass: D(0.015) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'sculptor_workshop_mk1',
    name: 'Мастерская Скульптора v1',
    description: 'Создаёт скульптуры из стали и хромового сплава — товар на продажу.',
    baseCost: { steel: D(400), chrome_alloy: D(80) },
    creditCost: D(7500),
    costFactor: 1.22,
    production: { sculpture: D(0.02) },
    consumption: { steel: D(0.1), chrome_alloy: D(0.04) },
    energyConsumption: D(10.0),
    count: 0
  },
  {
    id: 'publishing_house_mk1',
    name: 'Издательство v1',
    description: 'Печатает литературу из волокна и пластика — товар на продажу.',
    baseCost: { steel: D(250), fiber: D(60), plastic: D(50) },
    creditCost: D(5000),
    costFactor: 1.18,
    production: { literature: D(0.04) },
    consumption: { fiber: D(0.03), plastic: D(0.02) },
    energyConsumption: D(6.0),
    count: 0
  },
  {
    id: 'architecture_bureau_mk1',
    name: 'Архитектурное Бюро v1',
    description: 'Проектирует здания будущего: расходует компьютеры, сталь и стекло, выпускает архитектурные проекты.',
    baseCost: { steel: D(350), computer: D(100), glass: D(60) },
    creditCost: D(8000),
    costFactor: 1.23,
    production: { architecture: D(0.02) },
    consumption: { computer: D(0.05), steel: D(0.02), glass: D(0.02) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'fashion_house_mk1',
    name: 'Дом Моды v1',
    description: 'Шьёт галактическую моду из волокна, пластика и химикатов — товар на продажу.',
    baseCost: { steel: D(280), fiber: D(80), plastic: D(50), chemicals: D(40) },
    creditCost: D(6500),
    costFactor: 1.20,
    production: { fashion: D(0.03) },
    consumption: { fiber: D(0.04), plastic: D(0.02), chemicals: D(0.015) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'jewelry_workshop_mk1',
    name: 'Ювелирная Мастерская v1',
    description: 'Создаёт украшения из хрома, титана и стекла — товар на продажу.',
    baseCost: { steel: D(320), chrome: D(60), titanium: D(50), glass: D(40) },
    creditCost: D(7000),
    costFactor: 1.21,
    production: { jewelry: D(0.025) },
    consumption: { chrome: D(0.02), titanium: D(0.015), glass: D(0.01) },
    energyConsumption: D(8.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: СОЦИАЛЬНЫЕ СЕТИ (Social Networks) - T7
  // ============================================
  {
    id: 'data_center_mk1',
    name: 'Дата-Центр v1',
    description: 'Управляет глобальными социальными сетями для всех колоний.',
    baseCost: { steel: D(800), computer: D(300), satellite: D(50), fiber: D(100) },
    creditCost: D(30000),
    costFactor: 1.30,
    production: { social_network: D(0.008) },
    consumption: { computer: D(0.3), satellite: D(0.06), fiber: D(0.1) },
    energyConsumption: D(60.0),
    count: 0
  },
  {
    id: 'comm_hub_mk1',
    name: 'Коммуникационный Хаб v1',
    description: 'Обеспечивает мгновенную связь между колониями через мессенджеры.',
    baseCost: { steel: D(600), computer: D(180), satellite: D(35), fiber: D(70) },
    creditCost: D(22000),
    costFactor: 1.27,
    production: { messaging_app: D(0.015) },
    consumption: { computer: D(0.15), satellite: D(0.04), fiber: D(0.08) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'search_cluster_mk1',
    name: 'Поисковый Кластер v1',
    description: 'Индексирует знания всей галактики для мгновенного поиска.',
    baseCost: { steel: D(1200), computer: D(500), satellite: D(80), fiber: D(150) },
    creditCost: D(50000),
    costFactor: 1.35,
    production: { search_engine: D(0.005) },
    consumption: { computer: D(0.5), satellite: D(0.1), fiber: D(0.15) },
    energyConsumption: D(100.0),
    count: 0
  },
  {
    id: 'cloud_farm_mk1',
    name: 'Облачная Ферма v1',
    description: 'Предоставляет облачные вычисления для всех колоний.',
    baseCost: { steel: D(900), computer: D(350), satellite: D(60), fiber: D(100) },
    creditCost: D(35000),
    costFactor: 1.30,
    production: { cloud_service: D(0.01) },
    consumption: { computer: D(0.35), satellite: D(0.07), fiber: D(0.1) },
    energyConsumption: D(70.0),
    count: 0
  },
  {
    id: 'ai_lab_mk1',
    name: 'Лаборатория ИИ v1',
    description: 'Разрабатывает ИИ-ассистентов для помощи колонистам.',
    baseCost: { steel: D(700), computer: D(250), robot: D(40), integrated_circuit: D(100) },
    creditCost: D(28000),
    costFactor: 1.28,
    production: { ai_assistant: D(0.012) },
    consumption: { computer: D(0.25), robot: D(0.05), integrated_circuit: D(0.08) },
    energyConsumption: D(55.0),
    count: 0
  },
  {
    id: 'mining_rig_mk1',
    name: 'Майнинг-Ферма v1',
    description: 'Добывает криптовалюту для межгалактических расчётов.',
    baseCost: { steel: D(800), computer: D(300), integrated_circuit: D(120) },
    creditCost: D(25000),
    costFactor: 1.32,
    production: { cryptocurrency: D(0.008) },
    consumption: { computer: D(0.2), integrated_circuit: D(0.08) },
    energyConsumption: D(120.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: МЕДИЦИНА И БИОТЕХ (Medicine & Biotech) - T7
  // ============================================
  {
    id: 'pharma_factory_mk1',
    name: 'Фармацевтический Завод v1',
    description: 'Производит медикаменты для лечения колонистов.',
    baseCost: { steel: D(500), chemicals: D(150), plastic: D(80), fiber: D(60) },
    creditCost: D(18000),
    costFactor: 1.25,
    production: { medicine: D(0.04) },
    consumption: { chemicals: D(0.08), plastic: D(0.03), fiber: D(0.02) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'biolab_mk1',
    name: 'Биолаборатория v1',
    description: 'Разрабатывает вакцины против космических вирусов.',
    baseCost: { steel: D(650), chemicals: D(200), medicine: D(50), robot: D(25) },
    creditCost: D(25000),
    costFactor: 1.28,
    production: { vaccine: D(0.02) },
    consumption: { chemicals: D(0.1), medicine: D(0.04), robot: D(0.02) },
    energyConsumption: D(35.0),
    count: 0
  },
  {
    id: 'implant_factory_mk1',
    name: 'Завод Имплантов v1',
    description: 'Создаёт биомеханические импланты для усиления колонистов.',
    baseCost: { steel: D(600), titanium_alloy: D(120), integrated_circuit: D(80), medicine: D(60) },
    creditCost: D(28000),
    costFactor: 1.30,
    production: { bioimplant: D(0.015) },
    consumption: { titanium_alloy: D(0.05), integrated_circuit: D(0.04), medicine: D(0.03) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'gene_lab_mk1',
    name: 'Генетическая Лаборатория v1',
    description: 'Разрабатывает генную терапию для лечения наследственных заболеваний.',
    baseCost: { steel: D(800), medicine: D(150), computer: D(200), robot: D(50) },
    creditCost: D(40000),
    costFactor: 1.33,
    production: { gene_therapy: D(0.008) },
    consumption: { medicine: D(0.08), computer: D(0.1), robot: D(0.03) },
    energyConsumption: D(50.0),
    count: 0
  },
  {
    id: 'cryo_facility_mk1',
    name: 'Криогенный Комплекс v1',
    description: 'Технология криоконсервации для длительных космических путешествий.',
    baseCost: { steel: D(700), medicine: D(100), chemicals: D(150), ice: D(200) },
    creditCost: D(35000),
    costFactor: 1.30,
    production: { cryonics: D(0.01) },
    consumption: { medicine: D(0.05), chemicals: D(0.08), ice: D(0.15) },
    energyConsumption: D(45.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: МЕГАСТРУКТУРЫ (Megastructures) - T8
  // ============================================
  {
    id: 'habitat_constructor_mk1',
    name: 'Конструктор Хабитатов v1',
    description: 'Строит гигантские орбитальные хабитаты для миллионов колонистов.',
    baseCost: { steel: D(2000), space_station: D(20), titanium_alloy: D(300), glass: D(200) },
    creditCost: D(100000),
    costFactor: 1.40,
    production: { orbital_habitat: D(0.003) },
    consumption: { space_station: D(0.02), titanium_alloy: D(0.15), glass: D(0.1) },
    energyConsumption: D(150.0),
    count: 0
  },
  {
    id: 'dyson_forge_mk1',
    name: 'Кузница Дайсона v1',
    description: 'Производит компоненты для Сферы Дайсона — величайшей мегаструктуры.',
    baseCost: { steel: D(3000), satellite: D(100), titanium_alloy: D(500) },
    creditCost: D(200000),
    costFactor: 1.45,
    production: { dyson_component: D(0.002) },
    consumption: { satellite: D(0.1), titanium_alloy: D(0.2) },
    energyConsumption: D(200.0),
    count: 0
  },
  {
    id: 'warp_assembly_mk1',
    name: 'Сборка Варп-Ядер v1',
    description: 'Создаёт варп-ядра для сверхсветовых перемещений.',
    baseCost: { steel: D(2500), enriched_uranium: D(100), dark_matter: D(50), computer: D(300) },
    creditCost: D(180000),
    costFactor: 1.42,
    production: { warp_core: D(0.002) },
    consumption: { enriched_uranium: D(0.05), dark_matter: D(0.02), computer: D(0.15) },
    energyConsumption: D(180.0),
    count: 0
  },
  {
    id: 'quantum_lab_mk2',
    name: 'Квантовая Лаборатория v2',
    description: 'Создаёт квантовые компьютеры — вершину вычислительных технологий.',
    baseCost: { steel: D(1800), computer: D(400), dark_matter: D(80), integrated_circuit: D(200) },
    creditCost: D(150000),
    costFactor: 1.38,
    production: { quantum_computer: D(0.003) },
    consumption: { computer: D(0.25), dark_matter: D(0.03), integrated_circuit: D(0.1) },
    energyConsumption: D(160.0),
    count: 0
  },
  {
    id: 'antimatter_reactor_mk1',
    name: 'Реактор Антиматерии v1',
    description: 'Синтезирует антиматерию — самый мощный источник энергии во вселенной.',
    baseCost: { steel: D(4000), enriched_uranium: D(200), dark_matter: D(100) },
    creditCost: D(300000),
    costFactor: 1.50,
    production: { antimatter: D(0.001) },
    consumption: { enriched_uranium: D(0.1), dark_matter: D(0.05) },
    energyConsumption: D(500.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: ТРАНСЦЕНДЕНТНОСТЬ (Transcendence) - T9
  // ============================================
  {
    id: 'singularity_chamber_mk1',
    name: 'Камера Сингулярности v1',
    description: 'Создаёт микроскопические чёрные дыры для генерации ядер сингулярности.',
    baseCost: { steel: D(6000), antimatter: D(30), dark_matter: D(200), quantum_computer: D(20) },
    creditCost: D(500000),
    costFactor: 1.55,
    production: { singularity_core: D(0.0005) },
    consumption: { antimatter: D(0.01), dark_matter: D(0.05), quantum_computer: D(0.005) },
    energyConsumption: D(800.0),
    count: 0
  },
  {
    id: 'temporal_forge_mk1',
    name: 'Темпоральная Кузница v1',
    description: 'Кристаллизует время в твёрдую форму. Позволяет манипулировать временем.',
    baseCost: { steel: D(5000), antimatter: D(25), quantum_computer: D(30) },
    creditCost: D(450000),
    costFactor: 1.52,
    production: { time_crystal: D(0.0003) },
    consumption: { antimatter: D(0.008), quantum_computer: D(0.008) },
    energyConsumption: D(700.0),
    count: 0
  },
  {
    id: 'rift_generator_mk1',
    name: 'Генератор Разрывов v1',
    description: 'Создаёт разрывы в пространстве-времени для путешествий между измерениями.',
    baseCost: { steel: D(8000), singularity_core: D(20), warp_core: D(15), time_crystal: D(10) },
    creditCost: D(800000),
    costFactor: 1.60,
    production: { dimensional_rift: D(0.0002) },
    consumption: { singularity_core: D(0.003), warp_core: D(0.002), time_crystal: D(0.001) },
    energyConsumption: D(1200.0),
    count: 0
  },
  {
    id: 'omega_synthesizer_mk1',
    name: 'Синтезатор Омеги v1',
    description: 'Синтезирует омега-материю — субстанцию за пределами обычной физики.',
    baseCost: { steel: D(10000), dimensional_rift: D(10), antimatter: D(50), dark_matter: D(300) },
    creditCost: D(1000000),
    costFactor: 1.65,
    production: { omega_matter: D(0.0001) },
    consumption: { dimensional_rift: D(0.001), antimatter: D(0.02), dark_matter: D(0.08) },
    energyConsumption: D(1500.0),
    count: 0
  },
  {
    id: 'ascension_altar_mk1',
    name: 'Алтарь Вознесения v1',
    // Не «последний шаг к вознесению»: вознесению эссенция не нужна (ascension.ts), обещание было ложным.
    description: 'Вершина девятой эры: производит эссенцию вознесения — самый редкий ресурс игры. Само вознесение её не требует.',
    baseCost: { steel: D(15000), omega_matter: D(5), time_crystal: D(20), dark_matter: D(500) },
    creditCost: D(2000000),
    costFactor: 1.70,
    production: { ascension_essence: D(0.00005) },
    consumption: { omega_matter: D(0.0005), time_crystal: D(0.002), dark_matter: D(0.1) },
    energyConsumption: D(2000.0),
    count: 0
  },
  /*
   * Культурные здания — в общем каталоге сетки (Scens/17, §3.9): ставятся тем же путём, что и
   * все остальные. До этого их нельзя было поставить ниоткуда — см. cultureGridBuildings.
   */
  ...cultureGridBuildings(),
];

// Инициализация правил близости для зданий
const initializeBuildingProximityRules = (buildings: Building[]): Building[] => {
  return buildings.map(building => {
    // По паспорту здания (id и данные), а не по имени: имена локализованы — см. proximityRules.ts.
    const rules = getProximityRulesForBuilding(building);
    if (rules) {
      return { ...building, proximityRules: rules };
    }
    return building;
  });
};

// Применяем правила близости к зданиям
const BUILDINGS_WITH_PROXIMITY = initializeBuildingProximityRules(INITIAL_BUILDINGS);

/*
 * КАТАЛОГ ЗДАНИЙ С ПРАВКАМИ АДМИНИСТРАТОРА (core/tuning/buildingTuning.ts).
 *
 * BUILDINGS_WITH_PROXIMITY — каталог «как в коде»: из него редактор берёт значения по
 * умолчанию, и на него же накладываются правки. Всё, что строит состояние из каталога (новая
 * игра, престиж, вознесение, разбор сейва), берёт getTunedBuildingCatalog(): иначе новая партия
 * начиналась бы по коду, а следующая же правка по SSE — пересобирала бы здания по-другому.
 *
 * Мемоизация по версии таблицы правок: без неё каждый вызов создавал бы новый массив, а по
 * ссылке на каталог сверяются кэши (ставки жил ниже).
 */
setBaseBuildingCatalog(BUILDINGS_WITH_PROXIMITY);

let tunedCatalogCache: { version: number; catalog: Building[] } | null = null;

/** Каталог зданий с действующими правками. Здания без правок — те же объекты, что в коде. */
export function getTunedBuildingCatalog(): Building[] {
  const version = getTuningVersion();
  if (!tunedCatalogCache || tunedCatalogCache.version !== version) {
    tunedCatalogCache = { version, catalog: applyBuildingTuning(BUILDINGS_WITH_PROXIMITY, getTuningOverrides()) };
  }
  return tunedCatalogCache.catalog;
}

/*
 * Поля здания, которые принадлежат СОСТОЯНИЮ, а не каталогу: при пересборке по правкам они
 * переносятся из текущего здания как есть. Остальное (цены, выработка, радиусы, правила
 * близости) — определение, и берётся из каталога с правками.
 */
const BUILDING_STATE_FIELDS = ['count', 'level', 'evolutionLevel', 'coord', 'proximityMultiplier'] as const;

/**
 * Пересобрать здания состояния по каталогу с правками, сохранив счётчики и прочие поля
 * состояния. Здание, чьё определение не менялось, возвращается ТЕМ ЖЕ объектом; если не
 * менялось ни одно — возвращается исходный массив (подписчики не будятся впустую).
 *
 * Определение сравнивается поле за полем по ссылке: здания состояния — это `{...каталог,
 * count}`, поэтому их поля — те же объекты, что в каталоге, пока правка их не заменила. Так
 * сравнение работает без памяти «что применяли в прошлый раз» — и после загрузки сейва тоже.
 */
function retuneBuildings(current: Building[], catalog: readonly Building[]): Building[] {
  const byId = new Map(catalog.map((b) => [b.id, b]));
  const stateFields = new Set<string>(BUILDING_STATE_FIELDS);
  let changed = false;
  const next = current.map((b) => {
    const def = byId.get(b.id);
    if (!def) return b;
    const cur = b as unknown as Record<string, unknown>;
    const fresh = def as unknown as Record<string, unknown>;
    let same = true;
    for (const key of new Set([...Object.keys(cur), ...Object.keys(fresh)])) {
      if (stateFields.has(key)) continue;
      if (cur[key] !== fresh[key]) {
        same = false;
        break;
      }
    }
    if (same) return b;
    changed = true;
    const rebuilt: Record<string, unknown> = { ...fresh };
    for (const field of BUILDING_STATE_FIELDS) {
      if (field in cur) rebuilt[field] = cur[field];
    }
    return rebuilt as unknown as Building;
  });
  return changed ? next : current;
}

const INITIAL_RESOURCES: Record<ResourceType, ResourceState> = {
  energy: { amount: D(50), max: D(500), production: D(0) },
  ore: { amount: D(0), max: D(1000), production: D(0) },
  ice: { amount: D(0), max: D(800), production: D(0) },
  carbon: { amount: D(0), max: D(800), production: D(0) },
  steel: { amount: D(0), max: D(300), production: D(0) },
  dark_matter: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 2: Базовые новые ресурсы
  natural_gas: { amount: D(0), max: D(500), production: D(0) },
  oil: { amount: D(0), max: D(500), production: D(0) },
  gasoline: { amount: D(0), max: D(300), production: D(0) },
  plastic: { amount: D(0), max: D(400), production: D(0) },
  glass: { amount: D(0), max: D(400), production: D(0) },
  chemicals: { amount: D(0), max: D(300), production: D(0) },
  sand: { amount: D(0), max: D(1000), production: D(0) },
  // Фаза 2.3: Металлические ресурсы
  uranium: { amount: D(0), max: D(200), production: D(0) },
  chrome: { amount: D(0), max: D(300), production: D(0) },
  titanium: { amount: D(0), max: D(300), production: D(0) },
  // Фаза 2.4-2.5: Продвинутые ресурсы
  copper: { amount: D(0), max: D(400), production: D(0) },
  semiconductors: { amount: D(0), max: D(200), production: D(0) },
  dynamite: { amount: D(0), max: D(150), production: D(0) },
  fiber: { amount: D(0), max: D(250), production: D(0) },
  // Фаза 2.6: Сложные производственные ресурсы
  integrated_circuit: { amount: D(0), max: D(150), production: D(0) },
  battery: { amount: D(0), max: D(180), production: D(0) },
  engine: { amount: D(0), max: D(120), production: D(0) },
  display: { amount: D(0), max: D(160), production: D(0) },
  computer: { amount: D(0), max: D(100), production: D(0) },
  liquid_fuel: { amount: D(0), max: D(350), production: D(0) },
  chrome_alloy: { amount: D(0), max: D(200), production: D(0) },
  titanium_alloy: { amount: D(0), max: D(200), production: D(0) },
  enriched_uranium: { amount: D(0), max: D(80), production: D(0) },
  // Фаза 2.7: Военные ресурсы
  weapon: { amount: D(0), max: D(150), production: D(0) },
  artillery: { amount: D(0), max: D(100), production: D(0) },
  radar: { amount: D(0), max: D(120), production: D(0) },
  nuclear_bomb: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 2.8: Космические ресурсы
  jet_engine: { amount: D(0), max: D(80), production: D(0) },
  satellite: { amount: D(0), max: D(60), production: D(0) },
  rocket: { amount: D(0), max: D(50), production: D(0) },
  spaceship: { amount: D(0), max: D(40), production: D(0) },
  console: { amount: D(0), max: D(90), production: D(0) },
  space_station: { amount: D(0), max: D(20), production: D(0) },
  // Фаза 2.9: Специальные ресурсы
  robot: { amount: D(0), max: D(70), production: D(0) },
  // Фаза 8.1: Экология
  waste: { amount: D(0), max: D(10000), production: D(0) },
  radioactive_waste: { amount: D(0), max: D(5000), production: D(0) },
  // Фаза 3: T6 - Развлечения (Entertainment)
  music_album: { amount: D(0), max: D(100), production: D(0) },
  movie: { amount: D(0), max: D(60), production: D(0) },
  video_game: { amount: D(0), max: D(80), production: D(0) },
  streaming_service: { amount: D(0), max: D(30), production: D(0) },
  vr_headset: { amount: D(0), max: D(70), production: D(0) },
  ar_glasses: { amount: D(0), max: D(80), production: D(0) },
  gaming_console: { amount: D(0), max: D(90), production: D(0) },
  smart_tv: { amount: D(0), max: D(80), production: D(0) },
  // Фаза 3: T6 - Культура (Culture)
  artwork: { amount: D(0), max: D(50), production: D(0) },
  sculpture: { amount: D(0), max: D(40), production: D(0) },
  literature: { amount: D(0), max: D(80), production: D(0) },
  architecture: { amount: D(0), max: D(40), production: D(0) },
  fashion: { amount: D(0), max: D(60), production: D(0) },
  jewelry: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 3: T7 - Социальные сети и коммуникации
  social_network: { amount: D(0), max: D(20), production: D(0) },
  messaging_app: { amount: D(0), max: D(30), production: D(0) },
  search_engine: { amount: D(0), max: D(15), production: D(0) },
  cloud_service: { amount: D(0), max: D(25), production: D(0) },
  ai_assistant: { amount: D(0), max: D(25), production: D(0) },
  cryptocurrency: { amount: D(0), max: D(20), production: D(0) },
  // Фаза 3: T7 - Медицина и биотех
  medicine: { amount: D(0), max: D(80), production: D(0) },
  vaccine: { amount: D(0), max: D(50), production: D(0) },
  bioimplant: { amount: D(0), max: D(40), production: D(0) },
  gene_therapy: { amount: D(0), max: D(25), production: D(0) },
  cryonics: { amount: D(0), max: D(30), production: D(0) },
  // Фаза 3: T8 - Мегаструктуры и инфраструктура
  orbital_habitat: { amount: D(0), max: D(15), production: D(0) },
  dyson_component: { amount: D(0), max: D(10), production: D(0) },
  warp_core: { amount: D(0), max: D(10), production: D(0) },
  quantum_computer: { amount: D(0), max: D(15), production: D(0) },
  antimatter: { amount: D(0), max: D(5), production: D(0) },
  // Фаза 3: T9 - Трансцендентные ресурсы
  singularity_core: { amount: D(0), max: D(3), production: D(0) },
  time_crystal: { amount: D(0), max: D(3), production: D(0) },
  dimensional_rift: { amount: D(0), max: D(2), production: D(0) },
  omega_matter: { amount: D(0), max: D(1), production: D(0) },
  ascension_essence: { amount: D(0), max: D(1), production: D(0) },
};

export const BASE_RESOURCE_MAX: Record<ResourceType, Decimal> = {
  energy: INITIAL_RESOURCES.energy.max,
  ore: INITIAL_RESOURCES.ore.max,
  ice: INITIAL_RESOURCES.ice.max,
  carbon: INITIAL_RESOURCES.carbon.max,
  steel: INITIAL_RESOURCES.steel.max,
  dark_matter: INITIAL_RESOURCES.dark_matter.max,
  // Фаза 2: Базовые новые ресурсы
  natural_gas: INITIAL_RESOURCES.natural_gas.max,
  oil: INITIAL_RESOURCES.oil.max,
  gasoline: INITIAL_RESOURCES.gasoline.max,
  plastic: INITIAL_RESOURCES.plastic.max,
  glass: INITIAL_RESOURCES.glass.max,
  chemicals: INITIAL_RESOURCES.chemicals.max,
  sand: INITIAL_RESOURCES.sand.max,
  // Фаза 2.3: Металлические ресурсы
  uranium: INITIAL_RESOURCES.uranium.max,
  chrome: INITIAL_RESOURCES.chrome.max,
  titanium: INITIAL_RESOURCES.titanium.max,
  // Фаза 2.4-2.5: Продвинутые ресурсы
  copper: INITIAL_RESOURCES.copper.max,
  semiconductors: INITIAL_RESOURCES.semiconductors.max,
  dynamite: INITIAL_RESOURCES.dynamite.max,
  fiber: INITIAL_RESOURCES.fiber.max,
  // Фаза 2.6: Сложные производственные ресурсы
  integrated_circuit: INITIAL_RESOURCES.integrated_circuit.max,
  battery: INITIAL_RESOURCES.battery.max,
  engine: INITIAL_RESOURCES.engine.max,
  display: INITIAL_RESOURCES.display.max,
  computer: INITIAL_RESOURCES.computer.max,
  liquid_fuel: INITIAL_RESOURCES.liquid_fuel.max,
  chrome_alloy: INITIAL_RESOURCES.chrome_alloy.max,
  titanium_alloy: INITIAL_RESOURCES.titanium_alloy.max,
  enriched_uranium: INITIAL_RESOURCES.enriched_uranium.max,
  // Фаза 2.7: Военные ресурсы
  weapon: INITIAL_RESOURCES.weapon.max,
  artillery: INITIAL_RESOURCES.artillery.max,
  radar: INITIAL_RESOURCES.radar.max,
  nuclear_bomb: INITIAL_RESOURCES.nuclear_bomb.max,
  // Фаза 2.8: Космические ресурсы
  jet_engine: INITIAL_RESOURCES.jet_engine.max,
  satellite: INITIAL_RESOURCES.satellite.max,
  rocket: INITIAL_RESOURCES.rocket.max,
  spaceship: INITIAL_RESOURCES.spaceship.max,
  console: INITIAL_RESOURCES.console.max,
  space_station: INITIAL_RESOURCES.space_station.max,
  // Фаза 2.9: Специальные ресурсы
  robot: INITIAL_RESOURCES.robot.max,
  // Фаза 8.1: Экология
  waste: INITIAL_RESOURCES.waste.max,
  radioactive_waste: INITIAL_RESOURCES.radioactive_waste.max,
  // Фаза 3: T6 - Развлечения (Entertainment)
  music_album: INITIAL_RESOURCES.music_album.max,
  movie: INITIAL_RESOURCES.movie.max,
  video_game: INITIAL_RESOURCES.video_game.max,
  streaming_service: INITIAL_RESOURCES.streaming_service.max,
  vr_headset: INITIAL_RESOURCES.vr_headset.max,
  ar_glasses: INITIAL_RESOURCES.ar_glasses.max,
  gaming_console: INITIAL_RESOURCES.gaming_console.max,
  smart_tv: INITIAL_RESOURCES.smart_tv.max,
  // Фаза 3: T6 - Культура (Culture)
  artwork: INITIAL_RESOURCES.artwork.max,
  sculpture: INITIAL_RESOURCES.sculpture.max,
  literature: INITIAL_RESOURCES.literature.max,
  architecture: INITIAL_RESOURCES.architecture.max,
  fashion: INITIAL_RESOURCES.fashion.max,
  jewelry: INITIAL_RESOURCES.jewelry.max,
  // Фаза 3: T7 - Социальные сети и коммуникации
  social_network: INITIAL_RESOURCES.social_network.max,
  messaging_app: INITIAL_RESOURCES.messaging_app.max,
  search_engine: INITIAL_RESOURCES.search_engine.max,
  cloud_service: INITIAL_RESOURCES.cloud_service.max,
  ai_assistant: INITIAL_RESOURCES.ai_assistant.max,
  cryptocurrency: INITIAL_RESOURCES.cryptocurrency.max,
  // Фаза 3: T7 - Медицина и биотех
  medicine: INITIAL_RESOURCES.medicine.max,
  vaccine: INITIAL_RESOURCES.vaccine.max,
  bioimplant: INITIAL_RESOURCES.bioimplant.max,
  gene_therapy: INITIAL_RESOURCES.gene_therapy.max,
  cryonics: INITIAL_RESOURCES.cryonics.max,
  // Фаза 3: T8 - Мегаструктуры и инфраструктура
  orbital_habitat: INITIAL_RESOURCES.orbital_habitat.max,
  dyson_component: INITIAL_RESOURCES.dyson_component.max,
  warp_core: INITIAL_RESOURCES.warp_core.max,
  quantum_computer: INITIAL_RESOURCES.quantum_computer.max,
  antimatter: INITIAL_RESOURCES.antimatter.max,
  // Фаза 3: T9 - Трансцендентные ресурсы
  singularity_core: INITIAL_RESOURCES.singularity_core.max,
  time_crystal: INITIAL_RESOURCES.time_crystal.max,
  dimensional_rift: INITIAL_RESOURCES.dimensional_rift.max,
  omega_matter: INITIAL_RESOURCES.omega_matter.max,
  ascension_essence: INITIAL_RESOURCES.ascension_essence.max,
};

/*
 * Базовая вместимость склада по каждому ресурсу — параметры (группа «Склады»). Поля таблицы
 * становятся геттерами: recomputeCaps, склады-модули и справочники читают BASE_RESOURCE_MAX как
 * раньше, а правка видна со следующего тика — лимиты пересчитываются каждым шагом.
 * INITIAL_RESOURCES.*.max остаётся шаблоном из кода: из него лимит не читается, его всегда
 * перезаписывает recomputeCaps.
 */
tuneRecord(BASE_RESOURCE_MAX, {
  prefix: 'storage.base_max',
  group: 'Склады',
  section: 'Базовая вместимость',
  label: (res) => resourceName(res),
  // Ноль — склад, в который нельзя положить ни единицы: цепочка встала бы молча.
  min: 1,
  max: 1e15,
  step: 10,
});

const PLATFORM_STORAGE_PER_LEVEL = balanceNumber({
  key: 'platform.storage_per_level',
  group: 'Платформы',
  section: 'Склад',
  label: 'Прибавка склада платформы за уровень «Хранилища»',
  hint: 'Доля базовой вместимости: 0.5 — +50% за уровень',
  default: 0.5,
  min: 0,
  max: 100,
  step: 0.1,
});

/**
 * Лимиты склада платформы при заданном уровне апгрейда «Хранилище» (bigplan.md, пункт 45).
 *
 * База отсчёта — паспортный лимит ресурса на главной базе; апгрейд даёт обещанные панелью
 * +50% за уровень. Отдельная функция, потому что мест, где лимиты нужно проставить, три:
 * создание платформы, апгрейд и починка старых сейвов в тике.
 */
export const platformStorageCaps = (
  resources: Record<ResourceType, ResourceState>,
  storageLevel: number,
): Record<ResourceType, ResourceState> => {
  const mult = 1 + Math.max(0, storageLevel) * PLATFORM_STORAGE_PER_LEVEL.get();
  const out = { ...resources };
  for (const key of Object.keys(INITIAL_RESOURCES) as ResourceType[]) {
    // Та же базовая вместимость, что у главной базы, — с правкой администратора.
    const cap = BASE_RESOURCE_MAX[key].mul(mult);
    const cur = out[key];
    out[key] = cur
      // Излишек остаётся: опустить лимит — не значит отобрать лежащее (аудит 12.2026, п. 122).
      ? { ...cur, max: cap }
      : { amount: D(0), max: cap, production: D(0) };
  }
  return out;
};

const recomputeCaps = (
  resources: typeof INITIAL_RESOURCES, 
  buildings: Building[], 
  capsMultiplier: Decimal = D(1),
  tileLevels: Record<string, number> = {},
  tilesOrMap: Record<string, string> | Map<string, string[]> = {}
) => {
  const next = { ...resources };

  // Всегда начинаем с базовых значений, чтобы избежать накопительного эффекта
  // Бонусы от зданий (складов, конденсаторов) добавляются ниже
  const caps: Record<ResourceType, Decimal> = { ...BASE_RESOURCE_MAX };

  // ФАЗА 8.5: Добавляем вместимость от зданий с учетом их уровней
  for (const b of buildings) {
    if (!b.productionMultipliers) continue;

    const effectiveMultipliers = expandWarehouseProductionMultipliers(b.id, b.productionMultipliers, BASE_RESOURCE_MAX);
    
    // Helper to add caps for a tile
    const addCap = (tileKey: string) => {
        const level = tileLevels[tileKey] || 1;
        // Добавляем вместимость: базовая_вместимость × уровень_здания
        for (const [resType, amount] of Object.entries(effectiveMultipliers)) {
          const rType = resType as ResourceType;
          if (!caps[rType]) continue;
          caps[rType] = caps[rType].add(D(amount).mul(level));
        }
    };

    if (tilesOrMap instanceof Map) {
        // FAST PATH: Use pre-computed map
        const keys = tilesOrMap.get(b.id);
        if (keys) {
            for (const tileKey of keys) {
                addCap(tileKey);
            }
        }
    } else {
        // SLOW PATH: Legacy iteration
        for (const [tileKey, buildingId] of Object.entries(tilesOrMap)) {
          if (buildingId === b.id) {
             addCap(tileKey);
          }
        }
    }
  }

  // Политики вида «удвоенные аккумуляторы» бьют только по энергии — остальные склады не их дело.
  if (policyEnergyStorageMult !== 1 && caps.energy) {
    caps.energy = caps.energy.mul(policyEnergyStorageMult);
  }

  for (const rType of Object.keys(next) as ResourceType[]) {
    caps[rType] = caps[rType].mul(capsMultiplier);
    const cur = next[rType];
    if (cur.reserve) {
      next[rType] = capWithReserve(cur, caps[rType]);
      continue;
    }
    next[rType] = {
      ...cur,
      max: caps[rType],
      /*
       * Запас по новому лимиту НЕ срезаем (аудит 12.2026, п. 122): администратор, набиравший
       * «5000» поверх «50000», на первой же цифре сжигал склады всем, кто в игре. Расти сверх
       * лимита излишку не даёт stockCeiling, а потратить или продать его можно.
       */
      amount: cur.amount.max(D(0)),
    };
  }

  return next;
};

/**
 * Лимит склада для ресурса с запасом сверх него (`ResourceState.reserve`).
 *
 * Стартовые ресурсы планеты и остаток от «Квантовой Памяти» выдаются, когда складов ещё нет:
 * у вулканического мира тысяча энергии при аккумуляторе на пятьсот, у творческой карты —
 * миллион. Обычный лимит срезал их на первом же шаге, и обещанное сгорало (аудит 12.2026,
 * п. 60 и 63).
 *
 * Поэтому лимит на время равен самому остатку и опускается вместе с ним: потраченное сверх
 * склада обратно не накопить. Просто поднять лимит до стартовой суммы было бы подарком —
 * склад на миллион без единого склада до конца забега.
 */
function capWithReserve(cur: ResourceState, cap: Decimal): ResourceState {
  const { reserve, ...rest } = cur;
  const amount = cur.amount.max(D(0));
  const held = reserve ? reserve.min(amount) : D(0);
  // Лежащее сверх лимита не срезаем и здесь — правило одно для всех складов (stockCeiling).
  if (held.lte(cap)) return { ...rest, max: cap, amount };
  return { ...rest, max: held, amount: held, reserve: held };
}

/** Положить на пустой склад стартовую сумму: что не помещается, остаётся запасом сверх него. */
function stockWithReserve(cur: ResourceState, amount: Decimal, cap: Decimal): ResourceState {
  const { reserve: _old, ...rest } = cur;
  return amount.gt(cap)
    ? { ...rest, amount, max: amount, reserve: amount }
    : { ...rest, amount, max: cap };
}

/**
 * Множитель складов базы — тот же, что применяет тик: исследования, кубиты и артефакты.
 *
 * Покупки, которые сами пересчитывают склад и срезают буфер по вместимости, артефакт забывали:
 * «Логистика» за 10 стали срезала руду 1624 → 1000 при бонусе +62% (аудит 12.2026, п. 62).
 */
const baseCapsMultiplier = (state: GameState, levels = state.research.levels): Decimal =>
  computeCapsMultiplier(levels, state.meta.qubits).mul(
    calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped).energyCapacity,
  );

/**
 * Клетка базы. На свежем поле — центр карты; после расширения сектора — там, где база стояла.
 *
 * Поле растёт вправо и вниз, и центр при каждом уровне «Сектор: Расширение» уезжал на клетку
 * по диагонали — база переезжала на место, где уже могло стоять здание, а радиусы энергосети
 * и логистики сдвигались вместе с ней. Поэтому расширение закрепляет прежнюю клетку
 * (`grid.basePos`, см. ensureGridSize), а центр — только значение по умолчанию.
 */
export const getBasePos = (grid: { width: number; height: number; basePos?: GridCoord | null }): GridCoord => {
  const pinned = grid.basePos;
  if (
    pinned &&
    Number.isInteger(pinned.x) &&
    Number.isInteger(pinned.y) &&
    pinned.x >= 0 &&
    pinned.y >= 0 &&
    pinned.x < grid.width &&
    pinned.y < grid.height
  ) {
    return { x: pinned.x, y: pinned.y };
  }
  return { x: Math.floor(grid.width / 2), y: Math.floor(grid.height / 2) };
};

/**
 * Ставка добычи на первом уровне по типу месторождения (bigplan.md, пункт 38).
 *
 * Запас клетки задаётся В ЧАСАХ работы добытчика, а не абсолютным числом единиц: ставки
 * разные (руда 0.6/с, уран 0.18/с), и одинаковые «50 000 единиц» означали бы, что урановая
 * клетка живёт втрое дольше рудной без всякой причины. Таблица собирается из каталога,
 * поэтому правка ставки здания автоматически переоценивает и жилы под него.
 */
let depositRateCache: { catalog: readonly Building[]; rates: Partial<Record<DepositType, number>> } | null = null;

/*
 * Считается по каталогу С ПРАВКАМИ: админ, поднявший ставку шахты, получает и жилы, которых
 * хватает на те же часы, — иначе «запас в часах» молча превратился бы в меньшее число часов.
 * Действует на новые раскладки: разложенные клетки хранят запас в единицах (см. deposits.ts).
 */
const depositBaseRates = (): Partial<Record<DepositType, number>> => {
  const catalog = getTunedBuildingCatalog();
  if (depositRateCache && depositRateCache.catalog === catalog) return depositRateCache.rates;
  const out: Partial<Record<DepositType, number>> = {};
  for (const b of catalog) {
    const deposit = requiredDepositForBuilding(b.id);
    if (!deposit || out[deposit] !== undefined) continue;
    const rate = (b.production as Partial<Record<string, Decimal>>)?.[deposit];
    if (rate) out[deposit] = Number(rate.toString());
  }
  depositRateCache = { catalog, rates: out };
  return out;
};

const depositRateOf = (deposit: DepositType): number => depositBaseRates()[deposit] ?? 0.3;

/**
 * Разложить месторождения по свежей сетке.
 *
 * Сама раскладка — в core/systems/deposits.ts: там же её тесты на покрытие, кластерность и
 * гарантию стартового сырья у базы. Здесь остаётся только связь с игрой — геометрия текущей
 * карты и ставки добычи из каталога.
 */
const generateDeposits = (
  width: number,
  height: number,
  options: { types?: DepositType[]; coverage?: number; richness?: number } = {},
) =>
  generateDepositField({
    width,
    height,
    base: getBasePos({ width, height }),
    ratePerSecond: depositRateOf,
    types: options.types,
    coverage: options.coverage,
    richness: options.richness,
  });

/**
 * Дописать разрушенные добытчики в набор неработающих клеток (bigplan.md, пункт 38).
 *
 * Дело не только в производстве — его и так обнуляет пустая жила. Энергобаланс считает СПРОС
 * по всем НЕотключённым зданиям, и руина, которая на самом деле не потребляет ни ватта,
 * иначе завышала бы спрос и роняла КПД всей базы: одна выработанная шахта замедляла бы
 * работающие. Возвращает исходный набор, когда руин нет.
 */
const withRuinedTiles = (
  disabled: Record<string, boolean>,
  grid: { tiles: Record<string, string>; depositReserves?: DepositReserves },
): Record<string, boolean> => {
  if (!grid.depositReserves) return disabled;

  let next: Record<string, boolean> | null = null;
  for (const key in grid.tiles) {
    if (disabled[key]) continue;
    if (!requiredDepositForBuilding(grid.tiles[key])) continue;
    if (!isDepositExhausted(grid.depositReserves, key)) continue;
    if (!next) next = { ...disabled };
    next[key] = true;
  }
  return next ?? disabled;
};

/**
 * Досоздать запасы месторождений после загрузки сейва (bigplan.md, пункт 38).
 *
 * Сейвы, сделанные до истощения, содержат `deposits` и не содержат `depositReserves`. Без
 * этого шага каждая такая клетка читалась бы как «запас неизвестен», и любая попытка
 * трактовать пустоту как ноль превратила бы все шахты старого игрока в руины при первой же
 * загрузке. Возвращает исходный объект, когда добавлять нечего.
 */
const withDepositReserves = <T extends {
  deposits?: Record<string, DepositType>;
  depositReserves?: DepositReserves;
}>(grid: T): T => {
  const reserves = ensureReserves(grid.deposits, grid.depositReserves, depositRateOf);
  return reserves === grid.depositReserves ? grid : { ...grid, depositReserves: reserves };
};

/*
 * Размер стартового поля остаётся константой, а не параметром: настоящий размер карты задаёт
 * паспорт карты (constants/maps.ts, `gridDimensions`), и стартовая «Место крушения» — тоже
 * 18×18 там. Параметр здесь разошёлся бы с паспортом: поле росло бы сверх карты, и первые
 * уровни «Сектор: Расширение» (они растят до карта + 2×уровень, но никогда не уменьшают) не
 * давали бы ничего. Править размер — в паспорте карты.
 */
const BASE_GRID_SIZE = 18;
const SECTOR_EXPAND_STEP = balanceNumber({
  key: 'field.sector_expand_step',
  group: 'Поле',
  label: 'Прирост поля за уровень «Сектор: Расширение»',
  hint: 'Рядов и столбцов за уровень; поле только растёт, купленное не отнимается',
  unit: 'клеток',
  default: 2,
  min: 0,
  // Предел уровней «Сектор: Расширение» — 12 (constants/progression.ts): 12 × 4 сверх карты
  // даёт поле ~66×66, дальше рендер сот и скан сетки начинают заметно тяжелеть.
  max: 4,
  int: true,
});

/** Паспортный размер карты забега; без карты — стартовое поле. */
const mapGridSize = (mapId: MapId | null | undefined): { width: number; height: number } => {
  const def = mapId ? getMapDefinition(mapId) : null;
  return def ? { ...def.gridDimensions } : { width: BASE_GRID_SIZE, height: BASE_GRID_SIZE };
};

/**
 * Размер поля забега: паспортный размер карты плюс купленные уровни «Сектор: Расширение».
 *
 * ПОЧЕМУ ОТ КАРТЫ, А НЕ ОТ 18
 * Формула была `18 + 2×уровень` для любой карты, и загрузка сейва растила сетку до неё.
 * На «Бесплодной Луне» (12×12) каждая перезагрузка страницы давала 18×18 — с новой
 * случайной полосой месторождений, — хотя игрок ничего не покупал; а первый купленный
 * уровень прыгал сразу на 20×20 вместо обещанных «+2×2». Теперь поле меняет только покупка
 * уровня, и ровно на два ряда.
 */
export const sectorGridSize = (
  mapSize: { width: number; height: number },
  level: number,
): { width: number; height: number } => {
  const extra = Math.max(0, Math.floor(level || 0)) * SECTOR_EXPAND_STEP.get();
  return { width: mapSize.width + extra, height: mapSize.height + extra };
};

/** Размер поля для карты `mapId` при уровне расширения из `levels`. */
export const runGridSize = (mapId: MapId | null | undefined, levels: ResearchState['levels']) =>
  sectorGridSize(mapGridSize(mapId), levels.sector_expansion ?? 0);

/**
 * Какие жилы и какой густоты у карты: одно правило на первую раскладку (mapRunPatch) и на
 * полосу, добавленную расширением. Раньше полоса раскладывалась по всему списку добываемых
 * жил — на «Бесплодной Луне» расширение приносило уран и титан, которых на этой карте нет.
 */
const mapDepositOptions = (
  mapId: MapId | null | undefined,
): { types: DepositType[]; coverage?: number; richness?: number } => {
  const def = mapId ? getMapDefinition(mapId) : null;
  if (!def) return { types: STARTER_MAP_DEPOSITS };
  const types = def.availableDeposits.filter((d) =>
    (EXTRACTABLE_DEPOSITS as string[]).includes(d),
  ) as DepositType[];
  // Модификаторы карты богатят или обедняют жилы — то же правило, что в MODIFIER_EFFECTS.
  const richness = def.modifiers.includes('rich_deposits')
    ? 1.5
    : def.modifiers.includes('poor_deposits')
      ? 0.7
      : 1;
  // Пустой список генератор понимает как «все добываемые» — так было и до выноса сюда.
  return { types, coverage: def.depositDensity, richness };
};

/**
 * Досыпать месторождения в новую полосу клеток при расширении сектора.
 *
 * Раньше здесь жила ВТОРАЯ реализация раскладки — и другая: только руда, лёд и углерод,
 * независимым броском по клетке. То есть купленное расширение приносило карту, устроенную
 * не так, как исходная: ни редких металлов, ни жил. Теперь это тот же генератор, просто
 * ограниченный прямоугольником новой полосы и уже занятыми клетками.
 */
const scatterDepositsInto = (
  deposits: Record<string, DepositType>,
  reserves: DepositReserves,
  area: { x0: number; y0: number; x1: number; y1: number },
  grid: { width: number; height: number; basePos?: GridCoord | null },
  mapId: MapId | null | undefined,
) => {
  const options = mapDepositOptions(mapId);
  const generated = generateDepositField({
    width: grid.width,
    height: grid.height,
    base: getBasePos(grid),
    ratePerSecond: depositRateOf,
    types: options.types,
    coverage: options.coverage,
    richness: options.richness,
    taken: (key) => deposits[key] !== undefined,
    area,
  });

  Object.assign(deposits, generated.deposits);
  Object.assign(reserves, generated.reserves);
};

/**
 * Размер сетки после загрузки сейва на карте с известными размерами.
 *
 * ПОЧЕМУ ТОЛЬКО РАСШИРЕНИЕ
 * Здесь стояло безусловное `width = mapWidth; height = mapHeight`, и это молча съедало
 * половину базы при перезагрузке страницы. Сетка растёт ВЫШЕ размеров карты законным
 * образом: buyUpgrade('sector_expansion') зовёт ensureGridSize на размер карты + 2×уровень
 * (runGridSize). На карте 16×16 с третьим уровнем исследования сетка — 24×24,
 * ровно это уходило в сейв, а загрузка обрезала её обратно до 16×16.
 *
 * Симптом ровно такой, каким его видел игрок: после перезагрузки видна не вся карта, а
 * покупка следующего уровня «Сектор: Расширение» возвращает её целиком (тот же
 * ensureGridSize снова растит сетку) и сверх того добавляет свои клетки.
 *
 * Обрезка была вдвойне разрушительной: getBasePos — это ЦЕНТР сетки (width/2, height/2),
 * поэтому вместе с шириной уезжала и база — на клетку, где уже могло стоять здание.
 *
 * Расширение вверх оставлено: сейв, сделанный на сетке меньше карты, должен получить всю
 * площадь карты — ради этого синхронизация и появилась.
 */
export const gridSizeForLoadedMap = (
  current: { width: number; height: number },
  mapDimensions: { width: number; height: number },
): { width: number; height: number } => ({
  width: Math.max(current.width, mapDimensions.width),
  height: Math.max(current.height, mapDimensions.height),
});

/**
 * Дорастить сетку до размера (никогда не уменьшает).
 *
 * Нижнего порога в 18 клеток здесь больше нет: он превращал любую маленькую карту в 18×18
 * при первом же вызове, то есть при загрузке сейва и при покупке расширения. База остаётся
 * на своей клетке (`basePos`), новые полосы получают жилы этой карты.
 */
const ensureGridSize = (
  grid: typeof DEFAULT_GRID & { basePos?: GridCoord | null },
  targetWidth: number,
  targetHeight: number,
  mapId: MapId | null | undefined,
) => {
  const nextW = Math.max(grid.width, Math.max(1, Math.floor(targetWidth)));
  const nextH = Math.max(grid.height, Math.max(1, Math.floor(targetHeight)));
  if (nextW === grid.width && nextH === grid.height) return grid;

  const deposits: Record<string, DepositType> = { ...(grid.deposits ?? {}) };
  const reserves: DepositReserves = { ...(grid.depositReserves ?? {}) };
  const basePos = getBasePos(grid);
  const nextGrid = { width: nextW, height: nextH, basePos };

  // New columns for existing rows.
  if (nextW > grid.width) {
    scatterDepositsInto(deposits, reserves, { x0: grid.width, y0: 0, x1: nextW, y1: grid.height }, nextGrid, mapId);
  }
  // New rows for full width (including new columns).
  if (nextH > grid.height) {
    scatterDepositsInto(deposits, reserves, { x0: 0, y0: grid.height, x1: nextW, y1: nextH }, nextGrid, mapId);
  }

  /*
   * База никогда не стоит на месторождении. Здесь чистилась клетка (nextW-1, nextH-1) —
   * правый нижний угол, — тогда как база это отдельная клетка (getBasePos). То есть страховка
   * стирала случайную жилу на краю и не защищала настоящую клетку базы.
   */
  const nextBase = getBasePos(nextGrid);
  const baseKey = `${nextBase.x},${nextBase.y}`;
  delete deposits[baseKey];
  delete reserves[baseKey];

  // If the selection fell out of bounds somehow, clear it.
  const selected = grid.selected && (grid.selected.x >= nextW || grid.selected.y >= nextH) ? null : grid.selected;

  return {
    ...grid,
    width: nextW,
    height: nextH,
    basePos,
    selected,
    deposits,
    depositReserves: reserves,
  };
};

/*
 * Стартовое поле раскладывается НЕ всеми типами: редких металлов и урана на этой планете
 * не бывает (Scens/15, §4). Это не обеднение старта, а причина, по которой в игре вообще
 * появляется торговля: первая постройка, которой нужен титан, упирается в то, что добыть
 * его здесь нельзя ни при каком развитии.
 */
const INITIAL_DEPOSIT_FIELD = generateDeposits(BASE_GRID_SIZE, BASE_GRID_SIZE, {
  types: STARTER_MAP_DEPOSITS,
});

const DEFAULT_GRID = {
  width: BASE_GRID_SIZE,
  height: BASE_GRID_SIZE,
  selected: null as GridCoord | null,
  tiles: {} as Record<string, string>,
  deposits: INITIAL_DEPOSIT_FIELD.deposits,
  // Запасы месторождений (bigplan.md, пункт 38): источники иссякаемы, см. core/systems/deposits.
  depositReserves: INITIAL_DEPOSIT_FIELD.reserves as DepositReserves,
  buffers: {
    base: {
      energy: INITIAL_RESOURCES.energy.amount.toString(),
      ore: INITIAL_RESOURCES.ore.amount.toString(),
      ice: INITIAL_RESOURCES.ice.amount.toString(),
      carbon: INITIAL_RESOURCES.carbon.amount.toString(),
      steel: INITIAL_RESOURCES.steel.amount.toString(),
      dark_matter: INITIAL_RESOURCES.dark_matter.amount.toString(),
      // Фаза 2: Базовые новые ресурсы
      natural_gas: INITIAL_RESOURCES.natural_gas.amount.toString(),
      oil: INITIAL_RESOURCES.oil.amount.toString(),
      gasoline: INITIAL_RESOURCES.gasoline.amount.toString(),
      plastic: INITIAL_RESOURCES.plastic.amount.toString(),
      glass: INITIAL_RESOURCES.glass.amount.toString(),
      chemicals: INITIAL_RESOURCES.chemicals.amount.toString(),
      sand: INITIAL_RESOURCES.sand.amount.toString(),
      // Фаза 2.3: Металлические ресурсы
      uranium: INITIAL_RESOURCES.uranium.amount.toString(),
      chrome: INITIAL_RESOURCES.chrome.amount.toString(),
      titanium: INITIAL_RESOURCES.titanium.amount.toString(),
    },
  } as Record<string, Partial<Record<ResourceType, string>>>,
  activeTransports: [] as Array<{
    from: { x: number; y: number };
    to: { x: number; y: number };
    resource: ResourceType;
    amount: string;
  }>,
  lastDtSeconds: 0,
  selectedBuildId: null as string | null,
  highlightedBuildingId: null as string | null, // ID здания для подсветки на карте
  marketPolicy: {} as Record<string, Partial<Record<TradeResourceType, { import?: boolean; export?: boolean }>>>,
  tileLevels: {} as Record<string, number>,
  tileEvolutionLevels: {} as Record<string, number>,
  tileDisabled: {} as Record<string, boolean>,
  // Фаза 5: Продвинутые настройки зданий
  tileSettings: {} as Record<string, import('../core/gameTypes.buildings').TileBuildingSettings>,
};

/*
 * Стартовая энергия — параметр (группа «Старт игры»). Остальные ресурсы стартуют с нуля, а
 * стартовые ресурсы планет задаёт паспорт карты (constants/maps.ts, `startingResources`).
 * Буферы DEFAULT_GRID — значение из кода, снятое при загрузке модуля; сбросы берут
 * startingBaseBuffers(), который без правки возвращает ровно их.
 */
const START_ENERGY = balanceDecimal(
  {
    key: 'start.energy',
    group: 'Старт игры',
    section: 'Ресурсы',
    label: 'Стартовая энергия',
    hint: 'Больше вместимости аккумулятора не ляжет: лишнее срежет лимит склада',
    unit: '⚡',
    default: 50,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_RESOURCES.energy.amount,
);

/** Буферы базы нового забега с правкой стартовой энергии. Без правки — те же, что в DEFAULT_GRID. */
function startingBaseBuffers(): typeof DEFAULT_GRID.buffers {
  const energy = START_ENERGY.dec();
  if (energy === INITIAL_RESOURCES.energy.amount) return DEFAULT_GRID.buffers;
  return { ...DEFAULT_GRID.buffers, base: { ...DEFAULT_GRID.buffers.base, energy: energy.toString() } };
}

/** Стартовое поле нового забега. Без правок — сам DEFAULT_GRID, как раньше. */
function startingGrid(): typeof DEFAULT_GRID {
  const buffers = startingBaseBuffers();
  return buffers === DEFAULT_GRID.buffers ? DEFAULT_GRID : { ...DEFAULT_GRID, buffers };
}

const keyOf = (pos: GridCoord) => `${pos.x},${pos.y}`;

const parseKey = (k: string): GridCoord | null => {
  const [xs, ys] = k.split(',');
  const x = Number(xs);
  const y = Number(ys);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
};

const getBuf = (buffers: Record<string, Partial<Record<ResourceType, string>>>, key: string, res: ResourceType) => {
  const raw = buffers[key]?.[res];
  return raw == null ? D(0) : D(raw);
};

const setBuf = (buffers: Record<string, Partial<Record<ResourceType, string>>>, key: string, res: ResourceType, val: Decimal) => {
  const next = { ...buffers };
  const row = { ...(next[key] ?? {}) };
  row[res] = val.max(D(0)).toString();
  next[key] = row;
  return next;
};

const syncResourcesFromBase = (resources: typeof INITIAL_RESOURCES, buffers: Record<string, Partial<Record<ResourceType, string>>>) => {
  const base = buffers.base ?? {};
  const next = { ...resources };
  for (const r of Object.keys(next) as ResourceType[]) {
    const amt = base[r] != null ? D(base[r]!) : D(0);
    // Важно: сохраняем production, max и другие поля, обновляем только amount
    next[r] = { ...next[r], amount: amt.min(stockCeiling(next[r].amount, next[r].max)).max(D(0)) };
  }
  return next;
};

/**
 * Срезать с буфера базы всё, что ВЫРОСЛО сверх вместимости. `resources` — запас на начало
 * изменения: если уже тогда лежало больше лимита, потолком служит он (см. stockCeiling).
 */
const clampBaseBufferToCaps = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  resources: typeof INITIAL_RESOURCES,
) => {
  const baseKey = 'base';
  let next = { ...buffers };
  if (!next[baseKey]) next[baseKey] = {};

  for (const r of Object.keys(resources) as ResourceType[]) {
    const cap = stockCeiling(resources[r].amount, resources[r].max);
    const cur = getBuf(next, baseKey, r);
    if (cur.gt(cap)) {
      next = setBuf(next, baseKey, r, cap);
    }
  }

  return next;
};

/**
 * Положить награду ресурсами на склад базы; остаток сверх вместимости возвращается кредитами
 * (settled.overflowCredits), а не сгорает на ближайшем тике (аудит 12.2026, п. 138).
 */
const grantResourceReward = (
  state: Pick<GameState, 'grid' | 'resources'>,
  reward: Partial<Record<ResourceType, Decimal>> | undefined,
): { grid: GameState['grid']; settled: SettledReward } => {
  const settled = settleResourceReward(reward, (r) => ({
    held: getBuf(state.grid.buffers, 'base', r),
    cap: state.resources[r]?.max ?? D(0),
  }));
  let buffers = state.grid.buffers;
  for (const { resource, granted } of settled.lines) {
    if (granted.gt(0)) buffers = setBuf(buffers, 'base', resource, getBuf(buffers, 'base', resource).add(granted));
  }
  return { grid: buffers === state.grid.buffers ? state.grid : { ...state.grid, buffers }, settled };
};

const canAffordFromBase = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  cost: Partial<Record<ResourceType, Decimal>>,
) => {
  for (const [res, amt] of Object.entries(cost)) {
    const r = res as ResourceType;
    if (getBuf(buffers, 'base', r).lt(D(amt))) return false;
  }
  return true;
};

const spendCostFromBase = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  cost: Partial<Record<ResourceType, Decimal>>,
) => {
  let next = buffers;
  for (const [res, amt] of Object.entries(cost)) {
    const r = res as ResourceType;
    const cur = getBuf(next, 'base', r);
    next = setBuf(next, 'base', r, cur.sub(D(amt)).max(D(0)));
  }
  return next;
};

/*
 * КАССА БАЗЫ — единственный способ заплатить или получить возврат за действие (аудит 12.2026,
 * п. 28 и 38).
 *
 * `resources[*].amount` — зеркало буфера базы, и ближайший шаг игры его перетирает. Постройка
 * корабля, его улучшение и ремонт списывали только зеркало: ресурсы возвращались через
 * мгновение, то есть корабли были бесплатными, а «отмена» печатала их цену. Возврат за
 * понижение и разбор корабля, наоборот, пропадал. Проверка «хватает ли» тоже идёт по буферу.
 */
type Price = Partial<Record<ResourceType | 'credits', Decimal>>;
interface Purse {
  resources: typeof INITIAL_RESOURCES;
  buffers: Record<string, Partial<Record<ResourceType, string>>>;
  credits: Decimal;
}

const purseOf = (state: GameState): Purse => ({
  resources: state.resources,
  buffers: state.grid.buffers,
  credits: state.currency.credits,
});

const splitPrice = (price: Price) => {
  const { credits = D(0), ...cost } = price;
  return { credits, cost: cost as Partial<Record<ResourceType, Decimal>> };
};

/** Заплатить со склада базы; null — не хватает, и ничего не списано. */
const payFromBase = (purse: Purse, price: Price): Purse | null => {
  const { credits, cost } = splitPrice(price);
  if (purse.credits.lt(credits) || !canAffordFromBase(purse.buffers, cost)) return null;
  const buffers = spendCostFromBase(purse.buffers, cost);
  return {
    buffers,
    resources: syncResourcesFromBase(purse.resources, buffers),
    credits: purse.credits.sub(credits),
  };
};

/** Вернуть на склад базы. Сверх вместимости не кладём, но и уже лежащий излишек не срезаем. */
const refundToBase = (purse: Purse, refund: Price): Purse => {
  const { credits, cost } = splitPrice(refund);
  let buffers = purse.buffers;
  for (const [res, amount] of Object.entries(cost)) {
    const r = res as ResourceType;
    if (!amount || !purse.resources[r]) continue;
    const cur = getBuf(buffers, 'base', r);
    buffers = setBuf(buffers, 'base', r, cur.add(D(amount)).min(purse.resources[r].max).max(cur));
  }
  return {
    buffers,
    resources: syncResourcesFromBase(purse.resources, buffers),
    credits: purse.credits.add(credits),
  };
};

/** Касса обратно в состояние. */
const pursePatch = (state: GameState, purse: Purse): Pick<GameState, 'resources' | 'grid' | 'currency'> => ({
  resources: purse.resources,
  grid: { ...state.grid, buffers: purse.buffers },
  currency: { ...state.currency, credits: purse.credits },
});

/** Цена, умноженная на долю: ремонт — часть цены постройки, разбор — тоже. */
const scalePrice = (price: Price, share: number): Price =>
  Object.fromEntries(Object.entries(price).map(([res, amount]) => [res, D(amount).mul(share)])) as Price;

/** Цена улучшения с уровня `level` на следующий. */
const upgradePrice = (building: Building, level: number): Price => {
  const price: Price = { ...building.baseCost };
  if (building.creditCost) price.credits = building.creditCost;
  return scalePrice(price, Math.pow(UPGRADE_COST_GROWTH.get(), level));
};

/** Уплаченное за работу — в виде, в котором оно лежит в сейве. */
const paidOf = (price: Price): Pick<TileJob, 'paidCost' | 'paidCredits'> => {
  const { credits, cost } = splitPrice(price);
  return {
    paidCost: Object.fromEntries(Object.entries(cost).map(([res, amount]) => [res, D(amount!).toString()])),
    ...(credits.gt(0) ? { paidCredits: credits.toString() } : {}),
  };
};

/**
 * Клетки освобождены: накопленное в них уезжает на склад базы, а запись клетки исчезает.
 *
 * Раньше содержимое оставалось под снесённым зданием и доставалось следующему, что встанет на
 * это место (п. 67). Только для базы: у клеток платформы своих буферов нет.
 */
const releaseTileBuffers = (purse: Purse, keys: readonly string[]): Purse => {
  let next = purse;
  for (const key of keys) {
    const row = next.buffers[key];
    if (!row || key === 'base') continue;
    next = refundToBase(next, Object.fromEntries(Object.entries(row).map(([r, v]) => [r, D(v ?? 0)])) as Price);
    const { [key]: _gone, ...rest } = next.buffers;
    next = { ...next, buffers: rest };
  }
  return next;
};

/** Работы всех сеток: счётчик каталога у базы и платформ общий, и снос считает по нему цену. */
const allTileJobsOf = (state: GameState) => [
  state.grid.tileJobs,
  ...state.galaxies.platforms.map((p) => p.grid.tileJobs),
];

const MAX_BUILDING_LEVEL = 500;
/** Потолок времени «МАКС»: на 400 уровней работа встала бы на часы. */
const MAX_TOTAL_UPGRADE_SECONDS = 300;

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
  if (!building || grid.tileJobs?.[k] || !isUpgradeUseful(building)) return state;

  const from = grid.tileLevels?.[k] || 1;
  const start = purseOf(state);
  let purse = start;
  let level = from;
  let seconds = 0;
  const total: Price = {};

  while (level < MAX_BUILDING_LEVEL && level - from < maxSteps) {
    const price = upgradePrice(building, level);
    const paid = payFromBase(purse, price);
    if (!paid) break;
    purse = paid;
    for (const [res, amount] of Object.entries(price) as Array<[ResourceType | 'credits', Decimal]>) {
      total[res] = (total[res] ?? D(0)).add(amount);
    }
    // Время каждого уровня складывается: «МАКС» — длинная работа, а не мгновенный прыжок.
    seconds += upgradeDurationSeconds(building, level);
    level++;
  }
  if (level === from) return state;

  const job: TileJob = {
    kind: 'upgrade',
    buildingId: building.id,
    startedAt: Date.now(),
    duration: Math.round((maxSteps === 1 ? seconds : Math.min(seconds, MAX_TOTAL_UPGRADE_SECONDS)) * 1000),
    targetLevel: level,
    ...paidOf(total),
  };
  return {
    resources: purse.resources,
    currency: { ...state.currency, credits: purse.credits },
    ...patchActiveGrid(state, target, { tileJobs: { ...(grid.tileJobs ?? {}), [k]: job } }, purse.buffers),
    // Улучшение руками — мастерство Разгона (Scens/19, этап 5). «МАКС» и платформа, как и раньше, не в счёт.
    ...(maxSteps === 1 && target.kind === 'base' ? { stats: bumpMastery(state.stats, 'manualUpgrades') } : {}),
  };
}

/** Клетки всех сеток — чтобы понять, осталось ли где-нибудь здание этого типа. */
const allTilesOf = (state: Pick<GameState, 'grid' | 'galaxies'>) => [
  state.grid.tiles,
  ...state.galaxies.platforms.map((p) => p.grid.tiles),
];

/** Клетки платформы без выключенных вручную; выключенных нет — та же ссылка. */
const withoutDisabledTiles = ({ tiles, tileDisabled }: GridState): Record<string, string> => {
  if (!tileDisabled || !Object.values(tileDisabled).some(Boolean)) return tiles;
  return Object.fromEntries(Object.entries(tiles).filter(([key]) => !tileDisabled[key]));
};

/** Причина последнего отказа в постройке: повторные клики не должны засыпать экран уведомлениями. */
let lastPlacementRefusal = { message: '', at: 0 };
const PLACEMENT_REFUSAL_REPEAT_MS = 3_000;

const INITIAL_MARKET_EVENT: MarketEvent = {
  id: 'normal',
  name: 'Обычный рынок',
  multiplier: 1.0,
};

// Base prices from balance.md
/*
 * Базовые цены биржи — вид на общую таблицу параметров `market.price.<ресурс>`
 * (constants/market.ts): та же цена кормит оценку забега и торговца, и две строки в редакторе
 * на одно число развели бы их. Набор ключей — прежний, ровно торгуемые ресурсы.
 */
const BASE_MARKET_PRICES: Record<TradeResourceType, Decimal> = marketPriceView<TradeResourceType>([
  'ore',
  'ice',
  'carbon',
  'steel',
  'natural_gas',
  'oil',
  'gasoline',
  'plastic',
  'glass',
  'sand',
  'uranium',
  'chrome',
  'titanium',
  'copper',
  'semiconductors',
  'dynamite',
  'fiber',
  'integrated_circuit',
  'battery',
  'engine',
  'display',
  'computer',
  'liquid_fuel',
  'chrome_alloy',
  'titanium_alloy',
  'enriched_uranium',
  'weapon',
  'artillery',
  'radar',
  'nuclear_bomb',
  'jet_engine',
  'satellite',
  'rocket',
  'spaceship',
  'console',
  'space_station',
  'robot',
  'music_album',
  'movie',
  'video_game',
  'vr_headset',
  'ar_glasses',
  'gaming_console',
  'smart_tv',
  'artwork',
  'sculpture',
  'literature',
  'fashion',
  'jewelry',
  'medicine',
  'vaccine',
  'cryptocurrency',
]);

/** Снимок базовых цен обычным объектом: для состояния рынка, куда геттеры класть нельзя. */
const baseMarketPricesSnapshot = (): Record<TradeResourceType, Decimal> => ({ ...BASE_MARKET_PRICES });

const INITIAL_MARKET = {
  // Снимок, а не сама таблица-вид: объект уезжает в состояние (см. core/tuning/balance.ts).
  prices: baseMarketPricesSnapshot(),
  event: INITIAL_MARKET_EVENT,
  nextUpdateAt: Date.now() + MARKET_UPDATE_SECONDS.get() * 1000,
  history: {
    ore: [{ t: Date.now(), price: D(2).toString() }],
    ice: [{ t: Date.now(), price: D(3).toString() }],
    carbon: [{ t: Date.now(), price: D(4).toString() }],
    steel: [{ t: Date.now(), price: D(15).toString() }],
    // Фаза 2: Базовые новые ресурсы
    natural_gas: [{ t: Date.now(), price: D(5).toString() }],
    oil: [{ t: Date.now(), price: D(6).toString() }],
    gasoline: [{ t: Date.now(), price: D(12).toString() }],
    plastic: [{ t: Date.now(), price: D(10).toString() }],
    glass: [{ t: Date.now(), price: D(8).toString() }],
    sand: [{ t: Date.now(), price: D(1).toString() }],
    // Фаза 2.3: Металлические ресурсы
    uranium: [{ t: Date.now(), price: D(50).toString() }],
    chrome: [{ t: Date.now(), price: D(25).toString() }],
    titanium: [{ t: Date.now(), price: D(30).toString() }],
    // Фаза 2.4-2.5: Продвинутые ресурсы
    copper: [{ t: Date.now(), price: D(8).toString() }],
    semiconductors: [{ t: Date.now(), price: D(35).toString() }],
    dynamite: [{ t: Date.now(), price: D(22).toString() }],
    fiber: [{ t: Date.now(), price: D(16).toString() }],
    // Фаза 2.6: Сложные производственные ресурсы
    integrated_circuit: [{ t: Date.now(), price: D(60).toString() }],
    battery: [{ t: Date.now(), price: D(45).toString() }],
    engine: [{ t: Date.now(), price: D(80).toString() }],
    display: [{ t: Date.now(), price: D(55).toString() }],
    computer: [{ t: Date.now(), price: D(120).toString() }],
    liquid_fuel: [{ t: Date.now(), price: D(18).toString() }],
    chrome_alloy: [{ t: Date.now(), price: D(40).toString() }],
    titanium_alloy: [{ t: Date.now(), price: D(50).toString() }],
    enriched_uranium: [{ t: Date.now(), price: D(150).toString() }],
    // Фаза 2.7: Военные ресурсы
    weapon: [{ t: Date.now(), price: D(70).toString() }],
    artillery: [{ t: Date.now(), price: D(100).toString() }],
    radar: [{ t: Date.now(), price: D(90).toString() }],
    nuclear_bomb: [{ t: Date.now(), price: D(500).toString() }],
    // Фаза 2.8: Космические ресурсы
    jet_engine: [{ t: Date.now(), price: D(200).toString() }],
    satellite: [{ t: Date.now(), price: D(300).toString() }],
    rocket: [{ t: Date.now(), price: D(250).toString() }],
    spaceship: [{ t: Date.now(), price: D(500).toString() }],
    console: [{ t: Date.now(), price: D(150).toString() }],
    space_station: [{ t: Date.now(), price: D(1000).toString() }],
    // Фаза 2.9: Специальные ресурсы
    robot: [{ t: Date.now(), price: D(180).toString() }],
    // Фаза 3: Торгуемые T6-T7 ресурсы
    music_album: [{ t: Date.now(), price: D(250).toString() }],
    movie: [{ t: Date.now(), price: D(450).toString() }],
    video_game: [{ t: Date.now(), price: D(350).toString() }],
    vr_headset: [{ t: Date.now(), price: D(280).toString() }],
    ar_glasses: [{ t: Date.now(), price: D(220).toString() }],
    gaming_console: [{ t: Date.now(), price: D(200).toString() }],
    smart_tv: [{ t: Date.now(), price: D(180).toString() }],
    artwork: [{ t: Date.now(), price: D(400).toString() }],
    sculpture: [{ t: Date.now(), price: D(350).toString() }],
    literature: [{ t: Date.now(), price: D(120).toString() }],
    fashion: [{ t: Date.now(), price: D(180).toString() }],
    jewelry: [{ t: Date.now(), price: D(500).toString() }],
    medicine: [{ t: Date.now(), price: D(150).toString() }],
    vaccine: [{ t: Date.now(), price: D(280).toString() }],
    cryptocurrency: [{ t: Date.now(), price: D(600).toString() }],
  } as Record<TradeResourceType, Array<{ t: number; price: string }>>,
};

// Market events configuration
const MARKET_EVENTS: MarketEvent[] = [
  { id: 'normal', name: 'Обычный рынок', multiplier: 1.0 },
  { id: 'war', name: 'Военное время', multiplier: 1.5 },
  { id: 'deficit', name: 'Дефицит ресурсов', multiplier: 1.8 },
  { id: 'surplus', name: 'Перепроизводство', multiplier: 0.7 },
  { id: 'boom', name: 'Экономический бум', multiplier: 1.2 },
  { id: 'crisis', name: 'Экономический кризис', multiplier: 0.5 },
];

/*
 * Множители событий рынка — параметры (группа «Рынок», подгруппа «События рынка»). Сами
 * объекты событий не трогаем: выбранное событие уезжает в состояние и в сейв, а геттер в
 * состоянии — это новое значение на каждое чтение селектора. Правку подмешивает rollEvent.
 */
const MARKET_EVENT_MULTIPLIER = Object.fromEntries(
  MARKET_EVENTS.filter((event) => event.id !== 'normal').map((event) => [
    event.id,
    balanceNumber({
      key: `market.event.${event.id}.multiplier`,
      group: 'Рынок',
      section: 'События рынка',
      label: `Множитель цен: ${event.name}`,
      default: event.multiplier,
      min: 0.01,
      max: 100,
      step: 0.05,
    }),
  ]),
);

/** Событие с множителем из правки. Без правки — тот же объект, что и раньше. */
const tunedMarketEvent = (event: MarketEvent): MarketEvent => {
  const param = MARKET_EVENT_MULTIPLIER[event.id];
  if (!param) return event;
  const multiplier = param.get();
  return multiplier === event.multiplier ? event : { ...event, multiplier };
};

const MARKET_HISTORY_MAX_POINTS = 180;

const pushMarketHistory = (
  prev: Record<TradeResourceType, Array<{ t: number; price: string }>> | undefined,
  prices: Record<TradeResourceType, Decimal>,
  now: number,
) => {
  const next: Record<TradeResourceType, Array<{ t: number; price: string }>> = {
    ore: [...(prev?.ore ?? [])],
    ice: [...(prev?.ice ?? [])],
    carbon: [...(prev?.carbon ?? [])],
    steel: [...(prev?.steel ?? [])],
    // Фаза 2: Базовые новые ресурсы
    natural_gas: [...(prev?.natural_gas ?? [])],
    oil: [...(prev?.oil ?? [])],
    gasoline: [...(prev?.gasoline ?? [])],
    plastic: [...(prev?.plastic ?? [])],
    glass: [...(prev?.glass ?? [])],
    sand: [...(prev?.sand ?? [])],
    // Фаза 2.3: Металлические ресурсы
    uranium: [...(prev?.uranium ?? [])],
    chrome: [...(prev?.chrome ?? [])],
    titanium: [...(prev?.titanium ?? [])],
    // Фаза 2.4-2.5: Продвинутые ресурсы
    copper: [...(prev?.copper ?? [])],
    semiconductors: [...(prev?.semiconductors ?? [])],
    dynamite: [...(prev?.dynamite ?? [])],
    fiber: [...(prev?.fiber ?? [])],
    // Фаза 2.6: Сложные производственные ресурсы
    integrated_circuit: [...(prev?.integrated_circuit ?? [])],
    battery: [...(prev?.battery ?? [])],
    engine: [...(prev?.engine ?? [])],
    display: [...(prev?.display ?? [])],
    computer: [...(prev?.computer ?? [])],
    liquid_fuel: [...(prev?.liquid_fuel ?? [])],
    chrome_alloy: [...(prev?.chrome_alloy ?? [])],
    titanium_alloy: [...(prev?.titanium_alloy ?? [])],
    enriched_uranium: [...(prev?.enriched_uranium ?? [])],
    // Фаза 2.7: Военные ресурсы
    weapon: [...(prev?.weapon ?? [])],
    artillery: [...(prev?.artillery ?? [])],
    radar: [...(prev?.radar ?? [])],
    nuclear_bomb: [...(prev?.nuclear_bomb ?? [])],
    // Фаза 2.8: Космические ресурсы
    jet_engine: [...(prev?.jet_engine ?? [])],
    satellite: [...(prev?.satellite ?? [])],
    rocket: [...(prev?.rocket ?? [])],
    spaceship: [...(prev?.spaceship ?? [])],
    console: [...(prev?.console ?? [])],
    space_station: [...(prev?.space_station ?? [])],
    // Фаза 2.9: Специальные ресурсы
    robot: [...(prev?.robot ?? [])],
    // Фаза 3: Торгуемые T6-T7 ресурсы
    music_album: [...(prev?.music_album ?? [])],
    movie: [...(prev?.movie ?? [])],
    video_game: [...(prev?.video_game ?? [])],
    vr_headset: [...(prev?.vr_headset ?? [])],
    ar_glasses: [...(prev?.ar_glasses ?? [])],
    gaming_console: [...(prev?.gaming_console ?? [])],
    smart_tv: [...(prev?.smart_tv ?? [])],
    artwork: [...(prev?.artwork ?? [])],
    sculpture: [...(prev?.sculpture ?? [])],
    literature: [...(prev?.literature ?? [])],
    fashion: [...(prev?.fashion ?? [])],
    jewelry: [...(prev?.jewelry ?? [])],
    medicine: [...(prev?.medicine ?? [])],
    vaccine: [...(prev?.vaccine ?? [])],
    cryptocurrency: [...(prev?.cryptocurrency ?? [])],
  };

  for (const r of TRADEABLE) {
    next[r].push({ t: now, price: prices[r].toString() });
    if (next[r].length > MARKET_HISTORY_MAX_POINTS) {
      next[r] = next[r].slice(next[r].length - MARKET_HISTORY_MAX_POINTS);
    }
  }
  return next;
};

const INITIAL_COMBAT: CombatState = {
  baseMaxHp: BASE_MAX_HP.dec(),
  baseHp: BASE_MAX_HP.dec(),

  shieldMaxHp: D(0),
  shieldHp: D(0),

  enemies: [],
  nextWaveAt: Date.now() + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
  waveEndsAt: 0,
  nextSpawnAt: 0,
  
  // Base regen tracking
  lastDamageAt: 0,
  baseRegenPerSecond: D(0),

  defenseEnergyNeedPerSecond: D(0),
  defenseEnergyUsedPerSecond: D(0),
  defenseFireRatio: D(0),
  baseDamageTakenPerSecond: D(0),

  shieldEnergyNeedPerSecond: D(0),
  shieldEnergyUsedPerSecond: D(0),
  shieldRegenPerSecond: D(0),
  shieldAbsorbedPerSecond: D(0),

  enemyPressurePerSecond: D(0),
  enemyPressurePotentialPerSecond: D(0),
};

const TRADEABLE: TradeResourceType[] = [
  'ore', 'ice', 'carbon', 'steel',
  'natural_gas', 'oil', 'gasoline', 'plastic', 'glass', 'sand',
  'uranium', 'chrome', 'titanium',
  'copper', 'semiconductors', 'dynamite', 'fiber',
  'integrated_circuit', 'battery', 'engine', 'display', 'computer',
  'liquid_fuel', 'chrome_alloy', 'titanium_alloy', 'enriched_uranium',
  'weapon', 'artillery', 'radar', 'nuclear_bomb',
  'jet_engine', 'satellite', 'rocket', 'spaceship', 'console', 'space_station',
  'robot',
  // Фаза 3: Торгуемые T6-T7 ресурсы
  'music_album', 'movie', 'video_game', 'vr_headset', 'ar_glasses',
  'gaming_console', 'smart_tv', 'artwork', 'sculpture', 'literature',
  'fashion', 'jewelry', 'medicine', 'vaccine', 'cryptocurrency'
];

const clampPrice = (p: Decimal) => {
  const min = D(MARKET_MIN_PRICE.get());
  const max = D(MARKET_MAX_PRICE.get());
  return p.max(min).min(max);
};

const randomInRange = (min: number, max: number) => min + Math.random() * (max - min);

const rollEvent = (): MarketEvent => {
  const roll = Math.random();
  // 50% - normal, 50% - special event
  if (roll < MARKET_NORMAL_EVENT_CHANCE.get()) {
    return MARKET_EVENTS[0]; // normal
  }

  // Pick random special event
  const specialEvents = MARKET_EVENTS.slice(1);
  const eventIndex = Math.floor(Math.random() * specialEvents.length);
  return tunedMarketEvent(specialEvents[eventIndex]);
};

const updateMarketPrices = (prevPrices: Record<TradeResourceType, Decimal>) => {
  const next: Record<TradeResourceType, Decimal> = { ...prevPrices };

  // Параметры читаются один раз на обновление: правка посреди цикла дала бы рынку два правила.
  const spread = MARKET_VOLATILITY.get();
  const pull = MARKET_PULL_TO_BASE.get();
  // Без правки это ровно прежние 0.95/1.05 и 0.9: в double 1 ∓ 0.05 и 1 − 0.1 точны.
  const low = 1 - spread;
  const high = 1 + spread;
  const keep = 1 - pull;

  // Apply small volatility to prices (±5%)
  for (const res of TRADEABLE) {
    const volatility = randomInRange(low, high);
    const basePrice = BASE_MARKET_PRICES[res];
    // Keep prices fluctuating around base price
    const newPrice = prevPrices[res].mul(volatility);
    // Gently pull prices back toward base price
    const pullToBase = newPrice.mul(keep).add(basePrice.mul(pull));
    next[res] = clampPrice(pullToBase);
  }

  return next;
};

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
  quantumNet: INITIAL_QUANTUM_NET,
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

      // Check credit affordability if creditCost is specified
      if (building.creditCost) {
        const creditCostScaled = building.creditCost.mul(Math.pow(building.costFactor, building.count));
        if (state.currency.credits.lt(creditCostScaled)) return state;
      }

      // Check resource affordability
      for (const [resType, amount] of Object.entries(cost)) {
        const rType = resType as ResourceType;
        const needed = D(amount);
        if (!state.resources[rType] || state.resources[rType].amount.lt(needed)) return state;
      }

      // Pay credit cost
      let newCurrency = state.currency;
      if (building.creditCost) {
        const creditCostScaled = building.creditCost.mul(Math.pow(building.costFactor, building.count));
        newCurrency = {
          ...state.currency,
          credits: state.currency.credits.sub(creditCostScaled).max(D(0))
        };
      }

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
      const capped = recomputeCaps(newResources, newBuildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
      return { resources: capped, buildings: newBuildings, currency: newCurrency };
    });
  },

  selectTile: (pos) => {
    set((state) => patchActiveGrid(state, activeGridOf(state), { selected: pos }));
  },

  setCameraPosition: (x, y, zoom) => {
    set((state) => ({
      grid: { ...state.grid, cameraX: x, cameraY: y, cameraZoom: zoom },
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
      if (!canPlaceOnGrid(buildingId, onPlatform ? 'platform' : 'base')) {
        const name = current.buildings.find((b) => b.id === buildingId)?.name ?? 'Это здание';
        current.addNotification({
          type: 'warning',
          title: 'Здесь не работает',
          message: onPlatform
            ? `${name} защищает только главную базу — на платформе ставьте оборону платформы.`
            : `${name} работает только на орбитальной платформе.`,
        });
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
      const cost = calculateCost(building);
      const paid = payFromBase(purseOf(state), cost);
      refusal = placementRefusal({
        kind,
        grid,
        pos,
        basePos: getBasePos(grid),
        building,
        missing: paid
          ? {}
          : Object.fromEntries(
              Object.entries(cost)
                .map(([res, need]) => [res, need.sub(getBuf(state.grid.buffers, 'base', res as ResourceType))] as const)
                .filter(([, lack]) => lack.gt(0)),
            ),
        // Те же два замка, что в панели строительства (Scens/18, §6).
        blueprintOwned: isBuildingBlueprintOwned(building.id, state),
        cultureOpen: isCultureBuildingPlaceable(state, building.id),
      });
      if (refusal || !paid) return state;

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
        tileJobs: {
          ...(grid.tileJobs ?? {}),
          [k]: {
            kind: 'build',
            buildingId: building.id,
            startedAt: Date.now(),
            duration: Math.round(buildDurationSeconds(building, building.count) * 1000),
            ...paidOf(cost),
          },
        },
        selected: pos,
        selectedBuildId: null, // Сбрасываем режим строительства после установки
      };

      // Лимиты складов считаются по клеткам БАЗЫ, где бы ни шла стройка.
      const onBase = kind === 'base';
      const capsMult = baseCapsMultiplier(state);
      const capped = recomputeCaps(
        paid.resources,
        newBuildings,
        capsMult,
        (onBase ? patch.tileLevels : state.grid.tileLevels) ?? {},
        (onBase ? patch.tiles : state.grid.tiles) ?? {},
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
        ...patchActiveGrid(state, target, patch, buffers),
      };
    });

    // Звук постройки (bigplan.md, пункт 16) — после set, не внутри апдейтера.
    if (placedOk) playSfx('place');

    // Молчаливый отказ выглядел поломкой: клик есть, здания нет (аудит 12.2026, п. 145).
    if (refusal) {
      const now = Date.now();
      if (refusal !== lastPlacementRefusal.message || now - lastPlacementRefusal.at > PLACEMENT_REFUSAL_REPEAT_MS) {
        lastPlacementRefusal = { message: refusal, at: now };
        playSfx('error');
        get().addNotification({ type: 'warning', title: 'Построить нельзя', message: refusal });
      }
    }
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
        resources: recomputeCaps(purse.resources, newBuildings, capsMult, next.grid.tileLevels ?? {}, next.grid.tiles),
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
        resources: recomputeCaps(purse.resources, newBuildings, capsMult, next.grid.tileLevels ?? {}, next.grid.tiles),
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

      // Наценка и торговые политики — в marketPrice.ts: покупка всегда дороже продажи. Раньше
      // под «Свободным рынком» она стоила 1,04 котировки при продаже по 1,25 (аудит 12.2026, п. 27).
      const terms = tradeTermsOf(state.politics.activePolicies, state.research.levels);
      const quote = marketQuote(state.market.prices[type], state.market.event?.multiplier);
      const unitCost = buyUnitPrice(quote, terms);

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
        market: { ...state.market, contracts: [...current, createContract(Date.now())] },
      };
    });
  },

  // Complete a contract
  completeContract: (contractId: string) => {
    // Set inside set() and dispatched after it: calling addNotification from within a
    // Zustand updater is setState-during-setState.
    let queuedNotification: { type: 'success'; title: string; message: string } | null = null;

    set((state) => {
      const contracts = state.market.contracts ?? [];
      const contract = contracts.find(c => c.id === contractId);
      if (!contract) return state;
      
      // Check if player has required resources
      let buffers = state.grid.buffers;
      for (const [resType, amount] of Object.entries(contract.requirements)) {
        const rType = resType as ResourceType;
        const have = getBuf(buffers, 'base', rType);
        if (have.lt(amount)) return state; // Can't afford
      }
      
      // Deduct resources
      for (const [resType, amount] of Object.entries(contract.requirements)) {
        const rType = resType as ResourceType;
        const cur = getBuf(buffers, 'base', rType);
        buffers = setBuf(buffers, 'base', rType, cur.sub(amount).max(D(0)));
      }
      
      // Check if player gets speed bonus (completed in less than half the time)
      const now = Date.now();
      const totalTime = contract.expiresAt - contract.acceptedAt;
      const timeTaken = now - contract.acceptedAt;
      const earnedSpeedBonus = timeTaken < totalTime * 0.5 && contract.speedBonus;
      
      // Add base rewards
      let nextCurrency = {
        credits: state.currency.credits.add(contract.rewards.credits ?? D(0)),
        researchPoints: state.currency.researchPoints.add(contract.rewards.researchPoints ?? D(0)),
        influence: state.currency.influence.add(contract.rewards.influence ?? D(0)),
      };
      
      // Add speed bonus if earned
      if (earnedSpeedBonus && contract.speedBonus) {
        const bonus = contract.speedBonus;
        nextCurrency = {
          credits: nextCurrency.credits.add(bonus.credits ?? D(0)),
          researchPoints: nextCurrency.researchPoints.add(bonus.researchPoints ?? D(0)),
          influence: nextCurrency.influence.add(bonus.influence ?? D(0)),
        };

        // `state.eventLog` is not a GameState field — this used to spread `undefined`, which
        // threw and aborted the whole contract completion after the reward was computed but
        // before it was committed. The notification system is the real channel for this.
        queuedNotification = {
          type: 'success' as const,
          title: 'Бонус за скорость',
          message: `🚀 +${bonus.credits?.toFixed(0) ?? 0} кредитов за досрочную сдачу`,
        };

        return {
          resources: syncResourcesFromBase({ ...state.resources }, buffers),
          grid: { ...state.grid, buffers },
          currency: nextCurrency,
          market: { ...state.market, contracts: contracts.filter(c => c.id !== contractId) },
          stats: { ...state.stats, contractsCompleted: state.stats.contractsCompleted + 1 },
        };
      }
      
      // Remove completed contract
      const nextContracts = contracts.filter(c => c.id !== contractId);
      
      const nextResources = syncResourcesFromBase({ ...state.resources }, buffers);
      
      return {
        resources: nextResources,
        grid: { ...state.grid, buffers },
        currency: nextCurrency,
        market: { ...state.market, contracts: nextContracts },
        stats: { ...state.stats, contractsCompleted: state.stats.contractsCompleted + 1 },
      };
    });

    if (queuedNotification) get().addNotification(queuedNotification);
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
        // Lock credits as collateral
        const terms = tradeTermsOf(state.politics.activePolicies, state.research.levels);
        collateral = buyOrderCollateral(targetPriceDec, amountDec, terms);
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
    set((state) => {
      const orders = state.market.orders ?? [];
      const order = orders.find(o => o.id === orderId);
      if (!order) return state;
      
      // Return collateral
      let buffers = state.grid.buffers;
      const nextCurrency = { ...state.currency };
      
      if (order.type === 'buy') {
        nextCurrency.credits = nextCurrency.credits.add(order.collateral);
      } else {
        const cur = getBuf(buffers, 'base', order.resource);
        buffers = setBuf(buffers, 'base', order.resource, cur.add(order.collateral));
      }
      
      const nextOrders = orders.filter(o => o.id !== orderId);
      const nextResources = syncResourcesFromBase({ ...state.resources }, buffers);
      
      return {
        resources: nextResources,
        grid: { ...state.grid, buffers },
        currency: nextCurrency,
        market: { ...state.market, orders: nextOrders }
      };
    });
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
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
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
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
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
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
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
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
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
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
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

  buyQuantumNetUpgrade: (id: QuantumNetUpgradeId) => {
    set((state) => {
      const def = QUANTUM_NET_UPGRADE_DEFS[id];
      const curLevel = state.quantumNet.levels[id] ?? 0;
      if (curLevel >= def.maxLevel) return state;

      const cost = quantumNetUpgradeCost(id, curLevel);
      if (state.meta.qubits.lt(D(cost))) return state;

      return {
        meta: { ...state.meta, qubits: state.meta.qubits.sub(D(cost)).max(D(0)) },
        quantumNet: {
          ...state.quantumNet,
          levels: {
            ...state.quantumNet.levels,
            [id]: curLevel + 1,
          },
        },
      };
    });
  },

  setQuantumNetPreservedBuildingId: (buildingId: string | null) => {
    set((state) => ({
      quantumNet: { ...state.quantumNet, preservedBuildingId: buildingId },
    }));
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
      setPolicyEnergyStorageMult(aggregatePolicyEffects(nextActive).specials.energyStorage);
      const capsMult = baseCapsMultiplier(state);
      const resources = recomputeCaps(
        { ...state.resources },
        state.buildings,
        capsMult,
        state.grid.tileLevels || {},
        state.grid.tiles,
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
          ? { stats: { ...state.stats, uniquePoliciesActivated: everActivated } }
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
      setPolicyEnergyStorageMult(aggregatePolicyEffects(nextActive).specials.energyStorage);
      const capsMult = baseCapsMultiplier(state);
      const resources = recomputeCaps(
        { ...state.resources },
        state.buildings,
        capsMult,
        state.grid.tileLevels || {},
        state.grid.tiles,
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

  prestigeReset: () => {
    set((state) => {
      const life = Number(state.meta.lifetimeEnergyProduced.toString());
      const gain = Number.isFinite(life) && life > 0 ? Math.floor(Math.log10(life + 1)) : 0;
      if (gain <= 0) return state;

      const now = Date.now();
      const nextMeta: MetaState = {
        qubits: state.meta.qubits.add(D(gain)),
        lifetimeEnergyProduced: D(0),
        blueprints: D(0),
      };

      const nextMarket = {
        ...INITIAL_MARKET,
        prices: baseMarketPricesSnapshot(),
        nextUpdateAt: now + MARKET_UPDATE_SECONDS.get() * 1000,
      };
      const nextCombat: CombatState = {
        ...INITIAL_COMBAT,
        // Прочность базы нового забега — с правкой (INITIAL_COMBAT снят при загрузке модуля).
        baseMaxHp: BASE_MAX_HP.dec(),
        baseHp: BASE_MAX_HP.dec(),
        nextWaveAt: now + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
        waveEndsAt: 0,
        nextSpawnAt: 0,
      };

      const chronoLevel = state.quantumNet.levels.chrono_shift ?? 0;
      const bonus = computeChronoShiftStartingBonus(chronoLevel);

      const memoryEnabled = computeMemoryPreservationEnabled(state.quantumNet.levels.memory_preservation ?? 0);
      const preserveId = memoryEnabled ? state.quantumNet.preservedBuildingId : null;

      const nextTiles: Record<string, string> = {};
      if (preserveId) {
        const hadIt = Object.values(state.grid.tiles ?? {}).some((v) => v === preserveId);
        if (hadIt) nextTiles['0,0'] = preserveId;
      }

      const nextGrid = {
        ...DEFAULT_GRID,
        tiles: nextTiles,
        buffers: {
          base: {
            energy: D(START_ENERGY.dec()).add(D(bonus.energy)).toString(),
            ore: D(INITIAL_RESOURCES.ore.amount).add(D(bonus.ore)).toString(),
            ice: D(INITIAL_RESOURCES.ice.amount).add(D(bonus.ice)).toString(),
            carbon: D(INITIAL_RESOURCES.carbon.amount).add(D(bonus.carbon)).toString(),
            steel: D(INITIAL_RESOURCES.steel.amount).add(D(bonus.steel)).toString(),
            dark_matter: INITIAL_RESOURCES.dark_matter.amount.toString(),
          },
        },
      };

      const nextBuildings = getTunedBuildingCatalog().map((b) => {
        if (preserveId && nextTiles['0,0'] === preserveId && b.id === preserveId) return { ...b, count: 1 };
        return b;
      });

      const capsMult = baseCapsMultiplier({ ...state, meta: nextMeta });
      let resources = recomputeCaps({ ...INITIAL_RESOURCES }, nextBuildings, capsMult, {}, nextTiles);
      const buffers = clampBaseBufferToCaps(nextGrid.buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      return {
        resources,
        buildings: nextBuildings,
        currency: { 
          credits: startingCurrency().credits, // Reset credits
          researchPoints: state.currency.researchPoints, // Keep research points
          influence: state.currency.influence, // Keep influence
        },
        market: nextMarket,
        combat: nextCombat,
        grid: { ...nextGrid, buffers },
        research: state.research,
        demons: { ...state.demons, oracleRecommendationId: null, oracleRecommendationRoiSeconds: null },
        meta: nextMeta,
        expedition: { ...INITIAL_EXPEDITION },
        nanoSwarm: INITIAL_NANO_SWARM,
        ship: INITIAL_SHIP,
        starChart: INITIAL_STAR_CHART,
        aegis: INITIAL_AEGIS,
        productionMatrix: INITIAL_PRODUCTION_MATRIX,
        quantumNet: state.quantumNet,
        politics: state.politics, // Keep politics state on prestige
        galaxies: state.galaxies, // Keep galaxies state on prestige
        lastTick: now,
      };
    });
  },

  startExpedition: () => {
    set((state) => {
      if (state.expedition.active) return state;
      const cost: Partial<Record<ResourceType, Decimal>> = { energy: D(180), steel: D(8) };
      if (!canAffordFromBase(state.grid.buffers, cost)) return state;

      let buffers = spendCostFromBase(state.grid.buffers, cost);
      let resources = syncResourcesFromBase({ ...state.resources }, buffers);
      const capsMult = baseCapsMultiplier(state);
      resources = recomputeCaps(resources, state.buildings, capsMult, state.grid.tileLevels || {}, state.grid.tiles);
      buffers = clampBaseBufferToCaps(buffers, resources);
      resources = syncResourcesFromBase(resources, buffers);

      const now = Date.now();
      const shipDurationMs = computeShipExpeditionDurationMs(state.ship.installed);
      const durationMult = computeStarChartDurationMultiplier(state.starChart.levels.subspace ?? 0);
      const durationMs = Math.max(5_000, Math.round(shipDurationMs * durationMult));
      const endsAt = now + durationMs;

      const rewardMult = computeShipRewardMultiplier(state.ship.installed);
      const steelChance = computeShipSteelBonusChance(state.ship.installed);

      const anomalyChance = computeStarChartAnomalyChance(state.starChart.levels.anomaly ?? 0);
      const anomaly = Math.random() < anomalyChance;

      const reward: Partial<Record<TradeResourceType, string>> = {
        ore: D(30 + Math.random() * 30).mul(D(rewardMult)).toString(),
        ice: D(20 + Math.random() * 25).mul(D(rewardMult)).toString(),
        carbon: D(15 + Math.random() * 25).mul(D(rewardMult)).toString(),
      };
      if (Math.random() < steelChance) {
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
      setPolicyEnergyStorageMult(policyEffects.specials.energyStorage);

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
      const baseHpRatio = state.combat.baseMaxHp.gt(0) 
        ? Math.max(0, Math.min(1, Number(state.combat.baseHp.div(state.combat.baseMaxHp).toString())))
        : 1;
      const baseDamageMult = 1 - (1 - baseHpRatio) * BASE_DAMAGE_PRODUCTION_PENALTY_MAX.get();

      const levels = state.research.levels;
      const tradeMult = computeTradeMultiplier(levels);
      const capsMult = computeCapsMultiplier(levels, state.meta.qubits);
      const combatMult = computeCombatMultiplier(levels, state.meta.qubits).mul(artifactBonuses.combatPower);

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
      const cultureEffects = aggregateCultureEffects(cultureCounts);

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

      // Preparation for recomputeCaps (pass map)
      let newResources = recomputeCaps(
        { ...state.resources }, 
        buildingsWithProximity, 
        capsMult.mul(artifactBonuses.energyCapacity),
        state.grid.tileLevels || {},
        tilesByBuildingId // OPTIMIZATION: Pass the map instead of raw tiles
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
      let energyDrainMarketImportTick = D_ZERO;
      let energyDrainBuildingsLegacyTick = D_ZERO;
      let energyDrainBuildingsConsumptionTick = D_ZERO;
      let energyDrainCombatShieldTick = D_ZERO;
      let energyDrainCombatTurretsTick = D_ZERO;
      let autoSellCreditsEarned = D_ZERO; // Аккумулятор кредитов от autoSell

      const energyLegacyByBuilding: Record<string, Decimal> = {};
      const energyConsumptionByBuilding: Record<string, Decimal> = {};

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

      const speedMult = computeSpeedMultiplier(levels, state.meta.qubits, demonsPaid.overclocker);
      const boostMult = computeNanoBoostMultiplier(state.nanoSwarm.allocation.boost ?? 0);
      
      // Apply ascension multipliers
      const ascensionProdMult = state.ascension.multipliers.globalProduction;
      const ascensionResearchMult = state.ascension.multipliers.researchSpeed;
      
      // Apply repeatable research bonuses
      const repeatableProdMult = repeatableBonuses.productionMultiplier;
      const repeatableExoticMult = repeatableBonuses.exoticResourcesMultiplier;

      /*
       * Улучшения престижа за QP (bigplan 59). До этой строки их множители в тик не попадали
       * никогда: работали только стартовые валюты и сохранение ресурсов. Применяются к базе —
       * как вознесение и повторяемые исследования; платформы считают свой выпуск отдельно.
       */
      const prestigeMult = prestigeRunMultipliers(state.prestige);
      
      /*
       * Спецэффекты политик. Разворачиваются один раз на тик: всё, что ниже читает `specials`
       * внутри цикла по тайлам, обязано брать уже готовые числа, а не пересобирать их.
       */
      const specials = policyEffects.specials;
      // Булевы флаги снимаем здесь же — внутри цикла по тайлам Set.has() был бы лишним.
      const gasPlantGasoline = policyEffects.specialEffects.has('gas_power_produces_gasoline');

      // Условия сделок за кредиты и предел автоматической торговли за шаг (marketPrice.ts).
      const terms = tradeTermsFrom(policyEffects, levels);
      const tradeLineUnits = tradeLinePerSecond(levels).mul(dt);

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

      const dtFacilities = dt * speedMult * boostMult * interferenceMult * baseDamageMult *
        artifactBonuses.globalProduction * artifactBonuses.buildingEfficiency *
        ascensionProdMult * repeatableProdMult * policyEffects.production *
        specials.productionSpeed * robotProdMult * prestigeMult.production;

      /*
       * «Авто-стоп убыточных производств» (specialEffect auto_stop_unprofitable).
       *
       * Останов НЕ пишется в state.grid.tileDisabled и не трогает tileSettings.enabled: набор
       * пересобирается каждый тик, поэтому здание само оживает, как только рынок или цепочка
       * поставок меняются, а ручные переключатели игрока остаются его собственными.
       *
       * Считаем только по зданиям, которые (а) реально стоят на карте, (б) объявлены
       * отключаемыми (энергетику, склады и оборону останавливать нельзя — это каскадом
       * обесточило бы базу) и (в) вообще что-то потребляют. Такой фильтр оставляет единицы
       * зданий из сотни, поэтому цикл дешевле, чем аналогичный расчёт ROI у демона-оракула.
       */
      let autoStoppedBuildingIds: Set<string> | null = null;
      if (policyEffects.specialEffects.has('auto_stop_unprofitable')) {
        // Стоимость в «энергетическом эквиваленте»: энергия по номиналу, торгуемое — по цене.
        const valueOf = (res: string, perSec: Decimal | string | number): number => {
          if (res === 'energy') return Number(D(perSec).toString());
          const price = state.market.prices[res as TradeResourceType];
          return price ? Number(price.mul(D(perSec)).toString()) : 0;
        };

        for (const b of buildingsWithProximity) {
          if (b.count <= 0 || !b.consumption) continue;
          if (!tilesByBuildingId.has(b.id)) continue;
          if (!isBuildingDisableable(b.id)) continue;

          /*
           * Если хотя бы один выход не торгуется (тёмная материя, омега-материя, кристаллы
           * времени...), оценить здание нечем: по ценам оно выглядело бы как чистый убыток,
           * хотя производит самое ценное в игре. Такие не трогаем вообще.
           */
          let priceable = true;
          let net = 0;
          for (const [res, perSec] of Object.entries(b.production ?? {})) {
            if (res !== 'energy' && !state.market.prices[res as TradeResourceType]) {
              priceable = false;
              break;
            }
            net += valueOf(res, perSec);
          }
          if (!priceable) continue;

          for (const [res, perSec] of Object.entries(b.consumption)) net -= valueOf(res, perSec);
          if (b.energyConsumption) net -= Number(D(b.energyConsumption).toString());

          // Строго меньше нуля: здание в нуле не глушим — это не убыток, а ровный размен.
          if (net < 0) {
            if (!autoStoppedBuildingIds) autoStoppedBuildingIds = new Set<string>();
            autoStoppedBuildingIds.add(b.id);
          }
        }
      }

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

      // OPTIMIZATION: Rebuild Logistics Cache if grid changed
      // This turns O(N^2) per tick into O(N^2) only on build/destroy, and O(N) per tick
      // ВАЖНО: Zustand создаёт новые объекты при каждом set(), поэтому проверяем по содержимому
      if (tilesChangedForLogistics(state.grid.tiles)) {
          const tileKeys = Object.keys(state.grid.tiles);
          logisticsCache.tilesCount = tileKeys.length;
          logisticsCache.tilesKeys = tileKeys.sort().join(',');
          logisticsCache.routes = {};
          
          // 1. Index all producers by resource
          const producersByRes: Record<string, Array<{key: string, x: number, y: number}>> = {};
          const basePos = getBasePos(state.grid);
          
          // Always add base as potential source for all resources
          // (Actual availability checked at runtime)
          for (const res of Object.keys(state.resources)) {
              if (!producersByRes[res]) producersByRes[res] = [];
              producersByRes[res].push({ key: baseKey, x: basePos.x, y: basePos.y });
          }
          
          // Add all building producers
          for (const key in state.grid.tiles) {
              const id = state.grid.tiles[key];
              const b = buildingsMap.get(id);
              if (b?.production) {
                  const pos = parseKey(key);
                  if (pos) {
                      for (const res in b.production) {
                          if (!producersByRes[res]) producersByRes[res] = [];
                          producersByRes[res].push({ key, x: pos.x, y: pos.y });
                      }
                  }
              }
          }
          
          // 2. For each consumer, pre-calculate sorted list of sources
          for (const key in state.grid.tiles) {
              const id = state.grid.tiles[key];
              const b = buildingsMap.get(id);
              if (b?.consumption) {
                  const pos = parseKey(key);
                  if (pos) {
                      logisticsCache.routes[key] = {};
                      for (const res in b.consumption) {
                           if (res === 'energy') continue; // Energy is handled via power grid
                           
                           const potentialSources = producersByRes[res] || [];
                           
                           // Calculate distances and sort
                           const sorted = potentialSources
                               .filter(s => s.key !== key) // Don't consume from self
                               .map(s => ({
                                   key: s.key,
                                   dist: Math.abs(s.x - pos.x) + Math.abs(s.y - pos.y)
                               }))
                               .sort((a, b) => a.dist - b.dist)
                               .map(s => s.key); // Keep only keys
                           
                           logisticsCache.routes[key][res as ResourceType] = sorted;
                      }
                  }
              }
          }
      }

      // АВТОМАТИЧЕСКАЯ ЛОГИСТИКА: Находим ближайшие источники для каждого потребителя
      // Структура для хранения активных транспортов (для визуализации)
      /*
       * Сколько перевозок за шаг записать для слоя «Потоки». Это витрина, а не логистика:
       * перевозки идут и без записи. Предел держит сейв и отрисовку ограниченными на огромной базе.
       */
      const MAX_RECORDED_TRANSPORTS = 200;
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

      const energyBalance = computeEnergyBalance({
        buildings: buildingsWithProximity,
        tilesByBuildingId,
        // Здания вне энергосети тик ниже пропускает — их спрос в балансе был мнимым.
        tileDisabled: withUnpoweredTiles(tileDisabled, tilesByBuildingId, buildingsMap, isPoweredFast),
        tileLevels,
        tileEvolutionLevels,
        autoStoppedBuildingIds,
        buildingTypeMultipliers: policyEffects.buildingTypeMultipliers,
        waveActive: waveActiveEconomy,
        repeatableEnergyEfficiency: repeatableBonuses.energyEfficiency,
        policyEnergyConsumption: policyEffects.energyConsumption,
        policyEnergyProduction: policyEffects.energyProduction,
        specialConsumption: specials.consumption,
        prestigeEnergyConsumption: prestigeMult.energyConsumption,
        prestigeEnergyProduction: prestigeMult.energyProduction,
        energyDeficitRelief: specials.energyDeficitRelief,
        storedEnergy: getBuf(buffers, baseKey, 'energy'),
        dtFacilities,
      });

      /*
       * `let`, а не `const`: ниже к выработке прибавляются эффекты уже ПОСТРОЕННЫХ
       * мегаструктур. Считать их в энергобалансе нельзя — он идёт до обработки очереди
       * строительства, а достроенная этим же тиком мегаструктура должна учитываться сразу.
       */
      let totalEnergyProduction = energyBalance.production;
      const totalEnergyConsumption = energyBalance.consumption;
      const energyEfficiency = energyBalance.efficiency;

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
          // Экономия энергии из престижа — сюда же: этим множителем и проверяется, и списывается расход.
          const energyMult = (modeConfig?.energyMultiplier ?? 1) * specials.consumption * prestigeMult.energyConsumption;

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
                if (baseAmount.gte(cap)) {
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

                  if (localAmount.gte(maxLocalBuffer) || baseAmount.gte(baseCap)) {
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
           * ручная политика покупает ДЕШЕВЛЕ рынка (price / tradeMult). Иначе демон обнулял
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
                ? price.div(D(tradeMult)).max(D(0))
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
                const sourceKeys = logisticsCache.routes[tileKey]?.[rType];
                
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
                        
                        // Visualization (only needed if UI is open really, but cheap enough)
                        // Decoding positions from keys is slightly expensive, maybe optimize?
                        // For now keep it to maintain feature parity.
                        // Can optimize by checking if we really need to push to activeTransports
                        if (activeTransports.length < MAX_RECORDED_TRANSPORTS) {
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
              const perSecondAdj = rType === 'energy' ? D(perSecond).mul(D(coldFusionMult)) : D(perSecond);
              // ФАЗА 5: Применяем множитель режима к потреблению
              const modeMult = rType === 'energy' ? energyMult : consumptionMult;
              const need = perSecondAdj.mul(dtFacilities).mul(buildingLevel).mul(modeMult); // Умножаем на уровень и режим

              if (need.lte(0)) continue;

              // Energy consumption comes from base buffer
              const available = rType === 'energy' ? getBuf(buffers, baseKey, 'energy') : getBuf(buffers, tileKey, rType);
              if (available.lte(0)) {
                ratio = D(0);
                break;
              }
              ratio = ratio.min(available.div(need));
            }
            ratio = ratio.max(D(0)).min(D(1));
          }

          // Проверка энергии для зданий со старой системой energyConsumption (ПОСЛЕ проверки всех входов)
          // Важно: иначе здания могли тратить энергию даже если не могут работать из-за отсутствия ресурсов.
          if (ratio.gt(0) && b.energyConsumption && D(b.energyConsumption).gt(0)) {
            const buildingLevel = state.grid.tileLevels?.[tileKey] || 1;
            // ФАЗА 5: Применяем множитель режима к энергопотреблению
            const energyNeed = D(b.energyConsumption).mul(D(coldFusionMult)).mul(dtFacilities).mul(buildingLevel).mul(energyMult);
            const availableEnergy = getBuf(buffers, baseKey, 'energy');

            if (availableEnergy.lte(0)) {
              ratio = D(0);
            } else if (energyNeed.gt(0)) {
              ratio = ratio.min(availableEnergy.div(energyNeed));
            }

            ratio = ratio.max(D(0)).min(D(1));
          }

          // Вычитаем энергию для зданий со старой системой energyConsumption
          if (ratio.gt(0) && b.energyConsumption && D(b.energyConsumption).gt(0)) {
            const buildingLevel = state.grid.tileLevels?.[tileKey] || 1;
            // ФАЗА 5: Применяем множитель режима к энергопотреблению
            const energyConsume = D(b.energyConsumption).mul(D(coldFusionMult)).mul(dtFacilities).mul(ratio).mul(buildingLevel).mul(energyMult);
            const cur = getBuf(buffers, baseKey, 'energy');
            buffers = setBuf(buffers, baseKey, 'energy', cur.sub(energyConsume));
            if (energyConsume.gt(0)) {
              energyConsumedTick = energyConsumedTick.add(energyConsume);
              energyDrainBuildingsLegacyTick = energyDrainBuildingsLegacyTick.add(energyConsume);
              energyLegacyByBuilding[b.id] = (energyLegacyByBuilding[b.id] ?? D(0)).add(energyConsume);
            }
          }

          if (b.consumption && ratio.gt(0)) {
            const buildingLevel = state.grid.tileLevels?.[tileKey] || 1; // ФАЗА 8.5: Получаем уровень из tileLevels
            for (const [resType, perSecond] of Object.entries(b.consumption)) {
              const rType = resType as ResourceType;
              const perSecondAdj = rType === 'energy' ? D(perSecond).mul(D(coldFusionMult)) : D(perSecond);
              // ФАЗА 5: Применяем множитель режима к потреблению
              const modeMult = rType === 'energy' ? energyMult : consumptionMult;
              const consume = perSecondAdj.mul(dtFacilities).mul(ratio).mul(buildingLevel).mul(modeMult); // Умножаем на уровень и режим

              if (rType === 'energy') {
                const cur = getBuf(buffers, baseKey, 'energy');
                buffers = setBuf(buffers, baseKey, 'energy', cur.sub(consume));
                if (consume.gt(0)) {
                  energyConsumedTick = energyConsumedTick.add(consume);
                  energyDrainBuildingsConsumptionTick = energyDrainBuildingsConsumptionTick.add(consume);
                  energyConsumptionByBuilding[b.id] = (energyConsumptionByBuilding[b.id] ?? D(0)).add(consume);
                }
              } else {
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

          if (ratio.gt(0)) {
            for (const [resType, perSecond] of Object.entries(b.production)) {
              const rType = resType as ResourceType;
              
              // Проверяем переполнение: когда база (или локальный буфер) заполнены, производство не идёт
              if (newResources[rType]) {
                const baseCap = newResources[rType].max;
                if (baseCap.gt(0)) {
                  const baseAmount = getBuf(buffers, baseKey, rType);
                  
                  // Для энергии проверяем только базу (она глобальна)
                  if (rType === 'energy') {
                    // Если база заполнена - не производим
                    if (baseAmount.gte(baseCap)) {
                      continue;
                    }
                  } else {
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
              const evolutionLevel = state.grid.tileEvolutionLevels?.[tileKey] || 0;
              const currentGalaxy = GALAXIES[state.galaxies.currentGalaxyId];

              const multiplier = outputMultiplier({
                resource: rType,
                buildingLevel: state.grid.tileLevels?.[tileKey] || 1,
                modeMultiplier: productionMult,
                policyBuildingMultiplier: policyBuildingMult,
                evolutionMultiplier:
                  evolutionLevel > 0 ? getEvolutionMultiplier(b.id, evolutionLevel) : 1,
                energyEfficiency,
                pollutionEfficiency: state.pollution.efficiencyMultiplier,
                proximityMultiplier: b.proximityMultiplier ?? 1,
                exoticMultiplier: repeatableExoticMult,
                galaxyBonus: currentGalaxy?.resourceBonuses?.[rType] ?? 1,
                // Добывающие здания привязаны к месторождению и штрафа за дальность не получают —
                // это решает calculateLogisticsEfficiency по id здания.
                logisticsEfficiency:
                  rType === 'energy'
                    ? 1
                    : calculateLogisticsEfficiency(
                        tilePos,
                        basePosition,
                        activeLogisticsHubs,
                        b.id,
                        artifactBonuses.logisticsPenaltyReduction,
                      ),
                cultureMultiplier: cultureEffects.globalProductivity,
                energyOutputMultiplier: prestigeMult.energyProduction,
              });

              let produced = D(perSecond).mul(dtFacilities).mul(ratio).mul(multiplier);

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
                let drainAmount = produced;
                let unitSaveCost = D(0);
                if (demonsPaid.geologist) {
                  const price = state.market.prices[rType as TradeResourceType];
                  if (price?.gt(0)) {
                    unitSaveCost = price.mul(D(DEMON_BALANCE.GEOLOGIST_PRICE_MULTIPLIER));
                    const wantSave = produced.mul(D(DEMON_BALANCE.GEOLOGIST_SAVE_SHARE));
                    const affordable = getBuf(buffers, baseKey, 'energy').div(unitSaveCost);
                    const save = wantSave.min(affordable).max(D(0));
                    drainAmount = produced.sub(save).max(D(0));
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
                  const savedActual = produced.sub(D(drained.taken)).max(D(0));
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
                // Энергия сразу в базу
                const curBase = getBuf(buffers, baseKey, 'energy');
                buffers = setBuf(buffers, baseKey, 'energy', curBase.add(produced));

                if (produced.gt(0)) {
                  energyProducedTick = energyProducedTick.add(produced);
                  // Для слоя «Потоки»: энергия не везётся, но идёт в накопитель базы — и игрок
                  // должен видеть, какая станция сколько даёт.
                  if (tilePos && activeTransports.length < MAX_RECORDED_TRANSPORTS) {
                    activeTransports.push({ from: tilePos, to: basePosition, resource: 'energy', amount: produced });
                  }
                }
                
                if (produced.gt(0)) {
                  lifetimeEnergyProduced = lifetimeEnergyProduced.add(produced);
                }
              } else {
                // Остальные ресурсы в локальный буфер здания
                // Автоматическая логистика доставит их туда, где они нужны
                const cur = getBuf(buffers, tileKey, rType);
                buffers = setBuf(buffers, tileKey, rType, cur.add(produced));
                countOutput(rType, produced);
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
                const earned = price.mul(sellAmt).mul(D(tradeMult));

                // Проверяем что заработанная энергия поместится
                const curE = getBuf(buffers, baseKey, 'energy');
                const futureE = curE.add(earned);
                if (futureE.gt(energyCap)) {
                  // Продаем только столько, сколько поместится
                  const room = energyCap.sub(curE).max(D(0));
                  if (room.lte(0)) break; // Нет места - прекращаем продажу
                  const affordableSell = room.div(price.mul(D(tradeMult))).max(D(0));
                  const actualSell = sellAmt.min(affordableSell);
                  if (actualSell.lte(0)) continue;
                  
                  const actualEarned = price.mul(actualSell).mul(D(tradeMult));
                  buffers = setBuf(buffers, tileKey, r, have.sub(actualSell).max(D(0)));
                  buffers = setBuf(buffers, baseKey, 'energy', curE.add(actualEarned));
                } else {
                  buffers = setBuf(buffers, tileKey, r, have.sub(sellAmt).max(D(0)));
                  buffers = setBuf(buffers, baseKey, 'energy', curE.add(earned));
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
            if (activeTransports.length < MAX_RECORDED_TRANSPORTS) {
              const from = parseKey(tileKey);
              if (from) activeTransports.push({ from, to: storageFor(tileKey, from).pos, resource: resourceType, amount: toTransfer });
            }
          }
        }
      }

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
      {
        const peak = state.prestige.runPeakValuePerSec ?? D_ZERO;
        const value = advancePeakMeter(peakMeter, { runKey: state.grid.deposits, peak, net: netOutputTick, dt });
        if (value.gt(peak)) {
          nextPrestige = { ...state.prestige, runPeakValuePerSec: value };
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
      if (now >= state.market.nextUpdateAt) {
        const event = rollEvent();
        const prices = updateMarketPrices(state.market.prices);
        const history = pushMarketHistory(state.market.history, prices, now);
        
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
        });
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
            contracts = [...contracts, createContract(now)];
          }
        }
        if (contracts !== currentContracts) {
          nextMarket = { ...nextMarket, contracts };
        }
      }

      // Smart-Broker: auto-sell surplus (only if rent was paid)
      // Сначала заполняет энергию, потом продаёт за кредиты
      if (demonsPaid.smart_broker) {
        const energyCap = newResources.energy.max;
        const threshold = D('0.90');
        
        for (const t of TRADEABLE) {
          // Пропускаем если пользователь отключил автопродажу этого ресурса
          if (state.demons.brokerExcludeFromAutoSell[t]) continue;
          
          const cap = newResources[t].max;
          let have = getBuf(buffers, baseKey, t);
          const limit = cap.mul(threshold);
          if (have.lte(limit)) continue;

          const excess = have.sub(limit);
          let remainingSell = excess.min(tradeLineUnits);
          if (remainingSell.lte(0)) continue;

          const price = nextMarket.prices[t];
          const curE = getBuf(buffers, baseKey, 'energy');
          const energyRoom = energyCap.sub(curE).max(D(0));

          // Фаза 1: Сначала заполняем энергию
          if (energyRoom.gt(0) && remainingSell.gt(0)) {
            const sellForEnergy = energyRoom.div(price.mul(D(tradeMult))).min(remainingSell).max(D(0));
            if (sellForEnergy.gt(0)) {
              const earnedEnergy = price.mul(sellForEnergy).mul(D(tradeMult));
              buffers = setBuf(buffers, baseKey, t, have.sub(sellForEnergy).max(D(0)));
              buffers = setBuf(buffers, baseKey, 'energy', curE.add(earnedEnergy));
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
          }
        }

        buffers = clampBaseBufferToCaps(buffers, newResources);
      // Объект заменён целиком — клетки в нём снова чужие (см. rebind в tickBuffers).
      bufferAccess.rebind();
        newResources = syncResourcesFromBase(newResources, buffers);
      }

      // Demons: tick telemetry
      let nextDemons: DemonsState = { ...state.demons, rentPaid: demonsPaid };

      // Аналитик: совет по окупаемости, только пока аренда оплачена. Пересчёт раз в секунду
      // (tickSchedule) — между запусками держится прошлый совет. Первый оплаченный тик считает
      // сразу: иначе до секунды после включения карточка показывала бы «советовать нечего».
      // Кандидаты — только то, что можно поставить на базе прямо сейчас (oracleAdvice.ts):
      // раньше он советовал здания за неизученной технологией и добытчик без свободной жилы.
      if (demonsPaid.oracle) {
        if (slowRuns.oracle.due || !state.demons.rentPaid?.oracle) {
          const oracleGate: OracleGate = {
            prestigeCount: chapterPrestigeOf(state),
            scenario: state.scenario,
            technologies: state.research.technologies,
            cultureLevel: state.culture.currentLevel,
            blueprints: state,
            freeDeposits: freeDepositTypes(state.grid),
          };
          // Множитель политик один на весь каталог — не пересчитывать его в calculateCost на каждое здание.
          const policyCostMult = buildingCostMultiplierOf(state);
          const advice = pickFastestPayback(
            state.buildings,
            (b) => isOracleCandidate(b, oracleGate),
            (b) => calculateCost(b, policyCostMult),
            (res) =>
              res === 'energy'
                ? D(1)
                : TRADEABLE.includes(res as TradeResourceType)
                  ? nextMarket.prices[res as TradeResourceType] ?? null
                  : null,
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
      // Note: We now process combat even when baseHp <= 0 to handle regen
      {
        let baseHp = state.combat.baseHp;
        let enemies = state.combat.enemies.map((e) => ({ ...e }));
        let nextWaveAt = state.combat.nextWaveAt;
        let waveEndsAt = state.combat.waveEndsAt;
        let nextSpawnAt = state.combat.nextSpawnAt;
        let lastDamageAt = state.combat.lastDamageAt ?? 0;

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
          }
          // Start a new wave
          if (now >= nextWaveAt && enemies.length === 0) {
            waveEndsAt = now + WAVE_DURATION_SECONDS.get() * 1000;
            nextSpawnAt = now;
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
         * значит нечему и разъезжаться с сейвом.
         */
        if (!waveWasActiveBefore && waveActive && baseHp.gt(0)) {
          if (turretCount === 0 && shieldCount === 0) {
            baseWaveNotices.push({
              type: 'warning',
              title: '☠️ База без обороны',
              message:
                'Началась атака, а на базе нет ни турелей, ни щитов — весь урон идёт прямо по базе. ' +
                'Постройте «Турель Mk.I» (стреляет) или «Щитовой Модуль Mk.I» (принимает урон на себя).',
            });
          } else {
            baseWaveNotices.push({
              type: 'attack',
              title: '⚔️ Атака на базу',
              message:
                `Оборона: турелей ${turretCount}, щитов ${shieldCount}. ` +
                'Во время волны они едят энергию — при её нехватке турели не стреляют, а щит не восстанавливается.',
            });
          }
        }

        // Shield regen (only during active wave to create an energy conflict)
        if (baseHp.gt(0) && waveActive && shieldCount > 0 && shieldDef && shieldMaxHp.gt(0) && shieldHp.lt(shieldMaxHp) && dt > 0) {
          shieldEnergyNeedPerSecond = shieldDef.energyPerSecond.mul(shieldCount).mul(prestigeMult.energyConsumption);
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
            buffers = setBuf(buffers, baseKey, 'energy', cur.sub(energyConsumed));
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
            enemies.push(createEnemy());
            nextSpawnAt += SPAWN_INTERVAL_SECONDS.get() * 1000;
            if (nextSpawnAt > waveEndsAt) break;
          }
        }

        // Move enemies towards base; impact deals damage (only if base is alive)
        if (baseHp.gt(0) && enemies.length > 0) {
          const moved: Enemy[] = [];
          for (const enemy of enemies) {
            const distance = enemy.distance - enemy.speed * dt;
            if (distance <= 0) {
              let dmg = ENEMY_IMPACT_DAMAGE.dec();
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

        // Turrets fire if enemies exist (energy is only consumed while firing)
        if (turretCount > 0 && turretCombat && enemies.length > 0 && baseHp.gt(0)) {
          defenseEnergyNeedPerSecond = turretCombat.energyPerSecond.mul(turretCount).mul(prestigeMult.energyConsumption);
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
            buffers = setBuf(buffers, baseKey, 'energy', cur.sub(energyConsumed));
            if (energyConsumed.gt(0)) {
              energyConsumedTick = energyConsumedTick.add(energyConsumed);
              energyDrainCombatTurretsTick = energyDrainCombatTurretsTick.add(energyConsumed);
            }
            newResources.energy.amount = getBuf(buffers, baseKey, 'energy').min(stockCeiling(newResources.energy.amount, newResources.energy.max));

            // Apply Turret Overdrive multiplier to damage.
            // Турели получают обе политические ручки: damage — как любое оружие игрока,
            // defense — как оборонительное сооружение.
            let damage = turretCombat.dps
              .mul(combatMult)
              .mul(turretProximityMult)
              .mul(aegisTurretOverdriveMult)
              .mul(turretCount)
              .mul(dt)
              .mul(ratio)
              .mul(specials.damage)
              .mul(specials.defense);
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

            const raw = traits.dps.mul(dt).mul(D(factor));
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
            if (f > 0) {
              enemyPressurePerSecond = enemyPressurePerSecond.add(traits.dps.mul(D(f)));
            }
            enemyPressurePotentialPerSecond = enemyPressurePotentialPerSecond.add(traits.dps);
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

        nextCombat = {
          ...state.combat,
          baseHp,
          shieldMaxHp,
          shieldHp,
          enemies,
          nextWaveAt,
          waveEndsAt,
          nextSpawnAt,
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
      }

      // Expeditions completion
      let nextExpedition = state.expedition;
      let nextArtifacts = state.artifacts;
      if (state.expedition.active && now >= state.expedition.endsAt && state.expedition.reward) {
        const parts: string[] = [];
        for (const [k, v] of Object.entries(state.expedition.reward)) {
          const r = k as TradeResourceType;
          const amt = D(v);
          if (amt.lte(0)) continue;
          const cur = getBuf(buffers, baseKey, r);
          buffers = setBuf(buffers, baseKey, r, cur.add(amt));
          countOneOff(r, amt);
          parts.push(expeditionLootLine(r, amt, cur, newResources[r].max));
        }

        const bp = 1
          + (state.expedition.anomaly ? 1 : 0)
          + (state.expedition.reward.steel ? 1 : 0)
          + (Math.random() < 0.25 ? 1 : 0);
        if (bp > 0) {
          blueprints = blueprints.add(D(bp));
          parts.push(`чертежи: +${bp}`);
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
            parts.push(`Древний артефакт: ${ancient.name}`);
          }
        }

        nextExpedition = {
          ...state.expedition,
          active: false,
          endsAt: 0,
          reward: null,
          anomaly: false,
          lastReport: parts.length > 0
            ? `Экспедиция завершена${state.expedition.anomaly ? ' · Аномалия' : ''} · Добыча: ${parts.join(', ')}`
            : 'Экспедиция завершена · Добыча: нет',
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
      const currencyStep = generateCurrencies({
        currency: state.currency,
        tiles: state.grid.tiles,
        dt,
        energyEfficiency,
        autoSellCredits: autoSellCreditsEarned.add(orderCredits),
        researchMultipliers: {
          artifacts: artifactBonuses.researchSpeed,
          ascension: ascensionResearchMult,
          repeatable: repeatableBonuses.researchSpeedMultiplier,
          policies: policyEffects.research,
          culture: cultureEffects.researchSpeed,
          prestige: prestigeMult.research,
        },
        cultureResearchPerSecond: cultureResearchPerSecond(
          cultureCounts,
          state.culture.happiness.productivityMultiplier,
        ),
        policyCreditsPerSecond: policyEffects.creditsPerSecond,
        influenceMultiplier: specials.influence * prestigeMult.influence,
        activePolicies: state.politics.activePolicies,
        // Соседство, районы и политики по зданию для лабораторий, ферм и политцентров (у них нет `production`).
        proximityMultipliers: currencyProximityMultipliers(buildingsWithProximity, policyEffects.buildingTypeMultipliers),
      });
      let nextCurrency = currencyStep.currency;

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
      const newNotifications: Array<Omit<import('../core/gameTypes').Notification, 'id' | 'timestamp' | 'read'>> = [];
      // Оповещения об атаке на базу собраны выше, в боевом блоке (bigplan 39).
      if (baseWaveNotices.length > 0) newNotifications.push(...baseWaveNotices);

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
          message:
            depletedTiles.length === 1
              ? `${firstBuilding?.name ?? 'Добывающее здание'} на клетке ${first} разрушено: жила пуста. Снесите его, чтобы вернуть часть вложенного.`
              : `Выработано месторождений: ${depletedTiles.length}. Постройки на них разрушены — снесите их, чтобы вернуть часть вложенного.`,
        });
      }

      /*
       * Влияние съедено содержанием политик.
       *
       * ПОВЕДЕНИЕ НЕ МЕНЯЕТСЯ: политики остаются активными, как и было (в старом коде на
       * этом месте стояла заметка «политики надо будет отключить ниже», и это «ниже» так и
       * не появилось). Отключать их отсюда — заметная правка баланса, и делать её заодно с
       * выносом кода в модуль неправильно.
       *
       * Что меняется — игрок наконец узнаёт, почему влияние стоит на нуле. Не чаще раза в
       * минуту: тик идёт 20 раз в секунду, и без ограничения это была бы стена уведомлений.
       */
      if (currencyStep.influenceExhausted && now - lastInfluenceWarningAt > 60_000) {
        lastInfluenceWarningAt = now;
        newNotifications.push({
          type: 'warning',
          title: 'Влияние на нуле',
          message: 'Содержание активных политик съедает всё влияние. Отключите часть политик или постройте политические центры.',
        });
      }
      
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

          for (const key of platformCompleted) {
            const job = jobsCopy[key];
            delete jobsCopy[key];
            if (job.kind === 'upgrade' && job.targetLevel !== undefined) {
              platformLevels = { ...(platformLevels ?? {}), [key]: job.targetLevel };
            }
            newNotifications.push({
              type: 'success' as const,
              title: job.kind === 'build' ? 'Здание на платформе построено' : 'Улучшение на платформе завершено',
              message: buildingsMap.get(job.buildingId)?.name ?? job.buildingId,
            });
          }

          updatedPlatform = {
            ...updatedPlatform,
            grid: { ...updatedPlatform.grid, tileJobs: jobsCopy, tileLevels: platformLevels },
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
        });

        updatedPlatform.resources = platformTick.resources;
        updatedPlatform.status = platformTick.status;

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
            message: `«${platform.name}»: без энергии стоит зданий — ${platformTick.status.noPower}. Постройте на платформе электростанцию или снесите лишние заводы.`,
            platformId: platform.id,
          });
        }

        // Check if it's time to spawn new enemy
        if (galaxy && galaxy.enemyLevelRange && now >= platform.combat.nextWaveAt) {
          // Spawn a wave of enemies
          const numEnemies = Math.floor(Math.random() * 3) + 1; // 1-3 enemies
          const newEnemies = [...platform.combat.enemies];
          let hasBoss = false;
          
          for (let i = 0; i < numEnemies; i++) {
            const shouldSpawnBoss = Math.random() < (galaxy.bossChance || 0);
            const enemyLevel = Math.floor(Math.random() * (galaxy.enemyLevelRange[1] - galaxy.enemyLevelRange[0] + 1)) + galaxy.enemyLevelRange[0];
            
            let enemyType: string | null = null;
            
            if (shouldSpawnBoss) {
              enemyType = getBossForLevel(enemyLevel);
              if (enemyType) hasBoss = true;
            } else {
              const validEnemyTypes = galaxy.enemyTypes?.filter(type => ENEMY_DEFINITIONS[type as EnemyType]) || [];
              if (validEnemyTypes.length > 0) {
                enemyType = validEnemyTypes[Math.floor(Math.random() * validEnemyTypes.length)];
              }
            }
            
            if (enemyType) {
              const newEnemy = createPlatformEnemy(enemyType as EnemyType, enemyLevel);
              newEnemies.push(newEnemy);
            }
          }
          
          // Add notification about the attack
          if (newEnemies.length > platform.combat.enemies.length) {
            const enemyCount = newEnemies.length - platform.combat.enemies.length;
            const message = hasBoss 
              ? `⚠️ БОСС атакует платформу "${platform.name}"! Защищайтесь!`
              : `Обнаружено ${enemyCount} врагов у платформы "${platform.name}"`;
            
            nextCurrency = { ...nextCurrency }; // Will be updated below with notifications
            // Store notification to add later
            newNotifications.push({
              type: hasBoss ? 'warning' : 'attack',
              title: hasBoss ? '☠️ Босс атакует!' : '⚔️ Атака на платформу',
              message,
              platformId: platform.id,
            });
          }
          
          updatedPlatform = {
            ...updatedPlatform,
            combat: {
              ...updatedPlatform.combat,
              enemies: newEnemies,
              underAttack: true,
              // Та же политика «реже нападают» действует и на орбитальные платформы.
              nextWaveAt: now + 120000 * specials.waveInterval, // Next wave in 2 minutes
              shieldRegenPerSecond: updatedPlatform.combat.shieldRegenPerSecond || D(5),
              damagePerSecond: updatedPlatform.combat.damagePerSecond || D(0),
            },
          };
        }
        
        // Process combat if there are enemies
        if (updatedPlatform.combat.enemies.length > 0) {
          /*
           * Огонь обороны: турели платформы (паспортный DPS из каталога, а не бывшая
           * константа «10 за штуку») плюс приписанные к платформе корабли.
           */
          const assignedShips = state.fleet.ships.filter(s => s.assignedTo === platform.id && s.status !== 'repairing');
          const shipDamage = assignedShips.reduce((total, ship) => {
            return total.add(ship.dps);
          }, D(0));

          const totalDefenseDPS = platformDefenseDps(
            platformDefense,
            platformTick.status.energyEfficiency,
            shipDamage,
          );
          const damageDealt = totalDefenseDPS.mul(dt);
          
          // Calculate enemy damage to platform
          let totalEnemyDamage = D(0);
          const updatedEnemies = updatedPlatform.combat.enemies.map(enemy => {
            if (enemy.hp.lte(0)) return enemy;
            
            const enemyDPS = enemy.dps || D(10);
            totalEnemyDamage = totalEnemyDamage.add(enemyDPS.mul(dt));
            
            // Apply damage to enemy
            const enemyDamageTaken = damageDealt.div(updatedPlatform.combat.enemies.length); // Distribute damage
            return {
              ...enemy,
              hp: enemy.hp.sub(enemyDamageTaken).max(0),
            };
          });
          
          // Filter out dead enemies and grant loot
          const deadEnemies = updatedEnemies.filter(e => e.hp.lte(0));
          const aliveEnemies = updatedEnemies.filter(e => e.hp.gt(0));
          // Бой на платформе — такой же бой игрока: квест «уничтожьте врага» не должен
          // требовать, чтобы враг дошёл именно до базы.
          enemyKillsThisTick += deadEnemies.length;

          /*
           * Боссы живут только в бою на платформах (у врагов базы в типе нет isBoss). Это
           * единственная точка, где можно узнать, что убит именно босс, — поэтому достижение
           * «Охотник на боссов» без этого счётчика было недостижимо (bigplan.md, пункт 11).
           */
          bossKillsThisTick += deadEnemies.filter(e => e.isBoss).length;

          // Grant loot from dead enemies (will be added to currency below)
          deadEnemies.forEach(enemy => {
            if (enemy.loot) {
              nextCurrency = {
                ...nextCurrency,
                credits: nextCurrency.credits.add(enemy.loot.credits || D(0)),
              };
              
              if (enemy.loot.resources) {
                Object.entries(enemy.loot.resources).forEach(([resource, amount]) => {
                  const resType = resource as ResourceType;
                  if (newResources[resType]) {
                    newResources[resType] = {
                      ...newResources[resType],
                      amount: newResources[resType].amount.add(amount as any),
                    };
                  }
                });
              }
            }
          });
          
          // Щит → броня → корпус; бронепластины режут урон до щита (core/systems/platformDefense).
          const damaged = applyPlatformDamage(
            { shieldHp: updatedPlatform.shieldHp, armor: updatedPlatform.armor, hp: updatedPlatform.hp },
            totalEnemyDamage,
            platformDefense.damageTakenMultiplier,
          );
          const newShieldHp = damaged.shieldHp;
          const newArmor = damaged.armor;
          const newHp = damaged.hp;
          
          updatedPlatform = {
            ...updatedPlatform,
            hp: newHp,
            armor: newArmor,
            shieldHp: newShieldHp,
            combat: {
              ...updatedPlatform.combat,
              enemies: aliveEnemies,
              underAttack: aliveEnemies.length > 0,
              damagePerSecond: totalEnemyDamage.div(dt > 0 ? dt : 1),
              shieldRegenPerSecond: updatedPlatform.combat.shieldRegenPerSecond || D(5),
            },
          };
          
          // Check if platform is destroyed
          if (newHp.lte(0)) {
            newNotifications.push({
              type: 'warning',
              title: '💥 Платформа уничтожена',
              message: `Платформа "${platform.name}" была уничтожена врагами!`,
              platformId: platform.id,
            });
            
            // Mark for removal
            updatedPlatform = {
              ...updatedPlatform,
              _destroyed: true,
            } as any;
          }
        } else {
          // No enemies, regenerate shields
          const regenRate = D(updatedPlatform.combat.shieldRegenPerSecond || 5);
          const newShieldHp = D(updatedPlatform.shieldHp).add(regenRate.mul(dt)).min(D(updatedPlatform.shieldMaxHp));
          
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

      // Auto-transport resources from platforms to main station
      let nextGalaxies = { 
        ...state.galaxies,
        platforms: [...state.galaxies.platforms], // Create a new array copy for proper updates
        fuelReserve: D(state.galaxies.fuelReserve),
        // Уничтоженной — и пропавшей из старого сейва — платформы на экране быть не может (п. 146).
        activePlatformId: survivingPlatforms.some((p) => p.id === state.galaxies.activePlatformId)
          ? state.galaxies.activePlatformId
          : undefined,
      };
      
      /*
       * ТОПЛИВО АВТО-ТРАНСПОРТА (bigplan.md, пункт 45).
       *
       * Две правки к тому, что было. Во-первых, топливо теперь одно и то же у караванов и у
       * авто-транспорта — см. core/systems/transportFuel.ts. Во-вторых, остаток ведётся
       * НАРАСТАЮЩИМ итогом: раньше каждая платформа сверялась с `state.galaxies.fuelReserve`,
       * то есть со значением ДО списаний этого же тика, и десять платформ уводили резерв в
       * минус, продолжая возить бесплатно.
       */
      const fuelAtTickStart = {
        reserve: D(state.galaxies.fuelReserve),
        liquidFuel: getBuf(buffers, baseKey, 'liquid_fuel'),
        gasoline: getBuf(buffers, baseKey, 'gasoline'),
      };
      let transportFuel = fuelAtTickStart;
      let autoTransportStalled = false;

      const finalPlatforms = survivingPlatforms.map(platform => {
        const updatedPlatform = { ...platform };

        if (state.galaxies.autoTransportEnabled) {
          const transportCostPerPlatform = D(0.1); // 0.1 fuel per platform per second
          const transportCost = transportCostPerPlatform.mul(dt);
          const payment = payTransportFuel(transportFuel, transportCost);

          if (!payment.paid) {
            autoTransportStalled = true;
          } else {
            transportFuel = payment.next;
            // Transfer resources from platform to main base
            for (const r of Object.keys(newResources) as ResourceType[]) {
              /*
               * Энергия — не груз (bigplan.md, пункт 45). С тех пор как у платформы своя
               * энергосеть, авто-вывоз «всего подряд» откачивал бы её запас на базу и гасил
               * платформу ровно тем механизмом, который должен был ей помогать.
               */
              if (r === 'energy') continue;
              const platformAmount = updatedPlatform.resources[r]?.amount || D(0);

              if (platformAmount.gt(0)) {
                // Transfer 10% of platform resources per second (capped by base capacity)
                const transferRate = platformAmount.mul(0.1).mul(dt);
                const baseAmount = getBuf(buffers, baseKey, r);
                const baseCap = newResources[r].max;
                
                // Only transfer if base has space
                if (baseCap.lte(0) || baseAmount.lt(baseCap)) {
                  const spaceAvailable = baseCap.gt(0) ? baseCap.sub(baseAmount).max(D(0)) : transferRate;
                  const actualTransfer = transferRate.min(spaceAvailable).min(platformAmount);
                  
                  if (actualTransfer.gt(0)) {
                    // Remove from platform
                    updatedPlatform.resources[r] = {
                      ...updatedPlatform.resources[r]!,
                      amount: platformAmount.sub(actualTransfer),
                    };
                    
                    // Add to base buffer
                    buffers = setBuf(buffers, baseKey, r, baseAmount.add(actualTransfer));
                  }
                }
              }
            }
          }
        }

        return updatedPlatform;
      });

      /*
       * Раскладываем остатки обратно: резерв — в galaxies, физическое топливо — в буфер
       * базы (он и есть источник правды по складу, см. syncResourcesFromBase).
       */
      nextGalaxies = {
        ...nextGalaxies,
        platforms: finalPlatforms,
        fuelReserve: transportFuel.reserve,
      };

      if (!transportFuel.liquidFuel.eq(fuelAtTickStart.liquidFuel)) {
        buffers = setBuf(buffers, baseKey, 'liquid_fuel', transportFuel.liquidFuel);
      }
      if (!transportFuel.gasoline.eq(fuelAtTickStart.gasoline)) {
        buffers = setBuf(buffers, baseKey, 'gasoline', transportFuel.gasoline);
      }
      if (
        !transportFuel.liquidFuel.eq(fuelAtTickStart.liquidFuel) ||
        !transportFuel.gasoline.eq(fuelAtTickStart.gasoline)
      ) {
        newResources = syncResourcesFromBase(newResources, buffers);
      }

      /*
       * Топливо кончилось — авто-транспорт стоит. Молчать здесь нельзя: снаружи это выглядит
       * как «платформа перестала присылать ресурсы», и найти причину игроку негде.
       */
      if (autoTransportStalled && now - lastTransportFuelWarningAt > 120_000) {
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
        const lump = baseResearchPointsPerSecond(state.grid.tiles).mul(60).max(D(50));
        nextCurrency = {
          ...nextCurrency,
          researchPoints: nextCurrency.researchPoints.add(lump),
        };
        newNotifications.push({
          type: 'success',
          title: '🔬 Научный прорыв',
          message: `Исследователи наткнулись на неожиданный результат: +${lump.toFixed(0)} очков исследований.`,
        });
      }

      if (specials.freeTechChancePerSecond > 0 &&
          Math.random() < specials.freeTechChancePerSecond * dt) {
        // Кандидаты — только технологии с выполненными пререквизитами. Проверку по стоимости
        // обходим (в этом весь смысл «бесплатной» технологии), поэтому canResearchTechnology
        // зовём с бесконечными очками, а не дублируем его правила здесь.
        const candidates: string[] = [];
        for (const techId of Object.keys(TECHNOLOGIES)) {
          if (canResearchTechnology(techId as any, state.research.technologies, Number.POSITIVE_INFINITY)) {
            candidates.push(techId);
          }
        }
        if (candidates.length > 0) {
          const granted = candidates[Math.floor(Math.random() * candidates.length)];
          // Гранта в сторе нет: researchTechnology всегда списывает стоимость, поэтому
          // открываем технологию здесь, не трогая researchPoints.
          nextResearchTechnologies = { ...state.research.technologies, [granted]: true };
          newNotifications.push({
            type: 'success',
            title: '💡 Прорыв в лаборатории',
            message: `Технология «${TECHNOLOGIES[granted as keyof typeof TECHNOLOGIES]?.name ?? granted}» открыта бесплатно.`,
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
      let nextPollution = slowRuns.pollution.due
        ? stepPollution(state.pollution, {
            buildings: buildingsWithProximity,
            tiles: state.grid.tiles,
            tileEvolutionLevels: state.grid.tileEvolutionLevels,
            // Тот же множитель скорости, что у остальных производственных расчётов.
            dt: slowRuns.pollution.dt * (dtFacilities / (dt || 1)),
            autoRecycleWaste: policyEffects.specialEffects.has('auto_recycle_waste'),
            cultureWasteMultiplier: cultureEffects.pollutionReduction,
          })
        : state.pollution;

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

      for (let i = 0; runCaravans && i < updatedCaravans.length; i++) {
        const caravan = { ...updatedCaravans[i] };
        
        if (caravan.status === 'traveling') {
          // Update progress
          const elapsed = now - caravan.departureTime;
          const totalTime = caravan.arrivalTime - caravan.departureTime;
          caravan.progress = Math.min(1, elapsed / totalTime);
          
          // Check for random attacks
          if (Math.random() < caravan.riskLevel * dtLogistics * 0.1) { // 10% chance per second scaled by risk
            caravan.status = 'under_attack';
            caravan.underAttackBy = [
              createPlatformEnemy('pirate_raider', Math.floor(Math.random() * 10) + 5), // Random pirate level 5-15
            ];
            
            // Add notification
            newNotifications.push({
              type: 'attack',
              title: '🚨 Караван атакован!',
              message: `Караван ${caravan.id.slice(0, 8)} подвергся нападению пиратов!`,
            });
          }
          
          // Check if arrived
          if (now >= caravan.arrivalTime) {
            caravan.status = 'delivered';
            
            /*
             * Платформу могли удалить или уничтожить, пока караван был в пути (аудит 12.2026,
             * п. 152). Груз тогда пропадал целиком, а игра рапортовала об успешной доставке.
             * Теперь он возвращается на базу, а о потерях на полном складе говорится прямо.
             */
            const platformIndex = nextGalaxies.platforms.findIndex((p) => p.id === caravan.toId);
            const returned = caravan.toId !== 'main_base' && platformIndex === -1;
            const shortId = caravan.id.slice(0, 8);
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
                message: `Платформы, куда шёл караван ${shortId}, больше нет — груз выгружен на базе.`,
              });
            } else {
              // Успешная доставка: без этого счётчика достижение «Мастер караванов»
              // (100 доставок) было недостижимо — игра нигде их не считала.
              caravansDeliveredThisTick += 1;
              if (overflow.lte(0)) {
                newNotifications.push({
                  type: 'success',
                  title: '✅ Караван доставлен',
                  message: `Караван ${shortId} успешно прибыл в пункт назначения!`,
                });
              }
            }
            
            // Mark for removal
            caravansToRemove.push(caravan.id);
          }
        } else if (caravan.status === 'under_attack' && caravan.underAttackBy) {
          // Process combat
          const totalEnemyDps = caravan.underAttackBy.reduce((sum, enemy) => sum.add(enemy.dps), D(0));
          const damage = totalEnemyDps.mul(dtLogistics);
          
          // Caravan takes damage (reduce defense)
          caravan.defense = caravan.defense.sub(damage).max(D(0));
          
          // If defense reaches zero, caravan is destroyed
          if (caravan.defense.lte(0)) {
            caravan.status = 'destroyed';
            
            // Add failure notification
            newNotifications.push({
              type: 'warning',
              title: '💥 Караван уничтожен!',
              message: `Караван ${caravan.id.slice(0, 8)} был уничтожен пиратами. Груз потерян.`,
            });
            
            // Mark for removal
            caravansToRemove.push(caravan.id);
          } else {
            // Caravan fights back
            const caravanDps = caravan.defense.mul(0.5); // 50% of defense rating as DPS
            caravan.underAttackBy = caravan.underAttackBy.filter(enemy => {
              const enemyDamage = caravanDps.mul(dtLogistics);
              enemy.hp = enemy.hp.sub(enemyDamage);
              return enemy.hp.gt(0);
            });
            
            // If all enemies defeated, continue traveling
            if (caravan.underAttackBy.length === 0) {
              caravan.status = 'traveling';
              delete caravan.underAttackBy;
              
              // Add notification
              newNotifications.push({
                type: 'success',
                title: '⚔️ Атака отбита',
                message: `Караван ${caravan.id.slice(0, 8)} успешно отбил атаку и продолжает путь!`,
              });
            }
          }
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
      
      // Проверяем, пора ли генерировать новое событие
      if (nextRandomEvents.eventsEnabled && now >= nextRandomEvents.nextEventAt) {
        // Создаем временное состояние для проверки условий
        const tempState: GameState = {
          ...state,
          resources: newResources,
          grid: { ...state.grid, buffers },
          currency: nextCurrency,
          galaxies: nextGalaxies,
        };
        
        const newEvent = generateRandomEvent(tempState);
        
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
          const stateWithEffects = applyEventEffects(tempState, newEvent);
          
          // Копируем обновленные ресурсы и валюту
          newResources = { ...stateWithEffects.resources };
          buffers = stateWithEffects.grid.buffers;
          // Буферы пришли из другого состояния: владение сброшено.
          bufferAccess.rebind();
          nextCurrency = { ...stateWithEffects.currency };
          
          nextRandomEvents = {
            ...nextRandomEvents,
            eventHistory: [
              {
                type: newEvent.type,
                timestamp: Date.now(),
                title: newEvent.title,
              },
              ...nextRandomEvents.eventHistory,
            ].slice(0, 20),
            nextEventAt: now + adjustedInterval,
          };
          
          // Тон уведомления: список «вредных» событий объявлен в randomEventSchedule.
          newNotifications.push({
            type: eventNotificationType(newEvent.type),
            title: newEvent.title,
            message: newEvent.description,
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
            message: `${megastructure.name} завершена и активна!`,
          });
        }
      });
      
      // Новая ссылка — только когда мегаструктура реально достроилась.
      if (completedMegastructures.length > 0) {
        nextMegastructures = {
          ...nextMegastructures,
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
      let nextFleet = state.fleet;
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
          });
        }
        nextFleet = {
          ...state.fleet,
          ships: [...state.fleet.ships, ...builtShips],
          buildQueue: shipSplit.pending as Job[],
        };
        shipsBuiltThisTick = builtShips.length;
      }
      // Платформа погибла — её корабли свободны (аудит 12.2026, п. 146).
      const freeShips = releaseOrphanShips(nextFleet.ships, survivingPlatforms);
      if (freeShips !== nextFleet.ships) nextFleet = { ...nextFleet, ships: freeShips };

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
              .add(energyDrainBuildingsLegacyTick)
              .add(energyDrainBuildingsConsumptionTick)
              .add(energyDrainCombatShieldTick)
              .add(energyDrainCombatTurretsTick);
            const otherDrain = energyConsumedTick.sub(drainsSum);

            const topLegacy = Object.entries(energyLegacyByBuilding)
              .sort((a, b) => Number(b[1].toString()) - Number(a[1].toString()))
              .slice(0, 10)
              .map(([id, amt]) => ({ buildingId: id, energy: amt.toString() }));

            const topConsumption = Object.entries(energyConsumptionByBuilding)
              .sort((a, b) => Number(b[1].toString()) - Number(a[1].toString()))
              .slice(0, 10)
              .map(([id, amt]) => ({ buildingId: id, energy: amt.toString() }));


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
                  buildingsLegacy: energyDrainBuildingsLegacyTick.toString(),
                  buildingsConsumption: energyDrainBuildingsConsumptionTick.toString(),
                  combatShield: energyDrainCombatShieldTick.toString(),
                  combatTurrets: energyDrainCombatTurretsTick.toString(),
                  other: otherDrain.toString(),
                },
                topBuildings: {
                  legacy: topLegacy,
                  consumptionEnergy: topConsumption,
                },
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
      
      // Применяем эффекты активных мегаструктур
      Object.entries(nextMegastructures.built).forEach(([id, info]) => {
        if (!info.active) return;
        
        const megastructure = MEGASTRUCTURES[id as MegastructureId];
        if (!megastructure) return;
        
        // Энергия
        if (megastructure.effects.energyProduction) {
          totalEnergyProduction = totalEnergyProduction.add(megastructure.effects.energyProduction);
        }
        
        // Влияние
        if (megastructure.effects.influenceBonus) {
          nextCurrency = {
            ...nextCurrency,
            influence: nextCurrency.influence.add(D(megastructure.effects.influenceBonus).mul(dt)),
          };
        }
        
        // Бонус к производству применяется через multiplier (будет учтен в game loop)
        // Бонус к исследованиям применяется к начислению RP
      });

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
          cultureDef.culturePerSecond.mul(building.count).mul(dtCulture).mul(happinessMult)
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
        cleanEnergyRatio: 0.5, // TODO: Calculate from actual energy sources
        credits: nextCurrency.credits,
        creditsPerSecond: D_ZERO, // TODO: Calculate actual credits/sec
        isInDebt: nextCurrency.credits.lt(0),
        isUnderAttack: nextCombat.enemies.length > 0,
        recentDamage: nextCombat.baseHp.lt(nextCombat.baseMaxHp.mul(0.9)),
        enemyCount: nextCombat.enemies.length,
        overclockActive: false, // TODO: Check overclock mode
        economyModeActive: false, // TODO: Check economy mode
        overclockBuildings: 0,
        totalBuildings: buildingsWithProximity.reduce((sum, b) => sum + b.count, 0),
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
        for (const step of availableScenarioSteps(chapterPrestigeOf(state))) {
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
      const statsDelta =
        enemyKillsThisTick + bossKillsThisTick + attacksDefendedThisTick + caravansDeliveredThisTick;
      const nextStats = statsDelta > 0
        ? {
            ...state.stats,
            enemiesKilled: state.stats.enemiesKilled + enemyKillsThisTick,
            bossKills: state.stats.bossKills + bossKillsThisTick,
            attacksDefended: state.stats.attacksDefended + attacksDefendedThisTick,
            caravansDelivered: state.stats.caravansDelivered + caravansDeliveredThisTick,
          }
        : state.stats;

      if (newNotifications.length > 0) {
        const addedNotifications = newNotifications.map(notif => ({
          ...notif,
          id: `notif_${now}_${Math.random().toString(36).slice(2, 11)}`,
          timestamp: now,
          read: false,
        } as import('../core/gameTypes').Notification));

        nextGalaxies = {
          ...nextGalaxies,
          notifications: [...addedNotifications, ...nextGalaxies.notifications].slice(0, 50),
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
        quantumNet: state.quantumNet,
        galaxies: nextGalaxies,
        // И загрязнение — только когда подсистема отработала и что-то изменила.
        ...(nextPollution !== state.pollution ? { pollution: nextPollution } : {}),
        // Караваны — только когда прогон реально был (bigplan.md, пункт 22).
        ...(nextIntergalacticLogistics !== state.intergalacticLogistics
          ? { intergalacticLogistics: nextIntergalacticLogistics }
          : {}),
        ...(nextRandomEvents !== state.randomEvents ? { randomEvents: nextRandomEvents } : {}),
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
        // Пик производства забега — только когда вырос (см. runPeak.ts).
        ...(nextPrestige !== state.prestige ? { prestige: nextPrestige } : {}),
        lastTick: now,
        // Use theoretical capacity so UI shows consistent values with analytics
        // (totalEnergyProduction/Consumption already include building levels and evolution)
        energyProduction: totalEnergyProduction,
        energyConsumption: totalEnergyConsumption,
        energyDemonRent: dt > 0 ? energyDrainDemonsRentTick.div(dt) : D_ZERO,
        energyEfficiency,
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
  getSavesList: async () => {
    try {
      if (!isAuthenticated()) return { ok: false, error: 'NO_USER' };
      
      // Слот — свой: текущий на сервере мог сменить соседняя вкладка, а по этому списку удаляют.
      const { slotId } = getSaveSession();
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

  // Загрузить конкретное сохранение
  loadGameFromSave: async (saveId: number) => {
    console.log('🔄 Загрузка сохранения ID:', saveId);
    try {
      if (!isAuthenticated()) {
        console.error('❌ Пользователь не авторизован');
        return { ok: false, error: 'NO_USER' };
      }

      // Как в loadGame: сейв восстанавливается по каталогу и числам с правками администратора.
      // Ждём ДО запроса, чтобы между ответом сервера и применением сейва не было паузы.
      await whenTuningReady(TUNING_WAIT_MS);

      console.log('📡 Запрос к серверу...');
      const response = await fetch(`/api/saves/${saveId}`, {
        headers: getAuthHeaders(),
      });

      console.log('📦 Ответ получен, статус:', response.status);
      const result = await response.json();
      if (!result.ok) {
        console.error('❌ Ошибка от сервера:', result.error);
        return { ok: false, error: result.error };
      }

      console.log('✅ Данные получены, начинаем применение...');
      const save = result.save.data;
      /*
       * Та же функция, что и в loadGame (аудит 12.2026, п. 6, 124, 125). Своя копия разбора
       * держалась здесь отдельно и отстала: загрязнение ложилось в состояние строками, и первый
       * же шаг падал — игра замирала. А чего копия не знала (задания, контракты, карта дня),
       * то оставалось от партии, открытой до загрузки.
       *
       * Офлайн-добычу ручная загрузка не начисляет: иначе за одно и то же отсутствие платили бы
       * столько раз, сколько раз открыли сейв.
       */
      applyLoadedSave(save);
      // Строку сейва не меняем: копия остаётся нетронутой, пишем по-прежнему в рабочую строку
      // слота — её ведёт openSaveCopy (features/saveActions).

      console.log('🎉 Загрузка полностью завершена!');
      return { ok: true };
    } catch (e) {
      console.error('💥 КРИТИЧЕСКАЯ ОШИБКА при загрузке:', e);
      console.error('Stack trace:', (e as Error).stack);
      return { ok: false, error: String(e) };
    }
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
    const found = await fetchSlotSave({
      expectSlotId: before.loaded ? before.slotId : null,
      clientVersion: SAVE_VERSION,
    });
    if (found.kind === 'failed') return { ok: false, error: found.error };

    if (found.kind === 'empty') {
      // Быстрая загрузка (F9) в партии, которую ещё не записали: раньше она начинала игру заново.
      if (before.loaded) return { ok: false, error: 'NO_SAVES_FOR_SLOT' };
      // Новая партия тоже по правкам: стартовые кредиты, каталог, прочность базы.
      await tuningReady;
      get().resetGame();
      noteWorkingRow({ slotId: found.slotId, saveId: null, revision: null });
      markSaveLoaded();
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
      applyLoadedSave(save);

      /*
       * ОФЛАЙН-ДОБЫЧА (см. core/systems/offlineProgress.ts).
       *
       * Считается ЗДЕСЬ, а не в tick: точка отсчёта — savedAt сейва, и она известна ровно
       * в момент загрузки. lastTick для этого не годится — строкой выше он переставлен на
       * Date.now(), иначе первый же тик прогнал бы всю ночь одним шагом dt.
       *
       * Ставки берём из УЖЕ загруженного состояния (resources[*].production), а не из
       * сырого payload: сейв может быть старым, а расчёт вместимости после загрузки —
       * свежим, и обрезка по свободному месту должна идти по реальным складам.
       *
       * loadGameFromSave намеренно ничего не начисляет: ручная загрузка старого сейва
       * платила бы за одно и то же отсутствие столько раз, сколько его открыли.
       */
      const savedAt = Number(save?.savedAt ?? save?.lastTick ?? 0);
      /*
       * Чужой отчёт до этой точки не доживает: он посчитан по ставкам ПРЕДЫДУЩЕГО слота, и
       * «Забрать» после смены слота начислило бы его в новую базу.
       */
      if (get().offlineMining) set({ offlineMining: null });

      // База в памяти настоящая — только теперь вкладке можно писать.
      noteWorkingRow(found);
      markSaveLoaded();
      try {
        get().creditOfflineMining(savedAt);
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
      patchSaveSession({ loaded: false, saveId: null, revision: null });
      // Не открылся локальный снимок — выбрасываем его: «Повторить» возьмёт версию с сервера.
      if (found.fromSnapshot) dropSnapshot(before.userId, found.slotId);
      if (openBase && before.userId !== null && before.slotId !== null) {
        const { userId, slotId, saveId, revision } = before;
        writeSnapshot({ v: 1, userId, slotId, saveId, revision, writerId: getWriterId(), takenAt: Date.now(), data: openBase });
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
      const block = galaxyUnlockBlock(galaxyId, {
        unlockedGalaxies: state.galaxies.unlockedGalaxies,
        technologies: state.research.technologies,
        credits: state.currency.credits,
        influence: state.currency.influence,
      });
      if (block) return state;
      const cost = galaxyUnlockCost(galaxyId);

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
      
      // Cost requirements
      const cost = {
        credits: D(50000),
        influence: D(1000),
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
        maxHp: D(1000),
        hp: D(1000),
        armor: D(200),
        maxArmor: D(200),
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
          nextWaveAt: Date.now() + 120000, // First wave in 2 minutes
          enemies: [],
          damagePerSecond: D(0),
          shieldRegenPerSecond: D(5),
          turretCount: 0,
          radarCount: 0,
        },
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
      
      // Calculate cost based on level
      const baseCosts: Record<string, number> = {
        defense: 10000,
        mining: 15000,
        storage: 8000,
      };
      const base = baseCosts[upgradeType] || 10000;
      const cost = D(Math.floor(base * Math.pow(1.5, currentLevel)));
      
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
      const ships = releaseOrphanShips(state.fleet.ships, platforms);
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
      
      const updatedShip = {
        ...state.fleet.ships[shipIndex],
        assignedTo: targetId,
        status: 'defending' as const,
      };
      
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
      
      // Ремонт стоит 20% постройки.
      const purse = payFromBase(purseOf(state), scalePrice(SHIP_DEFINITIONS[ship.type].buildCost, 0.2));
      if (!purse) return state;

      // Repair ship to full HP
      const updatedShip = {
        ...ship,
        hp: ship.maxHp,
        status: 'idle' as const,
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

  // Combat Functions
  spawnPlatformEnemy: (platformId: string) => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) return state;
      
      const platform = state.galaxies.platforms[platformIndex];
      const galaxy = GALAXIES[platform.galaxyId];
      if (!galaxy || !galaxy.enemyLevelRange) return state;
      
      // Check if should spawn boss
      const shouldSpawnBoss = Math.random() < (galaxy.bossChance || 0);
      const enemyLevel = Math.floor(Math.random() * (galaxy.enemyLevelRange[1] - galaxy.enemyLevelRange[0] + 1)) + galaxy.enemyLevelRange[0];
      
      let enemyType: string | null = null;
      
      if (shouldSpawnBoss) {
        enemyType = getBossForLevel(enemyLevel);
      } else {
        const validEnemyTypes = galaxy.enemyTypes?.filter(type => ENEMY_DEFINITIONS[type as EnemyType]) || [];
        if (validEnemyTypes.length > 0) {
          enemyType = validEnemyTypes[Math.floor(Math.random() * validEnemyTypes.length)];
        }
      }
      
      if (!enemyType) return state;
      
      const newEnemy = createPlatformEnemy(enemyType as EnemyType, enemyLevel);
      
      const updatedPlatforms = [...state.galaxies.platforms];
      updatedPlatforms[platformIndex] = {
        ...platform,
        combat: {
          ...platform.combat,
          enemies: [...platform.combat.enemies, newEnemy],
          underAttack: true,
        },
      };
      
      return {
        galaxies: {
          ...state.galaxies,
          platforms: updatedPlatforms,
        },
      };
    });
  },

  processPlatformCombat: (platformId: string, dt: number) => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) return state;
      
      const platform = state.galaxies.platforms[platformIndex];
      if (platform.combat.enemies.length === 0) {
        // No enemies, regenerate shields
        const newShieldHp = platform.shieldHp.add(platform.combat.shieldRegenPerSecond.mul(dt)).min(platform.shieldMaxHp);
        
        const updatedPlatforms = [...state.galaxies.platforms];
        updatedPlatforms[platformIndex] = {
          ...platform,
          shieldHp: newShieldHp,
          combat: {
            ...platform.combat,
            underAttack: false,
          },
        };
        
        return {
          galaxies: {
            ...state.galaxies,
            platforms: updatedPlatforms,
          },
        };
      }
      
      /*
       * Огонь обороны считаем тем же модулем, что и тик: две реализации боя уже разъезжались
       * (здесь была константа «10 DPS за турель», в тике — она же, но по счётчику, который
       * никто не заполнял).
       */
      const defense = computePlatformDefense({
        tiles: platform.grid.tiles,
        tileJobs: platform.grid.tileJobs,
        tileDisabled: platform.grid.tileDisabled,
        buildingsById: new Map(state.buildings.map((b) => [b.id, b])),
      });
      const assignedShips = state.fleet.ships.filter(s => s.assignedTo === platformId && s.status !== 'repairing');
      const shipDamage = assignedShips.reduce((total, ship) => {
        return total.add(ship.dps);
      }, D(0));

      // `status` считается тиком и в сейв не пишется: до первого шага честнее считать, что
      // энергия есть, чем молча обнулить оборону сразу после загрузки.
      const totalDefenseDPS = platformDefenseDps(
        defense,
        platform.status?.energyEfficiency ?? 1,
        shipDamage,
      );
      const damageDealt = totalDefenseDPS.mul(dt);
      
      // Calculate enemy damage to platform
      let totalEnemyDamage = D(0);
      const updatedEnemies = platform.combat.enemies.map(enemy => {
        if (enemy.hp.lte(0)) return enemy;
        
        const enemyDPS = enemy.dps || D(10);
        totalEnemyDamage = totalEnemyDamage.add(enemyDPS.mul(dt));
        
        // Apply damage to enemy
        const enemyDamageTaken = damageDealt.div(platform.combat.enemies.length); // Distribute damage
        return {
          ...enemy,
          hp: enemy.hp.sub(enemyDamageTaken).max(0),
        };
      });
      
      // Filter out dead enemies and grant loot
      const deadEnemies = updatedEnemies.filter(e => e.hp.lte(0));
      const aliveEnemies = updatedEnemies.filter(e => e.hp.gt(0));
      
      const newCurrency = { ...state.currency };
      const newResources = { ...state.resources };
      
      // Grant loot from dead enemies
      deadEnemies.forEach(enemy => {
        if (enemy.loot) {
          newCurrency.credits = newCurrency.credits.add(enemy.loot.credits || D(0));
          
          if (enemy.loot.resources) {
            Object.entries(enemy.loot.resources).forEach(([resource, amount]) => {
              const resType = resource as import('../core/gameTypes').ResourceType;
              if (newResources[resType]) {
                newResources[resType] = {
                  ...newResources[resType],
                  amount: newResources[resType].amount.add(amount as any),
                };
              }
            });
          }
        }
      });
      
      // Щит → броня → корпус; бронепластины режут урон до щита (core/systems/platformDefense).
      const damaged = applyPlatformDamage(
        { shieldHp: platform.shieldHp, armor: platform.armor, hp: platform.hp },
        totalEnemyDamage,
        defense.damageTakenMultiplier,
      );
      const newShieldHp = damaged.shieldHp;
      const newArmor = damaged.armor;
      const newHp = damaged.hp;
      
      const updatedPlatforms = [...state.galaxies.platforms];
      updatedPlatforms[platformIndex] = {
        ...platform,
        hp: newHp,
        armor: newArmor,
        shieldHp: newShieldHp,
        combat: {
          ...platform.combat,
          enemies: aliveEnemies,
          underAttack: aliveEnemies.length > 0,
          damagePerSecond: totalEnemyDamage.div(dt),
        },
      };
      
      return {
        currency: newCurrency,
        resources: newResources,
        galaxies: {
          ...state.galaxies,
          platforms: updatedPlatforms,
        },
      };
    });
  },

  updatePlatformDefenses: (platformId: string) => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) return state;
      
      const platform = state.galaxies.platforms[platformIndex];

      /*
       * Считаем по КЛЕТКАМ платформы, а не по `platform.buildings`: этот массив пустой у
       * каждой платформы — постройка на платформенной сетке в него никогда не писала, и
       * потому вся оборона платформы много версий подряд была нулевой (см. platformDefense).
       * Тик пересчитывает то же самое каждым шагом, так что это действие нужно только тем,
       * кто хочет обновить показания немедленно.
       */
      const defense = computePlatformDefense({
        tiles: platform.grid.tiles,
        tileJobs: platform.grid.tileJobs,
        tileDisabled: platform.grid.tileDisabled,
        buildingsById: new Map(state.buildings.map((b) => [b.id, b])),
      });

      const updatedPlatforms = [...state.galaxies.platforms];
      updatedPlatforms[platformIndex] = {
        ...platform,
        combat: {
          ...platform.combat,
          turretCount: defense.turretCount,
          radarCount: defense.radarCount,
          shieldRegenPerSecond: defense.shieldRegenPerSecond,
        },
      };
      
      return {
        galaxies: {
          ...state.galaxies,
          platforms: updatedPlatforms,
        },
      };
    });
  },

  repairPlatform: (platformId: string, repairType: 'hull' | 'armor' | 'shield' | 'all') => {
    set((state) => {
      const platformIndex = state.galaxies.platforms.findIndex(p => p.id === platformId);
      if (platformIndex === -1) return state;
      
      const platform = state.galaxies.platforms[platformIndex];
      
      // Ensure all values are Decimal
      const hp = D(platform.hp);
      const maxHp = D(platform.maxHp);
      const armor = D(platform.armor);
      const maxArmor = D(platform.maxArmor);
      const shieldHp = D(platform.shieldHp);
      const shieldMaxHp = D(platform.shieldMaxHp);
      
      // Calculate repair costs and amounts
      let totalCost = D(0);
      let newHp = hp;
      let newArmor = armor;
      let newShieldHp = shieldHp;
      
      if (repairType === 'hull' || repairType === 'all') {
        const hullDamage = maxHp.sub(hp);
        if (hullDamage.gt(0)) {
          const hullRepairCost = hullDamage.mul(10); // 10 credits per HP
          totalCost = totalCost.add(hullRepairCost);
          newHp = maxHp;
        }
      }
      
      if (repairType === 'armor' || repairType === 'all') {
        const armorDamage = maxArmor.sub(armor);
        if (armorDamage.gt(0)) {
          const armorRepairCost = armorDamage.mul(5); // 5 credits per armor point
          totalCost = totalCost.add(armorRepairCost);
          newArmor = maxArmor;
        }
      }
      
      if (repairType === 'shield' || repairType === 'all') {
        const shieldDamage = shieldMaxHp.sub(shieldHp);
        if (shieldDamage.gt(0)) {
          const shieldRepairCost = shieldDamage.mul(3); // 3 credits per shield HP
          totalCost = totalCost.add(shieldRepairCost);
          newShieldHp = shieldMaxHp;
        }
      }
      
      // Check if player has enough credits
      if (state.currency.credits.lt(totalCost)) {
        console.warn('Not enough credits to repair platform');
        return state;
      }
      
      const updatedPlatforms = [...state.galaxies.platforms];
      updatedPlatforms[platformIndex] = {
        ...platform,
        hp: newHp,
        armor: newArmor,
        shieldHp: newShieldHp,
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
      const pending = await fetchPendingGrants();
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

        const summary = freshlyApplied
          .map((g) => describeGrant(parseGrantDeltas(g.deltas), grantOutcomes.get(g.grantId)!, resourceLabel))
          .filter(Boolean)
          .join(' ');
        const lossy = freshlyApplied.some((g) => grantOutcomes.get(g.grantId)!.clamped.length > 0);
        get().addNotification({
          type: lossy ? 'warning' : 'success',
          title: 'Изменение от администратора',
          message: summary || 'Администратор проверил ваши запасы: менять было нечего.',
        });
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
   * Посчитать офлайн-добычу за отрезок [since, сейчас] и показать отчёт.
   *
   * Двух вызывающих: `loadGame` (точка отсчёта — savedAt сейва) и игровой цикл, когда игрок
   * возвращается к свёрнутой вкладке (точка отсчёта — момент, с которого база не считалась).
   * Раньше расчёт жил прямо в loadGame, и офлайн существовал ТОЛЬКО для перезагрузки страницы.
   *
   * Ставки берутся из ТЕКУЩЕГО состояния (resources[*].production): в loadGame это ставки
   * только что загруженного сейва, при возвращении — ставки, замороженные на момент ухода
   * (тик их не трогал, потому что не шёл). Вместимость складов тоже текущая, и обрезка по
   * свободному месту идёт по реальным складам, а не по тем, что были при записи сейва.
   */
  creditOfflineMining: (since: number) => {
    const state = get();
    /*
     * Непрочитанный отчёт не перетираем: игрок уже увидел сумму, и подмена её другой была бы
     * молчаливой потерей. Уход со страницы этот случай закрывает — игровой цикл забирает
     * висящий отчёт за игрока, как это делает крестик в окне.
     */
    if (state.offlineMining) return;

    /*
     * Демон «Ночная смена» читается из состояния НА МОМЕНТ РАСЧЁТА: важно, был ли он включён,
     * когда база стояла, а не включён ли он сейчас. Плату он берёт из офлайн-энергии внутри
     * computeOfflineMining — см. её шапку.
     */
    const nightShiftOn = state.demons.active.night_shift;
    const report = computeOfflineMining({
      resources: state.resources,
      savedAt: since,
      now: Date.now(),
      ...(nightShiftOn
        ? {
            nightShift: {
              rentPerSecond: DEMON_BALANCE.NIGHT_SHIFT_ENERGY_PER_SECOND,
              boostedEfficiency: DEMON_BALANCE.NIGHT_SHIFT_EFFICIENCY,
            },
          }
        : {}),
    });

    if (!report) return;
    console.log(`⛏️ Офлайн-добыча: ${report.gains.length} ресурсов за ${report.creditedSeconds} с`);
    set({ offlineMining: report });
  },

  /**
   * Выдать офлайн-добычу (см. core/systems/offlineProgress.ts).
   *
   * Ресурсы прибавляются В БАЗОВЫЙ БУФЕР, а не только в resources[*].amount: ближайший же
   * тик перетирает amount значением из буфера (syncResourcesFromBase), и «начисление»
   * только в витрину исчезло бы через 50 мс — ровно та же ловушка, что у админской выдачи.
   *
   * Отчёт очищается ПЕРЕД выдачей — точнее, в том же set(), — поэтому двойной клик по
   * кнопке не начислит дважды.
   */
  claimOfflineMining: () => {
    const report = get().offlineMining;
    if (!report || report.gains.length === 0) {
      set((s) => (s.offlineMining ? { offlineMining: null } : s));
      return;
    }

    set((state) => {
      let buffers = state.grid.buffers;
      const nextResources = { ...state.resources };

      for (const gain of report.gains) {
        const res = nextResources[gain.resource];
        if (!res) continue;
        const cur = getBuf(buffers, 'base', gain.resource);
        /*
         * Ограничение по вместимости повторяется здесь, хотя отчёт уже обрезан: между
         * загрузкой и нажатием «Забрать» идёт обычная игра, и склад мог успеть заполниться.
         * Без потолка начисление ушло бы за потолок и было бы срезано clamp-ом позже —
         * то есть тихо, уже после того как игрок увидел сумму.
         */
        const next = cur.add(gain.amount).max(D(0)).min(stockCeiling(cur, res.max));
        buffers = setBuf(buffers, 'base', gain.resource, next);
        nextResources[gain.resource] = { ...res, amount: next };
      }

      return {
        resources: nextResources,
        grid: { ...state.grid, buffers },
        offlineMining: null,
      };
    });

    /*
     * Сразу же фиксируем результат на сервере. savedAt свежего сейва — это и есть точка
     * отсчёта следующего офлайна: без записи игрок, перезагрузивший страницу до ближайшего
     * автосейва, получил бы ту же добычу второй раз.
     */
    void get()
      .saveGame()
      .catch((e: unknown) => console.warn('[offline] не удалось сохранить после выдачи', e));
  },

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
    if (!selection && obsolete.length === 0 && fragments.length === 0) return;

    set((s) => {
      const said = { ...s.icarus.said };
      for (const line of obsolete) said[line.id] = nowMs;

      let log = s.icarus.log;
      let lastSpokeAt = s.icarus.lastSpokeAt;
      if (selection) {
        const text = selection.line.dynamicText?.(s) ?? selection.line.text;
        said[selection.line.id] = nowMs;
        // Лог обрезается: сейв слота и так пишется целиком при каждом автосохранении.
        log = [...s.icarus.log, { id: selection.line.id, text, at: nowMs }].slice(-ICARUS_LOG_LIMIT);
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

  markDailySubmitted: (score) => {
    set((s) => (s.daily.submittedScore !== null ? s : { daily: { ...s.daily, submittedScore: score } }));
  },

  dismissScenario: () => {
    /*
     * «Не нужно» = «открыть всё сразу» (Scens/19, этап 1.3): в первом забеге разделы открывает
     * цепочка, и закрыть её, не открыв разделы, значило бы запереть игрока в интерфейсе из трёх
     * кнопок. Сама цепочка при этом продолжает двигаться в тике — просто без панели.
     */
    set((s) =>
      s.scenario.dismissed && s.scenario.unlockedAll
        ? s
        : { scenario: { ...s.scenario, dismissed: true, unlockedAll: true } },
    );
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
          if (next.includes(id as ResourceType)) continue;
          next.push(id as ResourceType);
        }
        // Энергия — единственный ресурс, нужный всегда: без неё не читается ни один дефицит.
        if (!next.includes('energy')) next.unshift('energy');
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
      
      // Keep only last 50 notifications
      const notifications = [newNotification, ...state.galaxies.notifications].slice(0, 50);
      
      return {
        galaxies: {
          ...state.galaxies,
          notifications,
        },
      };
    });
  },

  markNotificationRead: (notificationId: string) => {
    set((state) => {
      const notifications = state.galaxies.notifications.map(n =>
        n.id === notificationId ? { ...n, read: true } : n
      );
      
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
      const baseTime = fromGalaxyId === toGalaxyId ? 30 : 180; // 30s same galaxy, 3min different
      const speedMultiplier = 1 / (1 + intergalacticLogistics.upgrades.speed * 0.2); // -20% per level
      const travelTime = baseTime * speedMultiplier;
      
      // Calculate fuel cost
      let totalCargo = D(0);
      Object.values(resources).forEach(amount => {
        if (amount) totalCargo = totalCargo.plus(amount);
      });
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
      
      // Calculate risk level
      const fromGalaxy = Object.values(GALAXIES).find(g => g.id === fromGalaxyId);
      const toGalaxy = Object.values(GALAXIES).find(g => g.id === toGalaxyId);
      const dangerMap: Record<import('../core/gameTypes').GalaxyDangerLevel, number> = { very_low: 0.05, low: 0.1, medium: 0.2, high: 0.35, very_high: 0.5, extreme: 0.7 };
      const avgDanger = ((dangerMap[fromGalaxy?.dangerLevel || 'low'] || 0.1) + 
                         (dangerMap[toGalaxy?.dangerLevel || 'low'] || 0.1)) / 2;
      
      // Create new caravan
      const now = Date.now();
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
        riskLevel: avgDanger,
        defense: D(10 + intergalacticLogistics.upgrades.defense * 5),
      };
      
      return {
        ...state,
        resources: syncResourcesFromBase({ ...state.resources }, nextBuffers),
        grid: { ...state.grid, buffers: nextBuffers },
        galaxies: newGalaxies,
        intergalacticLogistics: {
          ...intergalacticLogistics,
          caravans: [...intergalacticLogistics.caravans, newCaravan],
        },
      };
    });
  },

  upgradeCaravanSystem: (upgradeType) => {
    set((state) => {
      const { intergalacticLogistics, currency } = state;
      const currentLevel = intergalacticLogistics.upgrades[upgradeType];
      
      // Cost increases exponentially
      const baseCost = { speed: 1000, capacity: 800, defense: 1200 };
      const cost = D(baseCost[upgradeType]).mul(Math.pow(1.5, currentLevel));
      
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
    set((state) => queueUpgrade(state, coord, 1));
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

      // Возвращается доля цены последнего улучшения — с предыдущего уровня на нынешний.
      const purse = refundToBase(
        purseOf(state),
        scalePrice(upgradePrice(building, level - 1), DOWNGRADE_REFUND_RATE.get()),
      );
      const tileLevels = { ...(grid.tileLevels ?? {}), [k]: level - 1 };
      const baseLevels = kind === 'base' ? tileLevels : (state.grid.tileLevels ?? {});
      const capsMult = baseCapsMultiplier(state);

      return {
        // ФАЗА 8.5: пониженный склад держит меньше — вместимость пересчитываем сразу.
        resources: recomputeCaps(purse.resources, state.buildings, capsMult, baseLevels, state.grid.tiles),
        currency: { ...state.currency, credits: purse.credits },
        ...patchActiveGrid(state, target, { tileLevels }, purse.buffers),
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
    // Политик в новой партии нет, а множитель аккумуляторов живёт рядом со стором.
    setPolicyEnergyStorageMult(1);

    /*
     * Финансы живут в отдельном сторе, и resetGame их не трогал — новая игра начиналась
     * с кредитами, долгом и портфелем предыдущей партии.
     */
    resetFinanceState();

    // Каталог и стартовые числа — с правками администратора: loadGame ждёт их до сброса.
    const catalog = getTunedBuildingCatalog();
    const capsMult = computeCapsMultiplier(INITIAL_RESEARCH.levels, INITIAL_META.qubits);
    let resources = recomputeCaps({ ...INITIAL_RESOURCES }, catalog, capsMult, {}, {});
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
        nextWaveAt: now + FIRST_WAVE_DELAY_SECONDS.get() * 1000,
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
      quantumNet: INITIAL_QUANTUM_NET,
      politics: INITIAL_POLITICS,
      galaxies: INITIAL_GALAXIES,
      fleet: INITIAL_FLEET,
      pollution: INITIAL_POLLUTION,
      intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
      randomEvents: INITIAL_RANDOM_EVENTS,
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

  startNewGame: async () => {
    const state = get();
    
    // Сбрасываем состояние игры
    state.resetGame();
    
    // Сохраняем новую игру на сервер (очищаем текущий save id)
    try {
      await saveCurrentSaveIdToServer(null);
      
      // Очищаем localStorage
      localStorage.removeItem('gameState');
      localStorage.removeItem('currentSaveId');
      
      return { ok: true };
    } catch (error) {
      console.error('Ошибка при создании новой игры:', error);
      return { ok: false, error: 'Не удалось создать новую игру' };
    }
  },

  // =======================================
  // Фаза 8.6: Random Events System
  // =======================================
  
  resolveEvent: (eventId, _choiceId) => {
    set((state) => {
      const event = state.randomEvents.activeEvents.find(e => e.id === eventId);
      if (!event || event.status !== 'pending') return state;
      
      // Применяем эффекты события
      const updatedState = applyEventEffects(state, event);
      
      // Обновляем статус события
      const updatedEvents = state.randomEvents.activeEvents.map(e =>
        e.id === eventId ? { ...e, status: 'resolved' as const } : e
      );
      
      // Добавляем в историю
      const eventHistory = [
        {
          type: event.type,
          timestamp: Date.now(),
          title: event.title,
        },
        ...state.randomEvents.eventHistory,
      ].slice(0, 20); // Храним последние 20

      /*
       * Счётчики событий (bigplan.md, пункты 11 и 26). До этого достижения «Везунчик»
       * (получить награду от редкого события) и «Выживший» (пережить цепную реакцию) были
       * недостижимы: игра не различала редкие события и не помнила о пережитых.
       *
       * «Награда» — это положительный эффект: ресурсы, очки исследований, бонус производства
       * или открытая технология. Редкое событие с одним только уроном наградой не считается.
       */
      const gaveReward = !!(
        event.effects?.resourceGain ||
        event.effects?.researchPointsGain ||
        event.effects?.productionMultiplier ||
        event.effects?.unlockRandomTechnology
      );
      const isRare = isRareEvent(event.type);
      const survivedChain = event.type === 'chain_reaction';

      const nextStats =
        (isRare && gaveReward) || survivedChain
          ? {
              ...state.stats,
              rareEventRewards: state.stats.rareEventRewards + (isRare && gaveReward ? 1 : 0),
              chainReactionsSurvived: state.stats.chainReactionsSurvived + (survivedChain ? 1 : 0),
            }
          : state.stats;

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
  
  dismissEvent: (eventId) => {
    set((state) => ({
      randomEvents: {
        ...state.randomEvents,
        activeEvents: state.randomEvents.activeEvents.filter(e => e.id !== eventId),
      },
    }));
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
    if (achievementIds.length === 0) return;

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
          message: `Достижение разблокировано!`,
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
          notifications: notifications.slice(0, 50),
        },
      };
    });
  },

  // === ФАЗА 9: МЕГАСТРУКТУРЫ И ЭНДГЕЙМ ===

  // Начать строительство мегаструктуры
  startMegastructure: (megastructureId: MegastructureId) => {
    set((state) => {
      const megastructure = MEGASTRUCTURES[megastructureId];
      if (!megastructure) return state;

      // «Мегапроекты» открывают мегаструктуру без технологии — тем же правилом, что в панели.
      const technologies = megastructureTechnologies(
        megastructureId,
        state.research.technologies,
        state.politics.activePolicies,
      );

      // Проверка возможности строительства
      const check = canBuildMegastructure(megastructureId, {
        credits: state.currency.credits,
        researchPoints: state.currency.researchPoints,
        influence: state.currency.influence,
        resources: state.resources,
        technologies,
        megastructures: state.megastructures,
      });

      if (!check.canBuild) {
        // Можно добавить уведомление о недостающих ресурсах
        return state;
      }

      // Оплата стоимости
      const newCurrency = {
        ...state.currency,
        credits: state.currency.credits.sub(megastructure.buildCost.credits),
        researchPoints: state.currency.researchPoints.sub(megastructure.buildCost.researchPoints),
        influence: state.currency.influence.sub(megastructure.buildCost.influence),
      };

      const newResources = { ...state.resources };
      let buffers = state.grid.buffers;

      for (const [resType, amount] of Object.entries(megastructure.buildCost.resources)) {
        const type = resType as ResourceType;
        const cur = getBuf(buffers, 'base', type);
        const next = cur.sub(amount).max(D(0));
        buffers = setBuf(buffers, 'base', type, next);
        newResources[type] = { ...newResources[type], amount: next };
      }

      // Добавить в очередь строительства
      // Абсолютное время вместо накопителя прогресса (bigplan.md, пункт 25):
      // buildTime в каталоге задан в СЕКУНДАХ.
      const newQueue = [
        ...state.megastructures.constructionQueue,
        {
          megastructureId,
          startedAt: Date.now(),
          // «Квантовое Строительство Мегаструктур» (bigplan 59): ×0,5 раньше было только строкой.
          duration: Math.max(0, megastructure.buildTime * 1000 * prestigeRunMultipliers(state.prestige).megastructureBuildTime),
        },
      ];

      // Уведомление
      const notifications: import('../core/gameTypes').Notification[] = [
        ...state.galaxies.notifications,
        {
          id: `megastructure_${megastructureId}_${Date.now()}`,
          type: 'info' as const,
          title: `🏗️ Начато строительство`,
          message: `${megastructure.name} - строительство началось!`,
          timestamp: Date.now(),
          read: false,
        },
      ];

      return {
        currency: newCurrency,
        resources: newResources,
        grid: { ...state.grid, buffers },
        megastructures: {
          ...state.megastructures,
          constructionQueue: newQueue,
        },
        galaxies: {
          ...state.galaxies,
          notifications,
        },
      };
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
      if (!endingData) return state;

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
          message: `${endingData.name} - Вы достигли концовки игры!`,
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
    if (chapterStepsRemaining(chapterPrestigeOf(get()), get().scenario.completedIds).length > 0) return;
    // Планета следующего забега — по состоянию ДО сброса (см. resolveRunMap).
    const runMapId = resolveRunMap(get(), targetMapId);
    set((state) => {
      // Рассчитать получаемые Quantum Points
      const quantumGain = get().calculatePrestigeGain();
      
      if (quantumGain <= 0) {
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
        // Ворота выше пройдены — значит, глава закрыта и награда за неё уже в quantumGain.
        paidChapters: [
          ...new Set([...(state.prestige.paidChapters ?? []), currentChapter(chapterPrestigeOf(state)).number]),
        ],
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
      if (bonuses.resourceRetention > 0) {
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
      const runStart = getRunStartCurrency(newPrestige, state.ascension);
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
          title: `✨ ПРЕСТИЖ!`,
          message: `Вы получили ${quantumGain} Quantum Points! Престиж #${newPrestige.prestigeCount}`,
          timestamp: now,
          read: false,
        },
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
        quantumNet: INITIAL_QUANTUM_NET,
        politics: INITIAL_POLITICS,
        galaxies: {
          ...INITIAL_GALAXIES,
          notifications,
        },
        fleet: INITIAL_FLEET,
        pollution: INITIAL_POLLUTION,
        intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
        randomEvents: INITIAL_RANDOM_EVENTS,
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
        // Шаги новой главы считают сделанное в ней: счётчики сделок и контрактов пожизненные (аудит 12.2026, п. 144).
        scenario: { ...state.scenario, chapterStart: chapterCountersNow(state) },

        // Сохраняем престиж
        prestige: newPrestige,
        lastTick: now,
        energyProduction: D(0),
        energyConsumption: D(0),
        energyDemonRent: D(0),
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
  },

  // Купить улучшение престижа
  buyPrestigeUpgrade: (upgradeId: PrestigeUpgradeId) => {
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
      const cost = prestigeUpgradeCost(upgradeId, currentLevel);

      const newUpgrades = {
        ...state.prestige.upgrades,
        [upgradeId]: currentLevel + 1,
      };

      return {
        prestige: {
          ...state.prestige,
          availableQuantumPoints: state.prestige.availableQuantumPoints - cost,
          upgrades: newUpgrades,
        },
      };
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
  checkAscensionRequirements: () => {
    const state = get();
    const { requirements } = state.ascension;
    
    // Проверяем минимальное количество престижей
    if (state.prestige.prestigeCount < requirements.minPrestigeCount) {
      return false;
    }
    
    // Проверяем минимальное количество QP
    if (state.prestige.lifetimeQuantumPoints < requirements.minQuantumPoints) {
      return false;
    }
    
    // Проверяем все мегаструктуры
    if (requirements.allMegastructures) {
      // Получаем количество доступных мегаструктур и построенных
      const totalMegastructures = Object.keys(MEGASTRUCTURES).length;
      const builtMegastructures = Object.keys(state.megastructures.built).length;
      
      if (builtMegastructures < totalMegastructures) {
        return false;
      }
    }
    
    return true;
  },

  // Рассчитать получаемые Ascension Points
  calculateAscensionGain: () => {
    const state = get();
    const totalQP = state.prestige.lifetimeQuantumPoints;
    
    // Get artifact bonuses
    const artifactBonuses = calculateArtifactBonuses(
      state.artifacts.discovered,
      state.artifacts.equipped
    );
    
    // AP = floor(log10(totalQP)) × ascensionCount
    // Минимум 1 AP за первое вознесение
    const baseAP = Math.max(1, Math.floor(Math.log10(totalQP)));
    const multiplier = state.ascension.ascensionCount + 1;
    
    // Apply artifact ascension points bonus
    return Math.floor(baseAP * multiplier * artifactBonuses.ascensionPoints);
  },

  // Выполнить Ascension
  performAscension: () => {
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
        
        // Обновляем множители (+50% QP gain, +10% production, +20% research per ascension)
        multipliers: {
          qpGain: 1 + (newAscensionCount * 0.5),
          globalProduction: 1 + (newAscensionCount * 0.1),
          researchSpeed: 1 + (newAscensionCount * 0.2),
          startingCredits: newAscensionCount * 10000,
        },
        
        // Разблокировки
        unlocks: {
          infiniteResearch: newAscensionCount >= 1,
          buildingEvolution: newAscensionCount >= 2,
          proceduralGalaxies: newAscensionCount >= 3,
        },
        
        stats: {
          totalAscensionTime: state.ascension.stats.totalAscensionTime + state.prestige.stats.totalPlaytime,
          fastestAscension: state.ascension.stats.fastestAscension === 0 
            ? state.prestige.stats.totalPlaytime
            : Math.min(state.ascension.stats.fastestAscension, state.prestige.stats.totalPlaytime),
          totalQuantumPointsEarned: state.ascension.stats.totalQuantumPointsEarned + state.prestige.lifetimeQuantumPoints,
        },
      };
      
      // Уведомление
      const notifications: import('../core/gameTypes').Notification[] = [
        {
          id: `ascension_${now}`,
          type: 'success' as const,
          title: `🌟 ВОЗНЕСЕНИЕ!`,
          message: `Вы вознеслись! Получено ${apGain} Ascension Points. Вознесение #${newAscensionCount}`,
          timestamp: now,
          read: false,
        },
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
        quantumNet: INITIAL_QUANTUM_NET,
        politics: INITIAL_POLITICS,
        galaxies: {
          ...INITIAL_GALAXIES,
          notifications,
        },
        fleet: INITIAL_FLEET,
        pollution: INITIAL_POLLUTION,
        intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
        randomEvents: INITIAL_RANDOM_EVENTS,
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

        // Сбрасываем престиж (но не Ascension!). Вместе с ним — и список оплаченных глав:
        // новый цикл платит за них снова (аудит 12.2026, п. 45).
        prestige: INITIAL_PRESTIGE,
        
        // Сохраняем Ascension
        ascension: newAscension,
        
        // Сбрасываем повторяемые исследования, но сохраняем историю
        repeatableResearch: {
          researches: {},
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
        energyEfficiency: 1.0,
      };
    });
  },

  // ============================================================================
  // Repeatable Research Methods (infinitely.md Phase 3)
  // ============================================================================

  researchRepeatable: (researchId: import('../core/gameTypes').RepeatableResearchId) => {
    const state = get();
    
    // 1. Проверка разблокировки
    if (!state.ascension.unlocks.infiniteResearch) {
      console.warn('Repeatable research not unlocked yet');
      return;
    }
    
    // 2. Найти исследование
    const research = REPEATABLE_RESEARCHES[researchId];
    if (!research) {
      console.error('Unknown repeatable research:', researchId);
      return;
    }
    
    // 3. Получить текущий уровень
    const currentLevel = state.repeatableResearch.researches[researchId] || 0;
    const maxLevel = getMaxLevelPerAscension(state.ascension.ascensionCount);
    
    // 4. Проверка максимального уровня
    if (currentLevel >= maxLevel) {
      console.log('Max level reached for', researchId);
      return;
    }
    
    // 5. Расчет стоимости
    const cost = calculateRepeatableCost(research.baseCost, currentLevel);
    
    // 6. Проверка ресурсов
    for (const [resourceId, amount] of Object.entries(cost)) {
      if (resourceId === 'credits') {
        if (state.currency.credits.lt(amount)) {
          console.log('Not enough credits');
          return;
        }
      } else if (resourceId === 'quantumPoints') {
        if (state.prestige.availableQuantumPoints < amount) {
          console.log('Not enough quantum points');
          return;
        }
      } else {
        const resource = state.resources[resourceId as import('../core/gameTypes').ResourceType];
        const bufferAmount = getBuf(state.grid.buffers, 'base', resourceId as import('../core/gameTypes').ResourceType);
        if (!resource || bufferAmount.lt(amount)) {
          console.log('Not enough', resourceId);
          return;
        }
      }
    }
    
    /*
     * 7-9. Списание ресурсов, повышение уровня и статистика.
     *
     * Раньше это был `set((draft) => { ...мутации...; })` без return. Без immer-мидлвари draft —
     * сам объект состояния, стрелка возвращала undefined, Zustand делал
     * Object.assign({}, state, undefined) — значения менялись «на месте», но идентичности
     * срезов оставались прежними, поэтому подписчики на state.repeatableResearch /
     * state.currency / state.resources не перерисовывались: игрок покупал уровень и не видел
     * его до следующего тика. Плюс addNotification вызывался как метод draft внутри set,
     * то есть setState во время setState.
     */
    const newLevel = currentLevel + 1;

    set((state) => {
      let nextCurrency = state.currency;
      let nextPrestige = state.prestige;
      let nextBuffers = state.grid.buffers;
      const nextResources = { ...state.resources };
      let resourcesTouched = false;

      for (const [resourceId, amount] of Object.entries(cost)) {
        if (resourceId === 'credits') {
          nextCurrency = { ...nextCurrency, credits: nextCurrency.credits.sub(amount) };
        } else if (resourceId === 'quantumPoints') {
          nextPrestige = {
            ...nextPrestige,
            availableQuantumPoints: nextPrestige.availableQuantumPoints - amount,
          };
        } else {
          const resType = resourceId as import('../core/gameTypes').ResourceType;
          const next = getBuf(nextBuffers, 'base', resType).sub(amount).max(D(0));
          nextBuffers = setBuf(nextBuffers, 'base', resType, next);
          nextResources[resType] = { ...nextResources[resType], amount: next };
          resourcesTouched = true;
        }
      }

      const prevStats = state.repeatableResearch.stats[researchId] ?? {
        totalLevels: 0,
        highestLevel: 0,
        totalSpent: {},
      };
      const totalSpent: Record<string, number> = { ...prevStats.totalSpent };
      for (const [resourceId, amount] of Object.entries(cost)) {
        totalSpent[resourceId] = (totalSpent[resourceId] ?? 0) + amount;
      }

      return {
        currency: nextCurrency,
        prestige: nextPrestige,
        grid: nextBuffers === state.grid.buffers ? state.grid : { ...state.grid, buffers: nextBuffers },
        resources: resourcesTouched ? nextResources : state.resources,
        repeatableResearch: {
          ...state.repeatableResearch,
          researches: { ...state.repeatableResearch.researches, [researchId]: newLevel },
          totalLevelsThisAscension: state.repeatableResearch.totalLevelsThisAscension + 1,
          stats: {
            ...state.repeatableResearch.stats,
            [researchId]: {
              totalLevels: prevStats.totalLevels + 1,
              highestLevel: Math.max(prevStats.highestLevel, newLevel),
              totalSpent,
            },
          },
        },
      };
    });

    // 10. Уведомление — после set(), а не внутри него.
    get().addNotification({
      type: 'success',
      title: '🔬 Исследование завершено',
      message: `${research.name} улучшено до уровня ${newLevel}!`,
    });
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
      
      // Определяем номер следующей галактики
      const nextGalaxyNumber = 8 + state.proceduralGalaxies.galaxies.length;
      
      // Проверяем стоимость открытия
      const cost = getDiscoveryCost(nextGalaxyNumber);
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
      
      // Отмечаем галактику как открытую
      const updatedGalaxies = [...state.proceduralGalaxies.galaxies];
      updatedGalaxies[galaxyIndex] = {
        ...updatedGalaxies[galaxyIndex],
        discovered: true,
      };
      
      // Проверяем шанс выпадения артефакта
      let newArtifacts = state.artifacts;
      const shouldDrop = shouldDropArtifactFromGalaxy(galaxyNumber);
      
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
      
      queued.push({
        type: 'info' as const,
        title: 'Галактика исследована',
        message: `🌌 ${localizeGeneratedName(updatedGalaxies[galaxyIndex].generated.name)}`,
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
        message: `Артефакт требует ${artifact.slotsRequired} слотов, доступно ${state.artifacts.maxSlots - currentUsed}`,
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
      dailyLogin = updateDailyLogin(dailyLogin);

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
      const nextLogin = updateDailyLogin(dailyLogin, now);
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
      if (!shouldSpawnSignal(s.signalInterception)) {
        return s;
      }

      // Получаем текущее производство для расчёта наград
      const currentProduction: Partial<Record<ResourceType, Decimal>> = {};
      for (const [type, resState] of Object.entries(s.resources)) {
        // Поля perSecond у ResourceState нет — выработка за секунду лежит в `production`.
        // Прежний код клал сюда undefined, и награда за сигнал считалась от нулевого дохода.
        currentProduction[type as ResourceType] = resState.production;
      }

      return {
        signalInterception: {
          ...s.signalInterception,
          activeSignal: spawnSignal(currentProduction),
          nextSignalAt: calculateNextSignalTime(s.signalInterception.signalFrequency),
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
      const newBoosts = [...s.signalInterception.activeBoosts];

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
        if (boost) {
          newBoosts.push(boost);
        }
      }

      claimed = true;

      // Обновляем состояние
      return {
        currency: newCurrency,
        grid: newGrid,
        signalInterception: {
          ...s.signalInterception,
          activeSignal: { ...current, claimed: true },
          activeBoosts: newBoosts,
          totalSignalsCaught: s.signalInterception.totalSignalsCaught + 1,
        },
      };
    });

    if (!claimed) return;

    // Через небольшую задержку убираем сигнал
    setTimeout(() => {
      set((s) => {
        // Не гасим сигнал, если за секунду успел заспавниться следующий.
        if (s.signalInterception.activeSignal?.id !== signalId) return s;
        return {
          signalInterception: {
            ...s.signalInterception,
            activeSignal: null,
          },
        };
      });
    }, 1000);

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

      if (activeSignal && !activeSignal.claimed && isSignalExpired(activeSignal)) {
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
  
  updateQuestProgress: (questId: string, amount: number) => {
    set((state) => {
      const quest = state.quests.activeQuests.find(q => q.id === questId);
      if (!quest || quest.isCompleted) return state;
      
      const newCurrentAmount = (quest.currentAmount || 0) + amount;
      const isNowCompleted = quest.targetAmount ? newCurrentAmount >= quest.targetAmount : newCurrentAmount >= 1;
      
      return {
        quests: {
          ...state.quests,
          activeQuests: state.quests.activeQuests.map(q => 
            q.id === questId
              ? { ...q, currentAmount: newCurrentAmount, isCompleted: isNowCompleted }
              : q
          ),
        },
      };
    });
  },

  claimQuestReward: (questId: string) => {
    let overflowNote = '';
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
      
      if (reward.resources) {
        // Остаток сверх склада приходит кредитами, как у остальных наград (аудит 12.2026, п. 138).
        const { grid, settled } = grantResourceReward(newState, reward.resources);
        overflowNote = describeOverflow(settled);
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
      
      // Убираем квест из активных и добавляем в завершенные
      return {
        ...newState,
        quests: {
          activeQuests: newState.quests.activeQuests.filter(q => q.id !== questId),
          completedQuests: [...newState.quests.completedQuests, questId],
        },
      };
    });
    if (overflowNote) {
      get().addNotification({ type: 'info', title: 'Склад полон', message: overflowNote });
    }
  },

  activateQuest: (questId: string) => {
    set((state) => {
      const quest = state.quests.activeQuests.find(q => q.id === questId);
      if (!quest) return state;
      
      return {
        quests: {
          ...state.quests,
          activeQuests: state.quests.activeQuests.map(q =>
            q.id === questId ? { ...q, isActive: true } : q
          ),
        },
      };
    });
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
       * Массив остаётся: он хранит карты, открытые не требованием, а событием (отладочный
       * переход, будущая награда). Запущенную карту дописываем в него, чтобы две системы
       * сходились, а не расходились дальше.
       */
      const alreadyUnlocked = state.maps.unlockedMaps.includes(mapId);
      if (!alreadyUnlocked && !isMapUnlocked(mapDef, mapUnlockProgressOf(state))) {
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

  abandonMap: () => {
    set((state) => ({
      maps: {
        ...state.maps,
        activeMapData: null,
        currentEvent: null,
      },
    }));
  },

  triggerMapEvent: () => {
    set((state) => {
      const { currentMapId, activeMapData } = state.maps;
      if (!currentMapId || !activeMapData) return state;

      const mapDef = getMapDefinition(currentMapId);
      
      if (!mapDef?.specialEvents?.length) return state;

      // Случайно выбираем событие
      const event = mapDef.specialEvents[Math.floor(Math.random() * mapDef.specialEvents.length)];

      return {
        maps: {
          ...state.maps,
          currentEvent: event.id,
          eventHistory: [...state.maps.eventHistory, event.id],
        },
      };
    });
  },

  // ═══════════════════════════════════════════════════════════════
  // ФАЗА 5: ПРОДВИНУТЫЕ НАСТРОЙКИ ЗДАНИЙ
  // ═══════════════════════════════════════════════════════════════

  /**
   * Получить или создать настройки для тайла
   */
  getTileSettings: (tileKey: string): TileBuildingSettings | null => {
    const state = get();
    const buildingId = state.grid.tiles[tileKey];
    if (!buildingId) return null;

    // grid.tileSettings опционален (появился в «Фазе 5»), у сейвов до неё его просто нет —
    // отсюда и здесь, и во всех сеттерах ниже обращение через ?. с откатом на дефолт.
    const existing = state.grid.tileSettings?.[tileKey];
    if (existing) return existing;

    // Создаём дефолтные настройки
    return createDefaultTileSettings(tileKey, buildingId);
  },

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

  /**
   * Включить/выключить здание (bigplan 42).
   *
   * Пишет ТОЛЬКО в `grid.tileDisabled` — единственный флаг остановки. Раньше здесь было ещё
   * и `tileSettings.enabled`, а кнопка «ОТКЛЮЧИТЬ» в инспекторе (`toggleBuildingDisabled`)
   * писала лишь `tileDisabled`: в обратную сторону состояния расходились, и тумблер в
   * настройках показывал «работает» у остановленного здания.
   */
  setBuildingEnabled: (tileKey: string, enabled: boolean) => {
    set((state) => {
      // Тот же запрет, что у кнопки в инспекторе и у массового выключения.
      const buildingId = state.grid.tiles[tileKey];
      if (!buildingId || !isBuildingDisableable(buildingId)) return state;
      return setTileDisabled(state, tileKey, !enabled);
    });
  },

  /**
   * Установить приоритет входящего ресурса
   */
  setInputPriority: (tileKey: string, resource: ResourceType, priority: ResourcePriority) => {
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
              inputPriorities: {
                ...existing.inputPriorities,
                [resource]: priority,
              },
            },
          },
        },
      };
    });
  },

  /**
   * Установить приоритет выходящего ресурса
   */
  setOutputPriority: (tileKey: string, priority: ResourcePriority) => {
    const updateTileSettings = get().updateTileSettings;
    updateTileSettings(tileKey, { outputPriority: priority });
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
   * Удалить авто-продажу для ресурса
   */
  removeAutoSell: (tileKey: string, resource: ResourceType) => {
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
              autoSell: existing.autoSell.filter(c => c.resource !== resource),
            },
          },
        },
      };
    });
  },

  /**
   * Добавить лимит хранения
   */
  addStorageLimit: (tileKey: string, limit: StorageLimit) => {
    set((state) => {
      const buildingId = state.grid.tiles[tileKey];
      if (!buildingId) return state;

      const existing = state.grid.tileSettings?.[tileKey] 
        ?? createDefaultTileSettings(tileKey, buildingId);

      const storageLimits = [...existing.storageLimits];
      const idx = storageLimits.findIndex(l => l.resource === limit.resource);
      
      if (idx >= 0) {
        storageLimits[idx] = limit;
      } else {
        storageLimits.push(limit);
      }

      return {
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              storageLimits,
            },
          },
        },
      };
    });
  },

  /**
   * Удалить лимит хранения
   */
  removeStorageLimit: (tileKey: string, resource: ResourceType) => {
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
              storageLimits: existing.storageLimits.filter(l => l.resource !== resource),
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
          health: settings.health ?? 100,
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

  /**
   * Массовое обновление режима для всех зданий одного типа
   */
  setBuildingModeForAll: (buildingId: string, mode: BuildingMode) => {
    set((state) => {
      const newSettings = { ...state.grid.tileSettings };
      
      for (const [tileKey, tileBuildingId] of Object.entries(state.grid.tiles)) {
        if (tileBuildingId === buildingId) {
          const existing = newSettings[tileKey] 
            ?? createDefaultTileSettings(tileKey, buildingId);
          newSettings[tileKey] = { ...existing, mode };
        }
      }

      return {
        grid: {
          ...state.grid,
          tileSettings: newSettings,
        },
      };
    });
  },

  /**
   * Ремонт здания (восстановление health)
   */
  repairBuilding: (tileKey: string) => {
    set((state) => {
      const existing = state.grid.tileSettings?.[tileKey];
      if (!existing) return state;

      // Стоимость ремонта = (100 - health) * 10 кредитов
      const repairCost = D((100 - existing.health) * 10);
      
      if (state.currency.credits.lt(repairCost)) {
        return state; // Недостаточно кредитов
      }

      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(repairCost),
        },
        grid: {
          ...state.grid,
          tileSettings: {
            ...state.grid.tileSettings,
            [tileKey]: {
              ...existing,
              health: 100,
            },
          },
        },
      };
    });
  },

  /**
   * Ремонт всех зданий
   */
  repairAllBuildings: () => {
    set((state) => {
      let totalCost = D(0);
      const newSettings = { ...state.grid.tileSettings };
      
      for (const settings of Object.values(state.grid.tileSettings ?? {})) {
        if (settings.health < 100) {
          const cost = D((100 - settings.health) * 10);
          totalCost = totalCost.add(cost);
        }
      }

      if (state.currency.credits.lt(totalCost)) {
        return state; // Недостаточно кредитов
      }

      for (const [tileKey, settings] of Object.entries(newSettings)) {
        if (settings.health < 100) {
          newSettings[tileKey] = { ...settings, health: 100 };
        }
      }

      return {
        currency: {
          ...state.currency,
          credits: state.currency.credits.sub(totalCost),
        },
        grid: {
          ...state.grid,
          tileSettings: newSettings,
        },
      };
    });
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
});

// Вспомогательная функция для применения эффектов события
function applyEventEffects(state: GameState, event: RandomEvent): GameState {
  if (!event.effects) return state;
  
  let newState = { ...state };
  const effects = event.effects;
  
  // Бонус к ресурсам
  if (effects.resourceGain) {
    for (const [resType, amount] of Object.entries(effects.resourceGain)) {
      const type = resType as ResourceType;
      const res = newState.resources[type];
      const cur = getBuf(newState.grid.buffers, 'base', type);
      const cappedNext = cur.add(amount).min(stockCeiling(cur, res.max));
      const nextBuffers = setBuf(newState.grid.buffers, 'base', type, cappedNext);
      
      newState = {
        ...newState,
        grid: { ...newState.grid, buffers: nextBuffers },
        resources: {
          ...newState.resources,
          [type]: { ...res, amount: cappedNext },
        },
      };
    }
  }
  
  // Потеря ресурсов
  if (effects.resourceLoss) {
    for (const [resType, amount] of Object.entries(effects.resourceLoss)) {
      const type = resType as ResourceType;
      const res = newState.resources[type];
      const cur = getBuf(newState.grid.buffers, 'base', type);
      const newAmount = cur.sub(amount).max(D(0));
      const nextBuffers = setBuf(newState.grid.buffers, 'base', type, newAmount);
      
      newState = {
        ...newState,
        grid: { ...newState.grid, buffers: nextBuffers },
        resources: {
          ...newState.resources,
          [type]: { ...res, amount: newAmount },
        },
      };
    }
  }
  
  // Бонус к очкам исследований
  if (effects.researchPointsGain) {
    const newRp = newState.currency.researchPoints.add(effects.researchPointsGain);
    newState = {
      ...newState,
      currency: {
        ...newState.currency,
        researchPoints: newRp,
      },
    };
  }
  
  // Потеря энергии
  if (effects.energyLoss) {
    const cur = getBuf(newState.grid.buffers, 'base', 'energy');
    const newAmount = cur.sub(effects.energyLoss).max(D(0));
    const nextBuffers = setBuf(newState.grid.buffers, 'base', 'energy', newAmount);
    
    newState = {
      ...newState,
      grid: { ...newState.grid, buffers: nextBuffers },
      resources: {
        ...newState.resources,
        energy: { ...newState.resources.energy, amount: newAmount },
      },
    };
  }
  
  // Разблокировка случайной технологии
  if (effects.unlockRandomTechnology) {
    const availableTechs = Object.keys(TECHNOLOGIES).filter(
      techId => !newState.research.technologies[techId as import('../core/gameTypes').TechnologyId]
    );
    
    if (availableTechs.length > 0) {
      const randomTech = availableTechs[Math.floor(Math.random() * availableTechs.length)] as import('../core/gameTypes').TechnologyId;
      newState = {
        ...newState,
        research: {
          ...newState.research,
          technologies: { ...newState.research.technologies, [randomTech]: true },
        },
      };
      
      // Уведомление будет добавлено в resolveEvent через addNotification
    }
  }
  
  return newState;
}

// Счетчик для уникальности ID событий
let eventIdCounter = 0;

// Проверка условий для события
function canGenerateEvent(eventType: import('../core/gameTypes').RandomEventType, state: GameState): boolean {
  switch (eventType) {
    case 'pirate_raid':
      // Пиратский рейд только если есть платформы
      return state.galaxies.platforms.length > 0;
    case 'synergy_discovery': {
      // Синергетическое открытие только если есть неисследованные технологии
      const unlockedCount = Object.values(state.research.technologies).filter(Boolean).length;
      const totalTechs = Object.keys(TECHNOLOGIES).length;
      return unlockedCount < totalTechs;
    }
    case 'power_outage': {
      // Перегрузка сети только если есть энергия
      const currentEnergy = getBuf(state.grid.buffers, 'base', 'energy');
      return currentEnergy.gt(0);
    }
    case 'solar_flare': {
      // Солнечная вспышка только если есть электроника
      const hasSemiconductors = getBuf(state.grid.buffers, 'base', 'semiconductors').gt(0);
      const hasComputers = getBuf(state.grid.buffers, 'base', 'computer').gt(0);
      const hasDisplays = getBuf(state.grid.buffers, 'base', 'display').gt(0);
      return hasSemiconductors || hasComputers || hasDisplays;
    }
    default:
      return true;
  }
}

// Генератор случайных событий
function generateRandomEvent(state: GameState): RandomEvent | null {
  const now = Date.now();
  
  // Фильтруем события по условиям
  const availableEvents = Object.values(EVENT_CONFIGS).filter(cfg => canGenerateEvent(cfg.type, state));
  
  if (availableEvents.length === 0) {
    return null;
  }
  
  // Выбираем тип события на основе весов
  const totalWeight = availableEvents.reduce((sum, cfg) => sum + cfg.weight, 0);
  let random = Math.random() * totalWeight;
  let selectedConfig = availableEvents[0];
  
  for (const config of availableEvents) {
    random -= config.weight;
    if (random <= 0) {
      selectedConfig = config;
      break;
    }
  }
  
  // Используем счетчик для гарантии уникальности
  const eventId = `event_${now}_${(eventIdCounter++).toString(36)}_${Math.random().toString(36).substr(2, 6)}`;
  
  // Генерируем эффекты на основе типа события и текущего состояния
  const effects = generateEventEffects(selectedConfig.type, state);
  
  // Генерируем описание
  const description = formatEventDescription(selectedConfig, effects);
  
  return {
    id: eventId,
    type: selectedConfig.type,
    title: selectedConfig.title,
    description,
    icon: selectedConfig.icon,
    timestamp: now,
    effects,
    status: 'pending',
  };
}

// Генерация эффектов для события
function generateEventEffects(eventType: import('../core/gameTypes').RandomEventType, state: GameState): RandomEvent['effects'] {
  const config = EVENT_EFFECTS[eventType] as any;
  
  switch (eventType) {
    case 'meteor_shower': {
      const oreGain = D(Math.floor(Math.random() * (config.oreGain.max - config.oreGain.min + 1) + config.oreGain.min));
      const carbonGain = D(Math.floor(Math.random() * (config.carbonGain.max - config.carbonGain.min + 1) + config.carbonGain.min));
      return {
        resourceGain: {
          ore: oreGain,
          carbon: carbonGain,
        },
      };
    }
    
    case 'scientific_breakthrough': {
      const baseGain = Math.floor(Math.random() * (config.baserpGain.max - config.baserpGain.min + 1) + config.baserpGain.min);
      return {
        researchPointsGain: D(baseGain),
      };
    }
    
    case 'pirate_raid': {
      // Пиратский рейд наносит урон ресурсам на случайной платформе
      if (state.galaxies.platforms.length === 0) {
        return {};
      }
      /*
       * ВНИМАНИЕ: событие заявлено как «налёт на случайную платформу», но потери снимаются
       * с буфера БАЗЫ — resourceLoss применяется только к нему, адресации по платформе в
       * applyEventEffects нет. Выбор случайной платформы здесь раньше вычислялся и тут же
       * выбрасывался. Оставляю поведение как есть (это баланс, а не тип), но условие
       * «есть хотя бы одна платформа» сохраняю: без платформ налёта быть не должно.
       */
      // Пираты крадут 5-15% руды и меди
      const lossPercent = (Math.random() * 10 + 5) / 100;
      const oreCurrent = getBuf(state.grid.buffers, 'base', 'ore');
      const copperCurrent = getBuf(state.grid.buffers, 'base', 'copper');
      return {
        resourceLoss: {
          ore: oreCurrent.mul(lossPercent).floor(),
          copper: copperCurrent.mul(lossPercent).floor(),
        },
      };
    }
    
    case 'cosmic_anomaly': {
      // Случайный эффект
      const totalWeight = config.effects.reduce((sum: number, e: { weight: number }) => sum + e.weight, 0);
      let random = Math.random() * totalWeight;
      let selectedEffect = config.effects[0].type;
      
      for (const effect of config.effects) {
        random -= effect.weight;
        if (random <= 0) {
          selectedEffect = effect.type;
          break;
        }
      }
      
      switch (selectedEffect) {
        case 'resource_bonus':
          return {
            resourceGain: {
              ore: D(100),
              copper: D(80),
              steel: D(60),
            },
          };
        case 'resource_loss':
          return {
            resourceLoss: {
              ore: D(50),
              copper: D(40),
            },
          };
        case 'production_boost':
          return {
            productionMultiplier: {
              duration: 60000,
              multiplier: 1.5,
            },
          };
        case 'rp_bonus':
          return {
            researchPointsGain: D(200),
          };
        default:
          return {};
      }
    }
    
    case 'chain_reaction': {
      // Цепная реакция наносит урон производству энергии (теряется 10-20%)
      const energyCurrent = getBuf(state.grid.buffers, 'base', 'energy');
      const lossPercent = (Math.random() * 10 + 10) / 100;
      return {
        energyLoss: energyCurrent.mul(lossPercent).floor(),
      };
    }
    
    case 'synergy_discovery': {
      return {
        unlockRandomTechnology: true,
      };
    }
    
    case 'power_surge': {
      // Скачок энергии — добавляем бонус энергии вместо множителя
      const energyBonus = D(Math.floor(Math.random() * 500 + 200)); // 200-700 энергии
      return {
        resourceGain: {
          energy: energyBonus,
        },
      };
    }
    
    case 'power_outage': {
      const energyCurrent = getBuf(state.grid.buffers, 'base', 'energy');
      const energyLoss = energyCurrent.mul(0.3).floor().max(D(100)); // Теряем 30% или минимум 100
      return {
        energyLoss,
      };
    }
    
    case 'resource_cache': {
      const resources: Partial<Record<ResourceType, Decimal>> = {};
      const randomCount = Math.floor(Math.random() * 3) + 2; // 2-4 ресурса
      const shuffled = [...config.resourceTypes].sort(() => Math.random() - 0.5);
      
      for (let i = 0; i < randomCount && i < shuffled.length; i++) {
        const resType = shuffled[i] as ResourceType;
        const amount = Math.floor(Math.random() * (config.amountMultiplier.max - config.amountMultiplier.min + 1) + config.amountMultiplier.min);
        resources[resType] = D(amount);
      }
      
      return {
        resourceGain: resources,
      };
    }
    
    case 'solar_flare': {
      // Солнечная вспышка — теряем электронику (процент от текущих запасов)
      const lossPercent = (Math.random() * 10 + 5) / 100; // 5-15%
      const resourceLoss: Partial<Record<ResourceType, Decimal>> = {};
      
      const semiconductorsCurrent = getBuf(state.grid.buffers, 'base', 'semiconductors');
      const computerCurrent = getBuf(state.grid.buffers, 'base', 'computer');
      const displayCurrent = getBuf(state.grid.buffers, 'base', 'display');
      
      if (semiconductorsCurrent.gt(0)) {
        resourceLoss.semiconductors = semiconductorsCurrent.mul(lossPercent).floor();
      }
      if (computerCurrent.gt(0)) {
        resourceLoss.computer = computerCurrent.mul(lossPercent).floor();
      }
      if (displayCurrent.gt(0)) {
        resourceLoss.display = displayCurrent.mul(lossPercent).floor();
      }
      
      return { resourceLoss };
    }
    
    default:
      return {};
  }
}

// Названия ресурсов на русском
const RESOURCE_NAMES_RU: Record<string, string> = {
  ore: 'руды',
  copper: 'меди',
  steel: 'стали',
  carbon: 'углерода',
  titanium: 'титана',
  uranium: 'урана',
  energy: 'энергии',
  semiconductors: 'полупроводников',
  computer: 'компьютеров',
  display: 'дисплеев',
  silicon: 'кремния',
  glass: 'стекла',
  plastic: 'пластика',
  fuel: 'топлива',
  alloy: 'сплава',
};

// Форматирование описания события
function formatEventDescription(config: import('../core/constants/randomEvents').EventConfig, effects: RandomEvent['effects']): string {
  let description = config.descriptionTemplate;
  
  // Заменяем плейсхолдеры на реальные значения
  if (effects?.resourceGain) {
    const resources = Object.entries(effects.resourceGain)
      .map(([type, amount]) => `${amount?.toFixed(0)} ${RESOURCE_NAMES_RU[type] || type}`)
      .join(', ');
    description = description.replace('{resources}', resources);
    description = description.replace('{oreGain}', (effects.resourceGain as any).ore?.toFixed(0) || '0');
    description = description.replace('{carbonGain}', (effects.resourceGain as any).carbon?.toFixed(0) || '0');
  }
  
  if (effects?.resourceLoss) {
    const resources = Object.entries(effects.resourceLoss)
      .filter(([_, amount]) => amount && amount.gt(0))
      .map(([type, amount]) => `${amount?.toFixed(0)} ${RESOURCE_NAMES_RU[type] || type}`)
      .join(', ');
    description = description.replace('{resourcesLost}', resources || 'ресурсов');
  }
  
  if (effects?.researchPointsGain) {
    description = description.replace('{rpGain}', effects.researchPointsGain.toFixed(0));
  }
  
  if (effects?.energyLoss) {
    description = description.replace('{energyLoss}', effects.energyLoss.toFixed(0));
  }
  
  if (effects?.productionMultiplier) {
    const multiplierPercent = Math.round((effects.productionMultiplier.multiplier - 1) * 100);
    description = description.replace('{multiplier}', multiplierPercent.toString());
    description = description.replace('{duration}', (effects.productionMultiplier.duration / 1000).toString());
  }
  
  return description;
}

/**
 * Множитель цены постройки: политики × скидка престижа («Квантовое Строительство», bigplan 59).
 * Одна функция на цену в панели, списание и советника — иначе показанное разойдётся со списанным.
 */
export function buildingCostMultiplierOf(state: Pick<GameState, 'politics' | 'prestige'>): number {
  return (
    aggregatePolicyEffects(state.politics.activePolicies).buildingCost *
    prestigeRunMultipliers(state.prestige).buildingCost
  );
}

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
  const policyMult = costMultiplier ?? buildingCostMultiplierOf(useGameStore.getState());

  const cost: Record<string, Decimal> = {};
  for (const [res, amount] of Object.entries(building.baseCost)) {
    cost[res] = D(amount).mul(Math.pow(building.costFactor, building.count)).mul(D(policyMult));
  }
  return cost as Partial<Record<ResourceType, Decimal>>;
};

/**
 * Цена копии для СНОСА (аудит 12.2026, п. 128): без политик, но со скидкой престижа.
 *
 * Политику включают и выключают на минуту: «Приоритет энергии» удваивал возврат за здания,
 * купленные по обычной цене. Скидка престижа другая — она постоянная, и здание куплено уже по
 * ней: без неё снос при скидке глубже 25% приносил бы больше уплаченного.
 */
export const demolitionCostOf = (building: Building): Partial<Record<ResourceType, Decimal>> =>
  calculateCost(building, prestigeRunMultipliers(useGameStore.getState().prestige).buildingCost);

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
  // Тот же множитель, что у тика (ёмкость артефактов входит), — иначе склад мигнул бы вниз.
  const artifactBonuses = calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped);
  const capsMult = computeCapsMultiplier(state.research.levels, state.meta.qubits).mul(artifactBonuses.energyCapacity);
  const resources = recomputeCaps(
    { ...state.resources },
    buildings,
    capsMult,
    state.grid.tileLevels || {},
    state.grid.tiles,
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
export function applyLoadedSave(rawSave: unknown): void {
  const migrated = migrateSave(rawSave);
  // Пустой ответ, строка, чужой JSON: deserializeGame честно сделал бы из них новую партию,
  // и автосейв записал бы её поверх настоящей.
  if (!migrated.grid && !migrated.resources && !migrated.buildings) throw new Error('SAVE_UNREADABLE');

  const restored = deserializeGame(migrated);
  const now = Date.now();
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
  setPolicyEnergyStorageMult(aggregatePolicyEffects(restored.politics.activePolicies).specials.energyStorage);
  const capsMult = computeCapsMultiplier(restored.research.levels, restored.meta.qubits).mul(
    calculateArtifactBonuses(restored.artifacts.discovered, restored.artifacts.equipped).energyCapacity,
  );
  const capped = recomputeCaps(restored.resources, buildings, capsMult, tileLevels, tiles);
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
   * Корабли, приписанные к платформе, которой больше нет, никого не защищают и заняты
   * (аудит 12.2026, п. 146) — возвращаем их на базу.
   */
  const posts = new Set(['main_base', ...restored.galaxies.platforms.map((p) => p.id)]);
  const ships = restored.fleet.ships.map((ship) => {
    if (!ship.assignedTo || posts.has(ship.assignedTo)) return ship;
    const { assignedTo: _gone, ...free } = ship;
    return { ...free, status: ship.status === 'defending' ? ('idle' as const) : ship.status };
  });

  /*
   * Голос ИКАРа (Scens/15, §2). Сейв старее этой секции приходит с пустым `said`, а это признак
   * нового забега, по которому играется пролог. Для застроенной базы он был бы ложью («энергии
   * на четыре минуты» при трёх десятках зданий), поэтому помечаем его прозвучавшим молча.
   */
  const icarus = Object.keys(tiles).length > 0 && Object.keys(restored.icarus.said).length === 0
    ? { ...restored.icarus, said: markPrologueSeen(restored.icarus.said, now) }
    : restored.icarus;

  const loaded: LoadedGameState & Pick<GameState, 'uiPrefs' | 'offlineMining' | 'energyDemonRent'> = {
    ...restored,
    // Сейв старше этой секции: умолчания, а пины подтянет разовый перенос из аккаунта
    // (accountPinsImported, bigplan.md, пункт 30.2).
    uiPrefs: restored.uiPrefs ?? structuredClone(INITIAL_UI_PREFS),
    resources: syncResourcesFromBase(capped, buffers),
    buildings,
    grid,
    fleet: { ...restored.fleet, ships },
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
    // Отчёт прежней базы: «Забрать» начислило бы чужие ставки в только что загруженную.
    offlineMining: null,
  };

  /*
   * Дальше — только применение. Память модулей рядом со стором тоже от прежней базы: фронты
   * правил автоматизации, фаза медленных подсистем, маршруты логистики (их ключ — координаты
   * клеток, и у другой базы на тех же клетках он совпал бы).
   */
  resetBuildingRuleCache();
  resetTickSchedule();
  logisticsCache.tilesCount = -1;
  /*
   * Финансы живут в отдельном сторе (clearAllUserData стирает finance-storage). Берутся из
   * МИГРИРОВАННОГО сейва: v3 именно там сдувает вклад, раздутый старой ставкой.
   */
  hydrateFinance(migrated.finance);
  // Какие админские выдачи уже начислены в этом сейве — иначе очередь начислит их снова.
  hydrateAppliedGrants(migrated.appliedGrants);
  useGameStore.setState(loaded);
}

/**
 * Initial-state constants, re-exported for `./gameSave.ts`.
 *
 * The save deserializer has to be TOTAL: any slice that is missing or corrupt in a save
 * file must fall back to its initial value rather than writing `undefined` into the store
 * (which the tick loop would then dereference and crash on). That means gameSave needs
 * every INITIAL_* here, so they are exported in one block rather than by prefixing 35
 * separate declarations scattered over 2000 lines.
 */
export {
  BUILDINGS_WITH_PROXIMITY,
  DEFAULT_GRID,
  INITIAL_ACHIEVEMENTS,
  INITIAL_AEGIS,
  INITIAL_ARTIFACTS,
  INITIAL_ASCENSION,
  INITIAL_COMBAT,
  INITIAL_CULTURE,
  INITIAL_CURRENCY,
  INITIAL_DEMONS,
  INITIAL_ENDGAME,
  INITIAL_EXPEDITION,
  INITIAL_FLEET,
  INITIAL_GALAXIES,
  INITIAL_INTERGALACTIC_LOGISTICS,
  INITIAL_MAPS,
  INITIAL_MARKET,
  INITIAL_MEGASTRUCTURES,
  INITIAL_META,
  INITIAL_POLITICS,
  INITIAL_POLLUTION,
  INITIAL_PRESTIGE,
  INITIAL_PROCEDURAL_GALAXIES,
  INITIAL_PRODUCTION_MATRIX,
  INITIAL_QUANTUM_NET,
  INITIAL_QUESTS,
  INITIAL_RANDOM_EVENTS,
  INITIAL_REPEATABLE_RESEARCH,
  INITIAL_RESEARCH,
  INITIAL_RESOURCES,
  INITIAL_RETENTION,
  INITIAL_SHIP,
  INITIAL_SIGNAL_INTERCEPTION,
  INITIAL_STAR_CHART,
  TRADEABLE,
};
