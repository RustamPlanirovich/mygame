import { useGameStore } from '../../features/gameStore';
import { GALAXIES, canUnlockGalaxy, galaxyUnlockBlock, galaxyUnlockCost } from '../../core/constants/galaxies';
import type { GalaxyId } from '../../core/gameTypes';
import { D, formatNumber } from '../../core/math/format';
import { getSpecialFeatureColor, getDiscoveryCost } from '../../utils/galaxyGenerator';
import { calculateArtifactBonuses } from '../../utils/artifactHelpers';
import { notify } from '../../utils/notifications';
import { askConfirm } from '../../features/confirmStore';
import { bonusLines, galaxyPlainName, unlockGalaxyMessage } from '../../core/systems/galaxyTexts';
import { galaxyBonusReport, specialFeatureText } from '../../core/systems/galaxyBonuses';
import { isSandboxMap } from '../../core/constants/maps';
import { dangerLabel, localizeGeneratedName, specialFeatureLabel, technologyLabel } from '../../core/i18n/label';
import { GameIcon, IconText } from '../ui/icons';
import { HEX_ALPHA_20, UI_COLOR, UI_EXTRA, cssColor } from '../../core/tuning/colorParams';
import type { ColorParam } from '../../core/tuning/tuning';

// Эмодзи особенностей: сама подпись берётся из specialFeatureLabel, здесь только иконка.
const SPECIAL_FEATURE_ICON: Record<string, string> = {
  black_hole: '🌀',
  nebula: '☁️',
  quasar: '💫',
  ruins: '🏛️',
};

/*
 * Цвет уровня опасности — ступень палитры интерфейса, а не hex: цвета правит администратор
 * (core/tuning/colorParams.ts), и `var(...)` перекрашивает плашку без перерисовки. Подложка
 * раньше была `${hex}20` — та же прозрачность теперь через `cssColor(…, HEX_ALPHA_20)`.
 */
function dangerParam(level: string): ColorParam {
  switch (level) {
    case 'very_low': return UI_COLOR.mint[300];
    case 'low': return UI_EXTRA.lime;
    case 'medium': return UI_EXTRA.yellow;
    case 'high': return UI_COLOR.amber[400];
    case 'very_high': return UI_EXTRA.danger_light;
    case 'extreme': return UI_COLOR.rose[500];
    default: return UI_COLOR.ink[400];
  }
}

function BonusChip({ text, good }: { text: string; good: boolean }) {
  return (
    <span className={`px-1.5 py-0.5 rounded ${good ? 'bg-green-900/30 text-green-400' : 'bg-red-900/30 text-red-400'}`}>
      {text}
    </span>
  );
}

export function GalaxyMap() {
  const currentGalaxyId = useGameStore((s) => s.galaxies.currentGalaxyId);
  const unlockedGalaxies = useGameStore((s) => s.galaxies.unlockedGalaxies);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const unlockedTechnologies = useGameStore((s) => s.research.technologies);
  const switchGalaxy = useGameStore((s) => s.switchGalaxy);
  const unlockGalaxy = useGameStore((s) => s.unlockGalaxy);
  const influence = useGameStore((s) => s.currency.influence);
  const credits = useGameStore((s) => s.currency.credits);
  // «Карта Звёзд»: цена на карточке и в списании одна.
  const costMultiplier = useGameStore(
    (s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).galaxyUnlockCost,
  );
  
  // Procedural galaxies
  const proceduralGalaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const proceduralUnlocked = useGameStore((s) => s.ascension.unlocks.proceduralGalaxies);
  const generateProceduralGalaxy = useGameStore((s) => s.generateProceduralGalaxy);
  const exploreProceduralGalaxy = useGameStore((s) => s.exploreProceduralGalaxy);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps.currentMapId));
  // Те же числа, что берёт шаг: вклад каждой галактики и общий итог с пределом (bigplan 73).
  const bonuses = galaxyBonusReport(proceduralGalaxies);
  const nextCost = getDiscoveryCost(8 + proceduralGalaxies.length, costMultiplier);

  const galaxyEntries = Object.entries(GALAXIES) as [GalaxyId, typeof GALAXIES[GalaxyId]][];
  
  // Count platforms per galaxy
  const platformCounts = platforms.reduce((acc, platform) => {
    acc[platform.galaxyId] = (acc[platform.galaxyId] || 0) + 1;
    return acc;
  }, {} as Record<GalaxyId, number>);

  const handleGalaxyClick = async (galaxyId: GalaxyId) => {
    const isUnlocked = unlockedGalaxies.includes(galaxyId);
    
    if (isUnlocked) {
      // Switch to this galaxy
      switchGalaxy(galaxyId);
    } else {
      // Та же проверка, что в сторе: здесь она только объясняет, почему нельзя.
      const block = galaxyUnlockBlock(galaxyId, {
        unlockedGalaxies,
        technologies: unlockedTechnologies,
        credits,
        influence,
        costMultiplier,
      });
      if (!block) {
        // Тем же касанием по открытой карточке переходят, а здесь оно стоило 50 000 ₡ (bigplan 71, Б6).
        const galaxy = GALAXIES[galaxyId];
        const agreed = await askConfirm({
          title: `Открыть галактику «${galaxyPlainName(galaxy.name)}»?`,
          message: unlockGalaxyMessage(galaxy, galaxyUnlockCost(galaxyId, costMultiplier)),
          confirmText: 'Открыть',
        });
        if (!agreed) return;
        unlockGalaxy(galaxyId);
        // Пока окно было открыто, деньги могли уйти: стор проверяет сам, и об отказе не молчим.
        if (useGameStore.getState().galaxies.unlockedGalaxies.includes(galaxyId)) {
          notify.success(`Галактика «${galaxyPlainName(galaxy.name)}» открыта. Нажмите на карточку ещё раз, чтобы перейти в неё.`);
        } else {
          notify.warning('Не получилось: средств уже не хватает');
        }
      } else if (block.kind === 'funds') {
        const parts = [
          block.missingCredits > 0 ? `${formatNumber(block.missingCredits)} ₡` : null,
          block.missingInfluence > 0 ? `${formatNumber(block.missingInfluence)} влияния` : null,
        ].filter(Boolean);
        notify.warning(`Не хватает: ${parts.join(' и ')}`);
      } else if (block.kind === 'technology') {
        notify.info(
          block.technology
            ? `Требуется исследование: ${technologyLabel(block.technology)}`
            : 'Требуется исследование: неизвестно',
        );
      }
    }
  };

  const getDangerColor = (level: string, alpha?: number) => cssColor(dangerParam(level), alpha);

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-white"><GameIcon icon="🌌" /> Карта Галактик</h2>
        <div className="text-xs text-gray-400">
          Открыто: {unlockedGalaxies.length}/{galaxyEntries.length}
        </div>
      </div>
      <p className="text-[11px] text-gray-400">
        Дальний узел не открывается приказом: нужно развернуть маяк, оплатить транспорт и получить
        право на маршрут. Цена — на карточке галактики.
      </p>

      {/* Current Galaxy Info */}
      <div className="bg-gradient-to-r from-blue-900/50 to-purple-900/50 rounded-lg p-3 border border-blue-500/30">
        <div className="text-[10px] text-gray-400 mb-1">Текущая галактика</div>
        <div className="text-lg font-bold text-white">
          {GALAXIES[currentGalaxyId].name}
        </div>
        <div className="text-xs text-gray-300 mt-1">
          {GALAXIES[currentGalaxyId].description}
        </div>
      </div>

      {/* Galaxy Grid */}
      <div className="space-y-2">
        {galaxyEntries.map(([galaxyId, galaxy]) => {
          const isUnlocked = unlockedGalaxies.includes(galaxyId);
          const isCurrent = currentGalaxyId === galaxyId;
          const canUnlock = canUnlockGalaxy(galaxyId, unlockedTechnologies);

          return (
            <button
              key={galaxyId}
              onClick={() => void handleGalaxyClick(galaxyId)}
              disabled={!isUnlocked && !canUnlock}
              className={`
                w-full p-3 rounded-lg border text-left transition-all
                ${isCurrent 
                  ? 'border-cyan-400 bg-cyan-900/30 shadow-elev-3 shadow-cyan-500/20' 
                  : isUnlocked
                  ? 'border-gray-600 bg-gray-800/50 hover:border-gray-500 hover:bg-gray-800/70'
                  : canUnlock
                  ? 'border-gray-700 bg-gray-900/30 hover:border-gray-600'
                  : 'border-gray-800 bg-gray-900/20 opacity-50 cursor-not-allowed'
                }
              `}
            >
              <div className="flex items-start gap-3">
                {/* Icon/Status */}
                <div className="flex-shrink-0 w-10 h-10 flex items-center justify-center text-2xl">
                  <IconText>{!isUnlocked ? '🔒' : isCurrent ? '✓' : '🌌'}</IconText>
                </div>

                {/* Main Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="text-base font-bold text-white truncate">{galaxy.name}</h3>
                    {isCurrent && (
                      <span className="flex-shrink-0 bg-cyan-500 text-white text-[10px] px-1.5 py-0.5 rounded">
                        АКТИВНА
                      </span>
                    )}
                  </div>
                  
                  <p className="text-xs text-gray-400 mb-2">
                    <IconText>{galaxy.description}</IconText>
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-[10px]">
                    {/* Danger Level */}
                    <span 
                      className="px-1.5 py-0.5 rounded font-semibold"
                      style={{ 
                        backgroundColor: getDangerColor(galaxy.dangerLevel, HEX_ALPHA_20),
                        color: getDangerColor(galaxy.dangerLevel)
                      }}
                    >
                      <GameIcon icon="⚠️" /> {dangerLabel(galaxy.dangerLevel)}
                    </span>

                    {/* Platforms Count */}
                    {isUnlocked && platformCounts[galaxyId] > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-cyan-900/30 text-cyan-400">
                        <GameIcon icon="🛰️" /> {platformCounts[galaxyId]}
                      </span>
                    )}

                    {/* Resource Bonuses */}
                    {bonusLines(galaxy.resourceBonuses).map(({ resource, text, good }) => (
                      <BonusChip key={resource} text={text} good={good} />
                    ))}

                    {/* Unlock Requirement */}
                    {!isUnlocked && galaxy.unlockRequirement && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-900/30 text-amber-400">
                        <GameIcon icon="🔬" /> {technologyLabel(galaxy.unlockRequirement)}
                      </span>
                    )}

                    {/* Цена открытия — видна до клика; красным то, чего не хватает. */}
                    {!isUnlocked && (() => {
                      const cost = galaxyUnlockCost(galaxyId, costMultiplier);
                      if (cost.credits <= 0 && cost.influence <= 0) return null;
                      return (
                        <span className="px-1.5 py-0.5 rounded bg-gray-800/60 text-gray-300">
                          {cost.credits > 0 && (
                            <span className={credits.gte(cost.credits) ? '' : 'text-red-400'}>
                              <GameIcon icon="💰" /> {formatNumber(cost.credits)}
                            </span>
                          )}
                          {cost.credits > 0 && cost.influence > 0 && ' · '}
                          {cost.influence > 0 && (
                            <span className={influence.gte(cost.influence) ? '' : 'text-red-400'}>
                              <GameIcon icon="👑" /> {formatNumber(cost.influence)}
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                {/* Arrow/Action Indicator */}
                {(isUnlocked || canUnlock) && (
                  <div className="flex-shrink-0 text-gray-400">
                    <GameIcon icon="→" />
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="bg-gray-800/30 rounded-lg p-3 border border-gray-700">
        <div className="text-xs font-semibold text-white mb-1.5"><GameIcon icon="💡" /> Подсказка</div>
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div className="flex items-center gap-1.5">
            <span className="text-cyan-400"><GameIcon icon="✓" /></span>
            <span className="text-gray-400">Активная</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span><GameIcon icon="🌌" /></span>
            <span className="text-gray-400">Открытая</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span><GameIcon icon="🔒" /></span>
            <span className="text-gray-400">Заблокирована</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-green-400"><GameIcon icon="⭐" /></span>
            <span className="text-gray-400">Есть бонусы</span>
          </div>
        </div>
      </div>

      {/* Procedural Galaxies Section */}
      {proceduralUnlocked && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-white"><GameIcon icon="🌠" /> Процедурные Галактики</h3>
            <div className="text-[10px] text-gray-400">
              Открыто: {proceduralGalaxies.filter(g => g.discovered).length}/{proceduralGalaxies.length}
            </div>
          </div>

          {/* Итог: сколько дают все открытые вместе и где предел */}
          <div className="bg-purple-900/30 rounded-lg p-3 border border-purple-500/30 text-xs text-gray-300 space-y-2">
            <p>
              Бонус открытой галактики — навсегда: он переживает и престиж, и вознесение. Каждая следующая
              прибавляет меньше предыдущей, а итог к своему пределу только приближается.
            </p>
            {bonuses.totals.length > 0 ? (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                {bonuses.totals.map((total) => (
                  <li key={total.key} className="flex justify-between gap-2">
                    <span className="text-gray-400">{total.label}</span>
                    <span className="text-green-400 whitespace-nowrap">{total.progress}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-gray-400">Пока не открыта ни одна: бонусов нет.</p>
            )}
            {inSandbox && (
              <p className="text-amber-400">В песочнице галактики не ищут и не исследуют: их бонус остался бы в обычной игре.</p>
            )}
          </div>

          {/* Новая галактика: цена и причина отказа видны без нажатия */}
          {proceduralGalaxies.length === 0 || proceduralGalaxies[proceduralGalaxies.length - 1].discovered ? (
            <div className="bg-gray-800/50 rounded-lg p-3 border border-gray-600">
              <div className="flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-white font-semibold mb-0.5">
                    Найти галактику #{8 + proceduralGalaxies.length}
                  </div>
                  <div className="text-xs text-gray-400">Цена: {formatNumber(nextCost)} ₡</div>
                  {!inSandbox && credits.lt(nextCost) && (
                    <div className="text-xs text-red-400">Не хватает {formatNumber(D(nextCost).sub(credits))} ₡</div>
                  )}
                </div>
                <button
                  onClick={generateProceduralGalaxy}
                  disabled={inSandbox || credits.lt(nextCost)}
                  className="px-3 min-h-[44px] bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 
                           disabled:cursor-not-allowed text-white text-xs rounded-lg transition-colors flex-shrink-0"
                >
                  Найти
                </button>
              </div>
            </div>
          ) : null}

          {/* Procedural Galaxies List */}
          {proceduralGalaxies.length > 0 && (
            <div className="space-y-2">
              {proceduralGalaxies.map((galaxy) => {
                const isDiscovered = galaxy.discovered;
                const featureColor = getSpecialFeatureColor(galaxy.generated.specialFeature);

                return (
                  <div
                    key={galaxy.galaxyNumber}
                    className={`
                      p-3 rounded-lg border transition-all
                      ${isDiscovered
                        ? 'border-purple-500 bg-purple-900/20'
                        : 'border-gray-700 bg-gray-800/30'
                      }
                    `}
                    style={isDiscovered ? {
                      borderColor: featureColor,
                    } : undefined}
                  >
                    <div className="flex items-start gap-3">
                      {/* Icon */}
                      <div className="flex-shrink-0 w-10 h-10 flex items-center justify-center text-2xl">
                        <IconText>{!isDiscovered ? '🔒' : galaxy.completed ? '✓' : '🌠'}</IconText>
                      </div>

                      {/* Main Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-base font-bold text-white truncate">
                            #{galaxy.galaxyNumber} {localizeGeneratedName(galaxy.generated.name)}
                          </h4>
                          {galaxy.completed && (
                            <span className="flex-shrink-0 bg-green-500 text-white text-[10px] px-1.5 py-0.5 rounded">
                              ЗАВЕРШЕНА
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[10px] mb-2">
                          {/* Special Feature */}
                          {galaxy.generated.specialFeature && (
                            <span 
                              className="px-1.5 py-0.5 rounded font-semibold"
                              style={{
                                backgroundColor: featureColor + '20',
                                color: featureColor,
                              }}
                            >
                              <IconText>{SPECIAL_FEATURE_ICON[galaxy.generated.specialFeature] ?? ''}</IconText>{' '}
                              {specialFeatureLabel(galaxy.generated.specialFeature)}
                            </span>
                          )}

                          {/* Вклад этой галактики в общий итог — не паспортное число */}
                          {(bonuses.contributions.get(galaxy.galaxyNumber) ?? []).map(({ key, text }) => (
                            <BonusChip key={key} text={text} good />
                          ))}
                        </div>

                        {/* Description (only if discovered) */}
                        {isDiscovered && galaxy.generated.specialFeature && (
                          <p className="text-xs text-gray-400 italic">
                            {specialFeatureText(galaxy.generated.specialFeature)}
                          </p>
                        )}
                      </div>

                      {!isDiscovered && (
                        <div className="flex-shrink-0">
                          <button
                            onClick={() => exploreProceduralGalaxy(galaxy.galaxyNumber)}
                            disabled={inSandbox}
                            className="px-3 min-h-[44px] bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700
                                     disabled:cursor-not-allowed text-white text-xs rounded-lg transition-colors"
                          >
                            Исследовать
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
