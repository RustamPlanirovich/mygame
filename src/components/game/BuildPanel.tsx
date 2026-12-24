import { useEffect, useMemo, useRef, useState } from 'react';
import { hexDistance } from '../../core/math/hexGeometry';
import type Decimal from 'break_eternity.js';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore, buildingCostMultiplierOf, calculateCost, calculateCreditCost } from '../../features/gameStore';
import { getBasePos } from '../../core/systems/baseGrid';
import { D, formatNumber } from '../../core/math/format';
import { formatDuration } from '../../core/gameTypes.analytics';
import type {
  Building,
  BuildPanelCategory,
  DepositType,
  ResearchState,
  ResourceType,
  UiPrefsState,
} from '../../core/gameTypes';
import type { CultureBuilding, CultureBuildingEffect, CultureBuildingType } from '../../core/gameTypes.culture';
import { RESOURCE_LABEL, RESOURCE_SHORT } from '../../core/constants/labels';
import { isBuildingUnlocked, getTechnologyForBuilding } from '../../core/constants/technologies';
import { isBuildCategoryOpen, selectChapterPrestige } from '../../core/constants/chapters';
import {
  BLUEPRINT_BY_BUILDING,
  blueprintForBuilding,
  isBuildingBlueprintOwned,
} from '../../core/constants/blueprints';
import {
  BUILD_CATEGORY_TABS,
  buildingCategory,
  isBuildingPanelVisible,
  type BuildingCategory,
} from '../../core/constants/buildCategories';
import {
  getCultureBuilding,
  isCultureBuilding,
  isCultureBuildingAvailable,
  scienceToResearchRate,
} from '../../core/constants/cultureBuildings';
import { getBuildingEmoji, getDepositEmoji } from '../../core/constants/buildingEmoji';
import { getBuildingsWithCoordinates } from '../../utils/proximityHelpers';
import {
  calculateProximityBonus,
  getAdjacentBuildings,
  getTotalProximityMultiplier, ruleText
} from '../../core/math/proximity';
import { GameIcon } from '../ui/icons';
import { Tabs } from '../ui';
import { ChevronDown, ChevronRight, Lock, MoreHorizontal, Search } from 'lucide-react';
import { buildDurationSeconds } from '../../core/systems/construction';
import { BUILDING_DEPOSIT_REQUIREMENT, isDepositExhausted } from '../../core/systems/deposits';
import { canPlaceOnGrid } from '../../core/systems/defensePlacement';
import { defenseText, outputText } from '../../core/systems/buildingOutput';
import { shortageLine, shortageOf } from '../../core/systems/placement';
import { requestPlacement } from '../../features/placement';
import { useUiStore } from '../../features/uiStore';
import { BuildOptions } from './build/BuildOptions';
import { UI_COLOR, cssColor } from '../../core/tuning/colorParams';

/*
 * Строительство в стиле Industry Idle: плоский список с поиском, а не колода
 * карточек. В каждой строке ровно то, что решает выбор:
 *
 *   [✓] Нефтяная вышка  +15%  (3)                Сталь 500 · Медь 200
 *       →|  Нефть ×4  ⚡ 12/с
 *       |→  Бензин ×2, Пластик ×2
 *
 * Модификатор клетки — не декоративный процент: это реальный множитель близости
 * (proximityRules) для ВЫБРАННОЙ клетки. Тот же множитель применяет тик, поэтому
 * «+15%» означает ровно +15% к производству именно здесь.
 *
 * Над списком — вкладки-категории (Scens/17, §3.9): «Энергия», «Добыча», … Категория
 * выводится из паспорта здания (core/constants/buildCategories.ts). Внутри вкладки
 * доступное идёт первым, а закрытое технологией собирается в одну свёрнутую строку
 * «ещё N за технологиями ▸» — сотня серых строк иначе хоронила бы те пять, что можно
 * поставить прямо сейчас. Поиск ищет по всему каталогу главы, мимо вкладок: игрок, который
 * набрал «сталь», не должен гадать, в какой категории лежит плавильня.
 */

/*
 * Какому зданию нужна какая жила — таблица одна на всю игру (core/systems/deposits.ts).
 * Здесь лежала её четвёртая копия; от неё зависит не только «можно ли поставить», но и
 * «разрушено ли здание», так что расхождение копий стало бы видимым багом.
 */
const DEPOSIT_BY_BUILDING = BUILDING_DEPOSIT_REQUIREMENT;

const DEPOSIT_LABEL: Record<DepositType, string> = {
  ore: 'Руда',
  ice: 'Лёд',
  carbon: 'Углерод',
  natural_gas: 'Природный газ',
  oil: 'Нефть',
  sand: 'Песок',
  uranium: 'Уран',
  chrome: 'Хром',
  titanium: 'Титан',
  copper: 'Медь',
};

/*
 * Фильтры панели живут в сейве СЛОТА (bigplan.md, пункт 30.2), а не в localStorage.
 * Ключ localStorage был один на браузер: настройки одной партии применялись ко всем
 * остальным, а на другом устройстве не применялись вовсе. Старый ключ подчищает
 * cleanupLegacyLocalStorage().
 */
type Filters = UiPrefsState['buildPanel'];

/**
 * Культурное здание, если это оно. У культурных зданий своя карточка (cultureBuildings.ts):
 * культура, наука и счастье в `production` не видны, а именно они решают выбор.
 */
const cultureDefOf = (id: string): CultureBuilding | undefined =>
  isCultureBuilding(id) ? getCultureBuilding(id as CultureBuildingType) : undefined;

/** Сколько ссылка «покажи это здание» ждёт, пока каталог откроется: он грузится отдельным файлом. */
const FOCUS_FRESH_MS = 5000;
const freshFocus = (focus: { buildingId: string; at: number } | null): string | null =>
  focus && Date.now() - focus.at < FOCUS_FRESH_MS ? focus.buildingId : null;

/** Здания за квантовыми чертежами — их единицы, проверять весь каталог незачем. */
const BLUEPRINT_BUILDING_IDS = Object.keys(BLUEPRINT_BY_BUILDING);

/** Подпись особого эффекта культурного здания — ровно того, что применяет тик (bigplan 52). */
function cultureEffectLabel(effect: CultureBuildingEffect): string {
  const pct = `${Math.round(effect.value * 100)} %`;
  switch (effect.type) {
    case 'global_productivity':
      return `+${pct} выпуска базы`;
    case 'research_speed':
      return `+${pct} к исследованиям`;
    case 'pollution_reduction':
      return `−${pct} отходов`;
  }
}

/**
 * Что культурное здание даёт базе — одной строкой, как вход/выход у завода. «Наука» теперь
 * очки исследований, поэтому и показывается уже переведённой.
 */
function cultureYield(def: CultureBuilding): string {
  const research = def.sciencePerSecond.mul(scienceToResearchRate());
  return [
    def.culturePerSecond.gt(0) ? `+${formatNumber(def.culturePerSecond)} культуры/с` : null,
    research.gt(0) ? `+${formatNumber(research)} очков исследований/с` : null,
    def.happinessBonus > 0 ? `+${def.happinessBonus} счастья` : null,
    ...(def.specialEffects ?? []).map(cultureEffectLabel),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Почему здание закрыто так, что уходит в свёрнутый хвост списка. Чертёж сюда не входит:
 * здание за чертежом видно в общем списке с ценой в QP — это выбор игрока, а не «ещё рано».
 */
function gateOf(
  id: string,
  technologies: ResearchState['technologies'],
  cultureLevel: number,
): 'tech' | 'culture' | null {
  if (!isBuildingUnlocked(id, technologies)) return 'tech';
  if (isCultureBuilding(id) && !isCultureBuildingAvailable(id as CultureBuildingType, cultureLevel)) {
    return 'culture';
  }
  return null;
}

export function BuildPanel() {
  const buildings = useGameStore((s) => s.buildings);
  const research = useGameStore((s) => s.research);
  // Культурный уровень открывает культурные здания так же, как технология — заводы.
  const cultureLevel = useGameStore((s) => s.culture.currentLevel);
  const prestigeCount = useGameStore(selectChapterPrestige);
  /*
   * Здания, ждущие квантового чертежа (Scens/18, §6). Селектор, а не getState() в рендере:
   * чертёж покупают в другой панели, и список обязан перестроиться, как только это случилось.
   * Чертежей — единицы, а useShallow держит ссылку, пока их состав не изменился.
   */
  const blueprintLockedIds = useGameStore(
    useShallow((s) => BLUEPRINT_BUILDING_IDS.filter((id) => !isBuildingBlueprintOwned(id, s))),
  );
  const blueprintLocked = useMemo(() => new Set(blueprintLockedIds), [blueprintLockedIds]);
  const selectBuild = useGameStore((s) => s.selectBuild);
  const setHighlightedBuilding = useGameStore((s) => s.setHighlightedBuilding);
  const highlightedBuildingId = useGameStore((s) => s.grid.highlightedBuildingId);
  // Совет Аналитика (подпрограмма «oracle»): метка на строке, а не только в «Автоматике» —
  // строят здесь, и искать совет в другой панели никто не будет. Пустой, пока аренда не оплачена.
  const oracleId = useGameStore((s) => s.demons.oracleRecommendationId);
  const oracleRoi = useGameStore((s) => s.demons.oracleRecommendationRoiSeconds);

  // Активная сетка: платформа, если игрок на ней, иначе главная база.
  const grid = useGameStore(
    useShallow((s) => {
      const platformId = s.galaxies.activePlatformId;
      const active =
        (platformId ? s.galaxies.platforms.find((p) => p.id === platformId)?.grid : null) ?? s.grid;
      return {
        tiles: active.tiles,
        deposits: active.deposits,
        // Остатки жил (bigplan.md, пункт 38): на выработанной шахту ставить нельзя.
        depositReserves: active.depositReserves,
        selected: active.selected,
        selectedBuildId: active.selectedBuildId,
        width: active.width,
        height: active.height,
        // Клетка базы закрепляется расширением сектора — центр поля ей больше не равен.
        basePos: active.basePos ?? null,
      };
    }),
  );

  /*
   * Доступность считается по складу ГЛАВНОЙ БАЗЫ — и когда игрок стоит на платформе тоже
   * (bigplan.md, пункт 45).
   *
   * Панель раньше брала склад платформы, а `placeSelectedBuildAt` списывал стоимость с базы.
   * Расхождение выглядело как поломка: на свежей платформе всё серое («не хватает ресурсов»),
   * хотя стройка проходит, — или наоборот, здание подсвечено как доступное, клик ничего не
   * делает и никто не объясняет почему.
   */
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const onPlatform = useGameStore((s) => Boolean(s.galaxies.activePlatformId));

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  // Меню «⋯» — не настройка партии, а раскрытый на минуту блок: в сейве ему не место.
  const [optionsOpen, setOptionsOpen] = useState(false);
  const filters = useGameStore((s) => s.uiPrefs.buildPanel);
  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  // Никакого локального состояния и никакой записи в localStorage: значение и его
  // хранение — одно и то же место, поэтому разъехаться им негде.
  const patch = (next: Partial<Filters>) => setUiPrefs({ buildPanel: next });

  // Поиск дебаунсится: список перерисовывается вместе с тиком игры.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedQuery(query), 150);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  /*
   * Здание, ради которого сюда пришли по ссылке цели (bigplan 73): первой строкой и в рамке, мимо
   * вкладки, поиска и фильтров, — «Показать где» открывала каталог, в котором плавильни не было видно.
   * Живёт до первого своего выбора: другой вкладки, поиска или закрытия каталога.
   */
  const buildFocus = useUiStore((s) => s.buildFocus);
  const [focusId, setFocusId] = useState(() => freshFocus(buildFocus));
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const id = freshFocus(buildFocus);
    if (!id) return;
    setFocusId(id);
    setQuery('');
    setDebouncedQuery('');
    listRef.current?.scrollTo({ top: 0 });
  }, [buildFocus]);

  const selectedKey = grid.selected ? `${grid.selected.x},${grid.selected.y}` : null;
  const tileDeposit = selectedKey ? grid.deposits?.[selectedKey] ?? null : null;
  // Выработанная жила: месторождение на клетке ещё показывается, но добывать там нечего.
  const tileDepositExhausted = Boolean(
    selectedKey && tileDeposit && isDepositExhausted(grid.depositReserves, selectedKey),
  );
  const tileOccupied = selectedKey ? Boolean(grid.tiles[selectedKey]) : false;
  const basePos = getBasePos(grid);
  const isBaseTile =
    grid.selected !== null && grid.selected.x === basePos.x && grid.selected.y === basePos.y;
  const canBuildHere = Boolean(grid.selected) && !tileOccupied && !isBaseTile;

  // Сколько зданий каждого типа уже стоит на карте.
  const placedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const id of Object.values(grid.tiles)) counts[id] = (counts[id] ?? 0) + 1;
    return counts;
  }, [grid.tiles]);

  /*
   * Модификаторы клетки. Соседей вокруг выбранной клетки достаточно найти ОДИН раз
   * на максимальный радиус правил, а не на каждое здание из каталога: иначе список
   * из ~150 зданий обходил бы всю сетку 150 раз при каждом клике по клетке.
   */
  const tileModifiers = useMemo(() => {
    const out: Record<string, number> = {};
    if (!grid.selected) return out;

    const placed = getBuildingsWithCoordinates(buildings, grid.tiles);
    const maxRadius = buildings.reduce((max, b) => {
      for (const rule of b.proximityRules ?? []) max = Math.max(max, rule.radius);
      return max;
    }, 0);
    if (maxRadius === 0) return out;

    const neighbors = getAdjacentBuildings(grid.selected.x, grid.selected.y, maxRadius, placed);

    for (const b of buildings) {
      if (!b.proximityRules?.length) continue;
      const inRange = neighbors.filter((n) => {
        if (!n.coord) return false;
        // Расстояние в шагах по сотам (bigplan.md, пункты 21, 31):
        // подсказка о бонусах должна совпадать с тем, что реально посчитает движок.
        const distance = hexDistance(n.coord.x, n.coord.y, grid.selected!.x, grid.selected!.y);
        return b.proximityRules!.some((rule) => distance <= rule.radius);
      });
      const multiplier = getTotalProximityMultiplier(
        calculateProximityBonus(b, inRange, b.proximityRules),
      );
      const percent = Math.round((multiplier - 1) * 100);
      if (percent !== 0) out[b.id] = percent;
    }
    return out;
  }, [buildings, grid.tiles, grid.selected]);

  const affordable = useMemo(() => {
    const map: Record<string, boolean> = {};
    // Множитель политик один на весь каталог — не пересчитывать его на каждое здание.
    const multiplier = buildingCostMultiplierOf(useGameStore.getState());
    for (const b of buildings) {
      const cost = calculateCost(b, multiplier);
      map[b.id] =
        credits.gte(calculateCreditCost(b, multiplier)) &&
        Object.entries(cost).every(([res, amount]) => {
          const r = resources[res as ResourceType];
          return Boolean(r) && r.amount.gte(amount);
        });
    }
    return map;
  }, [buildings, resources, credits]);

  /*
   * Каталог этой главы — одна точка правды для вкладок, поиска и списка. Здание из главы,
   * которая ещё не наступила, не показывается вовсе: подсказка «требуется технология X»
   * вела бы к технологии, которой в дереве игрока нет, а культурное здание до раздела
   * «Культура» — к системе, которой нет на экране.
   */
  // Замок первого забега (Scens/19, этап 1.1): вкладка каталога появляется своим шагом цепочки
  // (переработка — после исследований, оборона — с волной). Вкладки считаются по каталогу,
  // поэтому закрытая категория исчезает вместе со своими зданиями, а не серым ярлыком.
  const scenario = useGameStore((s) => s.scenario);
  const panelCatalog = useMemo(
    () =>
      buildings.filter(
        (b) =>
          isBuildingPanelVisible(b, prestigeCount) &&
          isBuildCategoryOpen(buildingCategory(b), prestigeCount, scenario) &&
          // Оборона чужой сетки здесь не работает — и в списке её нет (bigplan 52).
          canPlaceOnGrid(b.id, onPlatform ? 'platform' : 'base'),
      ),
    [buildings, prestigeCount, scenario, onPlatform],
  );

  const categoryOf = useMemo(() => {
    const map: Record<string, BuildingCategory> = {};
    for (const b of buildings) map[b.id] = buildingCategory(b);
    return map;
  }, [buildings]);

  // Пустая категория вкладкой не показывается: «Оборона» без единого здания в этой главе —
  // тот же вопрос «а почему пусто?», что и серая кнопка закрытого раздела.
  const tabs = useMemo(() => {
    const present = new Set(panelCatalog.map((b) => categoryOf[b.id]));
    return BUILD_CATEGORY_TABS.filter((tab) => tab.id === 'all' || present.has(tab.id as BuildingCategory));
  }, [panelCatalog, categoryOf]);

  const searching = debouncedQuery.trim().length > 0;
  // Сохранённая вкладка могла опустеть (или прийти из сейва другой главы) — тогда «Все».
  // В сейв это не пишется: вернётся глава — вернётся и вкладка.
  const savedCategory: BuildPanelCategory = tabs.some((tab) => tab.id === filters.category)
    ? filters.category
    : 'all';
  const focused = focusId && !searching ? (panelCatalog.find((b) => b.id === focusId) ?? null) : null;
  // Вкладка — та, где здание лежит: игрок запомнит, где его искать в следующий раз.
  const activeCategory: BuildPanelCategory = searching ? 'all' : focused ? categoryOf[focused.id] : savedCategory;

  const { open, gated } = useMemo(() => {
    let list = panelCatalog;

    if (searching) {
      // Поиск — по всему каталогу главы, мимо вкладок.
      const q = debouncedQuery.trim().toLowerCase();
      const matchesResource = (dict?: Partial<Record<ResourceType, unknown>>) =>
        dict
          ? Object.keys(dict).some((res) => {
              const label = RESOURCE_LABEL[res as ResourceType]?.toLowerCase() ?? '';
              return label.includes(q) || res.toLowerCase().includes(q);
            })
          : false;

      list = list.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.description?.toLowerCase().includes(q) ||
          matchesResource(b.production) ||
          matchesResource(b.consumption) ||
          matchesResource(b.baseCost),
      );
    } else if (activeCategory !== 'all') {
      list = list.filter((b) => categoryOf[b.id] === activeCategory);
    }

    if (filters.onlyAffordable) {
      list = list.filter((b) => affordable[b.id]);
    }
    if (filters.onlyPositive) {
      list = list.filter((b) => (tileModifiers[b.id] ?? 0) > 0);
    }

    const sorted = [...list].sort((a, b) => {
      if (filters.sortBy === 'placed') return (placedCounts[b.id] ?? 0) - (placedCounts[a.id] ?? 0);
      if (filters.sortBy === 'cost') {
        const costOf = (x: Building) =>
          Object.values(calculateCost(x)).reduce(
            (sum, amount) => sum + amount.toNumber(),
            calculateCreditCost(x).toNumber(),
          );
        return costOf(a) - costOf(b);
      }
      return a.name.localeCompare(b.name);
    });

    // Клетка с месторождением: подходящий добытчик всегда первым — это единственное,
    // что здесь вообще можно построить, искать его в общем списке бессмысленно.
    if (tileDeposit) {
      sorted.sort((a, b) => {
        const aMatch = DEPOSIT_BY_BUILDING[a.id] === tileDeposit ? 0 : 1;
        const bMatch = DEPOSIT_BY_BUILDING[b.id] === tileDeposit ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    // Доступное первым, за ним — ждущее чертежа, в хвосте — закрытое технологией.
    // Разбиение сохраняет порядок сортировки внутри каждой группы.
    const ready: Building[] = [];
    const needBlueprint: Building[] = [];
    const closed: { building: Building; gate: 'tech' | 'culture' }[] = [];
    for (const b of sorted) {
      if (b === focused) continue;
      const gate = gateOf(b.id, research.technologies, cultureLevel);
      if (gate) closed.push({ building: b, gate });
      else if (blueprintLocked.has(b.id)) needBlueprint.push(b);
      else ready.push(b);
    }
    return { open: [...(focused ? [focused] : []), ...ready, ...needBlueprint], gated: closed };
  }, [
    panelCatalog,
    categoryOf,
    searching,
    debouncedQuery,
    activeCategory,
    filters,
    affordable,
    tileModifiers,
    placedCounts,
    research.technologies,
    cultureLevel,
    blueprintLocked,
    tileDeposit,
    focused,
  ]);

  // Свёрнутый хвост — это флажок «свернуть закрытые» из меню «⋯», а не отдельное локальное
  // состояние: одно значение в сейве слота, и клик по строке меняет ровно его.
  const gatedCollapsed = filters.onlyUnlocked;
  const gatedLabel = gated.every((g) => g.gate === 'tech')
    ? 'за технологиями'
    : gated.every((g) => g.gate === 'culture')
      ? 'за культурным уровнем'
      : 'за технологиями и культурой';
  const shownCount = open.length + (gatedCollapsed ? 0 : gated.length);
  // Фильтр, спрятанный в «⋯», иначе выглядит как «зданий нет», и не догадаться, где их вернуть.
  const filtersHideRows = filters.onlyPositive || filters.onlyAffordable;

  const pickCategory = (category: BuildPanelCategory) => {
    patch({ category });
    setFocusId(null);
    // Клик по вкладке посреди поиска — это «покажи категорию», а не «ищи внутри неё».
    if (query) {
      setQuery('');
      setDebouncedQuery('');
    }
  };

  const handlePick = (b: Building, unlocked: boolean) => {
    if (!unlocked) return;

    const requiredDeposit = DEPOSIT_BY_BUILDING[b.id];
    const fitsTile = canBuildHere && (!requiredDeposit || requiredDeposit === tileDeposit);

    // Клик по уже выбранному зданию снимает режим строительства.
    if (grid.selectedBuildId === b.id && !fitsTile) {
      selectBuild(null);
      setHighlightedBuilding(null);
      return;
    }

    selectBuild(b.id);
    setHighlightedBuilding(b.id);

    // Клетка уже выбрана и подходит — ставим сразу, без второго клика по карте.
    // Не хватает ресурсов — здание останется в руке, а стор скажет, чего именно не хватило.
    if (fitsTile && grid.selected) requestPlacement(grid.selected);
  };

  const renderRow = (b: Building) => {
    const techUnlocked = isBuildingUnlocked(b.id, research.technologies);
    // Квантовый чертёж (Scens/18, §6): здание видно, но не строится без него.
    const blueprint = blueprintForBuilding(b.id);
    const needsBlueprint = Boolean(blueprint) && blueprintLocked.has(b.id);
    // Культурное здание открывается культурным уровнем — тот же замок, что был у списка
    // в панели «Культура» (isCultureBuildingAvailable), чтобы место постройки его не обходило.
    const cultureDef = cultureDefOf(b.id);
    const cultureLocked = gateOf(b.id, research.technologies, cultureLevel) === 'culture';
    const unlocked = techUnlocked && !needsBlueprint && !cultureLocked;
    const requiredTech = techUnlocked ? null : getTechnologyForBuilding(b.id);
    const armed = grid.selectedBuildId === b.id;
    const highlighted = highlightedBuildingId === b.id;
    const modifier = tileModifiers[b.id] ?? 0;
    const placed = placedCounts[b.id] ?? 0;
    const cost = calculateCost(b);
    const creditCost = calculateCreditCost(b);
    const canPay = affordable[b.id];
    const requiredDeposit = DEPOSIT_BY_BUILDING[b.id];
    // Выработанная жила — такой же отказ, как её отсутствие: строить шахту негде.
    // Нехватку называем в самой строке: красная цена не говорила, сколько ещё копить (bigplan 71).
    const lack =
      unlocked && !canPay
        ? shortageLine(
            shortageOf(cost, creditCost, (r) => ({ held: resources[r]?.amount ?? D(0), cap: resources[r]?.max ?? D(0) }), credits),
          )
        : '';
    const depositMismatch =
      Boolean(requiredDeposit) && (tileDeposit !== requiredDeposit || tileDepositExhausted);

    const inputs = Object.entries(b.consumption ?? {});
    const outputs = Object.entries(b.production ?? {});

    return (
      <div
        key={b.id}
        onMouseEnter={() => unlocked && setHighlightedBuilding(b.id)}
        onMouseLeave={() => grid.selectedBuildId !== b.id && setHighlightedBuilding(null)}
        className="border-b transition-colors"
        style={{
          borderColor: 'var(--edge-subtle)',
          boxShadow: focused?.id === b.id ? 'inset 0 0 0 2px var(--accent)' : undefined,
          background: armed
            ? cssColor(UI_COLOR.mint[400], 0.12)
            : highlighted
              ? cssColor(UI_COLOR.azure[400], 0.07)
              : 'transparent',
          opacity: unlocked ? 1 : 0.45,
        }}
      >
        <button
          type="button"
          onClick={() => handlePick(b, unlocked)}
          disabled={!unlocked}
          title={buildTooltip(b, cost, creditCost, modifier, requiredDeposit)}
          className="flex w-full items-start gap-2 px-3 py-2 text-left disabled:cursor-not-allowed"
        >
          {/* флажок = «этим строим сейчас» */}
          <span
            className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border"
            style={{
              borderColor: armed ? 'var(--accent)' : 'var(--edge-strong)',
              background: armed ? 'var(--accent)' : 'transparent',
            }}
          >
            {armed && (
              <svg viewBox="0 0 24 24" width="10" height="10" fill="var(--ink-950)">
                <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
              </svg>
            )}
          </span>

          <GameIcon
            icon={getBuildingEmoji(b.id)}
            size={15}
            className={`mt-px shrink-0 ${armed ? 'text-accent' : 'text-content-muted'}`}
          />

          <div className="min-w-0 flex-1">
            {/* название + модификатор клетки + сколько уже стоит */}
            <div className="flex items-baseline gap-1.5">
              {/* Не по карману — гасим название, а не строку целиком: строку ещё
                  можно нажать, чтобы запомнить выбор и построить, когда накопится. */}
              <span
                className={`truncate text-xs font-semibold ${
                  canPay ? 'text-content-primary' : 'text-content-muted'
                }`}
              >
                {b.name}
              </span>
              {grid.selected && (
                <span
                  className={`font-mono text-3xs font-bold ${
                    modifier > 0
                      ? 'text-accent'
                      : modifier < 0
                        ? 'text-danger'
                        : 'text-content-faint'
                  }`}
                  title="Модификатор этой клетки: бонус или штраф от соседних зданий"
                >
                  {modifier > 0 ? '+' : ''}
                  {modifier}%
                </span>
              )}
              <span className="font-mono text-3xs text-content-faint">({placed})</span>
              {oracleId === b.id && oracleRoi != null && (
                <span
                  className="shrink-0 whitespace-nowrap rounded-sm border px-1 text-3xs font-bold text-accent"
                  style={{ borderColor: 'var(--accent)' }}
                  title={`Аналитик: из доступных зданий это окупится быстрее всех — за ${formatDuration(Math.max(1, Math.ceil(oracleRoi)))}`}
                >
                  <GameIcon icon="🔮" size={11} /> совет
                </span>
              )}
            </div>

            {/* вход / выход */}
            {inputs.length > 0 || b.energyConsumption ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-3xs text-content-muted">
                <GameIcon icon="import" size={11} className="text-warning" />
                {inputs.map(([res, amount]) => (
                  <span key={res} className="whitespace-nowrap">
                    <GameIcon icon={RESOURCE_SHORT[res as ResourceType]} size={11} />{' '}
                    {RESOURCE_LABEL[res as ResourceType]} ×{formatNumber(amount)}
                  </span>
                ))}
                {b.energyConsumption && b.energyConsumption.gt(0) && (
                  <span className="whitespace-nowrap text-content-faint">
                    <GameIcon icon="bolt" size={11} /> {formatNumber(b.energyConsumption)}/с
                  </span>
                )}
              </div>
            ) : null}

            {outputs.length > 0 ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-3xs text-info">
                <GameIcon icon="export" size={11} className="text-accent" />
                {outputs.map(([res, amount]) => (
                  <span key={res} className="whitespace-nowrap">
                    <GameIcon icon={RESOURCE_SHORT[res as ResourceType]} size={11} />{' '}
                    {RESOURCE_LABEL[res as ResourceType]} ×{formatNumber(amount)}
                  </span>
                ))}
              </div>
            ) : cultureDef && cultureYield(cultureDef) ? (
              <div className="mt-0.5 text-3xs text-info">{cultureYield(cultureDef)}</div>
            ) : (
              inputs.length === 0 && (
                <div className="mt-0.5 line-clamp-1 text-3xs text-content-faint">
                  {b.description}
                </div>
              )
            )}

            {lack && <div className="mt-0.5 text-3xs text-danger">не хватает: {lack}</div>}

            {/* почему нельзя поставить именно здесь */}
            {requiredDeposit && (
              <div
                className={`mt-0.5 text-3xs ${
                  depositMismatch ? 'text-content-faint' : 'text-accent'
                }`}
              >
                <GameIcon icon={getDepositEmoji(requiredDeposit)} size={11} /> нужно
                месторождение: {DEPOSIT_LABEL[requiredDeposit]}
              </div>
            )}
            {!unlocked && requiredTech && (
              <div className="mt-0.5 text-3xs text-danger">
                нужна технология: {requiredTech.name} ({formatNumber(requiredTech.cost)} ОИ)
              </div>
            )}
            {cultureLocked && cultureDef && (
              <div className="mt-0.5 text-3xs text-danger">
                нужен культурный уровень {cultureDef.requiredCultureLevel ?? 1}
              </div>
            )}
            {needsBlueprint && blueprint && (
              <div className="mt-0.5 text-3xs text-warning">
                чертёж «{blueprint.name}»: {blueprint.cost} QP — панель «Престиж»
              </div>
            )}
          </div>

          {/* цена: то, что реально списывается при постройке */}
          <div className="flex shrink-0 flex-col items-end gap-0.5">
            {!unlocked ? (
              <Lock size={13} className="text-content-faint" />
            ) : (
              Object.entries(cost).map(([res, amount]) => {
                const r = resources[res as ResourceType];
                const enough = Boolean(r) && r.amount.gte(amount);
                // Цена выше ёмкости склада — ждать бесполезно: накопитель не наполнится
                // никогда (турель 550 ⚡ при ёмкости 500). Это другая подсказка, чем «не хватает».
                const overCap = Boolean(r) && r.max.gt(0) && amount.gt(r.max);
                return (
                  <span
                    key={res}
                    className={`whitespace-nowrap font-mono text-3xs tabular-nums ${
                      enough ? 'text-info' : overCap ? 'text-warning' : 'text-danger'
                    }`}
                    title={`${RESOURCE_LABEL[res as ResourceType]}: ${formatNumber(amount)}${
                      enough
                        ? ''
                        : overCap
                          ? ` — больше ёмкости (${formatNumber(r.max)}): сначала поднимите лимит хранения`
                          : ' — не хватает'
                    }`}
                  >
                    {formatNumber(amount)}{' '}
                    <GameIcon icon={RESOURCE_SHORT[res as ResourceType]} size={11} />
                  </span>
                );
              })
            )}
            {/* Кредиты списываются вместе с ресурсами (аудит 12.2026, п. 72) — и видны так же. */}
            {unlocked && creditCost.gt(0) && (
              <span
                className={`whitespace-nowrap font-mono text-3xs tabular-nums ${
                  credits.gte(creditCost) ? 'text-info' : 'text-danger'
                }`}
                title={`Кредиты: ${formatNumber(creditCost)}${
                  credits.gte(creditCost) ? '' : ` — не хватает ${formatNumber(creditCost.sub(credits))}`
                }`}
              >
                {formatNumber(creditCost)} ₡
              </span>
            )}
            {unlocked && Object.keys(cost).length === 0 && !creditCost.gt(0) && (
              <span className="font-mono text-3xs text-accent">бесплатно</span>
            )}
            {/*
              Время постройки (bigplan.md, пункт 18): игрок должен видеть его ДО клика.
              Считается с учётом кривой обучения, поэтому у уже привычного здания
              показанное время меньше.
            */}
            {unlocked && (
              <span
                className="whitespace-nowrap font-mono text-3xs tabular-nums text-content-faint"
                title="Время постройки. Уменьшается по мере того, как вы строите такие здания."
              >
                ~{buildDurationSeconds(b, placed)}с
              </span>
            )}
          </div>
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* ——— контекст: куда именно мы строим ——— */}
      <div
        className="shrink-0 border-b px-3 py-2"
        style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
      >
        {grid.selected ? (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-content-faint">Клетка</span>
            <span className="font-mono font-semibold text-content-primary">
              ({grid.selected.x}, {grid.selected.y})
            </span>
            {tileDeposit ? (
              <span className={tileDepositExhausted ? 'badge badge-warning' : 'badge badge-accent'}>
                <GameIcon
                  icon={tileDepositExhausted ? 'broken_image' : getDepositEmoji(tileDeposit)}
                  size={12}
                />
                {DEPOSIT_LABEL[tileDeposit]}
                {tileDepositExhausted ? ' · выработано' : ''}
              </span>
            ) : null}
            {tileOccupied && <span className="badge badge-warning">клетка занята</span>}
            {isBaseTile && <span className="badge badge-info">база</span>}
          </div>
        ) : (
          <div className="text-xs text-content-faint">
            Выберите здание — затем клетку на карте. Или сначала клетку, чтобы видеть её модификаторы.
          </div>
        )}
        {/* Два разных склада — самая частая причина «почему не строится» на платформе. */}
        {onPlatform && (
          <div className="mt-1.5 text-[11px] leading-snug text-content-faint">
            Вы строите на платформе. Стройматериалы списываются со склада{' '}
            <span className="text-content-primary">главной базы</span>, а сырьё для работы зданий
            берётся со склада <span className="text-content-primary">платформы</span> — привезите
            его караваном. Энергия у платформы своя: без генератора заводы стоять будут.
          </div>
        )}
      </div>

      {/* ——— поиск и меню «⋯» ——— */}
      <div className="shrink-0 px-3 pt-2">
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Введите название здания или ресурса"
              className="w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            aria-expanded={optionsOpen}
            aria-label="Фильтры и сортировка"
            title={
              filtersHideRows
                ? 'Фильтры и сортировка — включён фильтр, часть зданий скрыта'
                : 'Фильтры и сортировка'
            }
            className="icon-btn relative shrink-0"
            style={optionsOpen ? { color: 'var(--accent)' } : undefined}
          >
            <MoreHorizontal size={16} />
            {filtersHideRows && (
              <span
                className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
                style={{ background: 'var(--accent)' }}
              />
            )}
          </button>
        </div>
      </div>
      {optionsOpen && <BuildOptions filters={filters} onChange={patch} />}

      {/* ——— вкладки-категории ——— */}
      <div className="shrink-0 overflow-x-auto px-1 pt-1">
        <Tabs
          items={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}
          value={activeCategory}
          onChange={pickCategory}
          size="sm"
          scroll
        />
      </div>

      {/* ——— список ——— */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        {open.map(renderRow)}

        {/*
          Закрытое технологией — одной строкой в хвосте: список показывает, что можно
          поставить сейчас, а не всё, что когда-нибудь откроется.
        */}
        {gated.length > 0 && (
          <button
            type="button"
            onClick={() => patch({ onlyUnlocked: !gatedCollapsed })}
            aria-expanded={!gatedCollapsed}
            className="flex w-full items-center gap-1.5 border-b px-3 py-2 text-left text-3xs text-content-muted transition-colors hover:bg-white/[0.04]"
            style={{ borderColor: 'var(--edge-subtle)' }}
          >
            <Lock size={11} className="shrink-0 text-content-faint" />
            {gatedCollapsed ? (
              <>
                <span className="flex-1">
                  ещё {gated.length} {gatedLabel}
                </span>
                <ChevronRight size={12} className="shrink-0" />
              </>
            ) : (
              <>
                <span className="flex-1">свернуть закрытые ({gated.length})</span>
                <ChevronDown size={12} className="shrink-0" />
              </>
            )}
          </button>
        )}
        {!gatedCollapsed && gated.map((g) => renderRow(g.building))}

        {open.length === 0 && gated.length === 0 && (
          <div className="empty-state m-3">
            {filtersHideRows
              ? 'Ничего не найдено. Снимите фильтры в меню «⋯» или измените запрос.'
              : 'Ничего не найдено. Измените запрос.'}
          </div>
        )}
      </div>

      {/* ——— подвал: что происходит по клику ——— */}
      <div
        className="shrink-0 border-t px-3 py-1.5 text-3xs text-content-faint"
        style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
      >
        {grid.selectedBuildId ? (
          <span className="text-accent">
            Режим строительства: {buildings.find((b) => b.id === grid.selectedBuildId)?.name}. Нажатие
            на клетку — поставить, на строку — отменить.
          </span>
        ) : (
          <span>
            {searching
              ? `Найдено ${open.length + gated.length} по всему каталогу. `
              : `Показано ${shownCount} из ${panelCatalog.length}. `}
            {/* Клавиш и наведения у пальца нет: на телефоне — что делать касанием (bigplan 71). */}
            <span className="hidden [@media(hover:none)]:inline">
              Коснитесь здания, затем клетки на карте.
            </span>
            <span className="[@media(hover:none)]:hidden">
              Наведение подсвечивает такие здания на карте.{' '}
              {/* Массовое выделение (пункты 10, 28) иначе никак не обнаружить: жестам неоткуда
                  взяться в интерфейсе, а Alt+drag не угадывается. */}
              <span className="text-content-muted">
                Alt+рамка — выделить здания, Shift+клик — добавить, Esc — снять.
              </span>
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

function buildTooltip(
  b: Building,
  cost: Partial<Record<ResourceType, Decimal>>,
  creditCost: Decimal,
  modifier: number,
  requiredDeposit?: DepositType,
): string {
  const line = (label: string, dict?: Partial<Record<ResourceType, Decimal>>, suffix = '') => {
    if (!dict || Object.keys(dict).length === 0) return null;
    const parts = Object.entries(dict).map(
      ([res, amount]) => `${formatNumber(amount)} ${RESOURCE_LABEL[res as ResourceType]}${suffix}`,
    );
    return `${label}: ${parts.join(', ')}`;
  };

  const output = outputText(b, 1);

  return [
    b.name,
    b.description,
    [line('Стоимость', cost), creditCost.gt(0) ? `${formatNumber(creditCost)} ₡` : null]
      .filter(Boolean)
      .join(', ') || null,
    // Очки, влияние, урон и щит — тоже: «сколько влияния даёт Политический Центр» узнавали, построив его.
    output ? `Производит: ${output}` : null,
    defenseText(b),
    line('Потребляет', b.consumption, '/с'),
    b.energyConsumption?.gt(0) ? `Энергия: ${formatNumber(b.energyConsumption)}/с` : null,
    requiredDeposit ? `Требует месторождение: ${DEPOSIT_LABEL[requiredDeposit]}` : null,
    modifier !== 0 ? `Модификатор клетки: ${modifier > 0 ? '+' : ''}${modifier}%` : null,
    ...(b.proximityRules ?? []).map((rule) => `• ${ruleText(rule)}`),
  ]
    .filter(Boolean)
    .join('\n');
}
