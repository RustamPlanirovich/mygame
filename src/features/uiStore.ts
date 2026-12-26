import { create } from 'zustand';
import type { BuildPanelCategory, TradeResourceType } from '../core/gameTypes';
import { OWN_DIALOG, keepContactDraft } from '../utils/contactDraft';
import { showsTile, tabsOf, trailAfterLink, trailAfterTile, type PanelPlace, type PanelTabs, type TileAt } from '../core/systems/panelTrail';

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
  // «Журнал»: события, реплики ИКАРа и фрагменты архива (Scens/15, §2); появляется с первой репликой.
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
 * Вкладки раздела «Рынок»: «Торговля», «Контракты», «По своей цене» (trading), «Игроки» (global). Живут здесь, а не в useState внутри MarketPanel, по той же
 * причине, что и сам раздел: открыть биржу должен уметь кто угодно — в частности плашка
 * «кто-то покупает ваш материал» (см. features/marketNavigation.ts).
 */
export type MarketTabId = 'spot' | 'contracts' | 'trading' | 'global';

/**
 * Вкладки панели «Ядро ИКАРа» (Scens/17, §4.5). Здесь по той же причине, что и вкладка рынка:
 * ссылки «ИКАР → Оборона» из боя и «ИКАР → Производство» из исследований ведут сразу на место.
 */
export type IcarusTabId = 'automation' | 'defense' | 'production' | 'recon';

/**
 * Вкладки «Престижа»: цель «Вознесение» обязана открыть вознесение, а не красную кнопку сброса (bigplan 73).
 * 'prestige' — «Перезапуск»: сама кнопка престижа и то, что он даёт и забирает.
 */
export type PrestigeTabId = 'upgrades' | 'blueprints' | 'prestige' | 'ascension';

/** Вкладки «Исследований»: дерево и ветка, которую открывает первое вознесение. */
export type ResearchTabId = 'tree' | 'repeatable';

/** Вкладки «Мегаструктур»: награду концовки искали за четырьмя экранами стройки (bigplan 73). */
export type MegaTabId = 'build' | 'endings';

/** Вкладки «Журнала»: сообщения игры, случайные события, что сказал ИКАР, что восстановлено из архива. */
export type JournalTabId = 'messages' | 'lines' | 'fragments';

/** Вкладки «Гильдии»: своя, список остальных, таблица лидеров торговли. */
export type GuildTabId = 'mine' | 'find' | 'leaders';

/** Окна поверх игры, которые открывают из нескольких мест: меню, «Профиль», «Настройки», справка. */
export type AppWindowId = 'saves' | 'profile';

/** Вкладки «Финансов» и две развилки внутри них: ссылка «заём у игроков» ведёт на займы у игроков (bigplan 73). */
export type FinanceTabId = 'savings' | 'invest' | 'loans' | 'advisor';
export type InvestTabId = 'funds' | 'stocks';
export type LoansTabId = 'bank' | 'players' | 'lent';

/** Отбор в «Зданиях»: «держит: 11 зданий вне энергосети» обязано привести к этим зданиям (bigplan 77). */
export type BuildingsFilter = 'stuck' | 'busy' | 'all' | 'overclock' | 'economy';

/** Вкладки «Флота» на телефоне; на компьютере корабли и верфь видны разом. */
export type FleetTabId = 'ships' | 'build';

/** Вкладки «Аналитики»: «за час +3.15K ₡» в «Финансах» ведёт сразу на кредиты (bigplan 77). */
export type AnalyticsTabId = 'production' | 'roi' | 'credits';

/** Вкладки «Настроек»: поиск «звук» обязан открыть звук, а не первую вкладку (bigplan 77). */
export type SettingsTabId = 'gameplay' | 'audio' | 'hotkeys';

/** Что открыто в «Справке» (bigplan 77). */
export interface HelpView {
  /** Статья или справочник; null — оглавление. */
  entryId: string | null;
  /** Одно здание или один ресурс из справочника. */
  itemId: string | null;
  query: string;
  /** Докуда долистали статью: вернулись по «‹» — на то же место. */
  top: number;
  /** Когда открыли: та же статья по новой ссылке открывается заново. */
  at: number;
}

export interface MovingBuilding {
  buildingId: string;
  x: number;
  y: number;
  /** Сетка, с которой его взяли: null — база. */
  platformId: string | null;
}

/** Здание, которое вернётся в руку после генератора. `from` — оно не новое, а переезжает с этой клетки. */
export interface HandReturn {
  buildingId: string;
  x: number;
  y: number;
  from?: { x: number; y: number };
}

interface UiState {
  /** `null` — панель закрыта, карта занимает весь экран. */
  section: PanelSectionId | null;
  open: (section: PanelSectionId) => void;
  close: () => void;
  /** Повторный клик по тому же разделу закрывает панель. Дорогу назад начинает заново: так зовёт только полоса. */
  toggle: (section: PanelSectionId) => void;

  /**
   * Откуда пришли по ссылкам, последнее место — последним (bigplan 77). Правила — core/systems/panelTrail.ts,
   * возвращает features/panelBack.ts.
   */
  trail: readonly PanelPlace[];
  /** Дорога началась с меню: «Назад» телефона тогда проходит и через него, а не сразу закрывает панель. */
  viaMenu: boolean;
  /** Меню, полоса и шапка открывают раздел сами по себе, а не по ссылке из прежнего: дорога назад — заново. */
  clearTrail: () => void;
  /** Клетку выбрали на карте или в списке: карточка здания или каталог для пустой клетки. */
  openForTile: (panel: 'inspector' | 'build') => void;
  /** Снять с дороги последнее место и открыть его; null — дорога пуста. */
  stepBack: () => PanelPlace | null;
  /** Что панель показывала в последнем кадре. К моменту перехода клетку в партии ссылка уже сменила. */
  shown: { section: PanelSectionId | null; tile: TileAt | null; platformId: string | null };
  noteShown: (shown: UiState['shown']) => void;
  /**
   * Куда докрутить открытый раздел: на прежнее место, когда вернулись, или к блоку внутри него. Время — в паре: в
   * одно место возвращаются и дважды.
   */
  scrollBack: { top: number; at: number; block?: string } | null;
  /** «Энергия и экология» на блоке «Экология»: он последний, и плашка «Экология 81%» открывала бы раздел не о том. */
  openEcology: () => void;

  /** Клетка, о которой спрашивает окно «здесь здание работать не будет»; null — окна нет. */
  pendingPlacement: { x: number; y: number } | null;
  setPendingPlacement: (pos: { x: number; y: number } | null) => void;
  /** Здание, отложенное, пока игрок ставит ему генератор, и клетка, для которой его брали (bigplan 77). */
  handReturn: HandReturn | null;
  setHandReturn: (handReturn: HandReturn | null) => void;
  /** Здание в руке не новое, а снято с этой клетки: следующее нажатие его переставит (bigplan 80). */
  moving: MovingBuilding | null;
  setMoving: (moving: MovingBuilding | null) => void;

  /** Какая вкладка открыта внутри раздела «Рынок». */
  marketTab: MarketTabId;
  setMarketTab: (tab: MarketTabId) => void;
  /** Открыть «Рынок» на нужной вкладке: ссылка обязана вести на названное ею место (bigplan 73). */
  openMarket: (tab: MarketTabId, good?: TradeResourceType, amount?: string) => void;
  /** Товар, выбранный на «Торговле»: помнится между открытиями, ссылка может назвать свой. null — ещё не выбирали. */
  spotGood: TradeResourceType | null;
  setSpotGood: (good: TradeResourceType) => void;
  /** Сколько набрано в поле «Торговли». Здесь, а не в форме: «Купить 5 за 834 ₡» приводит с готовым числом (bigplan 77). */
  spotAmount: string;
  setSpotAmount: (amount: string) => void;

  /**
   * Какая вкладка открыта в «Престиже»; null — раздел выберет сам: улучшения, если на одно уже хватает,
   * иначе перезапуск. Открыли из меню — выбор делается заново: вкладка прошлого раза прятала то, что нужно.
   */
  prestigeTab: PrestigeTabId | null;
  setPrestigeTab: (tab: PrestigeTabId) => void;
  openPrestige: (tab: PrestigeTabId) => void;

  researchTab: ResearchTabId;
  setResearchTab: (tab: ResearchTabId) => void;
  openResearch: (tab: ResearchTabId) => void;

  /** null — раздел открыли из меню, а не ссылкой: вкладку выберет он сам. */
  megaTab: MegaTabId | null;
  setMegaTab: (tab: MegaTabId) => void;
  openMegastructures: (tab: MegaTabId) => void;

  /** Вкладка «Журнала»; null — раздел выберет сам: сообщения, если они были, иначе реплики. */
  journalTab: JournalTabId | null;
  setJournalTab: (tab: JournalTabId) => void;
  openJournal: (tab: JournalTabId) => void;

  financeTab: FinanceTabId;
  setFinanceTab: (tab: FinanceTabId) => void;
  openFinance: (tab: FinanceTabId) => void;
  investTab: InvestTabId;
  setInvestTab: (tab: InvestTabId) => void;
  loansTab: LoansTabId;
  setLoansTab: (tab: LoansTabId) => void;

  guildTab: GuildTabId;
  setGuildTab: (tab: GuildTabId) => void;
  openGuild: (tab: GuildTabId) => void;

  /**
   * Что форма каравана обязана набрать сама: ссылка из тревоги о топливе приводила к пустой форме, а бензин искали в
   * списке по алфавиту (bigplan 77). Время — в паре: та же ссылка второй раз заполняет форму снова.
   */
  caravanDraft: { platformId: string; cargo: string; at: number } | null;
  openCaravan: (platformId: string, cargo: string) => void;
  /** Форма заполнена: следующий вход в раздел начинается с пустой. */
  clearCaravanDraft: () => void;

  /** Вкладка «Флота»; null — раздел выберет сам: корабли, если они есть, иначе верфь. */
  fleetTab: FleetTabId | null;
  setFleetTab: (tab: FleetTabId) => void;

  analyticsTab: AnalyticsTabId;
  setAnalyticsTab: (tab: AnalyticsTabId) => void;
  openAnalytics: (tab: AnalyticsTabId) => void;

  /**
   * Здание, которое каталог обязан показать первой строкой и в рамке (bigplan 73). Цель «поставьте
   * плавильню» открывала каталог на вкладке прошлого раза, и плавильни в нём не было видно. Здание и вкладку
   * меняет только `openCatalog`, вместе: пока каталог помнил здание у себя, «Поставить генератор ▸» меняла одну
   * вкладку, а рамка прошлой ссылки её перебивала — и не менялось ничего (bigplan 77).
   */
  catalogBuilding: string | null;
  /** Когда каталог открыли ссылкой: та же ссылка второй раз снова прокручивает список к началу. */
  catalogAt: number;
  /**
   * Вкладка каталога, названная ссылкой: «Расширить склад» — «Склады». Не в настройках партии (bigplan 77): там она
   * оставалась навсегда, и через полчаса пустая клетка открывала каталог с одними складами. null — выбор игрока.
   */
  catalogCategory: BuildPanelCategory | null;
  openCatalog: (category: BuildPanelCategory | null, buildingId?: string | null) => void;
  /** Игрок выбрал вкладку сам: ссылка своё отработала. */
  clearCatalogLink: () => void;

  /** Технология, к которой «Исследования» обязаны прокрутить дерево: ссылка из каталога, шапки и советов. */
  techFocus: { technologyId: string; at: number } | null;
  openTechnology: (technologyId: string) => void;
  /** Дерево показало технологию: иначе следующий вход в раздел снова прыгал бы к ней. */
  clearTechFocus: () => void;

  /**
   * «Сохранения» или «Профиль». Жили в useState GameApp, и «Настройки» могли только написать словами, где их
   * искать (bigplan 73). Окно одно: из «Профиля» переходят в «Сохранения», а не складывают их стопкой.
   */
  appWindow: AppWindowId | null;
  openWindow: (window: AppWindowId) => void;
  closeWindow: () => void;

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
   * `building` — показываем само здание; без него — место под постройку, и рамка гаснет, когда
   * клетку заняли. `beside` — ставить надо рядом с этим зданием: его имя стоит в полосе «в руке».
   */
  mapHint: { x: number; y: number; at: number; building?: boolean; beside?: string } | null;
  showTile: (coord: { x: number; y: number; building?: boolean; beside?: string }) => void;

  /** Что показать в «Справке»; null — её открыли из меню, она начинается с поиска. */
  helpView: HelpView | null;
  /** Запомнить место в статье, не уходя из неё: следом ссылка уведёт в игру. */
  keepHelpView: (view: Omit<HelpView, 'at'>) => void;
  openHelp: (view: Partial<Omit<HelpView, 'at'>>) => void;

  /** Открыть «Меню» с курсором в поиске: клавиша «/». Время — чтобы сработало и в уже открытом. */
  searchAt: number;
  openSearch: () => void;
  /** Что ищут в «Меню». Живёт, пока ходят по найденному: «‹» возвращает к тому же списку. */
  menuQuery: string;
  setMenuQuery: (query: string) => void;

  settingsTab: SettingsTabId;
  setSettingsTab: (tab: SettingsTabId) => void;
  openSettings: (tab: SettingsTabId) => void;

  /** С каким отбором открыть «Здания»; время — чтобы та же ссылка сработала и во второй раз. */
  buildingsFocus: { filter: BuildingsFilter; at: number } | null;
  openBuildings: (filter: BuildingsFilter) => void;

  /**
   * Место под одно сообщение внизу открытой на весь экран панели: поверх неё плашка закрывала
   * крестик и вкладки (bigplan 71). Ставит сама панель, рисует туда очередь сообщений.
   */
  noticeSlot: HTMLElement | null;
  setNoticeSlot: (slot: HTMLElement | null) => void;

  /**
   * Недописанные письма в «Связи», по диалогу (bigplan 71): панель закрывают, чтобы посмотреть на
   * карту и дописать, а текст пропадал вместе с ней. Не в сейве: это черновик, а не партия. Свой
   * диалог игрока переживает и перезагрузку страницы (`utils/contactDraft.ts`).
   */
  contactDrafts: Record<string, string>;
  setContactDraft: (dialog: string, text: string) => void;
  clearContactDrafts: () => void;
}

/** Раздел открыли без названной вкладки: «Престиж» и «Мегаструктуры» выбирают её сами, каталог встаёт на вкладку игрока. */
const opened = (section: PanelSectionId): Partial<UiState> => ({
  section,
  ...(section === 'prestige' && { prestigeTab: null }),
  ...(section === 'megastructures' && { megaTab: null }),
  ...(section === 'build' && { catalogCategory: null, catalogBuilding: null }),
  ...(section === 'help' && { helpView: null }),
  ...(section === 'settings' && { settingsTab: 'gameplay' as const }),
});

/** Прокрутка раздела — у самой панели: сюда её докладывать на каждый поворот колеса незачем. */
let readScroll: () => number = () => 0;
export const setPanelScrollReader = (read: () => number): void => {
  readScroll = read;
};

/** Место, которое сейчас покидают. */
const placeOf = (s: UiState): PanelPlace | null =>
  s.section === null
    ? null
    : {
        section: s.section,
        tabs: tabsOf(s),
        tile: showsTile(s.section) && s.shown.section === s.section ? s.shown.tile : null,
        platformId: s.shown.platformId,
        scroll: readScroll(),
      };

/** Перейти в раздел, запомнив, откуда. */
const goTo = (s: UiState, section: PanelSectionId, tabs?: Partial<PanelTabs>): Partial<UiState> => ({
  ...(tabs ? { section, ...tabs } : opened(section)),
  trail: trailAfterLink(s.trail, placeOf(s), { section, tabs }),
  viaMenu: section !== 'menu' && (s.section === 'menu' || (s.section !== null && s.viaMenu)),
});

export const useUiStore = create<UiState>((set, get) => ({
  // Закрыта и на компьютере: меню само открывалось при каждом входе, и базу за ним искали (bigplan 73).
  section: null,
  open: (section) => set((state) => goTo(state, section)),
  close: () => set({ section: null, trail: [], viaMenu: false, menuQuery: '' }),
  toggle: (section) =>
    set((state) => ({ ...(state.section === section ? { section: null } : opened(section)), trail: [], viaMenu: false, menuQuery: '' })),

  trail: [],
  viaMenu: false,
  clearTrail: () => set((state) => (state.trail.length === 0 && !state.viaMenu ? state : { trail: [], viaMenu: false, menuQuery: '' })),
  openForTile: (panel) =>
    set((state) => ({
      ...(state.section === panel ? null : opened(panel)),
      // Нажали клетку, а не «Строительство»: вкладка прошлого раза бывает целиком не для неё (bigplan 77).
      ...(panel === 'build' && state.section !== 'build' && { catalogCategory: 'all' as const }),
      // Раздел уже сменила ссылка («Показать ▸» у здания): место, откуда ушли, она и запомнила.
      ...(state.section === state.shown.section && { trail: trailAfterTile(state.trail, placeOf(state), panel) }),
    })),
  stepBack: () => {
    const { trail } = get();
    const place = trail[trail.length - 1];
    if (!place) return null;
    set({
      ...place.tabs,
      section: place.section,
      trail: trail.slice(0, -1),
      shown: { section: place.section, tile: place.tile, platformId: place.platformId },
      scrollBack: { top: place.scroll, at: Date.now() },
    });
    return place;
  },
  shown: { section: null, tile: null, platformId: null },
  noteShown: (shown) => set({ shown }),
  scrollBack: null,
  openEcology: () => set((state) => ({ ...goTo(state, 'power'), scrollBack: { top: 0, at: Date.now(), block: 'ecology' } })),

  pendingPlacement: null,
  setPendingPlacement: (pendingPlacement) => set({ pendingPlacement }),
  handReturn: null,
  setHandReturn: (handReturn) => set((state) => (state.handReturn === handReturn ? state : { handReturn })),
  moving: null,
  setMoving: (moving) => set((state) => (state.moving === moving ? state : { moving })),

  marketTab: 'spot',
  setMarketTab: (marketTab) => set((state) => (state.marketTab === marketTab ? state : { marketTab })),
  openMarket: (marketTab, good, amount) =>
    set((state) => ({
      ...goTo(state, 'market', { marketTab }),
      ...(good && { spotGood: good }),
      ...(amount && { spotAmount: amount }),
    })),
  spotGood: null,
  setSpotGood: (spotGood) => set({ spotGood }),
  spotAmount: '100',
  setSpotAmount: (spotAmount) => set({ spotAmount }),

  prestigeTab: null,
  setPrestigeTab: (prestigeTab) => set((state) => (state.prestigeTab === prestigeTab ? state : { prestigeTab })),
  openPrestige: (prestigeTab) => set((state) => goTo(state, 'prestige', { prestigeTab })),

  researchTab: 'tree',
  setResearchTab: (researchTab) => set((state) => (state.researchTab === researchTab ? state : { researchTab })),
  openResearch: (researchTab) => set((state) => goTo(state, 'research', { researchTab })),

  megaTab: null,
  setMegaTab: (megaTab) => set((state) => (state.megaTab === megaTab ? state : { megaTab })),
  openMegastructures: (megaTab) => set((state) => goTo(state, 'megastructures', { megaTab })),

  journalTab: null,
  setJournalTab: (journalTab) => set({ journalTab }),
  openJournal: (journalTab) => set((state) => goTo(state, 'archive', { journalTab })),

  financeTab: 'savings',
  setFinanceTab: (financeTab) => set((state) => (state.financeTab === financeTab ? state : { financeTab })),
  openFinance: (financeTab) => set((state) => goTo(state, 'finance', { financeTab })),
  investTab: 'funds',
  setInvestTab: (investTab) => set((state) => (state.investTab === investTab ? state : { investTab })),
  loansTab: 'bank',
  setLoansTab: (loansTab) => set((state) => (state.loansTab === loansTab ? state : { loansTab })),

  guildTab: 'mine',
  setGuildTab: (guildTab) => set((state) => (state.guildTab === guildTab ? state : { guildTab })),
  openGuild: (guildTab) => set((state) => goTo(state, 'guild', { guildTab })),

  caravanDraft: null,
  openCaravan: (platformId, cargo) =>
    set((state) => ({ ...goTo(state, 'logistics'), caravanDraft: { platformId, cargo, at: Date.now() } })),
  clearCaravanDraft: () => set({ caravanDraft: null }),

  fleetTab: null,
  setFleetTab: (fleetTab) => set({ fleetTab }),

  analyticsTab: 'production',
  setAnalyticsTab: (analyticsTab) => set((state) => (state.analyticsTab === analyticsTab ? state : { analyticsTab })),
  openAnalytics: (analyticsTab) => set((state) => goTo(state, 'analytics', { analyticsTab })),

  catalogBuilding: null,
  catalogAt: 0,
  catalogCategory: null,
  openCatalog: (catalogCategory, catalogBuilding = null) =>
    set((state) => ({ ...goTo(state, 'build', { catalogCategory, catalogBuilding }), catalogAt: Date.now() })),
  clearCatalogLink: () =>
    set((state) => (state.catalogCategory === null && state.catalogBuilding === null ? state : { catalogCategory: null, catalogBuilding: null })),

  techFocus: null,
  openTechnology: (technologyId) =>
    set((state) => ({
      ...goTo(state, 'research', { researchTab: 'tree' }),
      techFocus: { technologyId, at: Date.now() },
    })),
  clearTechFocus: () => set({ techFocus: null }),

  appWindow: null,
  openWindow: (appWindow) => set({ appWindow }),
  closeWindow: () => set((state) => (state.appWindow === null ? state : { appWindow: null })),

  warehouseOpen: false,
  setWarehouseOpen: (warehouseOpen) => set((state) => (state.warehouseOpen === warehouseOpen ? state : { warehouseOpen })),

  showFlows: false,
  toggleFlows: () => set((state) => ({ showFlows: !state.showFlows })),
  hiddenFlows: 0,
  setHiddenFlows: (hiddenFlows) => set((state) => (state.hiddenFlows === hiddenFlows ? state : { hiddenFlows })),

  icarusTab: 'automation',
  // Раздел панели называется 'demons' по историческим причинам (горячие клавиши, ссылки).
  openIcarus: (icarusTab) => set((state) => goTo(state, 'demons', { icarusTab })),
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
  showTile: ({ x, y, building, beside }) => set({ mapHint: { x, y, at: Date.now(), building, beside } }),

  helpView: null,
  keepHelpView: (view) => set((state) => ({ helpView: { ...view, at: state.helpView?.at ?? 0 } })),
  openHelp: (view) =>
    set((state) => goTo(state, 'help', { helpView: { entryId: null, itemId: null, query: '', top: 0, ...view, at: Date.now() } })),

  searchAt: 0,
  openSearch: () => set((state) => ({ ...goTo(state, 'menu'), searchAt: Date.now() })),
  menuQuery: '',
  setMenuQuery: (menuQuery) => set({ menuQuery }),

  settingsTab: 'gameplay',
  setSettingsTab: (settingsTab) => set((state) => (state.settingsTab === settingsTab ? state : { settingsTab })),
  openSettings: (settingsTab) => set((state) => goTo(state, 'settings', { settingsTab })),

  buildingsFocus: null,
  openBuildings: (filter) =>
    set((state) => ({ ...goTo(state, 'inspector'), buildingsFocus: { filter, at: Date.now() } })),

  noticeSlot: null,
  setNoticeSlot: (noticeSlot) => set({ noticeSlot }),


  contactDrafts: {},
  setContactDraft: (dialog, text) => {
    if (dialog === OWN_DIALOG) keepContactDraft(text);
    set((state) => {
      const { [dialog]: _old, ...rest } = state.contactDrafts;
      return { contactDrafts: text ? { ...rest, [dialog]: text } : rest };
    });
  },
  clearContactDrafts: () => {
    keepContactDraft('');
    set({ contactDrafts: {} });
  },
}));

function dedupe(keys: string[]): string[] {
  return keys.length > 1 ? Array.from(new Set(keys)) : keys;
}
