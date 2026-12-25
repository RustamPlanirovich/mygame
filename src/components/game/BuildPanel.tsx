import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, MoreHorizontal, Search, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore, buildingCostMultiplierOf, calculateCost, calculateCreditCost } from '../../features/gameStore';
import { dropBuilding, placeFromCatalog, takeBuilding } from '../../features/placement';
import { useUiStore } from '../../features/uiStore';
import { hexDistance } from '../../core/math/hexGeometry';
import { D, formatNumber, formatTime } from '../../core/math/format';
import { calculateProximityBonus, getAdjacentBuildings, getTotalProximityMultiplier } from '../../core/math/proximity';
import { formatDuration, type BuildingROI } from '../../core/gameTypes.analytics';
import type { Building, BuildPanelCategory, UiPrefsState } from '../../core/gameTypes';
import { QUANTUM_BLUEPRINTS, isBlueprintOwned } from '../../core/constants/blueprints';
import {
  BUILD_CATEGORY_TABS,
  buildingCategory,
  isBuildingPanelVisible,
  type BuildingCategory,
} from '../../core/constants/buildCategories';
import { getDepositEmoji } from '../../core/constants/buildingEmoji';
import { isBuildCategoryOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { plural } from '../../core/i18n/plural';
import { depositLabel } from '../../core/i18n/label';
import { activeGridOf } from '../../core/systems/activeGrid';
import { getBasePos } from '../../core/systems/baseGrid';
import { buildingLock, isShipQuery, minerFor, type BuildingLock } from '../../core/systems/buildCatalog';
import {
  browseSections,
  catalogTab,
  isFieldQuery,
  matchesQuery,
  searchSections,
  type CatalogItem,
  type CatalogSection,
} from '../../core/systems/catalogList';
import { buildDurationSeconds } from '../../core/systems/construction';
import { canPlaceOnGrid } from '../../core/systems/defensePlacement';
import { depositLeft, isDepositExhausted } from '../../core/systems/deposits';
import { energyNet } from '../../core/systems/energyBalance';
import { freeVeins, veinPlaceOf, type VeinPlace } from '../../core/systems/freeVeins';
import { fullResources } from '../../core/systems/payback';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { isTradeable } from '../../core/systems/spotMarket';
import { getBuildingsWithCoordinates } from '../../utils/proximityHelpers';
import { calculateBuildingROI, incomeText, paybackText } from '../../utils/roiCalculator';
import { Tabs } from '../ui';
import { GameIcon } from '../ui/icons';
import { BuildOptions } from './build/BuildOptions';
import { BuildRow, type RowAction } from './build/BuildRow';
import { canPayPrice, type Cost } from './build/useShortage';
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
 * buildCategories.ts). Что в каком порядке и под каким заголовком — core/systems/catalogList.ts.
 * Поиск ищет по всему каталогу главы, мимо вкладок: игрок, который набрал «сталь», не должен гадать, в
 * какой категории лежит плавильня.
 *
 * Панель не подписана ни на склад, ни на кредиты: на большой базе она пересчитывала сотню строк на каждом шаге игры.
 * Хватает ли на здание, каждая строка следит сама (build/useShortage.ts, bigplan 77).
 */

/*
 * Фильтры панели живут в сейве СЛОТА (bigplan.md, пункт 30.2), а не в localStorage.
 * Ключ localStorage был один на браузер: настройки одной партии применялись ко всем
 * остальным, а на другом устройстве не применялись вовсе. Старый ключ подчищает
 * cleanupLegacyLocalStorage().
 */
type Filters = UiPrefsState['buildPanel'];

interface Price {
  cost: Cost;
  credits: ReturnType<typeof calculateCreditCost>;
}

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
      const active = activeGridOf(s).grid;
      return {
        tiles: active.tiles,
        deposits: active.deposits,
        selected: active.selected,
        selectedBuildId: active.selectedBuildId,
        width: active.width,
        height: active.height,
        // Клетка базы закрепляется расширением сектора — центр поля ей больше не равен.
        basePos: active.basePos ?? null,
      };
    }),
  );

  const onPlatform = useGameStore((s) => activeGridOf(s).kind === 'platform');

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
   * Что просила показать ссылка: вкладку или здание — первой строкой и в рамке, мимо вкладки, поиска и фильтров.
   * Живёт до первого своего выбора: другой вкладки или закрытия каталога. Своей копии здесь нет: она переживала
   * следующую ссылку, и та не меняла ничего (bigplan 77).
   */
  const link = useUiStore(useShallow((s) => ({ category: s.catalogCategory, building: s.catalogBuilding, at: s.catalogAt })));
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setQuery('');
    setDebouncedQuery('');
    listRef.current?.scrollTo({ top: 0 });
  }, [link.at]);

  const selectedKey = grid.selected ? `${grid.selected.x},${grid.selected.y}` : null;
  const tileDeposit = selectedKey ? (grid.deposits?.[selectedKey] ?? null) : null;
  // Выработанная жила: месторождение на клетке ещё показывается, но добывать там нечего.
  const tileDepositExhausted = useGameStore((s) =>
    Boolean(selectedKey && tileDeposit && isDepositExhausted(activeGridOf(s).grid.depositReserves, selectedKey)),
  );
  const tileOccupied = selectedKey ? Boolean(grid.tiles[selectedKey]) : false;
  const basePos = getBasePos(grid);
  const isBaseTile =
    grid.selected !== null && grid.selected.x === basePos.x && grid.selected.y === basePos.y;
  const canBuildHere = Boolean(grid.selected) && !tileOccupied && !isBaseTile;

  // Под свободной клеткой жила не тает: пересчитывать нужно, только когда что-то построили или снесли.
  const veins = useMemo(
    () => freeVeins({ ...activeGridOf(useGameStore.getState()).grid, tiles: grid.tiles, deposits: grid.deposits, basePos }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- basePos собирается заново каждый раз, важны числа
    [grid.tiles, grid.deposits, basePos.x, basePos.y],
  );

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
    // На занятую клетку ничего не встанет — и «место +10 %» у неё ни о чём.
    if (!grid.selected || !canBuildHere) return out;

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
  }, [buildings, grid.tiles, grid.selected, canBuildHere]);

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

  // Множитель политик один на весь каталог — не пересчитывать его на каждое здание.
  const costMultiplier = useGameStore(buildingCostMultiplierOf);
  const prices = useMemo(
    () =>
      new Map<string, Price>(
        panelCatalog.map((b) => [b.id, { cost: calculateCost(b, costMultiplier), credits: calculateCreditCost(b, costMultiplier) }]),
      ),
    [panelCatalog, costMultiplier],
  );

  /*
   * Доход и окупаемость — тем же расчётом, что «Аналитика» → «Окупаемость» (utils/roiCalculator.ts). До рынка продать
   * выпуск негде, а с платформы его ещё надо вывезти: там чисел в кредитах нет.
   */
  const marketOpen = useGameStore((s) => canOpenSection(s, 'market'));
  const withPayback = marketOpen && !onPlatform;
  // Строкой, а не набором: набор каждый шаг новый, и каталог пересчитывался бы пять раз в секунду.
  const fullKey = useGameStore((s) => (withPayback ? [...fullResources(s.resources, energyNet(s))].sort().join(' ') : ''));
  const rois = useMemo(() => {
    const full = new Set(fullKey.split(' '));
    const map = new Map<string, BuildingROI>();
    if (!withPayback) return map;
    for (const b of panelCatalog) {
      // Энергию рынок не берёт: «≈ +5 ₡/с» у генератора обещало бы деньги, которых не будет.
      if (!Object.keys(b.production ?? {}).some((r) => isTradeable(r as never))) continue;
      const { cost, credits } = prices.get(b.id)!;
      const roi = calculateBuildingROI(b, { ...cost, credits }, full);
      if (roi) map.set(b.id, roi);
    }
    return map;
  }, [panelCatalog, prices, fullKey, withPayback]);

  const searching = debouncedQuery.trim().length > 0;
  // Вкладка ссылки — на этот раз, а не в настройки: она оставалась навсегда (bigplan 77).
  const linked = link.building ? panelCatalog.find((b) => b.id === link.building) : undefined;
  const activeCategory = catalogTab({
    searching,
    linked: linked && categoryOf[linked.id],
    wanted: link.category ?? filters.category,
    tabs,
  });

  /*
   * Первые строки, мимо вкладки, поиска и фильтров: добытчик выбранной жилы и здание, за которым привела
   * ссылка. Жила раньше сама давала добытчик в руку, и второе нажатие по ней строило (bigplan 73).
   */
  const miner = canBuildHere && tileDeposit && !tileDepositExhausted ? minerFor(tileDeposit, panelCatalog) : undefined;
  const focused = searching ? undefined : linked;
  const pinned = useMemo(() => [...new Set([miner, focused])].filter((b): b is Building => Boolean(b)), [miner, focused]);

  // Выбрали жилу — список наверх: иначе первая строка с добытчиком осталась бы за краем.
  const minerId = miner?.id;
  useEffect(() => {
    if (minerId) listRef.current?.scrollTo({ top: 0 });
  }, [minerId, selectedKey]);

  /*
   * Порядок и «на что хватает» — на тот миг, когда список открыли: пересчитывай их на ходу, строки менялись бы местами
   * под пальцем после каждой постройки (bigplan 77).
   */
  const order = useMemo(() => {
    const total = (b: Building) => {
      const { cost, credits } = prices.get(b.id)!;
      return Object.values(cost).reduce((sum, n) => sum + n.toNumber(), credits.toNumber());
    };
    const payback = (b: Building) => rois.get(b.id)?.paybackSeconds ?? Number.MAX_VALUE;
    const sorted = [...panelCatalog].sort(
      (a, b) =>
        (filters.sortBy === 'placed' ? (placedCounts[b.id] ?? 0) - (placedCounts[a.id] ?? 0) : 0) ||
        (filters.sortBy === 'cost' ? total(a) - total(b) : 0) ||
        (filters.sortBy === 'payback' ? payback(a) - payback(b) : 0) ||
        a.name.localeCompare(b.name, 'ru'),
    );
    const state = useGameStore.getState();
    return {
      rank: new Map(sorted.map((b, i) => [b.id, i])),
      affordable: new Set(sorted.filter((b) => canPayPrice(prices.get(b.id)!, state)).map((b) => b.id)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, debouncedQuery, filters.sortBy, onPlatform, link.at]);

  // Фильтр «на которые хватает» — живой: его включают, чтобы видеть именно это.
  const paidKey = useGameStore((s) =>
    filters.onlyAffordable ? panelCatalog.filter((b) => canPayPrice(prices.get(b.id)!, s)).map((b) => b.id).join(' ') : '',
  );

  const sections = useMemo<CatalogSection[]>(() => {
    const paid = new Set(paidKey.split(' '));
    const items = panelCatalog
      .filter(
        (b) =>
          pinned.includes(b) ||
          ((searching || activeCategory === 'all' || categoryOf[b.id] === activeCategory) &&
            (!filters.onlyAffordable || paid.has(b.id)) &&
            (!filters.onlyPositive || (tileModifiers[b.id] ?? 0) > 0)),
      )
      .map((b): CatalogItem => {
        const vein = veinPlaceOf(b.id, veins, grid.deposits);
        const elsewhere = canBuildHere && vein !== null && (vein.deposit !== tileDeposit || tileDepositExhausted);
        return {
          building: b,
          lock: locks.get(b.id) ?? null,
          place: vein && vein.state !== 'free' ? 'nowhere' : elsewhere ? 'elsewhere' : 'ok',
          affordable: order.affordable.has(b.id),
        };
      })
      .sort((a, b) => (order.rank.get(a.building.id) ?? Infinity) - (order.rank.get(b.building.id) ?? Infinity) || 0);
    return searching
      ? searchSections(items, debouncedQuery)
      : browseSections(items, { pinned, affordableFirst: filters.sortBy === 'name' });
  }, [
    panelCatalog, pinned, searching, debouncedQuery, activeCategory, categoryOf, filters, paidKey, tileModifiers,
    veins, grid.deposits, canBuildHere, tileDeposit, tileDepositExhausted, locks, order,
  ]);

  const open = sections.find((one) => one.id === 'open')?.buildings ?? [];
  // Ставить на этой вкладке нечего — тогда главное в ней то, что откроется: пустая вкладка с одной серой строкой
  // выглядела поломкой (bigplan 77). Найденное поиском тоже не прячем.
  const onlyLater = sections.length === 1 && sections[0].id === 'later';
  // Свёрнутый хвост — это «Свернуть «Откроются позже»» из меню «⋯», а не отдельное локальное состояние: одно значение
  // в сейве слота, и нажатие на строку меняет ровно его.
  const laterCollapsed = filters.onlyUnlocked && !searching && !onlyLater;
  const aboutShips = searching && isShipQuery(debouncedQuery);
  const aboutField = searching && isFieldQuery(debouncedQuery);
  // Фильтр, спрятанный в «⋯», иначе выглядит как «зданий нет», и не догадаться, где их вернуть.
  const filtersHideRows = filters.onlyPositive || filters.onlyAffordable;
  /** Такое здание в игре есть, но в этой главе его ещё не показывают: «ничего нет» было бы неправдой. */
  const comesLater =
    searching && sections.length === 0 && !filtersHideRows &&
    buildings.some((b) => canPlaceOnGrid(b.id, onPlatform ? 'platform' : 'base') && matchesQuery(b, debouncedQuery));
  /** Вкладка открыта, а на выбранную клетку из неё не встаёт ничего. */
  const wrongTab = canBuildHere && !searching && activeCategory !== 'all' && open.length === 0 && !onlyLater && sections.length > 0;

  const pickCategory = (category: BuildPanelCategory) => {
    patch({ category });
    useUiStore.getState().clearCatalogLink();
    // Клик по вкладке посреди поиска — это «покажи категорию», а не «ищи внутри неё».
    if (query) {
      setQuery('');
      setDebouncedQuery('');
    }
  };

  const [openRow, setOpenRow] = useState<string | null>(null);
  const toggleRow = useCallback((id: string) => setOpenRow((was) => (was === id ? null : id)), []);

  // Ссылки на обработчики постоянные: строка, у которой ничего не изменилось, не перерисовывается.
  const act = useCallback((id: string, action: RowAction) => {
    const { selected } = activeGridOf(useGameStore.getState()).grid;
    if (action === 'held') dropBuilding();
    else if (action === 'place' && selected) placeFromCatalog(id, selected);
    else takeBuilding(id);
  }, []);

  const hover = useCallback(
    (id: string | null) => setHighlightedBuilding(id ?? activeGridOf(useGameStore.getState()).grid.selectedBuildId),
    [setHighlightedBuilding],
  );

  // Один объект на здание, пока жилы те же: новый на каждый показ будил бы строку.
  const veinPlaces = useMemo(
    () => new Map<string, VeinPlace | null>(panelCatalog.map((b) => [b.id, veinPlaceOf(b.id, veins, grid.deposits)])),
    [panelCatalog, veins, grid.deposits],
  );

  const renderRow = (b: Building) => {
    const { cost, credits } = prices.get(b.id)!;
    const vein = veinPlaces.get(b.id) ?? null;
    const depositMissing = canBuildHere && vein !== null && (tileDeposit !== vein.deposit || tileDepositExhausted);
    const roi = rois.get(b.id);
    return (
      <BuildRow
        key={b.id}
        building={b}
        placed={placedCounts[b.id] ?? 0}
        modifier={tileModifiers[b.id] ?? 0}
        cost={cost}
        credits={credits}
        lock={locks.get(b.id) ?? null}
        action={grid.selectedBuildId === b.id ? 'held' : canBuildHere && !depositMissing ? 'place' : 'take'}
        // Срок — по числу построенных на всех сетках, как считает стор.
        buildSeconds={buildDurationSeconds(b, b.count)}
        vein={vein}
        depositMissing={depositMissing}
        income={roi ? incomeText(roi) : ''}
        payback={roi ? paybackText(roi) : ''}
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
  const reserve = useGameStore((s) =>
    selectedKey && tileDeposit && !tileOccupied ? depositLeft(activeGridOf(s).grid.depositReserves, selectedKey) : 0,
  );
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
      {optionsOpen && <BuildOptions filters={filters} withPayback={withPayback} onChange={patch} />}

      {/* ——— вкладки-категории: в две строки, а не за краем ——— */}
      <Tabs
        items={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}
        value={activeCategory}
        onChange={pickCategory}
        className="hud-tabs-short shrink-0 flex-wrap px-1 pt-1"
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
        {aboutShips && (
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
        {aboutField && (
          <p className="border-b border-edge-subtle px-3 py-2 text-content-secondary">
            Поле расширяют в «<PlaceLink target={{ to: 'icarus', tab: 'production' }}>Ядре ИКАРа</PlaceLink>».
          </p>
        )}
        {wrongTab && (
          <p className="border-b border-edge-subtle px-3 py-2 text-content-secondary">
            На эту клетку из вкладки ничего не поставить.{' '}
            <button type="button" className="place-link" onClick={() => pickCategory('all')}>
              Показать все здания<span aria-hidden="true"> ▸</span>
            </button>
          </p>
        )}
        {sections.map(({ id, title, buildings: rows }) => {
          const collapsed = id === 'later' && laterCollapsed;
          const count = <span className="font-normal tabular-nums text-content-muted">· {rows.length}</span>;
          return (
            <section key={id}>
              {/* Закрытое — отдельно: список показывает, что можно поставить сейчас, а не всё, что когда-нибудь откроется. */}
              {id === 'later' && !onlyLater ? (
                <button
                  type="button"
                  onClick={() => patch({ onlyUnlocked: !filters.onlyUnlocked })}
                  disabled={searching}
                  aria-expanded={!collapsed}
                  className="hud-touch flex w-full items-center gap-1.5 border-b border-edge-subtle bg-surface-2 px-3 py-2 text-left font-semibold text-content-secondary"
                >
                  <Lock size={12} className="shrink-0 text-content-faint" />
                  <span className="flex-1">
                    {title} {count}
                  </span>
                  {!searching && (collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />)}
                </button>
              ) : (
                title && (
                  <h3 className="border-b border-edge-subtle bg-surface-2 px-3 py-1.5 text-[12px] font-semibold text-content-secondary">
                    {title} {count}
                  </h3>
                )
              )}
              {!collapsed && rows.map(renderRow)}
            </section>
          );
        })}

        {sections.length === 0 && !aboutShips && !aboutField && (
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
      {open.length > 0 && (
        <p className="shrink-0 border-t border-edge bg-surface-2 px-3 py-1.5 leading-snug text-content-muted">
          {canBuildHere
            ? '«Поставить» — сразу на выбранную клетку. Нажатие на строку покажет подробности.'
            : `${open.length} ${plural(open.length, 'здание', 'здания', 'зданий')}. «Взять» — и нажмите клетку на карте.`}
        </p>
      )}
    </div>
  );
}
