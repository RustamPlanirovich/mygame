import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { D, formatMultiplier, formatNumber, formatPercent } from '../../core/math/format';
import { CHAPTER_CLEAR_QP, PRESTIGE_UPGRADES, canBuyPrestigeUpgrade, getTotalPrestigeBonuses, getUpgradeEffect, prestigeUpgradeCost } from '../../core/constants/prestige';
import { ENDING_COUNT, achievedEndingIds } from '../../core/constants/megastructures';
import { ASCENSION_UPGRADES, ascensionRunMultipliers, ascensionStatus } from '../../core/constants/ascension';
import { OWN_PRODUCTION_MIN } from '../../core/constants/scenario';
import { QuantumBlueprintsSection } from './QuantumBlueprintsSection';
import { PrestigeMapPicker } from './PrestigeMapPicker';
import { PrestigeRunSummary } from './PrestigeRunSummary';
import { SandboxExit } from './SandboxExit';
import { isSandboxMap } from '../../core/constants/maps';
import { restartOpens, stepTask } from '../../core/systems/scenarioGoal';
import { chapterReward, chapterStepsRemaining, isFeatureUnlocked, sectionsClosedByAscension, selectChapterPrestige, storyPrestigeOf } from '../../core/constants/chapters';
import type { PrestigeUpgradeId } from '../../core/gameTypes';
import type { MapId } from '../../core/gameTypes.maps';
import { RotateCcw, Zap, Star, Info } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Modal } from '../ui';
import { askConfirm } from '../../features/confirmStore';
import { ascensionMessage, formatPoints, prestigeMessage } from '../../core/systems/confirmTexts';
import { runLossLines } from '../../core/systems/runLoss';
import { givesStartBonus, isRunEmpty } from '../../core/systems/runStart';
import { bankFacts } from '../../features/financeStore';
import { GameIcon, IconText } from '../ui/icons';

export function PrestigePanel() {
  const store = useGameStore();
  const { 
    prestige,
    endgame,
    ascension,
    calculatePrestigeGain, 
    performPrestige, 
    buyPrestigeUpgrade,
    toggleFastMode,
    calculateAscensionGain,
    buyAscensionUpgrade,
    performAscension,
  } = store;

  // Вкладка — в uiStore: цель «Вознесение» открывает сразу её (bigplan 73).
  const activeTab = useUiStore((s) => s.prestigeTab);
  const setActiveTab = useUiStore((s) => s.setPrestigeTab);
  const [selectedUpgrade, setSelectedUpgrade] = useState<PrestigeUpgradeId | null>(null);

  // Планета следующего забега (Scens/17, §4.7): по умолчанию та же, что сейчас.
  const chapterPrestige = useGameStore(selectChapterPrestige);
  const canChoosePlanet = isFeatureUnlocked('maps', chapterPrestige);
  const scenarioCompleted = useGameStore((s) => s.scenario.completedIds);
  const currentMapId = useGameStore((s) => (s.maps?.currentMapId ?? 'map_crash_site') as MapId);
  const [runMapId, setRunMapId] = useState<MapId>(currentMapId);
  const inSandbox = isSandboxMap(currentMapId);
  // Стартовый бонус на пустом забеге приходит сразу, на начатом ждёт следующего — и карточка об этом
  // говорит до покупки (bigplan 71).
  const runEmpty = useGameStore(isRunEmpty);
  const startBonusNote = (id: PrestigeUpgradeId) =>
    !givesStartBonus(id)
      ? null
      : runEmpty
        ? 'Забег ещё пуст: стартовый бонус придёт сразу.'
        : 'Стартовый бонус придёт в следующем забеге: этот уже начат.';

  /*
   * Панель подписана на весь стор (`useGameStore()` без селектора), поэтому
   * перерисовывается на каждом тике — ~20 раз в секунду. Инлайновая стрелка в onClose
   * была бы новой ссылкой на каждый такой рендер и заставляла бы Modal перерисовываться
   * вхолостую вместе с панелью. Ссылка должна быть одна на всё время жизни панели.
   */
  const closeUpgrade = useCallback(() => setSelectedUpgrade(null), []);

  const quantumGain = calculatePrestigeGain();
  /*
   * Ворота главы (Scens/19, этап 0.3): престиж — финал главы. Пока её шаги не пройдены, кнопка
   * закрыта и называет первый невыполненный шаг — тот же, что показывает подсказка цепочки.
   */
  const storyPrestige = useGameStore(storyPrestigeOf);
  const stepsRemaining = chapterStepsRemaining(storyPrestige, scenarioCompleted);
  const chapterCleared = stepsRemaining.length === 0;
  const totalBonuses = getTotalPrestigeBonuses(prestige);
  // Тот же список, что у кнопки покупки в сторе: прошлые забеги цикла плюс текущий (bigplan 59).
  const endingsAchieved = achievedEndingIds({ prestige, endgame });
  // Те же требования проверяет стор (checkAscensionRequirements).
  const ascensionNeeds = ascensionStatus(store);
  const canAscend = ascensionNeeds.met && !inSandbox;
  const ascensionMultipliers = ascensionRunMultipliers(ascension);
  // Главу уже проходили в прошлом цикле: за пустой перезапуск она не платит (аудит 12.2026, п. 45).
  const chapterIdle = useGameStore((s) => chapterReward(s) === 'idle');
  const opensNext = useGameStore(restartOpens);
  const ascensionGain = calculateAscensionGain();

  /*
   * Престиж и вознесение стирали базу одним кликом (аудит 12.2026, п. 127). Спрашиваем всегда:
   * настройка «Подтверждение сноса» — про здания, а здесь на кону весь забег.
   */
  // Банк и взносы — с суммами на момент нажатия, а не на момент отрисовки.
  const lossesNow = () => runLossLines({ bank: bankFacts(), run: useGameStore.getState() });
  const confirmPrestige = async () => {
    const agreed = await askConfirm({
      title: 'Начать новый забег?',
      message: prestigeMessage(quantumGain, lossesNow()),
      confirmText: 'Престиж',
      type: 'alert',
    });
    if (agreed) performPrestige(canChoosePlanet ? runMapId : undefined);
  };
  const confirmAscension = async () => {
    const agreed = await askConfirm({
      title: 'Вознестись?',
      message: ascensionMessage(ascensionGain, lossesNow(), sectionsClosedByAscension(useGameStore.getState())),
      confirmText: 'Вознестись',
      type: 'alert',
    });
    if (agreed) performAscension();
  };

  // Группируем улучшения по tier
  const upgradesByTier = {
    1: [] as PrestigeUpgradeId[],
    2: [] as PrestigeUpgradeId[],
    3: [] as PrestigeUpgradeId[],
    4: [] as PrestigeUpgradeId[],
  };

  (Object.keys(PRESTIGE_UPGRADES) as PrestigeUpgradeId[]).forEach(id => {
    const upgrade = PRESTIGE_UPGRADES[id];
    upgradesByTier[upgrade.tier].push(id);
  });

  const renderUpgrade = (upgradeId: PrestigeUpgradeId) => {
    const upgrade = PRESTIGE_UPGRADES[upgradeId];
    const currentLevel = prestige.upgrades[upgradeId] || 0;
    const cost = prestigeUpgradeCost(upgradeId, currentLevel);
    const check = canBuyPrestigeUpgrade(upgradeId, prestige, endingsAchieved);
    const maxed = upgrade.maxLevel > 0 && currentLevel >= upgrade.maxLevel;

    return (
      <div
        key={upgradeId}
        className={`border rounded-lg p-2.5 cursor-pointer hover:border-cyan-400 transition-all ${
          maxed
            ? 'border-green-500/50 bg-green-900/20'
            : check.canBuy
            ? 'border-blue-500/50 bg-blue-900/20'
            : 'border-gray-600 bg-gray-800/50 opacity-60'
        }`}
        onClick={() => setSelectedUpgrade(upgradeId)}
      >
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <span className="text-xl flex-shrink-0"><GameIcon icon={upgrade.icon} /></span>
            <h4 className="text-sm font-bold text-white truncate">{upgrade.name}</h4>
            <Info size={14} className="text-gray-400 flex-shrink-0" />
          </div>
          
          {currentLevel > 0 && (
            <div className="ml-1.5 px-1.5 py-0.5 bg-blue-600 rounded text-white text-[10px] font-bold flex-shrink-0">
              ур. {currentLevel}/{upgrade.maxLevel || '∞'}
            </div>
          )}
        </div>

        <p className="text-[11px] text-gray-400 mb-2 line-clamp-2"><IconText>{upgrade.description}</IconText></p>
        {!maxed && startBonusNote(upgradeId) && (
          <p className="text-[10px] text-yellow-300 mb-2">{startBonusNote(upgradeId)}</p>
        )}

        {/* Кнопки действий */}
        {!maxed ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (check.canBuy) buyPrestigeUpgrade(upgradeId);
            }}
            disabled={!check.canBuy}
            className={`w-full px-2 py-1.5 rounded font-bold text-[11px] transition-all ${
              check.canBuy
                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                : 'bg-gray-700 text-gray-500 cursor-not-allowed'
            }`}
          >
            {check.canBuy ? `Купить за ${formatPoints(cost)} QP` : (check.reason || 'Недоступно')}
          </button>
        ) : (
          <div className="text-center py-1.5">
            <span className="text-green-400 font-bold text-[11px]"><GameIcon icon="✓" /> Максимальный уровень</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-2.5 space-y-2.5">
      {/* Вкладки */}
      <div className="flex gap-1 border-b border-gray-700">
        <button
          onClick={() => setActiveTab('prestige')}
          className={`px-3 py-1.5 font-bold transition-all text-[11px] ${
            activeTab === 'prestige'
              ? 'border-b-2 border-cyan-400 text-cyan-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <RotateCcw size={12} className="inline mr-1" />
          Престиж
        </button>
        <button
          onClick={() => setActiveTab('ascension')}
          className={`px-3 py-1.5 font-bold transition-all text-[11px] ${
            activeTab === 'ascension'
              ? 'border-b-2 border-purple-400 text-purple-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <Star size={12} className="inline mr-1" />
          Вознесение
        </button>
      </div>

      {/* Контент вкладки Престиж */}
      {activeTab === 'prestige' && (
        <>
          {/* Заголовок и статистика */}
          <div className="cyber-panel p-2">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-bold text-white flex items-center gap-1">
                <RotateCcw className="text-cyan-400" size={14} />
                <span>Престиж</span>
              </h2>
              
              {prestige.upgrades['quantum_fast_mode'] && (
                <button
                  onClick={toggleFastMode}
                  className={`px-2 py-1 rounded font-bold transition-all text-[10px] ${
                    prestige.fastModeEnabled
                      ? 'bg-yellow-600 hover:bg-yellow-700 text-white'
                      : 'bg-gray-600 hover:bg-gray-700 text-gray-300'
                  }`}
                >
                  <Zap size={12} className="inline mr-0.5" />
                  {prestige.fastModeEnabled ? 'Производство ×2: вкл' : 'Производство ×2: выкл'}
                </button>
              )}
            </div>

        <div className="grid grid-cols-2 gap-2 mb-2">
          <div className="text-center">
            <p className="text-[10px] text-gray-400">Quantum Points</p>
            <p className="text-base font-bold text-cyan-400">{formatPoints(prestige.availableQuantumPoints)}</p>
          </div>
          <div className="text-center">
            <p className="text-[10px] text-gray-400">Всего QP</p>
            <p className="text-base font-bold text-purple-400">{formatPoints(prestige.lifetimeQuantumPoints)}</p>
          </div>
          <div className="text-center">
            <p className="text-[10px] text-gray-400">Престижей</p>
            <p className="text-base font-bold text-blue-400">{prestige.prestigeCount}</p>
          </div>
          <div className="text-center">
            <p className="text-[10px] text-gray-400">Концовок</p>
            <p className="text-base font-bold text-yellow-400">{endingsAchieved.length}/{ENDING_COUNT}</p>
          </div>
        </div>

        {/* Текущие бонусы */}
        <div className="border-t border-gray-700 pt-2">
          <h3 className="text-sm font-bold text-white mb-1">Активные Бонусы:</h3>
          <div className="grid grid-cols-2 gap-1 text-[10px]">
            <div className="text-green-400">
              <GameIcon icon="📦" /> Производство: x{totalBonuses.productionMultiplier.toFixed(2)}
            </div>
            <div className="text-purple-400">
              <GameIcon icon="🔬" /> Исследования: x{totalBonuses.researchMultiplier.toFixed(2)}
            </div>
            <div className="text-yellow-400">
              <GameIcon icon="⚡" /> Энергия: -{totalBonuses.energyEfficiency.toFixed(0)}%
            </div>
            <div className="text-cyan-400">
              <GameIcon icon="🏗️" /> Стоимость: -{totalBonuses.buildingCostReduction.toFixed(0)}%
            </div>
            {totalBonuses.gameSpeedMultiplier > 1 && (
              <div className="text-orange-400">
                <GameIcon icon="⏩" /> Скорость: x{totalBonuses.gameSpeedMultiplier.toFixed(1)}
              </div>
            )}
            {totalBonuses.resourceRetention > 0 && (
              <div className="text-blue-400">
                <GameIcon icon="💾" /> Сохранение: {totalBonuses.resourceRetention.toFixed(0)}%
              </div>
            )}
          </div>
        </div>

        {/* Что останется, что уйдёт, за что платят — до кнопки, а не после (Scens/19, этап 4.2). */}
        {inSandbox ? <SandboxExit onExit={setRunMapId} /> : <PrestigeRunSummary />}

        {/* Кнопка престижа */}
        {/* Градиент на панели — только у кнопки престижа (Scens/17, §5.4): карточка вокруг плоская. */}
        {!inSandbox && (
        <div className="mt-2 p-2 rounded-lg border border-purple-500/30 bg-purple-900/20">
          <p className="text-white text-center mb-1 text-[11px]">
            При престиже вы получите: <span className="font-bold text-cyan-400">{formatPoints(quantumGain)} Quantum Points</span>
          </p>
          {/* За что платят: пик производства забега, а не число зданий (Scens/19, этап 0.2). */}
          <p className="text-[10px] text-gray-400 text-center mb-1">
            Пик производства за забег: {formatNumber(prestige.runPeakValuePerSec ?? D(0))} ₡/с
          </p>
          {/*
            * При нулевой прибавке кнопка заблокирована — без подписи это выглядело бы как
            * поломка. QP даёт только прогресс текущего забега, поэтому сразу после престижа
            * жать снова нечего.
            */}
          {!chapterCleared ? (
            <p className="text-[10px] text-yellow-400 text-center mb-2">
              Глава не пройдена, осталось целей: {stepsRemaining.length}. {stepTask(stepsRemaining[0], useGameStore.getState())}
            </p>
          ) : quantumGain > 0 ? (
            <p className="text-[10px] text-gray-400 text-center mb-2">
              Прогресс будет сброшен, но престиж-улучшения сохранятся
            </p>
          ) : (
            <p className="text-[10px] text-yellow-400 text-center mb-2">
              Недостаточно прогресса в этом забеге: развивайтесь дальше, чтобы престиж дал
              Quantum Points
            </p>
          )}
          {/* Ради чего перезапускать: прогноз называл QP и молчал о новой главе (bigplan 71). */}
          {opensNext && <p className="text-[10px] text-cyan-300 text-center mb-2">{opensNext}</p>}
          {chapterIdle && (
            <p className="text-[10px] text-gray-400 text-center mb-2">
              За эту главу ещё +{CHAPTER_CLEAR_QP} QP — когда база забега заработает: пик от{' '}
              {formatNumber(D(OWN_PRODUCTION_MIN.get()))} ₡/с
            </p>
          )}
          {canChoosePlanet && <PrestigeMapPicker value={runMapId} onChange={setRunMapId} />}
          <button
            onClick={() => void confirmPrestige()}
            disabled={quantumGain <= 0 || !chapterCleared}
            className={`w-full px-4 py-2 rounded-lg font-bold text-sm transition-all ${
              quantumGain > 0 && chapterCleared
                ? 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white animate-pulse'
                : 'bg-gray-700 text-gray-500 cursor-not-allowed'
            }`}
          >
            <GameIcon icon="✨" /> ПРЕСТИЖ <GameIcon icon="✨" />
          </button>
        </div>
        )}
      </div>

      {/* Колонки ниже — по ширине панели, а не окна (аудит 12.2026, п. 185): см. ArtifactsPanel. */}
      {/* Tier 1: Базовые улучшения */}
      <div>
        <h3 className="text-sm font-bold text-white mb-1.5">Ступень 1: Базовые Улучшения</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2">
          {upgradesByTier[1].map(renderUpgrade)}
        </div>
      </div>

      {/* Tier 2: Продвинутые */}
      <div>
        <h3 className="text-sm font-bold text-white mb-1.5">Ступень 2: Продвинутые Улучшения</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2">
          {upgradesByTier[2].map(renderUpgrade)}
        </div>
      </div>

      {/* Tier 3: Мощные */}
      <div>
        <h3 className="text-sm font-bold text-white mb-1.5">Ступень 3: Мощные Улучшения</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2">
          {upgradesByTier[3].map(renderUpgrade)}
        </div>
      </div>

      {/* Tier 4: Ультимативные */}
      <div>
        <h3 className="text-sm font-bold text-white mb-1.5">Ступень 4: Ультимативные и Награды</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2">
          {upgradesByTier[4].map(renderUpgrade)}
        </div>
      </div>

      {/* Квантовые чертежи: здания и технологии внутри открытых глав (Scens/18, §6) */}
      <QuantumBlueprintsSection />
        </>
      )}

      {/* Контент вкладки Ascension */}
      {activeTab === 'ascension' && (
        <div className="space-y-2.5">
          {/* Заголовок */}
          <div className="cyber-panel p-2">
            <h2 className="text-base font-bold text-white flex items-center gap-1 mb-2">
              <Star className="text-purple-400" size={14} />
              <span>Вознесение</span>
            </h2>

            <div className="grid grid-cols-2 gap-2 mb-2">
              <div className="text-center">
                <p className="text-[10px] text-gray-400">Ascension Points</p>
                <p className="text-base font-bold text-purple-400">{formatPoints(ascension.ascensionPoints)}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-gray-400">Всего AP</p>
                <p className="text-base font-bold text-pink-400">{formatPoints(ascension.lifetimeAscensionPoints)}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-gray-400">Вознесений</p>
                <p className="text-base font-bold text-cyan-400">{ascension.ascensionCount}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-gray-400">Престижей</p>
                <p className="text-base font-bold text-blue-400">{prestige.prestigeCount}</p>
              </div>
            </div>

            {/* Текущие множители */}
            <div className="border-t border-gray-700 pt-2">
              <h3 className="text-sm font-bold text-white mb-1">Бонусы Вознесения:</h3>
              <div className="grid grid-cols-2 gap-1 text-[10px]">
                <div className="text-cyan-400">
                  <GameIcon icon="🌀" /> Получение QP: x{ascensionMultipliers.qpGain.toFixed(2)}
                </div>
                <div className="text-green-400">
                  <GameIcon icon="📦" /> Производство: x{ascensionMultipliers.globalProduction.toFixed(2)}
                </div>
                <div className="text-purple-400">
                  <GameIcon icon="🔬" /> Исследования: x{ascensionMultipliers.researchSpeed.toFixed(2)}
                </div>
                <div className="text-yellow-400">
                  <GameIcon icon="💰" /> Стартовые кредиты: +{formatNumber(ascensionMultipliers.startingCredits)}
                </div>
              </div>
            </div>

            {/* Разблокировки */}
            <div className="mt-2 border-t border-gray-700 pt-2">
              <h3 className="text-sm font-bold text-white mb-1">Разблокированные Системы:</h3>
              <div className="space-y-0.5 text-[10px]">
                <div className={ascension.unlocks.infiniteResearch ? 'text-green-400' : 'text-gray-500'}>
                  <IconText>{ascension.unlocks.infiniteResearch ? '✓' : '✗'}</IconText> Бесконечные Исследования (1+ вознесение)
                </div>
                <div className={ascension.unlocks.buildingEvolution ? 'text-green-400' : 'text-gray-500'}>
                  <IconText>{ascension.unlocks.buildingEvolution ? '✓' : '✗'}</IconText> Эволюция Зданий (2+ вознесений)
                </div>
                <div className={ascension.unlocks.proceduralGalaxies ? 'text-green-400' : 'text-gray-500'}>
                  <IconText>{ascension.unlocks.proceduralGalaxies ? '✓' : '✗'}</IconText> Процедурные Галактики (3+ вознесений)
                </div>
              </div>
            </div>
          </div>

          {/* Требования */}
          <div className="cyber-panel p-2">
            <h3 className="text-sm font-bold text-white mb-1.5">Требования для Вознесения:</h3>
            <div className="space-y-0.5 text-[10px]">
              {(
                [
                  ['Престижей', ascensionNeeds.prestiges],
                  ['Quantum Points с прошлого вознесения', ascensionNeeds.quantumPoints],
                  ['Мегаструктур в этом забеге', ascensionNeeds.megastructures],
                ] as const
              ).map(([label, { have, need, met }]) => (
                <div key={label} className={met ? 'text-green-400' : 'text-red-400'}>
                  <IconText>{met ? '✓' : '✗'}</IconText> {label}: {formatPoints(have)} из {formatPoints(need)}
                </div>
              ))}
              {/* Из чего сложилась сумма: QP этого забега ещё не на счёте, но в требование уже идут (bigplan 72). */}
              <p className="text-gray-400 pt-1">
                Quantum Points: {formatPoints(ascensionNeeds.quantumPoints.earned)} зачислено престижами +{' '}
                {formatPoints(ascensionNeeds.quantumPoints.pending)} дал бы престиж сейчас.
                {ascensionNeeds.megastructures.have > 0 &&
                  ' Перезапускаться ради них не нужно: престиж снёс бы мегаструктуры.'}{' '}
                При вознесении QP этого забега на счёт не придут.
              </p>
            </div>
          </div>

          {/* Улучшения за AP: список был в данных, а купить его было негде (аудит 12.2026, п. 74). */}
          <div className="cyber-panel p-2">
            <h3 className="text-sm font-bold text-white mb-1.5">Улучшения за Ascension Points:</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-2">
              {Object.values(ASCENSION_UPGRADES).map((upgrade) => {
                const level = ascension.upgrades[upgrade.id] ?? 0;
                const affordable = ascension.ascensionPoints >= upgrade.cost;
                return (
                  <div key={upgrade.id} className="border border-gray-600 bg-gray-800/50 rounded-lg p-2">
                    <div className="flex items-center justify-between gap-1 text-xs font-bold text-white">
                      <span className="min-w-0 truncate"><GameIcon icon={upgrade.icon} /> {upgrade.name}</span>
                      {level > 0 && <span className="text-[10px] text-purple-300">ур. {level}</span>}
                    </div>
                    <p className="text-[10px] text-gray-400 my-1">
                      +{formatPercent(upgrade.bonus, 0)} {upgrade.effectLabel} за уровень
                      {level > 0 && `, сейчас +${formatPercent(upgrade.bonus * level, 0)}`}. Не сгорает никогда.
                    </p>
                    <button
                      onClick={() => buyAscensionUpgrade(upgrade.id)}
                      disabled={!affordable}
                      className={`w-full px-2 py-1 rounded font-bold text-[11px] ${
                        affordable ? 'bg-purple-600 hover:bg-purple-700 text-white' : 'bg-gray-700 text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      Купить за {formatPoints(upgrade.cost)} AP
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Кнопка Вознесения */}
          <div className="cyber-panel p-2">
            <p className="text-white text-center mb-1 text-[11px]">
              При вознесении вы получите: <span className="font-bold text-purple-400">{formatPoints(ascensionGain)} Ascension Points</span>
            </p>
            <p className="text-[10px] text-red-400 text-center mb-1 font-bold">
              <GameIcon icon="⚠️" /> ПОЛНЫЙ СБРОС! Все престиж-улучшения и прогресс будут потеряны!
            </p>
            <p className="text-[10px] text-gray-400 text-center mb-2">
              Останутся Ascension Points, купленные за них улучшения и бонусы вознесения
            </p>
            {inSandbox && (
              <p className="text-[11px] text-yellow-300 text-center mb-2">
                Из «Творческого режима» вознестись нельзя: выпуск здесь ускорен. Начните забег на обычной планете.
              </p>
            )}
            <button
              onClick={() => void confirmAscension()}
              disabled={!canAscend}
              className={`w-full px-4 py-2 rounded-lg font-bold text-sm transition-all ${
                canAscend
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white animate-pulse'
                  : 'bg-gray-700 text-gray-500 cursor-not-allowed'
              }`}
            >
              <GameIcon icon="🌟" /> ВОЗНЕСЕНИЕ <GameIcon icon="🌟" />
            </button>
          </div>
        </div>
      )}

      {/* Модальное окно с информацией об улучшении */}
      {selectedUpgrade &&
        (() => {
          const upgrade = PRESTIGE_UPGRADES[selectedUpgrade];
          const currentLevel = prestige.upgrades[selectedUpgrade] || 0;
          const cost = prestigeUpgradeCost(selectedUpgrade, currentLevel);
          const check = canBuyPrestigeUpgrade(selectedUpgrade, prestige, endingsAchieved);
          // До покупки показываем эффект первого уровня: «купите, чтобы увидеть» ничего не объясняло.
          const effect = getUpgradeEffect(selectedUpgrade, Math.max(1, currentLevel));
          const maxed = upgrade.maxLevel > 0 && currentLevel >= upgrade.maxLevel;

          return (
            <Modal
              open
              onClose={closeUpgrade}
              size="sm"
              icon={<span className="text-2xl leading-none"><GameIcon icon={upgrade.icon} /></span>}
              title={upgrade.name}
              subtitle={currentLevel > 0 ? `Уровень ${currentLevel}/${upgrade.maxLevel || '∞'}` : undefined}
            >
              <div className="p-4">
                  <p className="text-sm text-gray-300 mb-4"><IconText>{upgrade.description}</IconText></p>

                  {/* Эффекты */}
                  <div className="mb-4">
                    <h4 className="text-sm font-bold text-cyan-400 mb-2">
                      {currentLevel > 0 ? 'Эффекты:' : 'Эффект после покупки:'}
                    </h4>
                    <div className="space-y-1.5 text-sm">
                      {effect.productionMultiplier !== 1 && (
                        <p className="text-green-400">
                          <GameIcon icon="📦" /> Производство: +{formatPercent(effect.productionMultiplier - 1, 0)}
                        </p>
                      )}
                      {effect.researchMultiplier !== 1 && (
                        <p className="text-purple-400">
                          <GameIcon icon="🔬" /> Исследования: +{formatPercent(effect.researchMultiplier - 1, 0)}
                        </p>
                      )}
                      {effect.energyEfficiency > 0 && (
                        <p className="text-yellow-400">
                          <GameIcon icon="⚡" /> Потребление энергии: −{formatPercent(Math.min(100, effect.energyEfficiency) / 100, 0)}
                        </p>
                      )}
                      {effect.energyProductionMultiplier !== 1 && (
                        <p className="text-yellow-400">
                          <GameIcon icon="⚡" /> Выработка энергии: +{formatPercent(effect.energyProductionMultiplier - 1, 0)}
                        </p>
                      )}
                      {effect.influenceMultiplier !== 1 && (
                        <p className="text-yellow-400">
                          <GameIcon icon="👑" /> Приток влияния: {formatMultiplier(effect.influenceMultiplier)}
                        </p>
                      )}
                      {effect.buildingCostReduction > 0 && (
                        <p className="text-cyan-400">
                          <GameIcon icon="🏗️" /> Стоимость зданий: −{formatPercent(Math.min(95, effect.buildingCostReduction) / 100, 0)}
                        </p>
                      )}
                      {effect.megastructureBuildTimeMultiplier !== 1 && (
                        <p className="text-cyan-400">
                          <GameIcon icon="🏛️" /> Время постройки мегаструктур: {formatMultiplier(effect.megastructureBuildTimeMultiplier)}
                        </p>
                      )}
                      {effect.gameSpeedMultiplier !== 1 && (
                        <p className="text-green-400">
                          <GameIcon icon="⏩" /> Производство при включённом ×2: {formatMultiplier(effect.gameSpeedMultiplier)}
                        </p>
                      )}
                      {effect.resourceRetention > 0 && (
                        <p className="text-cyan-400">
                          <GameIcon icon="💾" /> Сохранение ресурсов при престиже: {formatPercent(effect.resourceRetention / 100, 0)}
                        </p>
                      )}
                      {effect.startingCredits.gt(0) && (
                        <p className="text-green-400">
                          <GameIcon icon="💰" /> Стартовые кредиты: +{formatNumber(effect.startingCredits)}
                        </p>
                      )}
                      {effect.startingResearchPoints.gt(0) && (
                        <p className="text-purple-400">
                          <GameIcon icon="🔬" /> Стартовые очки исследований: +{formatNumber(effect.startingResearchPoints)}
                        </p>
                      )}
                      {effect.startingInfluence.gt(0) && (
                        <p className="text-yellow-400">
                          <GameIcon icon="👑" /> Стартовое влияние: +{formatNumber(effect.startingInfluence)}
                        </p>
                      )}
                      {upgrade.effects.special && (
                        <p className="text-orange-400 italic">
                          <GameIcon icon="✨" /> {upgrade.effects.special}
                        </p>
                      )}
                    </div>
                  </div>

                  {!maxed && startBonusNote(selectedUpgrade) && (
                    <p className="mb-4 text-sm text-yellow-300">{startBonusNote(selectedUpgrade)}</p>
                  )}

                  {/* Требования */}
                  {upgrade.prerequisites.length > 0 && (
                    <div className="mb-4">
                      <h4 className="text-sm font-bold text-cyan-400 mb-2">Требует:</h4>
                      <div className="space-y-1">
                        {upgrade.prerequisites.map(id => (
                          <p key={id} className="text-sm text-gray-300">
                            • {PRESTIGE_UPGRADES[id].name}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Кнопка покупки */}
                  {!maxed ? (
                    <button
                      onClick={() => {
                        if (check.canBuy) {
                          buyPrestigeUpgrade(selectedUpgrade);
                          setSelectedUpgrade(null);
                        }
                      }}
                      disabled={!check.canBuy}
                      className={`w-full px-4 py-3 rounded-lg font-bold text-base transition-all ${
                        check.canBuy
                          ? 'bg-blue-600 hover:bg-blue-700 text-white'
                          : 'bg-gray-700 text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      {check.canBuy ? `Купить за ${formatPoints(cost)} QP` : (check.reason || 'Недоступно')}
                    </button>
                  ) : (
                    <div className="text-center py-3 bg-green-900/30 border border-green-500 rounded-lg">
                      <span className="text-green-400 font-bold text-base"><GameIcon icon="✓" /> Максимальный уровень достигнут</span>
                    </div>
                  )}
              </div>
            </Modal>
          );
        })()}
    </div>
  );
}

