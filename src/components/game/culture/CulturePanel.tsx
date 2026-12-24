import React, { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { formatNumber } from '../../../core/math/format';
import type { CultureEffects, HappinessState, HappinessFactor } from '../../../core/gameTypes.culture';
import {
  getCultureLevelByNumber,
  getCultureProgress,
  getHappinessTier,
  getNextCultureLevel,
} from '../../../core/constants/cultureLevels';
import {
  aggregateCultureEffects,
  countCultureBuildings,
  cultureResearchPerSecond,
} from '../../../core/constants/cultureBuildings';
import { scaleCounts } from '../../../core/systems/supportUpkeep';
import { happinessProductionLimits, happinessProductionMultiplier } from '../../../core/systems/happinessProduction';
import { GameIcon, IconText } from '../../ui/icons';

// ==========================================
// CULTURE PANEL - Главная панель культуры
// ==========================================

/*
 * Панель читает ИГРОВОЙ стор (bigplan 52). Раньше она смотрела в отдельный cultureStore,
 * который не обновлял никто: его `tick` не вызывался ни разу, и игрок видел вечные «0
 * культуры, уровень 1, счастье 50 %», какой бы ни была база. Культуру считает фаза тика
 * «КУЛЬТУРА И СЧАСТЬЕ» в gameStore — значит, и показывать надо её.
 */
export const CulturePanel: React.FC = () => {
  const culture = useGameStore((s) => s.culture.culture);
  const culturePerSecond = useGameStore((s) => s.culture.culturePerSecond);
  const currentLevel = useGameStore((s) => s.culture.currentLevel);
  const happiness = useGameStore((s) => s.culture.happiness);
  const buildings = useGameStore((s) => s.buildings);

  const counts = useMemo(() => countCultureBuildings(buildings), [buildings]);
  // Недоплаченная энергия режет и эффекты, и очки — показываем то, что действует (supportUpkeep.ts).
  const work = useGameStore((s) => s.energyFlow.work);
  const cultureWork = useGameStore((s) => s.energyFlow.cultureWork);
  const effects = useMemo(() => aggregateCultureEffects(scaleCounts(counts, cultureWork)), [counts, cultureWork]);
  const researchPerSecond = useMemo(
    () => cultureResearchPerSecond(scaleCounts(counts, work), happiness.productivityMultiplier),
    [counts, work, happiness.productivityMultiplier],
  );

  const levelInfo = useMemo(() => cultureLevelInfo(currentLevel, culture), [currentLevel, culture]);
  const tierInfo = getHappinessTier(happiness.current);

  return (
    <div className="flex flex-col gap-4 p-4 bg-gray-800/50 rounded-lg">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-purple-400"><GameIcon icon="🎭" /> Культура</h2>
        <div className="flex items-center gap-2">
          <span className="text-2xl"><GameIcon icon={tierInfo.icon} /></span>
          <span style={{ color: tierInfo.color }}>{tierInfo.name}</span>
        </div>
      </div>

      {/* Main Stats */}
      <div className="grid grid-cols-2 gap-4">
        {/* Culture */}
        <div className="bg-purple-900/30 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-2xl"><GameIcon icon="🎭" /></span>
            <span className="text-purple-300 font-semibold">Культура</span>
          </div>
          <div className="text-2xl font-bold text-white">
            {formatNumber(culture)}
          </div>
          <div className="text-sm text-purple-400">
            +{formatNumber(culturePerSecond)}/с
          </div>
        </div>

        {/* Research: бывшая «наука» культурных зданий — теперь очки исследований */}
        <div className="bg-blue-900/30 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-2xl"><GameIcon icon="🔬" /></span>
            <span className="text-blue-300 font-semibold">Исследования</span>
          </div>
          <div className="text-2xl font-bold text-white">
            +{formatNumber(researchPerSecond)}/с
          </div>
          <div className="text-sm text-blue-400">
            очков от культурных зданий
          </div>
        </div>
      </div>

      {/* Culture Level */}
      <CultureLevelSection levelInfo={levelInfo} />

      {/* Happiness Section */}
      <HappinessSection happiness={happiness} tierInfo={tierInfo} />

      {/* Effects Section */}
      <EffectsSection effects={effects} />
    </div>
  );
};

type CultureLevelInfo = ReturnType<typeof cultureLevelInfo>;

function cultureLevelInfo(currentLevel: number, culture: Parameters<typeof getCultureProgress>[0]) {
  const levelData = getCultureLevelByNumber(currentLevel);
  const nextLevel = getNextCultureLevel(currentLevel);
  return {
    level: currentLevel,
    name: levelData.name,
    description: levelData.description,
    happinessBonus: levelData.happinessBonus,
    progress: getCultureProgress(culture, currentLevel),
    nextLevelRequirement: nextLevel?.requiredCulture || null,
    isMaxLevel: !nextLevel,
  };
}

// ==========================================
// CULTURE LEVEL SECTION
// ==========================================

interface CultureLevelSectionProps {
  levelInfo: CultureLevelInfo;
}

const CultureLevelSection: React.FC<CultureLevelSectionProps> = ({ levelInfo }) => {
  const progressPercent = Math.round(levelInfo.progress * 100);

  return (
    <div className="bg-gray-700/50 rounded-lg p-3">
      <div className="flex items-center justify-between mb-2">
        <div>
          <span className="text-gray-400 text-sm">Культурный уровень</span>
          <div className="text-lg font-bold text-purple-300">
            {levelInfo.level}. {levelInfo.name}
          </div>
        </div>
        <div className="text-right">
          <span className="text-green-400 text-sm">+{levelInfo.happinessBonus}% счастье</span>
        </div>
      </div>

      {/* Progress bar */}
      {!levelInfo.isMaxLevel && (
        <div className="mt-2">
          <div className="flex justify-between text-xs text-gray-400 mb-1">
            <span>Прогресс к след. уровню</span>
            <span>{progressPercent}%</span>
          </div>
          <div className="h-2 bg-gray-600 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-purple-500 to-purple-300 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          {levelInfo.nextLevelRequirement && (
            <div className="text-xs text-gray-500 mt-1">
              Требуется: {formatNumber(levelInfo.nextLevelRequirement)} культуры
            </div>
          )}
        </div>
      )}

      {levelInfo.isMaxLevel && (
        <div className="text-center text-yellow-400 text-sm mt-2">
          <GameIcon icon="✨" /> Максимальный уровень достигнут!
        </div>
      )}

      {/* Description */}
      <p className="text-xs text-gray-400 mt-2 italic">
        <IconText>{levelInfo.description}</IconText>
      </p>
    </div>
  );
};

// ==========================================
// HAPPINESS SECTION
// ==========================================

interface HappinessSectionProps {
  happiness: HappinessState;
  tierInfo: ReturnType<typeof getHappinessTier>;
}

/** «+15 %», «−2.5 %», «без изменений»: до десятых, потому что пределы счастья — единицы процентов. */
const bonusText = (multiplier: number): string => {
  const percent = Math.round((multiplier - 1) * 1000) / 10;
  if (percent === 0) return 'без изменений';
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;
};

const bonusTone = (multiplier: number): string => {
  const percent = Math.round((multiplier - 1) * 1000);
  return percent === 0 ? 'text-gray-300' : percent > 0 ? 'text-green-400' : 'text-red-400';
};

const HappinessSection: React.FC<HappinessSectionProps> = ({ happiness, tierInfo }) => {
  const trendIcon = happiness.trend === 'rising' ? '📈' : happiness.trend === 'falling' ? '📉' : '➡️';
  // Тот же множитель, что берёт тик для заводов и карточка здания (аудит 12.2026, п. 163).
  const factories = happinessProductionMultiplier(happiness.current);
  const limits = happinessProductionLimits();

  return (
    <div className="bg-gray-700/50 rounded-lg p-3">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-2xl"><GameIcon icon={tierInfo.icon} /></span>
          <div>
            <span className="text-gray-400 text-sm">Счастье населения</span>
            <div className="font-bold" style={{ color: tierInfo.color }}>
              {tierInfo.name} ({Math.round(happiness.current)}%)
            </div>
          </div>
        </div>
        <div className="text-right">
          <span className="text-xs text-gray-400">Тренд</span>
          <div className="text-xl">{trendIcon}</div>
        </div>
      </div>

      {/* Happiness bar */}
      <div className="h-3 bg-gray-600 rounded-full overflow-hidden mb-2">
        <div 
          className="h-full transition-all duration-500"
          style={{ 
            width: `${happiness.current}%`,
            backgroundColor: tierInfo.color,
          }}
        />
      </div>

      {/*
        Две строки, потому что действие разное: культурные здания счастье меняет ступенями до
        трети, а остальной выпуск базы — плавно и слабо, чтобы обычная база не потеряла ничего.
      */}
      <div className="space-y-0.5 text-sm">
        <div className="flex items-center justify-center gap-2">
          <span className="text-gray-400">Выпуск шахт и заводов:</span>
          <span className={bonusTone(factories)}>{bonusText(factories)}</span>
        </div>
        <div className="flex items-center justify-center gap-2">
          <span className="text-gray-400">Выпуск культурных зданий:</span>
          <span className={bonusTone(happiness.productivityMultiplier)}>
            {bonusText(happiness.productivityMultiplier)}
          </span>
        </div>
        <p className="text-center text-xs text-gray-500">
          Шахты и заводы: при счастье {limits.from}–{limits.to} без изменений, при 100 —{' '}
          {bonusText(1 + limits.bonus)}, при 0 — {bonusText(1 - limits.penalty)}. Энергию счастье не меняет.
        </p>
      </div>

      {/* Factors */}
      {happiness.factors.length > 0 && (
        <div className="mt-3 pt-3 border-t border-gray-600">
          <div className="text-xs text-gray-400 mb-2">Факторы влияния:</div>
          <div className="grid grid-cols-2 gap-1">
            {happiness.factors.slice(0, 6).map((factor: HappinessFactor) => (
              <div 
                key={factor.id}
                className="flex items-center gap-1 text-xs"
              >
                <span>{factor.icon || '•'}</span>
                <span className="text-gray-300 truncate">{factor.source}</span>
                <span className={factor.value >= 0 ? 'text-green-400' : 'text-red-400'}>
                  {factor.value >= 0 ? '+' : ''}{factor.value}
                </span>
              </div>
            ))}
          </div>
          {happiness.factors.length > 6 && (
            <div className="text-xs text-gray-500 mt-1">
              +{happiness.factors.length - 6} других факторов
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ==========================================
// EFFECTS SECTION
// ==========================================

interface EffectsSectionProps {
  effects: CultureEffects;
}

const EffectsSection: React.FC<EffectsSectionProps> = ({ effects }) => {
  const formatEffect = (value: number, inverse = false) => {
    const adjusted = inverse ? (1 - value) : (value - 1);
    const percent = Math.round(adjusted * 100);
    if (percent === 0) return null;
    return inverse ? `−${percent}%` : `+${percent}%`;
  };

  // Ровно те эффекты, которые применяет тик (bigplan 52): выпуск базы, исследования, отходы.
  const effectsList = [
    { label: 'Выпуск зданий базы (кроме энергии)', value: formatEffect(effects.globalProductivity), icon: '⚙️' },
    { label: 'Скорость исследований', value: formatEffect(effects.researchSpeed), icon: '🔬' },
    { label: 'Отходы', value: formatEffect(effects.pollutionReduction, true), icon: '🌿' },
  ].filter(e => e.value !== null);

  if (effectsList.length === 0) {
    return null;
  }

  return (
    <div className="bg-gray-700/50 rounded-lg p-3">
      <div className="text-sm text-gray-400 mb-2">Бонусы от культуры:</div>
      <div className="grid grid-cols-1 gap-2">
        {effectsList.map((effect, index) => (
          <div key={index} className="flex items-center gap-2 text-sm">
            <span><GameIcon icon={effect.icon} /></span>
            <span className="text-gray-300"><IconText>{effect.label}</IconText></span>
            <span className="text-green-400 ml-auto">{effect.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default CulturePanel;
