/**
 * ЗАБЕГ НА ПЛАНЕТЕ: какую карту можно выбрать и с чего на ней начинается забег.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Бонусы планет — `mapBonuses.ts`.
 */

import type { GameState, ResourceType } from '../gameTypes';
import type { GeneratedMapData, MapId } from '../gameTypes.maps';
import type { MapUnlockProgress } from '../constants/maps';
import { getMapDefinition, isMapUnlocked, isSandboxMap } from '../constants/maps';
import { depositRateOf, getBasePos, mapDepositOptions, runGridSize } from './baseGrid';
import { generateDepositField } from './deposits';
import { seededRng } from '../math/seededRng';
import { D } from '../math/format';
import { BASE_RESOURCE_MAX, stockWithReserve } from './baseStorage';
import { firstWaveDelaySeconds, isFirstRun } from '../constants/combatParams';
import { chapterPrestigeOf, isFeatureUnlocked } from '../constants/chapters';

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
export function mapRunPatch(
  state: GameState,
  mapId: MapId,
  mapDef: NonNullable<ReturnType<typeof getMapDefinition>>,
  /** `seed` — карта дня (Scens/19, этап 7): одна раскладка на всех; без него — по часам. */
  opts: { keepEconomy: boolean; seed?: number },
): Pick<GameState, 'maps' | 'grid' | 'resources' | 'currency' | 'combat' | 'buildings'> {
  // Seed карты: заданный (карта дня) или по часам.
  const newSeed = opts.seed ?? Date.now();

  /*
   * Размер поля — карта плюс уже купленные уровни «Расширить поле» (runGridSize). Перелёт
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
    base: getBasePos({ width, height, basePos: null }),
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
    // Угроза — счётчик этой базы: на пустом поле новой планеты прежняя раздавила бы стартовую турель.
    threat: 0,
    wave: null,
    lastWave: null,
    // Новая карта — новая база с нуля: та же отсрочка первой волны, что и у новой партии (Scens/18, §4).
    nextWaveAt: isPeaceful ? Date.now() + 999999999 : Date.now() + firstWaveDelaySeconds(isFirstRun(state) && opts.seed === undefined) * 1000,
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
      tilePaidCredits: {},
      tileUpgradeCredits: {},
      buffers: newBuffers,
    },
    resources: newResources,
    currency: newCurrency,
    combat: newCombat,
    buildings: newBuildings,
  };
}

/**
 * Пожизненные счётчики игрока: песочница их не двигает (bigplan 73).
 *
 * Достижения в ней не открываются, но условия многих читают «за всё время» — произведённое, сбитых
 * врагов, сданные контракты. Копись они при выпуске ×10, достижения со всеми наградами пришли бы в
 * первую же секунду после выхода, уже в настоящую игру.
 */
export const lifetimeStatsOf = (
  state: Pick<GameState, 'maps' | 'stats'>,
  next: GameState['stats'],
): GameState['stats'] => (isSandboxMap(state.maps.currentMapId) ? state.stats : next);

/** Стартовая планета: сюда перезапускается протокол, пока другие планеты не открыты главой. */
export const STARTER_MAP_ID: MapId = 'map_crash_site';

/**
 * Планета следующего забега (Scens/17, §4.7). Выбор чужой планеты — возможность пятой главы
 * (`FEATURE_CHAPTER.maps`); до неё, и для любой запертой или неизвестной карты, протокол
 * перезапускается там, где упал корабль. Проверяется по состоянию ДО сброса.
 */
export function resolveRunMap(state: GameState, target: MapId | undefined): MapId {
  if (!target || target === STARTER_MAP_ID) return STARTER_MAP_ID;
  if (!isFeatureUnlocked('maps', chapterPrestigeOf(state))) return STARTER_MAP_ID;
  const def = getMapDefinition(target);
  if (!def) return STARTER_MAP_ID;
  return isMapUnlocked(def, mapUnlockProgressOf(state)) ? target : STARTER_MAP_ID;
}

/** Наиграно вместе с идущим сеансом, секунды: в записи он приписывается, а на экране ещё идёт. */
export const playtimeSecondsOf = ({ stats }: Pick<GameState, 'stats'>): number =>
  (stats?.totalPlayTime ?? 0) +
  (stats?.currentSessionStart ? Math.floor((Date.now() - stats.currentSessionStart) / 1000) : 0);

/**
 * Прогресс игрока в том виде, в каком его читают требования карт.
 *
 * Его же берёт экран выбора планеты (PrestigeMapPicker). Наигранное время — это
 * сохранённое плюс текущая сессия, иначе после перезапуска игры карта «за час игры» снова
 * оказалась бы закрытой.
 */
export function mapUnlockProgressOf(state: GameState): MapUnlockProgress {
  const playtimeSeconds = playtimeSecondsOf(state);

  return {
    unlockedTechnologies: new Set(
      Object.entries(state.research?.technologies ?? {})
        .filter(([, isUnlocked]) => isUnlocked)
        .map(([id]) => id),
    ),
    ascensionLevel: state.ascension?.ascensionCount ?? 0,
    playtimeHours: playtimeSeconds / 3600,
    openedMaps: state.maps.unlockedMaps,
  };
}
