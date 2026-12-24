
import { useGameStore } from '../../features/gameStore';
import { MEGASTRUCTURES, getMegastructureRewards, megastructureEffects, megastructureSwitchNote } from '../../core/constants/megastructures';
import { GAME_ENDINGS, achievedEndingIds, checkEndingRequirements, endingCheckStateFrom } from '../../core/constants/megastructures';
import { endingRewardUpgrade, prestigeRunMultipliers, qpPerEnding } from '../../core/constants/prestige';
import type { MegastructureId, EndingId } from '../../core/gameTypes';
import { D, formatNumber, formatPercent } from '../../core/math/format';
import { askConfirm } from '../../features/confirmStore';
import { GameIcon, IconText } from '../ui/icons';
import { formatRemaining, progressOf, remainingMs } from '../../core/systems/jobs';
import { useNowTicker } from '../../hooks/useNowTicker';
import { megastructureTechnologies } from '../../core/systems/megastructureAccess';
import { canFundMegastructure, hasFunds, isFullyFunded } from '../../core/systems/megastructureFunding';
import { ECOLOGY_ALARM } from '../../core/systems/ecologyAdvice';
import { megastructureWaste } from '../../core/systems/ecologyOutlook';
import { megastructureInfluence } from '../../core/systems/influenceIncome';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { RESOURCE_SHORT } from '../../core/constants/labels';
import { EcologyAdviceNote } from './EcologyAdviceNote';
import { MegastructureFunding } from './MegastructureFunding';

export function MegastructuresPanel() {
  const { 
    megastructures, 
    research,
    politics,
    pollution,
    prestige,
    cancelMegastructure,
    toggleMegastructure,
  } = useGameStore();

  /*
   * Прогресс больше не хранится в состоянии, а считается из startedAt + duration
   * (bigplan.md, пункт 25), поэтому панели нужен собственный источник «текущего момента».
   * Раз в секунду: чаще незачем — стройка идёт часами.
   */
  const now = useNowTicker(1000);

  const confirmCancel = async (id: MegastructureId) => {
    const agreed = await askConfirm({
      title: 'Остановить стройку?',
      message: `${MEGASTRUCTURES[id].name}: пройденное время пропадёт, а взносы останутся внесёнными — их можно забрать или начать стройку заново.`,
      confirmText: 'Остановить',
      type: 'alert',
    });
    if (agreed) cancelMegastructure(id);
  };

  // Сумма работающих мегаструктур — та же, что читает тик.
  const effects = megastructureEffects(megastructures.built);
  const active = [
    effects.production !== 1 && `производство +${formatPercent(effects.production - 1, 0)}`,
    effects.research !== 1 && `исследования +${formatPercent(effects.research - 1, 0)}`,
    effects.energyConsumption !== 1 && `расход энергии −${formatPercent(1 - effects.energyConsumption, 0)}`,
    effects.influencePerSecond > 0 && `влияние +${formatNumber(D(megastructureInfluence(megastructures.built, prestige)))}/с`,
  ].filter(Boolean);

  // «Освободитель» удваивает и этот приток: карточка обязана называть то, что придёт (bigplan 73).
  const influenceMultiplier = prestigeRunMultipliers(prestige).influence;

  const renderMegastructure = (id: MegastructureId) => {
    const megastructure = MEGASTRUCTURES[id];
    const builtInfo = megastructures.built[id];
    const inProgress = megastructures.constructionQueue.find(c => c.megastructureId === id);
    
    const gate = canFundMegastructure(id, {
      technologies: megastructureTechnologies(id, research.technologies, politics.activePolicies),
      megastructures,
    });
    const reward = getMegastructureRewards(id);

    const isBuilt = !!builtInfo;
    const isActive = builtInfo?.active || false;
    const waste = megastructureWaste(
      megastructure.effects.productionBonus ?? 1,
      effects.production,
      isActive,
      pollution,
      baseOutputMeter.waste,
    );

    return (
      <div 
        key={id}
        className={`border rounded-lg p-2 ${
          isBuilt 
            ? 'border-green-500/50 bg-green-900/20' 
            : inProgress 
            ? 'border-yellow-500/50 bg-yellow-900/20'
            : gate.ok && isFullyFunded(id, megastructures.funds[id])
            ? 'border-blue-500/50 bg-blue-900/20'
            : `border-gray-600 bg-gray-800/50 ${gate.ok ? '' : 'opacity-60'}`
        }`}
      >
        <div className="flex justify-between items-start mb-1.5">
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold text-white flex items-center gap-1">
              <span className="text-base"><GameIcon icon={megastructure.icon} /></span>
              <span className="truncate">{megastructure.name}</span>
            </h3>
            <p className="text-[10px] text-gray-300 mt-0.5"><IconText>{megastructure.description}</IconText></p>
          </div>
          {isBuilt && (
            // Метка, а не кнопка: переключатель — внизу карточки, рядом с тем, что он изменит (bigplan 73).
            <span className={`text-[10px] font-medium flex-shrink-0 ml-2 ${isActive ? 'text-green-400' : 'text-gray-400'}`}>
              {isActive ? 'Работает' : 'Выключена'}
            </span>
          )}
        </div>

        {/* Прогресс строительства */}
        {inProgress && (
          <div className="mt-2">
            <div className="flex justify-between text-[10px] text-yellow-300 mb-0.5">
              <span>Строительство...</span>
              <span>{(progressOf(inProgress, now) * 100).toFixed(1)}%</span>
            </div>
            <div className="w-full bg-gray-700 rounded-full h-1.5">
              <div 
                className="bg-yellow-500 h-1.5 rounded-full transition-all duration-300"
                style={{ width: `${progressOf(inProgress, now) * 100}%` }}
              />
            </div>
            <p className="text-[9px] text-gray-400 mt-0.5">
              Осталось: {formatRemaining(remainingMs(inProgress, now))}
            </p>
            {/* Стройку из старого сейва, без записи о взносах, отменить нельзя: возвращать нечего. */}
            {hasFunds(megastructures.funds[id]) && (
              <button
                onClick={() => void confirmCancel(id)}
                className="w-full mt-1 px-3 py-1 rounded-lg text-[11px] bg-gray-700 hover:bg-gray-600 text-gray-200"
              >
                Остановить стройку
              </button>
            )}
          </div>
        )}

        {/* Эффекты */}
        <div className="mt-2 space-y-0.5">
          <p className="text-[10px] font-semibold text-gray-300 uppercase">Эффекты:</p>
          {megastructure.effects.energyProduction && (
            <p className="text-[10px] text-green-400">
              <GameIcon icon="⚡" /> +{formatNumber(megastructure.effects.energyProduction)} энергии/сек
            </p>
          )}
          {megastructure.effects.productionBonus && (
            <p className="text-[10px] text-blue-400">
              <GameIcon icon="📦" /> +{((megastructure.effects.productionBonus - 1) * 100).toFixed(0)}% к производству
            </p>
          )}
          {waste && (
            <p className={`text-[10px] ${waste.bad ? 'text-orange-400' : 'text-gray-400'}`}>
              <GameIcon icon={RESOURCE_SHORT.waste} /> {waste.text}
            </p>
          )}
          {megastructure.effects.researchBonus && (
            <p className="text-[10px] text-purple-400">
              <GameIcon icon="🔬" /> +{((megastructure.effects.researchBonus - 1) * 100).toFixed(0)}% к исследованиям
            </p>
          )}
          {megastructure.effects.influenceBonus && (
            <p className="text-[10px] text-yellow-400">
              <GameIcon icon="👑" /> +{formatNumber(D(megastructure.effects.influenceBonus * influenceMultiplier))} влияния/сек
            </p>
          )}
          {megastructure.effects.energyConsumption !== undefined && (
            <p className="text-[10px] text-green-400">
              <GameIcon icon="⚡" /> −{formatPercent(1 - megastructure.effects.energyConsumption, 0)} расхода энергии зданиями
            </p>
          )}
          {megastructure.effects.instantCaravans && (
            <p className="text-[10px] text-cyan-400">
              <GameIcon icon="🌀" /> Караваны между галактиками прибывают сразу
            </p>
          )}
          {megastructure.effects.special && (
            <p className="text-[10px] text-orange-400 italic">
              <GameIcon icon="✨" /> {megastructure.effects.special}
            </p>
          )}
          {!isBuilt && (
            <p className="text-[10px] text-gray-400">
              За постройку: {formatNumber(reward.credits)} ₡, {formatNumber(reward.researchPoints)} RP и{' '}
              {formatNumber(reward.influence)} влияния
            </p>
          )}
        </div>

        {!isBuilt && !gate.ok && !inProgress && (
          <p className="text-[10px] text-red-400 mt-1">
            <GameIcon icon="🔒" /> {gate.reason}
          </p>
        )}
        {!isBuilt && !inProgress && <MegastructureFunding id={id} locked={!gate.ok} />}

        {isBuilt && (
          <div className="mt-2 pt-2 border-t border-green-600">
            <p className="text-[10px] text-green-400 font-semibold">
              <GameIcon icon="✓" /> Построена {new Date(builtInfo.completedAt).toLocaleDateString('ru-RU')}
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={isActive}
              onClick={() => toggleMegastructure(id, !isActive)}
              className="mt-1 flex min-h-11 w-full items-center gap-2 rounded px-1 text-left hover:bg-white/5"
            >
              <span className="flex-1 text-xs font-semibold text-white">Работает</span>
              <span className={`relative h-4 w-8 shrink-0 rounded-full ${isActive ? 'bg-green-600' : 'bg-gray-600'}`}>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${isActive ? 'left-[1.125rem]' : 'left-0.5'}`} />
              </span>
            </button>
            <p className="text-[10px] text-gray-400">{megastructureSwitchNote(id, isActive)}</p>
          </div>
        )}
      </div>
    );
  };

  const renderEndingProgress = (id: EndingId) => {
    const ending = GAME_ENDINGS[id];
    /*
     * Здесь стояла своя сборка состояния с `galaxies: []` и `contracts: 0`: панель
     * показывала прогресс, посчитанный не по игре игрока, а кнопка проверяла его по
     * настоящему стору. Теперь и показ, и проверка идут через endingCheckStateFrom.
     */
    const progress = checkEndingRequirements(id, endingCheckStateFrom(useGameStore.getState()));
    const achieved = Boolean(useGameStore.getState().endgame.endings[id]?.unlocked);
    // Собрана в одном из прошлых забегов этого цикла: награда уже доступна в «Престиже».
    const collectedBefore = !achieved && achievedEndingIds(useGameStore.getState()).includes(id);
    const reward = endingRewardUpgrade(id);

    return (
      <div 
        key={id}
        className={`border rounded-lg p-2 ${
          progress.met 
            ? 'border-yellow-500/50 bg-yellow-900/20' 
            : 'border-gray-600 bg-gray-800/50'
        }`}
      >
        <h3 className="text-sm font-bold text-white mb-1">{ending.name}</h3>
        <p className="text-[10px] text-gray-300 mb-2"><IconText>{ending.description}</IconText></p>
        {/*
          Награда видна ДО достижения (AGENT_SCENARIO_IMPLEMENTATION, §7.2): раньше панель о ней
          молчала, а в данных концовки лежали обещания, которые нигде не применялись (bigplan 59).
        */}
        <p className="text-[10px] text-yellow-300 mb-2">
          <GameIcon icon="🎁" /> Награда
          {reward && (
            <>
              {' '}— «{reward.name}»: <IconText>{reward.description}</IconText>.
            </>
          )}{' '}
          Плюс {qpPerEnding()} QP при престиже.
        </p>
        {collectedBefore && (
          <p className="text-[10px] text-green-400 mb-2">
            <GameIcon icon="✓" /> Уже собрана в прошлом забеге: награда ждёт в «Престиже», повтор даст ещё QP
          </p>
        )}
        {/* Сцена концовки — голос ИКАРа, только после того, как она достигнута (Scens/16, §6). */}
        {achieved && ending.epilogue && (
          <p className="text-[10px] italic text-cyan-200 mb-2 border-l-2 border-cyan-500/50 pl-2">
            <IconText>{ending.epilogue}</IconText>
          </p>
        )}
        
        <div className="mb-2">
          <div className="flex justify-between text-[10px] text-gray-300 mb-0.5">
            <span>Прогресс</span>
            <span>{progress.progress}%</span>
          </div>
          <div className="w-full bg-gray-700 rounded-full h-1.5">
            <div 
              className={`h-1.5 rounded-full transition-all duration-300 ${
                progress.met 
                  ? 'bg-yellow-500'
                  : 'bg-blue-500'
              }`}
              style={{ width: `${progress.progress}%` }}
            />
          </div>
        </div>

        {progress.missingRequirements.length > 0 && (
          <div className="space-y-0.5">
            <p className="text-[10px] font-semibold text-gray-300 uppercase">Требования:</p>
            {progress.missingRequirements.map((req, idx) => (
              <p key={idx} className="text-[10px] text-red-400">• {req}</p>
            ))}
          </div>
        )}

        {/* Достигнутую второй раз не достичь: кнопка звала нажать себя снова и снова (bigplan 71). */}
        {achieved ? (
          <p className="mt-2 text-center text-[11px] font-bold text-green-400">
            <GameIcon icon="✓" /> Концовка достигнута
          </p>
        ) : progress.met && (
          <button
            onClick={() => useGameStore.getState().achieveEnding(id)}
            className="w-full mt-2 px-3 py-1.5 bg-gradient-to-r from-yellow-600 to-orange-600 hover:from-yellow-700 hover:to-orange-700 text-white font-bold rounded-lg transition-all animate-pulse text-[11px]"
          >
            <GameIcon icon="🎉" /> ДОСТИЧЬ КОНЦОВКИ
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="p-3 space-y-3">
      <div>
        <h2 className="text-lg font-bold text-white mb-1"><GameIcon icon="🏗️" /> Мегаструктуры</h2>
        <p className="text-[10px] text-gray-400">
          Величайшие сооружения галактики. Каждая даёт свои бонусы и приближает к концовке игры. Цену вносят
          частями, забрать внесённое можно в любой момент до начала стройки.
        </p>
        {/* О потере взносов игрок узнаёт здесь, а не после престижа (аудит 12.2026, п. 44). */}
        <p className="text-[10px] text-yellow-300 mt-1">
          Престиж и вознесение сносят мегаструктуры и сжигают взносы: заберите внесённое до перезапуска.
        </p>
        {active.length > 0 && <p className="text-[10px] text-green-400 mt-1">Сейчас работает: {active.join(', ')}</p>}
      </div>

      <EcologyAdviceNote below={ECOLOGY_ALARM} />

      {/* Мегаструктуры */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2">
        {(Object.keys(MEGASTRUCTURES) as MegastructureId[]).map(renderMegastructure)}
      </div>

      {/* Разделитель */}
      <div className="border-t border-gray-700 my-3" />

      {/* Концовки */}
      <div>
        <h2 className="text-lg font-bold text-white mb-1"><GameIcon icon="🎯" /> Концовки Игры</h2>
        <p className="text-[10px] text-gray-400 mb-2">
          Концовка не завершает игру. Каждая открывает своё улучшение в «Престиже» и даёт QP при
          следующем престиже; разные концовки собираются в разных забегах. Вознесение сжигает и концовки, и их улучшения.
        </p>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2">
          {(Object.keys(GAME_ENDINGS) as EndingId[]).map(renderEndingProgress)}
        </div>
      </div>
    </div>
  );
}
