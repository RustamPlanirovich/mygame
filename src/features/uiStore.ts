import { create } from 'zustand';

/**
 * Состояние оболочки интерфейса (какой раздел открыт в правой панели).
 *
 * Раньше это был локальный useState внутри SidePanelTabs, поэтому открыть раздел
 * можно было только из самой панели: ни верхняя строка, ни быстрая панель слева,
 * ни карта не могли ничего показать. Держим состояние в отдельном сторе, чтобы
 * панель осталась единственным местом рендера, но открывать её мог любой элемент.
 */
export type PanelSectionId =
  | 'build'
  | 'inspector'
  | 'quests'
  | 'combat'
  | 'market'
  // Вольный торговец (Scens/15, §4): появляется только после сцены знакомства.
  | 'trader'
  // Журнал фрагментов архива (Scens/15, §2): появляется с первым фрагментом.
  | 'archive'
  | 'finance'
  | 'analytics'
  | 'research'
  | 'culture'
  | 'politics'
  | 'galaxies'
  | 'platforms'
  | 'fleet'
  | 'logistics'
  | 'events'
  | 'achievements'
  | 'megastructures'
  | 'help'
  | 'demons'
  | 'prestige'
  | 'artifacts'
  | 'rewards'
  | 'chains'
  | 'plans'
  // Карта дня (Scens/19, этап 7): общая раскладка на сутки и таблица результатов.
  | 'daily'
  | 'chat'
  // Личный диалог с разработчиком (bigplan 65): открыт с первой минуты, в отличие от чата.
  | 'contact'
  | 'expedition'
  | 'power'
  // Своя гильдия была восьмой вкладкой внутри «Глобальной» биржи: четыре нажатия (bigplan 73).
  | 'guild'
  | 'settings'
  | 'menu';

/**
 * Вкладки раздела «Рынок». Живут здесь, а не в useState внутри MarketPanel, по той же
 * причине, что и сам раздел: открыть биржу должен уметь кто угодно — в частности плашка
 * «кто-то покупает ваш материал» (см. features/marketNavigation.ts).
 */
export type MarketTabId = 'spot' | 'contracts' | 'trading' | 'global';

/**
 * Вкладки панели «Ядро ИКАРа» (Scens/17, §4.5). Здесь по той же причине, что и вкладка рынка:
 * ссылки «ИКАР → Оборона» из боя и «ИКАР → Производство» из исследований ведут сразу на место.
 */
export type IcarusTabId = 'automation' | 'defense' | 'production' | 'recon';

/** Вкладки «Престижа»: цель «Вознесение» обязана открыть вознесение, а не красную кнопку сброса (bigplan 73). */
export type PrestigeTabId = 'prestige' | 'ascension';

interface UiState {
  /** `null` — панель закрыта, карта занимает весь экран. */
  section: PanelSectionId | null;
  open: (section: PanelSectionId) => void;
  close: () => void;
  /** Повторный клик по тому же разделу закрывает панель. */
  toggle: (section: PanelSectionId) => void;

  /** Клетка, о которой спрашивает окно «здесь здание работать не будет»; null — окна нет. */
  pendingPlacement: { x: number; y: number } | null;
  setPendingPlacement: (pos: { x: number; y: number } | null) => void;

  /** Какая вкладка открыта внутри раздела «Рынок». */
  marketTab: MarketTabId;
  setMarketTab: (tab: MarketTabId) => void;
  /** Открыть «Рынок» на нужной вкладке: ссылка обязана вести на названное ею место (bigplan 73). */
  openMarket: (tab: MarketTabId) => void;

  /** Какая вкладка открыта в «Престиже». */
  prestigeTab: PrestigeTabId;
  setPrestigeTab: (tab: PrestigeTabId) => void;
  openPrestige: (tab: PrestigeTabId) => void;

  /**
   * Окно «Склад». Жило в useState шапки, и открыть его могла только она: ни меню, ни нижняя полоса
   * телефона, ни совет «освободите склад» дотянуться до него не могли (bigplan 73).
   */
  warehouseOpen: boolean;
  setWarehouseOpen: (open: boolean) => void;

  /**
   * Слой «Потоки» на карте (Scens/17, §4.6): стрелки между зданиями. Не в сейве: это взгляд
   * на поле в моменте, а не настройка партии, — как массовое выделение ниже.
   */
  showFlows: boolean;
  toggleFlows: () => void;
  /** Сколько перевозок в кадре не поместилось на карту: пишет карта, показывает легенда. */
  hiddenFlows: number;
  setHiddenFlows: (count: number) => void;

  /** Какая вкладка открыта в «Ядре ИКАРа». */
  icarusTab: IcarusTabId;
  /** Открыть «Ядро ИКАРа» на нужной вкладке. */
  openIcarus: (tab: IcarusTabId) => void;
  setIcarusTab: (tab: IcarusTabId) => void;

  /*
   * МАССОВОЕ ВЫДЕЛЕНИЕ КЛЕТОК (bigplan.md, пункты 10 и 28).
   *
   * Живёт в UI-сторе, а не в gameStore: выделение не влияет на симуляцию и не должно попадать
   * в сейв — при загрузке игрок начинает с пустым выделением. Плюс gameStore пересобирается
   * тиком 20 раз в секунду, и держать там UI-состояние значит платить за это без причины.
   *
   * Ключи в формате "x,y" — тот же формат, что у grid.tiles.
   */
  selectedTiles: string[];
  /** Идёт ли протяжка рамки; сама рамка рисуется в FactoryGrid. */
  isBoxSelecting: boolean;
  /** Полностью заменить выделение (результат протяжки рамки). */
  setSelectedTiles: (keys: string[]) => void;
  /** Добавить/убрать одну клетку (Shift+клик). */
  toggleSelectedTile: (key: string) => void;
  /** Дополнить выделение (Shift+рамка). */
  addSelectedTiles: (keys: string[]) => void;
  clearSelectedTiles: () => void;
  setBoxSelecting: (active: boolean) => void;

  /**
   * Клетка, к которой надо привести карту: «Показать где» (bigplan 71). Карта встаёт на неё и
   * несколько секунд подсвечивает. Время — в паре с клеткой: повторное нажатие ведёт туда же снова.
   */
  mapHint: { x: number; y: number; at: number } | null;
  showTile: (coord: { x: number; y: number }) => void;

  /**
   * Место под одно сообщение внизу открытой на весь экран панели: поверх неё плашка закрывала
   * крестик и вкладки (bigplan 71). Ставит сама панель, рисует туда очередь сообщений.
   */
  noticeSlot: HTMLElement | null;
  setNoticeSlot: (slot: HTMLElement | null) => void;

  /**
   * Недописанные письма в «Связи», по диалогу (bigplan 71): панель закрывают, чтобы посмотреть на
   * карту и дописать, а текст пропадал вместе с ней. Не в сейве: это черновик, а не партия.
   */
  contactDrafts: Record<string, string>;
  setContactDraft: (dialog: string, text: string) => void;
  clearContactDrafts: () => void;
}

/*
 * На телефоне панель разворачивается на весь экран, поэтому стартуем с закрытой:
 * первым делом игрок должен увидеть карту. На десктопе панель занимает 400px справа
 * и меню разделов при входе полезно.
 */
const initialSection: PanelSectionId | null =
  typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? null : 'menu';

export const useUiStore = create<UiState>((set) => ({
  section: initialSection,
  open: (section) => set({ section }),
  close: () => set({ section: null }),
  toggle: (section) =>
    set((state) => ({ section: state.section === section ? null : section })),

  pendingPlacement: null,
  setPendingPlacement: (pendingPlacement) => set({ pendingPlacement }),

  marketTab: 'spot',
  setMarketTab: (marketTab) => set((state) => (state.marketTab === marketTab ? state : { marketTab })),
  openMarket: (marketTab) => set({ section: 'market', marketTab }),

  prestigeTab: 'prestige',
  setPrestigeTab: (prestigeTab) => set((state) => (state.prestigeTab === prestigeTab ? state : { prestigeTab })),
  openPrestige: (prestigeTab) => set({ section: 'prestige', prestigeTab }),

  warehouseOpen: false,
  setWarehouseOpen: (warehouseOpen) => set((state) => (state.warehouseOpen === warehouseOpen ? state : { warehouseOpen })),

  showFlows: false,
  toggleFlows: () => set((state) => ({ showFlows: !state.showFlows })),
  hiddenFlows: 0,
  setHiddenFlows: (hiddenFlows) => set((state) => (state.hiddenFlows === hiddenFlows ? state : { hiddenFlows })),

  icarusTab: 'automation',
  // Раздел панели называется 'demons' по историческим причинам (горячие клавиши, ссылки).
  openIcarus: (icarusTab) => set({ section: 'demons', icarusTab }),
  setIcarusTab: (icarusTab) => set((state) => (state.icarusTab === icarusTab ? state : { icarusTab })),

  selectedTiles: [],
  isBoxSelecting: false,

  setSelectedTiles: (keys) =>
    set((state) => {
      // Пустое выделение поверх пустого — не повод создавать новый массив и будить подписчиков.
      if (keys.length === 0 && state.selectedTiles.length === 0) return state;
      return { selectedTiles: dedupe(keys) };
    }),

  toggleSelectedTile: (key) =>
    set((state) => ({
      selectedTiles: state.selectedTiles.includes(key)
        ? state.selectedTiles.filter((k) => k !== key)
        : [...state.selectedTiles, key],
    })),

  addSelectedTiles: (keys) =>
    set((state) => {
      if (keys.length === 0) return state;
      return { selectedTiles: dedupe([...state.selectedTiles, ...keys]) };
    }),

  clearSelectedTiles: () =>
    set((state) => (state.selectedTiles.length === 0 ? state : { selectedTiles: [] })),

  setBoxSelecting: (active) =>
    set((state) => (state.isBoxSelecting === active ? state : { isBoxSelecting: active })),

  mapHint: null,
  showTile: ({ x, y }) => set({ mapHint: { x, y, at: Date.now() } }),

  noticeSlot: null,
  setNoticeSlot: (noticeSlot) => set({ noticeSlot }),

  contactDrafts: {},
  setContactDraft: (dialog, text) =>
    set((state) => {
      const { [dialog]: _old, ...rest } = state.contactDrafts;
      return { contactDrafts: text ? { ...rest, [dialog]: text } : rest };
    }),
  clearContactDrafts: () => set({ contactDrafts: {} }),
}));

function dedupe(keys: string[]): string[] {
  return keys.length > 1 ? Array.from(new Set(keys)) : keys;
}
