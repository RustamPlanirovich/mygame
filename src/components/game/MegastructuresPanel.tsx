
import { useGameStore } from '../../features/gameStore';
import { MEGASTRUCTURES, canBuildMegastructure } from '../../core/constants/megastructures';
import { GAME_ENDINGS, achievedEndingIds, checkEndingRequirements, endingCheckStateFrom } from '../../core/constants/megastructures';
import { endingRewardUpgrade, qpPerEnding } from '../../core/constants/prestige';
import type { MegastructureId, EndingId } from '../../core/gameTypes';
import { formatNumber } from '../../core/math/format';
import Decimal from 'break_eternity.js';
import { GameIcon, IconText } from '../ui/icons';
import { formatRemaining, progressOf, remainingMs } from '../../core/systems/jobs';
import { useNowTicker } from '../../hooks/useNowTicker';
import { resourceLabel, technologyLabel } from '../../core/i18n/label';
import { megastructureTechnologies } from '../../core/systems/megastructureAccess';

export function MegastructuresPanel() {
  const { 
    megastructures, 
    currency, 
    resources, 
    research,
    politics,
    startMegastructure,
    toggleMegastructure,
  } = useGameStore();

  /*
   * Прогресс больше не хранится в состоянии, а считается из startedAt + duration
   * (bigplan.md, пункт 25), поэтому панели нужен собственный источник «текущего момента».
   * Раз в секунду: чаще незачем — стройка идёт часами.
   */
  const now = useNowTicker(1000);

  const renderMegastructure = (id: MegastructureId) => {
    const megastructure = MEGASTRUCTURES[id];
    const builtInfo = megastructures.built[id];
    const inProgress = megastructures.constructionQueue.find(c => c.megastructureId === id);
    
    const check = canBuildMegastructure(id, {
      credits: currency.credits,
      researchPoints: currency.researchPoints,
      influence: currency.influence,
      resources,
      technologies: megastructureTechnologies(id, research.technologies, politics.activePolicies),
      megastructures,
    });

    const isBuilt = !!builtInfo;
    const isActive = builtInfo?.active || false;

    return (
      <div 
        key={id}
        className={`border rounded-lg p-2 ${
          isBuilt 
            ? 'border-green-500/50 bg-green-900/20' 
            : inProgress 
            ? 'border-yellow-500/50 bg-yellow-900/20'
            : check.canBuild
            ? 'border-blue-500/50 bg-blue-900/20'
            : 'border-gray-600 bg-gray-800/50 opacity-60'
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
            <button
              onClick={() => toggleMegastructure(id, !isActive)}
              className={`px-2 py-0.5 rounded text-[10px] font-medium flex-shrink-0 ml-2 ${
                isActive 
                  ? 'bg-green-600 hover:bg-green-700 text-white' 
                  : 'bg-gray-600 hover:bg-gray-700 text-gray-300'
              }`}
            >
              <IconText>{isActive ? '✓ Активна' : '○ Неактивна'}</IconText>
            </button>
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
          {megastructure.effects.researchBonus && (
            <p className="text-[10px] text-purple-400">
              <GameIcon icon="🔬" /> +{((megastructure.effects.researchBonus - 1) * 100).toFixed(0)}% к исследованиям
            </p>
          )}
          {megastructure.effects.influenceBonus && (
            <p className="text-[10px] text-yellow-400">
              <GameIcon icon="👑" /> +{megastructure.effects.influenceBonus} влияния/сек
            </p>
          )}
          {megastructure.effects.platformCapacity && (
            <p className="text-[10px] text-cyan-400">
              <GameIcon icon="🏭" /> +{megastructure.effects.platformCapacity} слотов платформ
            </p>
          )}
          {megastructure.effects.special && (
            <p className="text-[10px] text-orange-400 italic">
              <GameIcon icon="✨" /> {megastructure.effects.special}
            </p>
          )}
        </div>

        {/* Стоимость */}
        {!isBuilt && !inProgress && (
          <div className="mt-2 pt-2 border-t border-gray-600">
            <p className="text-[10px] font-semibold text-gray-300 uppercase mb-1">Требования:</p>
            <div className="grid grid-cols-2 gap-1 text-[10px]">
              <div className={currency.credits.gte(megastructure.buildCost.credits) ? 'text-green-400' : 'text-red-400'}>
                <GameIcon icon="💰" /> {formatNumber(megastructure.buildCost.credits)} кредитов
              </div>
              <div className={currency.researchPoints.gte(megastructure.buildCost.researchPoints) ? 'text-green-400' : 'text-red-400'}>
                <GameIcon icon="🔬" /> {formatNumber(megastructure.buildCost.researchPoints)} RP
              </div>
              <div className={currency.influence.gte(megastructure.buildCost.influence) ? 'text-green-400' : 'text-red-400'}>
                <GameIcon icon="👑" /> {formatNumber(megastructure.buildCost.influence)} влияния
              </div>
              {Object.entries(megastructure.buildCost.resources).map(([resType, amount]) => {
                const available = resources[resType as keyof typeof resources]?.amount || new Decimal(0);
                const sufficient = available.gte(amount as Decimal);
                return (
                  <div key={resType} className={sufficient ? 'text-green-400' : 'text-red-400'}>
                    {resourceLabel(resType)}: {formatNumber(amount as Decimal)}
                  </div>
                );
              })}
            </div>
            
            {!research.technologies[megastructure.requiredTechnology] && (
              <p className="text-[10px] text-red-400 mt-1">
                <GameIcon icon="🔒" /> Требуется технология: «{technologyLabel(megastructure.requiredTechnology)}»
              </p>
            )}

            {check.canBuild ? (
              <button
                onClick={() => startMegastructure(id)}
                className="w-full mt-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition-all text-[11px]"
              >
                <GameIcon icon="🚀" /> Начать строительство
              </button>
            ) : (
              <button
                disabled
                className="w-full mt-2 px-3 py-1.5 bg-gray-700 text-gray-500 font-bold rounded-lg cursor-not-allowed text-[11px]"
              >
                Недостаточно ресурсов
              </button>
            )}
          </div>
        )}

        {isBuilt && (
          <div className="mt-2 pt-2 border-t border-green-600">
            <p className="text-[10px] text-green-400 font-semibold">
              <GameIcon icon="✓" /> Построена {new Date(builtInfo.completedAt).toLocaleDateString()}
            </p>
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
            <span>{progress.progress.toFixed(0)}%</span>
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

        {progress.met && (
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
          Величайшие сооружения галактики. Каждая мегаструктура дает уникальные бонусы и приближает вас к концовке игры.
        </p>
      </div>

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
          следующем престиже; разные концовки собираются в разных забегах.
        </p>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2">
          {(Object.keys(GAME_ENDINGS) as EndingId[]).map(renderEndingProgress)}
        </div>
      </div>
    </div>
  );
}
