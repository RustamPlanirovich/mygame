import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../features/gameStore';
import { getBasePos } from '../../core/systems/baseGrid';
import { TraderPanel } from './TraderPanel';
import { dropBuilding } from '../../features/placement';
import { goBack } from '../../features/panelBack';
import { setPanelScrollReader, useUiStore, type PanelSectionId } from '../../features/uiStore';
import { selectChapterPrestige } from '../../core/constants/chapters';
import { MENU_ICON, type MenuItemId } from '../../core/constants/menu';
import { SECTION_LABEL } from '../../core/constants/sectionLabels';
import { activeGridOf } from '../../core/systems/activeGrid';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { backLabel } from '../../core/systems/panelTrail';
import { panelForTile } from '../../core/systems/tilePanel';
import { useBackLayer, useBackLayers } from '../../hooks/useBackLayer';
import { isPanelFullscreen, usePanelFullscreen } from '../../hooks/usePanelFullscreen';
import { GameIcon } from '../ui/icons';
import { lazyWithRetry } from '../ui/lazyWithRetry';
import { PanelBoundary } from '../ErrorBoundary';
import { ChevronLeft, HelpCircle, X } from 'lucide-react';

import { BuildPanel } from './BuildPanel';
import { MainMenu } from './MainMenu';
import { MenuSearch } from './MenuSearch';
import { sectionArticle } from './help/sectionArticles';
import { TileInspector } from './TileInspector';

/*
 * ЛЕНИВАЯ ЗАГРУЗКА ПАНЕЛЕЙ (bigplan.md, пункт 34)
 *
 * Все 26 панелей были статическими импортами, поэтому попадали в главный чанк: игрок скачивал
 * аналитику вместе с recharts, карту галактик и админку ещё до первого кадра, даже если ни разу
 * их не откроет. Панели открываются редко и прекрасно грузятся по требованию.
 *
 * `lazyWithRetry`, а не голый `lazy`: после выкатки новой версии файла раздела на сервере уже нет,
 * и отказ должен закончиться предложением обновить страницу (аудит 12.2026, п. 8).
 *
 * Строительство и инспектор оставлены статическими намеренно: их открывают постоянно, и мигание
 * заглушкой на каждом клике по клетке было бы хуже, чем экономия на их размере.
 */
const CombatPanel = lazyWithRetry(() => import('./CombatPanel').then((m) => ({ default: m.CombatPanel })));
const MarketPanel = lazyWithRetry(() => import('./MarketPanel').then((m) => ({ default: m.MarketPanel })));
const ResearchPanel = lazyWithRetry(() => import('./ResearchPanel').then((m) => ({ default: m.ResearchPanel })));
const IcarusCorePanel = lazyWithRetry(() => import('./icarus/IcarusCorePanel').then((m) => ({ default: m.IcarusCorePanel })));
const PrestigePanel = lazyWithRetry(() => import('./PrestigePanel').then((m) => ({ default: m.PrestigePanel })));
const ArtifactsPanel = lazyWithRetry(() => import('./ArtifactsPanel').then((m) => ({ default: m.ArtifactsPanel })));
const DailyRewardsPanel = lazyWithRetry(() => import('./DailyRewardsPanel').then((m) => ({ default: m.DailyRewardsPanel })));
const DailyMapPanel = lazyWithRetry(() => import('./DailyMapPanel').then((m) => ({ default: m.DailyMapPanel })));
const ProductionChainVisualizer = lazyWithRetry(() => import('./ProductionChainVisualizer').then((m) => ({ default: m.ProductionChainVisualizer })));
const ChatPanel = lazyWithRetry(() => import('./ChatPanel').then((m) => ({ default: m.ChatPanel })));
const ContactPanel = lazyWithRetry(() => import('./ContactPanel').then((m) => ({ default: m.ContactPanel })));
const ExpeditionPanel = lazyWithRetry(() => import('./ExpeditionPanel').then((m) => ({ default: m.ExpeditionPanel })));
const PoliticsPanel = lazyWithRetry(() => import('./PoliticsPanel').then((m) => ({ default: m.PoliticsPanel })));
const GalaxyMap = lazyWithRetry(() => import('./GalaxyMap').then((m) => ({ default: m.GalaxyMap })));
const PlatformsPanel = lazyWithRetry(() => import('./PlatformsPanel').then((m) => ({ default: m.PlatformsPanel })));
const FleetPanel = lazyWithRetry(() => import('./FleetPanel').then((m) => ({ default: m.FleetPanel })));
const IntergalacticLogisticsPanel = lazyWithRetry(() => import('./IntergalacticLogisticsPanel').then((m) => ({ default: m.IntergalacticLogisticsPanel })));
const JournalPanel = lazyWithRetry(() => import('./JournalPanel').then((m) => ({ default: m.JournalPanel })));
const GuildSection = lazyWithRetry(() => import('./GuildSection').then((m) => ({ default: m.GuildSection })));
const AchievementsPanel = lazyWithRetry(() => import('./AchievementsPanel'));
const MegastructuresPanel = lazyWithRetry(() => import('./MegastructuresPanel').then((m) => ({ default: m.MegastructuresPanel })));
const QuestsPanel = lazyWithRetry(() => import('./QuestsPanel').then((m) => ({ default: m.QuestsPanel })));
const HelpPanel = lazyWithRetry(() => import('./help/HelpPanel').then((m) => ({ default: m.HelpPanel })));
const MenuResults = lazyWithRetry(() => import('./help/MenuResults').then((m) => ({ default: m.MenuResults })));
const AnalyticsPanel = lazyWithRetry(() => import('./analytics/AnalyticsPanel').then((m) => ({ default: m.AnalyticsPanel })));
const FinancePanel = lazyWithRetry(() => import('./finance').then((m) => ({ default: m.FinancePanel })));
const CulturePanel = lazyWithRetry(() => import('./culture/CulturePanel').then((m) => ({ default: m.CulturePanel })));
const PowerSection = lazyWithRetry(() => import('./PowerSection').then((m) => ({ default: m.PowerSection })));
const SettingsPanel = lazyWithRetry(() => import('./SettingsPanel').then((m) => ({ default: m.SettingsPanel })));
const PlansPanel = lazyWithRetry(() => import('./plans').then((m) => ({ default: m.PlansPanel })));


/*
 * Правая панель. Одна оболочка — заголовок с акцентной полосой, «назад» и крестик — и один раздел
 * внутри. Панель лежит НАД картой: карта не сжимается при открытии, камера не прыгает. Какие есть
 * разделы и как они зовутся — core/constants/menu.ts и sectionLabels.ts; здесь только, что рисовать.
 *
 * Разделы с пропсами (энергия, финансы, поручения, чат) рендерятся отдельно в renderSection().
 */
const SECTION_COMPONENT: Partial<Record<PanelSectionId, React.ComponentType>> = {
  build: BuildPanel,
  inspector: TileInspector,
  chains: ProductionChainVisualizer,
  plans: PlansPanel,
  analytics: AnalyticsPanel,
  power: PowerSection,
  research: ResearchPanel,
  /*
   * Ядро ИКАРа (Scens/17, §4.5): подпрограммы, Эгида, Нано-рой, апгрейды ядра, матрица,
   * навигационная карта. id раздела — 'demons' по историческим причинам: на него
   * завязаны горячие клавиши и ссылки.
   */
  demons: IcarusCorePanel,
  prestige: PrestigePanel,
  culture: CulturePanel,
  politics: PoliticsPanel,
  megastructures: MegastructuresPanel,
  artifacts: ArtifactsPanel,
  combat: CombatPanel,
  expedition: ExpeditionPanel,
  galaxies: GalaxyMap,
  platforms: PlatformsPanel,
  fleet: FleetPanel,
  market: MarketPanel,
  trader: TraderPanel,
  logistics: IntergalacticLogisticsPanel,
  achievements: AchievementsPanel,
  rewards: DailyRewardsPanel,
  daily: DailyMapPanel,
  guild: GuildSection,
  contact: ContactPanel,
  archive: JournalPanel,
  help: HelpPanel,
  settings: SettingsPanel,
};

const SECTION_IDS = Object.keys(SECTION_LABEL) as PanelSectionId[];

/** Здание «в руке» на активной сетке — базе или платформе. */
const armedBuild = (): string | null => activeGridOf(useGameStore.getState()).grid.selectedBuildId ?? null;

/**
 * Заглушка на время загрузки чанка панели (bigplan.md, пункт 34).
 * Нейтральная и без анимации: панели грузятся за десятки миллисекунд, и мигающий спиннер
 * заметнее самой задержки.
 */
function PanelLoading() {
  return <div className="p-4 text-xs text-content-faint">Загрузка раздела…</div>;
}

export function SidePanel({ streamOnline = true }: { streamOnline?: boolean }) {
  const section = useUiStore((s) => s.section);
  const openSection = useUiStore((s) => s.open);
  const close = useUiStore((s) => s.close);
  const setNoticeSlot = useUiStore((s) => s.setNoticeSlot);
  const openForTile = useUiStore((s) => s.openForTile);
  const noteShown = useUiStore((s) => s.noteShown);
  const trail = useUiStore((s) => s.trail);
  const viaMenu = useUiStore((s) => s.viaMenu);
  const scrollBack = useUiStore((s) => s.scrollBack);
  const fullscreen = usePanelFullscreen();

  const selectTile = useGameStore((s) => s.selectTile);
  const selectBuild = useGameStore((s) => s.selectBuild);

  const grid = useGameStore(
    useShallow((s) => {
      const { kind, grid: active } = activeGridOf(s);
      return {
        selected: active.selected,
        armed: active.selectedBuildId ?? null,
        tiles: active.tiles,
        width: active.width,
        height: active.height,
        // Клетка базы закрепляется расширением сектора — центр поля ей больше не равен.
        basePos: active.basePos ?? null,
        onPlatform: kind === 'platform',
      };
    }),
  );

  /*
   * Главы (Scens/15, §5): раздел, до которого игрок ещё не дошёл, НЕ показывается вовсе.
   * Не серая кнопка — серая кнопка задаёт вопрос «почему нельзя?», а отсутствие раздела
   * не задаёт. Правило одно на меню, сторожа ниже и ссылки по всему экрану — sectionAccess.ts.
   */
  const openIds = useGameStore(
    useShallow((s) => {
      const prestige = selectChapterPrestige(s);
      return SECTION_IDS.filter((id) => canOpenSection(s, id, prestige));
    }),
  );
  const quests = useGameStore((s) => s.quests.activeQuests);
  const claimQuestReward = useGameStore((s) => s.claimQuestReward);
  const creditsBalance = useGameStore((s) => s.currency.credits);

  const selectedKey = grid.selected ? `${grid.selected.x},${grid.selected.y}` : null;
  const buildingOnTile = selectedKey ? grid.tiles[selectedKey] : null;
  const tileBuildingName = useGameStore((s) =>
    buildingOnTile ? (s.buildings.find((b) => b.id === buildingOnTile)?.name ?? null) : null,
  );
  const basePos = getBasePos(grid);
  const isBaseTile =
    !grid.onPlatform &&
    grid.selected !== null &&
    grid.selected.x === basePos.x &&
    grid.selected.y === basePos.y;

  /*
   * Клик по карте сам решает, что показать: занятая клетка — инспектор, пустая —
   * строительство именно для этой клетки (с её модификаторами). Раздел читаем через
   * getState(), а не из замыкания: иначе крестик закрывал панель, эффект видел старое
   * значение section и открывал её обратно. Само правило — core/systems/tilePanel.ts.
   */
  const before = useRef({ tiles: grid.tiles, armed: grid.armed });
  useEffect(() => {
    const panel = panelForTile({
      selected: selectedKey !== null,
      occupied: Boolean(buildingOnTile) || isBaseTile,
      fullscreen: isPanelFullscreen(),
      justBuilt: selectedKey !== null && Boolean(buildingOnTile) && !before.current.tiles[selectedKey],
      stillInHand: before.current.armed !== null && armedBuild() !== null,
      section: useUiStore.getState().section,
    });
    // Выбор снимаем: иначе повторное нажатие на ту же клетку ничего бы не меняло и не открывало.
    if (panel === 'map') selectTile(null);
    else if (panel === 'inspector' || panel === 'build') openForTile(panel);
  }, [selectedKey, buildingOnTile, isBaseTile, openForTile, selectTile]);
  // Что показано — тоже после: переходу нужно место, откуда ушли, а не куда пришли (bigplan 77).
  const platformId = useGameStore((s) => s.galaxies.activePlatformId ?? null);
  useEffect(() => {
    noteShown({ section, tile: grid.selected, platformId });
  }, [section, grid.selected, platformId, noteShown]);
  // Карточка и список зданий — тоже разные страницы: из длинного списка карточка открывалась серединой.
  const page = section === 'inspector' && selectedKey ? 'tile' : section;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const scrolled = useRef(0);
  useEffect(() => {
    scrolled.current = bodyRef.current?.scrollTop ?? 0;
  }, [page]);
  // После эффекта выше: ему нужно то, что было до нажатия.
  useEffect(() => {
    before.current = { tiles: grid.tiles, armed: grid.armed };
  }, [grid.tiles, grid.armed]);

  /*
   * Escape: сначала снимает режим строительства, потом закрывает панель. Окна поверх (профиль,
   * админка, «Склад» из шапки) ловят Escape сами, поэтому пока открыто окно — не мешаем: иначе один
   * Escape закрывал бы и окно, и панель под ним. Смотрим на роль, а не на класс `.modal-shell`: у
   * «Склада» его нет, и раздел под ним закрывался вместе с ним (bigplan 73).
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.modal-shell, [role="dialog"]')) return;
      // Рука — у активной сетки: на платформе Escape её не освобождал (bigplan 71).
      if (dropBuilding()) return;
      if (useUiStore.getState().section !== null) {
        useUiStore.getState().close();
        useGameStore.getState().selectTile(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /*
   * С клавиатуры: открыли раздел — фокус на его заголовке, закрыли — обратно на кнопке, с которой
   * пришли (bigplan 73). Иначе Tab после открытия шёл дальше по полосе, а в панель не попадал.
   */
  const headerRef = useRef<HTMLDivElement | null>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const isOpen = section !== null;
  useEffect(() => {
    if (!isOpen) return;
    const focused = document.activeElement;
    // «/» уже поставила курсор в поиск меню — заголовок его отбирал (bigplan 77).
    if (headerRef.current?.contains(focused)) return;
    cameFrom.current = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    // Нажатие по карте фокуса не ставит, и забирать его у неё незачем.
    if (cameFrom.current) headerRef.current?.focus({ preventScroll: true });
    return () => {
      const back = cameFrom.current;
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [isOpen]);

  /*
   * Здание остаётся в руке: крестик закрывает панель, а не отменяет стройку (bigplan 73). Раньше он
   * выбрасывал и его, и закрыть каталог, чтобы увидеть всё поле, значило выбирать заново. Из руки
   * его убирают Escape и «Отменить» на полосе внизу карты.
   */
  const handleClose = () => {
    close();
    selectTile(null);
  };

  // «Назад» закрывает панель, а на телефоне сначала убирает здание из руки: там оно держит карту.
  useBackLayer(section !== null, handleClose);
  // Пришли по ссылкам — сначала обратно по ним, как «‹» (bigplan 77).
  useBackLayers(section === null ? 0 : trail.length + (viaMenu ? 1 : 0), goBack);
  useBackLayer(fullscreen && section === null && grid.armed !== null, () => selectBuild(null));

  /*
   * ТЕЛЕФОН: ВЫБРАЛ ЗДАНИЕ — ПОКАЖИ КАРТУ (аудит 12.2026, п. 159). Ниже `sm` панель занимает весь
   * экран, а после выбора просят нажать на клетку: клеток под ним не видно. Сворачиваем сами,
   * выбор остаётся — о нём напомнит полоса внизу карты.
   *
   * Сравниваем здание в руке ДО и ПОСЛЕ клика внутри панели, а не следим за ним эффектом: каталог
   * открывают и с тем, что уже в руке, и закрываться ему тогда не с чего.
   */
  const armedBeforeClick = useRef<string | null>(null);
  const collapseAfterPick = () => {
    if (useUiStore.getState().section !== 'build') return;
    if (!isPanelFullscreen()) return;
    const armed = armedBuild();
    if (armed && armed !== armedBeforeClick.current) close();
  };

  /*
   * Вернулись — на то же место раздела: корабль, от которого ушли в «Исследования», стоял третьим экраном ниже.
   * Раздел дорисовывается не сразу, поэтому докручиваем, пока не получится, но не дольше полусекунды.
   */
  useEffect(() => setPanelScrollReader(() => scrolled.current), []);
  useLayoutEffect(() => {
    if (!scrollBack || (scrollBack.top <= 0 && !scrollBack.block)) return;
    let frame = 0;
    const until = performance.now() + 500;
    const settle = () => {
      const body = bodyRef.current;
      const block = scrollBack.block ? body?.querySelector<HTMLElement>(`[data-block="${scrollBack.block}"]`) : null;
      const top = body && block ? block.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8 : scrollBack.top;
      if (body) body.scrollTop = top;
      const there = body && (scrollBack.block ? Boolean(block) : Math.abs(body.scrollTop - top) <= 1);
      if (!there && performance.now() < until) frame = requestAnimationFrame(settle);
    };
    settle();
    return () => cancelAnimationFrame(frame);
  }, [scrollBack]);

  // Имя здания, к карточке которого вернёт «‹»: оно могло стоять и на другой карте.
  const backPlace = trail[trail.length - 1] ?? null;
  const backTileName = useGameStore((s) => {
    if (!backPlace?.tile) return null;
    const grid = backPlace.platformId ? s.galaxies.platforms.find((p) => p.id === backPlace.platformId)?.grid : s.grid;
    const id = grid?.tiles[`${backPlace.tile.x},${backPlace.tile.y}`];
    return id ? (s.buildings.find((b) => b.id === id)?.name ?? null) : null;
  });

  const menuQuery = useUiStore((s) => s.menuQuery);
  const [enterAt, setEnterAt] = useState(0);
  // Вернулись к найденному — прежний Enter не должен снова увести на первую строку.
  useEffect(() => {
    if (section !== 'menu') setEnterAt(0);
  }, [section]);
  const typeMenuQuery = (query: string) => {
    useUiStore.getState().setMenuQuery(query);
    setEnterAt(0);
  };

  if (section === null) return null;

  /*
   * Раздел из будущей главы не открывается и обходными путями: тост «кто-то покупает ваш
   * материал» (marketNavigation) и горячая клавиша «M» зовут `open('market')` напрямую, и
   * без этого сторожа биржа рисовалась бы в первом забеге, где её «не существует».
   * Вместо запертого раздела — меню всех разделов: игрок видит, что у него есть. И одной строкой
   * — почему он здесь: молчаливая подмена выглядела сломанной ссылкой (bigplan 71).
   */
  const locked = section !== 'menu' && !openIds.includes(section);
  const guardedSection: PanelSectionId = locked ? 'menu' : section;

  // Выбрана клетка — в заголовке то, что на ней стоит: «Плавильня Стали», а не «Инспектор — (10, 8)».
  const title =
    guardedSection === 'inspector' && grid.selected
      ? isBaseTile
        ? 'Центральная база'
        : (tileBuildingName ?? `Клетка ${grid.selected.x}, ${grid.selected.y}`)
      : SECTION_LABEL[guardedSection];

  const openArticle = () => {
    const ui = useUiStore.getState();
    const article = isBaseTile && guardedSection === 'inspector' && grid.selected ? 'storage' : sectionArticle(guardedSection, ui);
    if (article) ui.openHelp({ entryId: article });
  };

  const back = backLabel(backPlace, { section: guardedSection, tile: grid.selected }, backTileName);

  const pickFromMenu = (id: MenuItemId) => {
    const ui = useUiStore.getState();
    if (id === 'warehouse') ui.setWarehouseOpen(true);
    else if (id === 'profile' || id === 'saves') ui.openWindow(id);
    // «Рынок» и «Контракты» — одна панель: пункт обязан открыть названную им вкладку, а не прошлую.
    else if (id === 'contracts') ui.openMarket('contracts');
    else if (id === 'market') ui.openMarket('spot');
    else {
      // «Здания» из меню — это список, а не клетка, которую смотрели в прошлый раз.
      if (id === 'inspector') selectTile(null);
      openSection(id);
    }
  };

  const renderSection = () => {
    if (guardedSection === 'menu') {
      if (menuQuery.trim()) return <MenuResults query={menuQuery} enterAt={enterAt} />;
      return (
        <MainMenu
          openIds={openIds}
          notice={locked ? 'Этот раздел ещё закрыт: он появится в меню по ходу игры.' : undefined}
          onPick={pickFromMenu}
        />
      );
    }

    if (guardedSection === 'power') return <PowerSection />;
    if (guardedSection === 'finance') {
      return <FinancePanel creditsBalance={creditsBalance} />;
    }
    if (guardedSection === 'quests') {
      return <QuestsPanel quests={quests} onClaimReward={claimQuestReward} />;
    }
    if (guardedSection === 'chat') {
      // streamOnline приходит из App: чат должен честно сказать, что связи нет,
      // иначе молчащий канал не отличить от отсутствия сообщений.
      return <ChatPanel streamOnline={streamOnline} />;
    }

    const Component = SECTION_COMPONENT[guardedSection];
    return Component ? <Component /> : null;
  };

  return (
    <aside
      className="hud-drawer absolute bottom-0 right-0 top-0 z-30 flex w-full flex-col border-l shadow-elev-4 sm:w-[400px] xl:w-[420px]"
    >
      {/*
        ——— акцентная шапка: где я, как назад, как закрыть ———
        Градиент по ступеням azure и цвет текста — в hud.css (.hud-drawer-header): так их
        перекрашивает и палитра редактора, и стиль интерфейса.
      */}
      <div
        ref={headerRef}
        tabIndex={-1}
        className="hud-drawer-header flex h-9 shrink-0 items-center gap-1 px-1 focus:outline-none"
      >
        {/* Назад — туда, откуда пришли, и сразу видно куда: стрелка без слова всегда вела в «Меню» (bigplan 77). */}
        {section !== 'menu' && (
          <button
            type="button"
            onClick={goBack}
            title={`Назад: ${back}`}
            aria-label={`Назад: ${back}`}
            className="hud-drawer-btn hud-drawer-back flex h-7 items-center rounded transition-colors hover:bg-black/10"
          >
            <ChevronLeft size={17} className="shrink-0" />
            <span className="truncate">{back}</span>
          </button>
        )}
        {/* Единый заголовок (Scens/17, §5.4): иконка раздела + название + «назад/закрыть». */}
        <span className="hud-drawer-title flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1 text-sm font-bold">
          <GameIcon icon={MENU_ICON[guardedSection]} size={15} mono />
          {/* Две строки, а не многоточие: «Ежедневные награды» и имена зданий на телефоне обрезались. */}
          <span className="line-clamp-2 leading-tight">{title}</span>
        </span>
        {guardedSection === 'menu' && (
          <MenuSearch query={menuQuery} onChange={typeMenuQuery} onEnter={() => setEnterAt(Date.now())} />
        )}
        {/* «Достаток» в «Культуре», «угроза» в «Бое»: слово искали в справке сами, угадывая статью (bigplan 77). */}
        {guardedSection !== 'menu' && guardedSection !== 'help' && (
          <button
            type="button"
            onClick={openArticle}
            title="Справка об этом разделе"
            aria-label="Справка об этом разделе"
            className="hud-drawer-btn flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/10"
          >
            <HelpCircle size={16} />
          </button>
        )}
        <button
          type="button"
          onClick={handleClose}
          title="Закрыть панель (карта на весь экран)"
          aria-label="Закрыть панель"
          className="hud-drawer-btn flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/10"
        >
          <X size={17} />
        </button>
      </div>

      {/*
        Suspense вокруг раздела, а не вокруг каждой панели: границы загрузки достаточно одной,
        а заглушка одинаковая. Ключ по разделу — чтобы при переключении показывалась заглушка
        нового раздела, а не подвисал предыдущий. Ключ на прокручиваемом блоке — ради прокрутки: раздел
        открывался с того места, где остановился прошлый, и «Сфера Дайсона» — с низа страницы (bigplan 73).
      */}
      <div
        key={guardedSection === 'menu' ? 'menu' : page}
        ref={bodyRef}
        onScroll={(e) => {
          scrolled.current = e.currentTarget.scrollTop;
        }}
        className={`hud-drawer-body min-h-0 flex-1 ${guardedSection === 'menu' ? 'overflow-hidden' : 'overflow-y-auto'}`}
        onClickCapture={() => {
          armedBeforeClick.current = armedBuild();
        }}
        onClick={collapseAfterPick}
      >
        {/* Сбой одного раздела не должен уносить карту и остальную игру (аудит 12.2026, п. 8). */}
        <PanelBoundary label={title} resetKeys={[section, selectedKey]}>
          <Suspense key={section} fallback={<PanelLoading />}>
            {renderSection()}
          </Suspense>
        </PanelBoundary>
      </div>

      {/* Телефон: сообщение встаёт под разделом, а не поверх его крестика и вкладок (Toasts). */}
      {fullscreen && <div ref={setNoticeSlot} className="hud-drawer-notice shrink-0" />}
    </aside>
  );
}
