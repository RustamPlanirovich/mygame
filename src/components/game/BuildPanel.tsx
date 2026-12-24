import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, MoreHorizontal, Search, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore, buildingCostMultiplierOf, calculateCost, calculateCreditCost } from '../../features/gameStore';
import { dropBuilding, placeFromCatalog, takeBuilding } from '../../features/placement';
import { useUiStore } from '../../features/uiStore';
import { hexDistance } from '../../core/math/hexGeometry';
import { D, formatNumber, formatTime } from '../../core/math/format';
import { calculateProximityBonus, getAdjacentBuildings, getTotalProximityMultiplier } from '../../core/math/proximity';
import { formatDuration } from '../../core/gameTypes.analytics';
import type { Building, BuildPanelCategory, ResourceType, UiPrefsState } from '../../core/gameTypes';
import { QUANTUM_BLUEPRINTS, blueprintForBuilding, isBlueprintOwned } from '../../core/constants/blueprints';
import {
  BUILD_CATEGORY_TABS,
  buildingCategory,
  isBuildingPanelVisible,
  type BuildingCategory,
} from '../../core/constants/buildCategories';
import { getDepositEmoji } from '../../core/constants/buildingEmoji';
import { isBuildCategoryOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { plural } from '../../core/i18n/plural';
import { depositLabel, resourceLabel } from '../../core/i18n/label';
import { getBasePos } from '../../core/systems/baseGrid';
import { buildingLock, compareLocks, isShipQuery, minerFor, type BuildingLock } from '../../core/systems/buildCatalog';
import { buildDurationSeconds } from '../../core/systems/construction';
import { canPlaceOnGrid } from '../../core/systems/defensePlacement';
import { depositLeft, isDepositExhausted, requiredDepositForBuilding } from '../../core/systems/deposits';
import { shortageOf } from '../../core/systems/placement';
import { shortageNote, storageBuildingFor } from '../../core/systems/priceWait';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { getBuildingsWithCoordinates } from '../../utils/proximityHelpers';
import { Tabs } from '../ui';
import { GameIcon } from '../ui/icons';
import { BuildOptions } from './build/BuildOptions';
import { BuildRow, type RowAction } from './build/BuildRow';
import { PlaceLink } from './PlaceLink';

/*
 * Каталог «Строительства»: плоский список с поиском, а не колода карточек. В строке — то, что решает
 * выбор: что здание даст, сколько стоит, чего не хватает и сколько ждать. Подробности раскрывает нажатие
 * на строку, строит только кнопка (bigplan 73, build/BuildRow.tsx).
 *
 * «Место +15 %» — не декоративный процент, а множитель близости (proximityRules) выбранной клетки: тот
 * же применяет тик.
 *
 * Над списком — вкладки-категории (Scens/17, §3.9), выводятся из паспорта здания (core/constants/
 * buildCategories.ts). Доступное идёт первым, закрытое собрано в «Откроются позже», ближайшее — сверху.
 * Поиск ищет по всему каталогу главы, мимо вкладок: игрок, который набрал «сталь», не должен гадать, в
 * какой категории лежит плавильня.
 */

/*
 * Фильтры панели живут в сейве СЛОТА (bigplan.md, пункт 30.2), а не в localStorage.
 * Ключ localStorage был один на браузер: настройки одной партии применялись ко всем
 * остальным, а на другом устройстве не применялись вовсе. Старый ключ подчищает
 * cleanupLegacyLocalStorage().
 */
type Filters = UiPrefsState['buildPanel'];

/** Сколько ссылка «покажи это здание» ждёт, пока каталог откроется: он грузится отдельным файлом. */
const FOCUS_FRESH_MS = 5000;
const freshFocus = (focus: { buildingId: string; at: number } | null): string | null =>
  focus && Date.now() - focus.at < FOCUS_FRESH_MS ? focus.buildingId : null;

/** Ресурс в паспорте здания подходит под запрос: «руда» находит и добытчик, и тех, кому она нужна. */
const mentions = (dict: Partial<Record<ResourceType, unknown>> | undefined, q: string): boolean =>
  Object.keys(dict ?? {}).some((res) => resourceLabel(res).toLowerCase().includes(q) || res.toLowerCase().includes(q));

const matches = (b: Building, q: string): boolean =>
  b.name.toLowerCase().includes(q) ||
  Boolean(b.description?.toLowerCase().includes(q)) ||
  mentions(b.production, q) ||
  mentions(b.consumption, q) ||
  mentions(b.baseCost, q);

export function BuildPanel() {
  const buildings = useGameStore((s) => s.buildings);
  const technologies = useGameStore((s) => s.research.technologies);
  const selectTile = useGameStore((s) => s.selectTile);
  // Культурный уровень открывает культурные здания так же, как технология — заводы.
  const cultureLevel = useGameStore((s) => s.culture.currentLevel);
  const prestigeCount = useGameStore(selectChapterPrestige);
  /*
   * Некупленные чертежи (Scens/18, §6). Селектор, а не getState() в рендере: чертёж покупают в другой
   * панели, и список обязан перестроиться, как только это случилось. Чертежей — единицы, а useShallow
   * держит ссылку, пока их состав не изменился.
   */
  const missingBlueprints = useGameStore(
    useShallow((s) => QUANTUM_BLUEPRINTS.filter((bp) => !isBlueprintOwned(bp, s)).map((bp) => bp.id)),
  );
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
  const tileDeposit = selectedKey ? (grid.deposits?.[selectedKey] ?? null) : null;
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
  const fleetOpen = useGameStore((s) => canOpenSection(s, 'fleet'));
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

  /** Чем закрыто здание; нет в карте — открыто. */
  const locks = useMemo(() => {
    const map = new Map<string, BuildingLock>();
    for (const b of panelCatalog) {
      const lock = buildingLock(b.id, technologies, cultureLevel, (bp) => !missingBlueprints.includes(bp.id));
      if (lock) map.set(b.id, lock);
    }
    return map;
  }, [panelCatalog, technologies, cultureLevel, missingBlueprints]);

  const affordable = useMemo(() => {
    const map: Record<string, boolean> = {};
    // Множитель политик один на весь каталог — не пересчитывать его на каждое здание.
    const multiplier = buildingCostMultiplierOf(useGameStore.getState());
    for (const b of panelCatalog) {
      map[b.id] =
        credits.gte(calculateCreditCost(b, multiplier)) &&
        Object.entries(calculateCost(b, multiplier)).every(([res, n]) => resources[res as ResourceType]?.amount.gte(n));
    }
    return map;
  }, [panelCatalog, resources, credits]);

  const searching = debouncedQuery.trim().length > 0;
  // Сохранённая вкладка могла опустеть (или прийти из сейва другой главы) — тогда «Все».
  // В сейв это не пишется: вернётся глава — вернётся и вкладка.
  const savedCategory: BuildPanelCategory = tabs.some((tab) => tab.id === filters.category) ? filters.category : 'all';

  /*
   * Первые строки, мимо вкладки, поиска и фильтров: добытчик выбранной жилы и здание, за которым привела
   * ссылка. Жила раньше сама давала добытчик в руку, и второе нажатие по ней строило (bigplan 73).
   */
  const miner = canBuildHere && tileDeposit && !tileDepositExhausted ? minerFor(tileDeposit, panelCatalog) : undefined;
  const focused = focusId && !searching ? panelCatalog.find((b) => b.id === focusId) : undefined;
  const pinned = useMemo(() => [...new Set([miner, focused])].filter((b): b is Building => Boolean(b)), [miner, focused]);
  const activeCategory: BuildPanelCategory = searching ? 'all' : focused ? categoryOf[focused.id] : savedCategory;

  // Выбрали жилу — список наверх: иначе первая строка с добытчиком осталась бы за краем.
  const minerId = miner?.id;
  useEffect(() => {
    if (minerId) listRef.current?.scrollTo({ top: 0 });
  }, [minerId, selectedKey]);

  const { open, later } = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    // Поиск — по всему каталогу главы, мимо вкладок.
    const list = panelCatalog.filter(
      (b) =>
        !pinned.includes(b) &&
        (searching ? matches(b, q) : activeCategory === 'all' || categoryOf[b.id] === activeCategory) &&
        (!filters.onlyAffordable || affordable[b.id]) &&
        (!filters.onlyPositive || (tileModifiers[b.id] ?? 0) > 0),
    );
    const costOf = (b: Building) =>
      Object.values(calculateCost(b)).reduce((sum, n) => sum + n.toNumber(), calculateCreditCost(b).toNumber());
    list.sort((a, b) => {
      if (filters.sortBy === 'placed') return (placedCounts[b.id] ?? 0) - (placedCounts[a.id] ?? 0);
      if (filters.sortBy === 'cost') return costOf(a) - costOf(b);
      return a.name.localeCompare(b.name);
    });

    const ready: Building[] = [];
    const needBlueprint: Building[] = [];
    const closed: Building[] = [];
    for (const b of list) {
      const lock = locks.get(b.id);
      if (!lock) ready.push(b);
      // Здание за своим чертежом — выбор игрока, а не «ещё рано»: оно в общем списке, после доступных.
      else if (lock.kind === 'blueprint' && blueprintForBuilding(b.id) === lock.blueprint) needBlueprint.push(b);
      else closed.push(b);
    }
    // Порядок закрытых всегда один — кто откроется раньше; сортировка сохраняет прочее при равенстве.
    closed.sort((a, b) => compareLocks(locks.get(a.id)!, locks.get(b.id)!));
    return { open: [...pinned, ...ready, ...needBlueprint], later: closed };
  }, [panelCatalog, pinned, categoryOf, searching, debouncedQuery, activeCategory, filters, affordable, tileModifiers, placedCounts, locks]);

  // Свёрнутый хвост — это флажок «свернуть закрытые» из меню «⋯», а не отдельное локальное
  // состояние: одно значение в сейве слота, и клик по строке меняет ровно его. Найденное поиском не прячем.
  const laterCollapsed = filters.onlyUnlocked && !searching;
  const shownCount = open.length + (laterCollapsed ? 0 : later.length);
  // Фильтр, спрятанный в «⋯», иначе выглядит как «зданий нет», и не догадаться, где их вернуть.
  const filtersHideRows = filters.onlyPositive || filters.onlyAffordable;
  /** Такое здание в игре есть, но в этой главе его ещё не показывают: «ничего нет» было бы неправдой. */
  const comesLater =
    searching && open.length === 0 && later.length === 0 && !filtersHideRows &&
    buildings.some((b) => canPlaceOnGrid(b.id, onPlatform ? 'platform' : 'base') && matches(b, debouncedQuery.trim().toLowerCase()));

  const pickCategory = (category: BuildPanelCategory) => {
    patch({ category });
    setFocusId(null);
    // Клик по вкладке посреди поиска — это «покажи категорию», а не «ищи внутри неё».
    if (query) {
      setQuery('');
      setDebouncedQuery('');
    }
  };

  const [openRow, setOpenRow] = useState<string | null>(null);
  const toggleRow = useCallback((id: string) => setOpenRow((was) => (was === id ? null : id)), []);

  const act = (id: string, action: RowAction) => {
    if (action === 'held') dropBuilding();
    else if (action === 'place' && grid.selected) placeFromCatalog(id, grid.selected);
    else takeBuilding(id);
  };

  const inHand = grid.selectedBuildId ? buildings.find((b) => b.id === grid.selectedBuildId) : undefined;
  const hover = (id: string | null) => setHighlightedBuilding(id ?? grid.selectedBuildId);

  const renderRow = (b: Building) => {
    const cost = calculateCost(b);
    const creditCost = calculateCreditCost(b);
    const lock = locks.get(b.id) ?? null;
    const shortage = shortageOf(
      cost,
      creditCost,
      (r) => ({ held: resources[r]?.amount ?? D(0), cap: resources[r]?.max ?? D(0) }),
      credits,
    );
    const tooSmall = Object.keys(shortage.tooSmall ?? {})[0] as ResourceType | undefined;
    const deposit = requiredDepositForBuilding(b.id);
    // Выработанная жила — такой же отказ, как её отсутствие: строить шахту негде.
    const depositMissing = canBuildHere && deposit !== null && (tileDeposit !== deposit || tileDepositExhausted);
    return (
      <BuildRow
        key={b.id}
        building={b}
        placed={placedCounts[b.id] ?? 0}
        modifier={tileModifiers[b.id] ?? 0}
        cost={cost}
        credits={creditCost}
        shortage={shortage}
        lack={lock ? '' : shortageNote(shortage, (r) => resources[r]?.production ?? D(0))}
        storage={tooSmall ? storageBuildingFor(tooSmall, panelCatalog) : undefined}
        lock={lock}
        action={grid.selectedBuildId === b.id ? 'held' : canBuildHere && !depositMissing ? 'place' : 'take'}
        // Срок — по числу построенных на всех сетках, как считает стор.
        buildSeconds={buildDurationSeconds(b, b.count)}
        deposit={deposit}
        depositMissing={depositMissing}
        framed={pinned.includes(b)}
        open={openRow === b.id}
        highlighted={highlightedBuildingId === b.id}
        advice={oracleId === b.id && oracleRoi != null ? formatDuration(Math.max(1, Math.ceil(oracleRoi))) : ''}
        onPlatform={onPlatform}
        onToggle={toggleRow}
        onAction={act}
        onHover={hover}
      />
    );
  };

  /** «запас 43.2K — на 20ч»: сколько проработает на этой жиле добытчик первого уровня. */
  const reserve = selectedKey && tileDeposit && !tileDepositExhausted ? depositLeft(grid.depositReserves, selectedKey) : 0;
  const minerRate = miner && tileDeposit ? Number(miner.production[tileDeposit] ?? 0) : 0;

  return (
    <div className="flex h-full flex-col text-[12px]">
      {/* ——— поиск и меню «⋯» ——— */}
      <div className="shrink-0 px-3 pt-2">
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Здание или ресурс"
              aria-label="Поиск здания или ресурса"
              className="hud-touch w-full rounded-md py-1.5 pl-8 pr-3 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            aria-expanded={optionsOpen}
            aria-label="Фильтры и сортировка"
            title={filtersHideRows ? 'Фильтры и сортировка — включён фильтр, часть зданий скрыта' : 'Фильтры и сортировка'}
            className={`icon-btn hud-touch relative shrink-0 ${optionsOpen ? 'text-accent' : ''}`}
          >
            <MoreHorizontal size={16} />
            {filtersHideRows && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
          </button>
        </div>
      </div>
      {optionsOpen && <BuildOptions filters={filters} onChange={patch} />}

      {/* ——— вкладки-категории: в две строки, а не за краем ——— */}
      <Tabs
        items={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}
        value={activeCategory}
        onChange={pickCategory}
        className="shrink-0 flex-wrap px-1 pt-1"
      />

      {/* ——— контекст: куда именно мы строим ——— */}
      {grid.selected && (
        <div className="flex shrink-0 items-center gap-2 border-b border-edge bg-surface-2 px-3 py-1">
          <p className="min-w-0 flex-1 leading-snug text-content-secondary">
            Клетка ({grid.selected.x}, {grid.selected.y}):{' '}
            {isBaseTile ? (
              'здесь стоит база'
            ) : tileOccupied ? (
              'занята'
            ) : tileDeposit ? (
              <>
                <GameIcon icon={tileDepositExhausted ? 'broken_image' : getDepositEmoji(tileDeposit)} size={13} />{' '}
                <span className="font-semibold text-content-primary">{depositLabel(tileDeposit)}</span>
                {tileDepositExhausted
                  ? ', жила выработана'
                  : reserve > 0 &&
                    `, запас ${formatNumber(D(reserve))}${minerRate > 0 ? ` — на ${formatTime(reserve / minerRate)} работы` : ''}`}
                {!tileDepositExhausted && !miner && '. Добытчик для неё откроется позже'}
              </>
            ) : (
              'без жилы'
            )}
          </p>
          <button
            type="button"
            onClick={() => selectTile(null)}
            aria-label="Отпустить клетку"
            title="Отпустить клетку"
            className="icon-btn hud-touch shrink-0"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {/* Два разных склада — самая частая причина «почему не строится» на платформе. */}
      {onPlatform && (
        <p className="shrink-0 border-b border-edge bg-surface-2 px-3 py-1.5 leading-snug text-content-muted">
          Вы на платформе. Стройка оплачивается со склада <span className="text-content-primary">базы</span>, а работают
          здания на сырье и энергии <span className="text-content-primary">платформы</span>: сырьё возят караваны, энергию
          дают генераторы здесь же.
        </p>
      )}

      {/* ——— список ——— */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        {searching && isShipQuery(debouncedQuery) && (
          <p className="border-b border-edge-subtle px-3 py-2 text-content-secondary">
            {fleetOpen ? (
              <>
                Корабли строят в разделе «<PlaceLink target={{ to: 'section', section: 'fleet' }}>Флот</PlaceLink>».
              </>
            ) : (
              'Корабли строят не здесь: их раздел откроется по ходу игры.'
            )}
          </p>
        )}
        {open.map(renderRow)}

        {/* Закрытое — отдельно: список показывает, что можно поставить сейчас, а не всё, что когда-нибудь откроется. */}
        {later.length > 0 && (
          <button
            type="button"
            onClick={() => patch({ onlyUnlocked: !filters.onlyUnlocked })}
            disabled={searching}
            aria-expanded={!laterCollapsed}
            className="hud-touch flex w-full items-center gap-1.5 border-b border-edge-subtle bg-surface-2 px-3 py-2 text-left font-semibold text-content-secondary"
          >
            <Lock size={12} className="shrink-0 text-content-faint" />
            <span className="flex-1">
              Откроются позже <span className="font-normal tabular-nums text-content-muted">· {later.length}</span>
            </span>
            {!searching && (laterCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />)}
          </button>
        )}
        {!laterCollapsed && later.map(renderRow)}

        {open.length === 0 && later.length === 0 && (
          <div className="empty-state m-3 text-[12px]">
            {filtersHideRows
              ? 'Ничего не найдено. Снимите фильтры в меню «⋯» или измените запрос.'
              : comesLater
                ? 'Такое здание откроется позже: каталог растёт вместе с главами.'
                : 'Ничего не найдено. Измените запрос.'}
          </div>
        )}
      </div>

      {/* ——— подвал: что делать дальше ——— */}
      <div className="flex shrink-0 items-center gap-2 border-t border-edge bg-surface-2 px-3 py-1.5 leading-snug text-content-muted">
        {inHand ? (
          <>
            <p className="min-w-0 flex-1 text-accent">В руке «{inHand.name}»: нажмите клетку на карте.</p>
            <button type="button" className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]" onClick={() => dropBuilding()}>
              Убрать
            </button>
          </>
        ) : canBuildHere ? (
          <p>«Поставить» — сразу на выбранную клетку. Нажатие на строку покажет подробности.</p>
        ) : (
          <p>
            {shownCount} {plural(shownCount, 'здание', 'здания', 'зданий')}. «Взять» — и нажмите клетку на карте.
          </p>
        )}
      </div>
    </div>
  );
}
