import { Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import Decimal from 'break_eternity.js';
import { useGameStore } from '../../features/gameStore';
import { getBasePos } from '../../core/systems/baseGrid';
import { useFinanceStore } from '../../features/financeStore';
import { TraderPanel } from './TraderPanel';
import { ArchivePanel } from './ArchivePanel';
import { dropBuilding } from '../../features/placement';
import { useUiStore, type PanelSectionId } from '../../features/uiStore';
import { isSectionOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { GameIcon } from '../ui/icons';
import { lazyWithRetry } from '../ui/lazyWithRetry';
import { PanelBoundary } from '../ErrorBoundary';
import { ChevronLeft, X } from 'lucide-react';

import { BuildPanel } from './BuildPanel';
import { TileInspector } from './TileInspector';
import { useChatStore } from '../../features/chatStore';
import { selectContactBadge, useContactStore } from '../../features/contactStore';
import { selectPinnedOpenCount, usePlansStore } from '../../features/plansStore';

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
const RandomEventsPanel = lazyWithRetry(() => import('./RandomEventsPanel').then((m) => ({ default: m.RandomEventsPanel })));
const AchievementsPanel = lazyWithRetry(() => import('./AchievementsPanel'));
const MegastructuresPanel = lazyWithRetry(() => import('./MegastructuresPanel').then((m) => ({ default: m.MegastructuresPanel })));
const QuestsPanel = lazyWithRetry(() => import('./QuestsPanel').then((m) => ({ default: m.QuestsPanel })));
const HelpPanel = lazyWithRetry(() => import('./help/HelpPanel').then((m) => ({ default: m.HelpPanel })));
const AnalyticsPanel = lazyWithRetry(() => import('./analytics/AnalyticsPanel').then((m) => ({ default: m.AnalyticsPanel })));
const FinancePanel = lazyWithRetry(() => import('./finance').then((m) => ({ default: m.FinancePanel })));
const CulturePanel = lazyWithRetry(() => import('./culture/CulturePanel').then((m) => ({ default: m.CulturePanel })));
const EnergyBalancePanel = lazyWithRetry(() => import('./EnergyBalancePanel').then((m) => ({ default: m.EnergyBalancePanel })));
const PollutionPanel = lazyWithRetry(() => import('./PollutionPanel').then((m) => ({ default: m.PollutionPanel })));
const SettingsPanel = lazyWithRetry(() => import('./SettingsPanel').then((m) => ({ default: m.SettingsPanel })));
const PlansPanel = lazyWithRetry(() => import('./plans').then((m) => ({ default: m.PlansPanel })));


/*
 * Правая панель. Одна оболочка — заголовок с акцентной полосой, «назад» и крестик —
 * и один раздел внутри. Раньше оболочка и роутинг жили в SidePanelTabs вместе с
 * главным меню-списком в один столбец: до «Экспедиции» приходилось скроллить весь
 * список из 24 пунктов. Теперь меню — сетка из двух колонок по группам, а сама
 * панель лежит НАД картой (карта больше не сжимается при открытии, камера не прыгает).
 */

interface Section {
  id: PanelSectionId;
  label: string;
  icon: string;
  /** Разделы с пропсами рендерятся отдельно в renderSection(). */
  Component?: React.ComponentType;
}

interface SectionGroup {
  title: string;
  items: Section[];
}

/*
 * Порядок групп и пунктов — по частоте (Scens/17, §3.7): сначала то, что нажимают десятки раз
 * за сессию, «Прочее» — внизу. Экономика ниже развития и космоса: в первой главе её нет вовсе,
 * а со второй она нужна реже, чем строительство и исследования.
 */
const GROUPS: SectionGroup[] = [
  {
    title: 'Фабрика',
    items: [
      { id: 'build', label: 'Строительство', icon: 'crane', Component: BuildPanel },
      { id: 'inspector', label: 'Инспектор', icon: 'eye', Component: TileInspector },
      { id: 'chains', label: 'Цепочки', icon: 'network', Component: ProductionChainVisualizer },
      { id: 'power', label: 'Энергия и экология', icon: 'bolt' },
      // Планы (пункт 37) стоят рядом с цепочками: там игрок понимает, ЧТО нужно, здесь — записывает.
      { id: 'plans', label: 'Планы', icon: 'clipboard', Component: PlansPanel },
      { id: 'analytics', label: 'Аналитика', icon: 'chartBars', Component: AnalyticsPanel },
    ],
  },
  {
    title: 'Развитие',
    items: [
      { id: 'research', label: 'Исследования', icon: 'research', Component: ResearchPanel },
      /*
       * Ядро ИКАРа (Scens/17, §4.5): подпрограммы, Эгида, Нано-рой, апгрейды ядра, матрица,
       * навигационная карта. id раздела — 'demons' по историческим причинам: на него
       * завязаны горячие клавиши и ссылки.
       */
      { id: 'demons', label: 'Ядро ИКАРа', icon: 'memory', Component: IcarusCorePanel },
      { id: 'prestige', label: 'Престиж', icon: 'starburst', Component: PrestigePanel },
      { id: 'culture', label: 'Культура', icon: 'statue', Component: CulturePanel },
      { id: 'politics', label: 'Политика', icon: 'crown', Component: PoliticsPanel },
      { id: 'megastructures', label: 'Мегаструктуры', icon: 'megastructure', Component: MegastructuresPanel },
      { id: 'artifacts', label: 'Артефакты', icon: 'gem', Component: ArtifactsPanel },
    ],
  },
  {
    title: 'Космос и бой',
    items: [
      { id: 'combat', label: 'Бой', icon: 'swords', Component: CombatPanel },
      { id: 'expedition', label: 'Экспедиция', icon: 'telescope', Component: ExpeditionPanel },
      { id: 'galaxies', label: 'Галактики', icon: 'galaxy', Component: GalaxyMap },
      { id: 'platforms', label: 'Платформы', icon: 'platform', Component: PlatformsPanel },
      { id: 'fleet', label: 'Флот', icon: 'rocket', Component: FleetPanel },
    ],
  },
  {
    title: 'Экономика',
    items: [
      { id: 'market', label: 'Рынок', icon: 'market', Component: MarketPanel },
      // Торговец стоит рядом с рынком: это первое, что игрок про торговлю узнаёт.
      { id: 'trader', label: 'Торговец', icon: 'handshake', Component: TraderPanel },
      { id: 'finance', label: 'Финансы', icon: 'bank' },
      { id: 'logistics', label: 'Логистика', icon: 'truck', Component: IntergalacticLogisticsPanel },
    ],
  },
  {
    title: 'Прочее',
    items: [
      { id: 'quests', label: 'Поручения', icon: 'quest' },
      { id: 'achievements', label: 'Достижения', icon: 'trophy', Component: AchievementsPanel },
      { id: 'events', label: 'События', icon: 'siren', Component: RandomEventsPanel },
      { id: 'rewards', label: 'Награды', icon: 'gift', Component: DailyRewardsPanel },
      // Карта дня (Scens/19, этап 7): общая раскладка на сутки, зачёт — пик производства за 30 минут.
      { id: 'daily', label: 'Карта дня', icon: 'event', Component: DailyMapPanel },
      { id: 'chat', label: 'Чат', icon: 'chat' },
      { id: 'contact', label: 'Связь', icon: 'support', Component: ContactPanel },
      // Архив — рядом со справкой: это чтение, а не механика.
      { id: 'archive', label: 'Архив', icon: 'book', Component: ArchivePanel },
      { id: 'help', label: 'Справка', icon: 'question', Component: HelpPanel },
      { id: 'settings', label: 'Настройки', icon: 'gear', Component: SettingsPanel },
    ],
  },
];

const SECTIONS: Section[] = GROUPS.flatMap((g) => g.items);

/** Ширина, на которой панель занимает весь экран: ниже `sm` в её className. */
const FULLSCREEN_PANEL = '(max-width: 639px)';

/**
 * Заглушка на время загрузки чанка панели (bigplan.md, пункт 34).
 * Нейтральная и без анимации: панели грузятся за десятки миллисекунд, и мигающий спиннер
 * заметнее самой задержки.
 */
function PanelLoading() {
  return <div className="p-4 text-xs text-content-faint">Загрузка раздела…</div>;
}

/** Энергия и экология: два коротких блока, ради которых раньше жертвовали высотой карты. */
function PowerSection() {
  return (
    <div className="space-y-2 p-3">
      <EnergyBalancePanel />
      <PollutionPanel />
    </div>
  );
}

export function SidePanel({ streamOnline = true }: { streamOnline?: boolean }) {
  const section = useUiStore((s) => s.section);
  const openSection = useUiStore((s) => s.open);
  const close = useUiStore((s) => s.close);

  const selectTile = useGameStore((s) => s.selectTile);
  const selectBuild = useGameStore((s) => s.selectBuild);

  const grid = useGameStore(
    useShallow((s) => {
      const platformId = s.galaxies.activePlatformId;
      const active =
        (platformId ? s.galaxies.platforms.find((p) => p.id === platformId)?.grid : null) ?? s.grid;
      return {
        selected: active.selected,
        tiles: active.tiles,
        width: active.width,
        height: active.height,
        // Клетка базы закрепляется расширением сектора — центр поля ей больше не равен.
        basePos: active.basePos ?? null,
        onPlatform: Boolean(platformId),
      };
    }),
  );

  const activeEventsCount = useGameStore(
    (s) => s.randomEvents.activeEvents.filter((e) => e.status === 'pending').length,
  );
  const recentAchievements = useGameStore(
    (s) => s.achievements.recentlyUnlocked.filter((a) => Date.now() - a.unlockedAt < 10000).length,
  );
  const claimableQuests = useGameStore(
    (s) => s.quests.activeQuests.filter((q) => q.isCompleted && q.isActive).length,
  );
  const chatUnread = useChatStore((s) => s.unread);
  const contactBadge = useContactStore(selectContactBadge);
  // Закреплённые и ещё не сделанные пункты планов (пункт 37): игрок закрепил их именно затем,
  // чтобы не забыть, поэтому счётчик виден и с закрытой панелью.
  const pinnedPlanItems = usePlansStore(selectPinnedOpenCount);

  // Число престижей решает, какие разделы вообще существуют (главы, Scens/15 §5).
  const prestigeCount = useGameStore(selectChapterPrestige);
  const traderMet = useGameStore((s) => s.npcTrader.met);
  const archiveCount = useGameStore((s) => s.icarus.archive.length);
  const icarusLines = useGameStore((s) => s.icarus.log.length);
  const quests = useGameStore((s) => s.quests.activeQuests);
  const claimQuestReward = useGameStore((s) => s.claimQuestReward);
  const creditsBalance = useGameStore((s) => s.currency.credits);
  const addCredits = useGameStore((s) => s.addCredits);
  const spendCredits = useGameStore((s) => s.spendCredits);

  const handleFinanceTransfer = useCallback(
    (amount: Decimal, direction: 'toBank' | 'fromBank') => {
      if (direction === 'toBank') {
        spendCredits(amount);
        useFinanceStore.getState().depositToBank(amount);
      } else if (useFinanceStore.getState().withdrawFromBank(amount)) {
        addCredits(amount);
      }
    },
    [spendCredits, addCredits],
  );

  const selectedKey = grid.selected ? `${grid.selected.x},${grid.selected.y}` : null;
  const buildingOnTile = selectedKey ? grid.tiles[selectedKey] : null;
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
   * значение section и открывал её обратно.
   */
  useEffect(() => {
    const current = useUiStore.getState().section;
    if (selectedKey) {
      openSection(buildingOnTile || isBaseTile ? 'inspector' : 'build');
    } else if (current === 'inspector') {
      openSection('menu');
    }
  }, [selectedKey, buildingOnTile, isBaseTile, openSection]);

  /*
   * Escape: сначала снимает режим строительства, потом закрывает панель. Модальные окна
   * (профиль, карты, админка) ловят Escape сами, поэтому пока открыто окно — не мешаем:
   * иначе один Escape закрывал бы и окно, и панель под ним.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.modal-shell')) return;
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

  const badges = useMemo<Partial<Record<PanelSectionId, number>>>(
    () => ({
      events: activeEventsCount,
      achievements: recentAchievements,
      quests: claimableQuests,
      // Новые сообщения чата, пришедшие пока панель закрыта (пункты 12, 13):
      // иначе чат в меню разделов ничем не отличается от пустого.
      chat: chatUnread,
      contact: contactBadge,
      plans: pinnedPlanItems,
    }),
    [activeEventsCount, recentAchievements, claimableQuests, chatUnread, contactBadge, pinnedPlanItems],
  );

  /*
   * Главы (Scens/15, §5): раздел, до которого игрок ещё не дошёл, НЕ показывается вовсе.
   * Не серая кнопка — серая кнопка задаёт вопрос «почему нельзя?», а отсутствие раздела
   * не задаёт. Пустая группа тоже исчезает: заголовок «Экономика» без единого пункта
   * сообщал бы ровно то, что мы прячем.
   */
  // Замок первого забега: разделы открывает цепочка (Scens/19, этап 1.1). Объект сценария
  // меняется только при продвижении, поэтому подписка на него панель не дёргает.
  const scenario = useGameStore((s) => s.scenario);
  const visibleGroups = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            isSectionOpen(item.id, prestigeCount, scenario) &&
            // Торговца нет, пока не сыграна сцена знакомства: его открывает не глава,
            // а событие, поэтому условие отдельное.
            (item.id !== 'trader' || traderMet) &&
            // Архив — пока в нём нечего читать (ни фрагмента, ни реплики), раздела нет.
            (item.id !== 'archive' || archiveCount > 0 || icarusLines > 0),
        ),
      })).filter((group) => group.items.length > 0),
    [prestigeCount, scenario, traderMet, archiveCount, icarusLines],
  );

  const handleClose = () => {
    close();
    selectTile(null);
    selectBuild(null);
  };

  /*
   * ТЕЛЕФОН: ВЫБРАЛ ЗДАНИЕ — ПОКАЖИ КАРТУ (аудит 12.2026, п. 159). Ниже `sm` панель занимает весь
   * экран, а в каталоге после выбора написано «Клик по клетке — поставить»: клеток под ним не
   * видно, а крестик выбор сбрасывает. Сворачиваем сами, выбор остаётся — о нём напомнит плашка
   * на карте (MapControls).
   *
   * Сравниваем здание в руке ДО и ПОСЛЕ клика внутри панели, а не следим за ним эффектом: нажатие
   * на жилу тоже берёт добытчик в руку, но там каталог с его ценой только открылся и нужен.
   */
  const armedBeforeClick = useRef<string | null>(null);
  const armedBuild = (): string | null => {
    const s = useGameStore.getState();
    const platformId = s.galaxies.activePlatformId;
    const active = platformId ? s.galaxies.platforms.find((p) => p.id === platformId)?.grid : s.grid;
    return active?.selectedBuildId ?? null;
  };
  const collapseAfterPick = () => {
    if (useUiStore.getState().section !== 'build') return;
    if (!window.matchMedia(FULLSCREEN_PANEL).matches) return;
    const armed = armedBuild();
    if (armed && armed !== armedBeforeClick.current) close();
  };

  if (section === null) return null;

  /*
   * Раздел из будущей главы не открывается и обходными путями: тост «кто-то покупает ваш
   * материал» (marketNavigation) и горячая клавиша «M» зовут `open('market')` напрямую, и
   * без этого сторожа биржа рисовалась бы в первом забеге, где её «не существует».
   * Вместо запертого раздела — меню всех разделов: игрок видит, что у него есть.
   */
  const guardedSection: PanelSectionId = isSectionOpen(section, prestigeCount, scenario) ? section : 'menu';

  const active = SECTIONS.find((s) => s.id === guardedSection);
  const title =
    guardedSection === 'menu'
      ? 'Управление'
      : guardedSection === 'inspector' && grid.selected
        ? `Инспектор — (${grid.selected.x}, ${grid.selected.y})`
        : (active?.label ?? 'Управление');

  const renderSection = () => {
    if (guardedSection === 'menu') {
      return (
        <div className="p-2">
          {visibleGroups.map((group) => (
            <div key={group.title} className="mb-3">
              <div className="px-1 pb-1 text-3xs font-semibold uppercase tracking-wider text-content-faint">
                {group.title}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {group.items.map((item) => {
                  const badge = badges[item.id] ?? 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openSection(item.id)}
                      className="relative flex items-center gap-2 rounded-md border px-2 py-2 text-left transition-colors hover:bg-white/[0.06]"
                      style={{ borderColor: 'var(--edge)', background: 'var(--surface-3)' }}
                    >
                      <GameIcon icon={item.icon} size={15} className="shrink-0 text-info" />
                      <span className="truncate text-xs text-content-secondary">{item.label}</span>
                      {badge > 0 && (
                        <span className="absolute right-1 top-1 rounded-full px-1 text-3xs font-bold text-ink-950" style={{ background: 'var(--warning)' }}>
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (guardedSection === 'power') return <PowerSection />;
    if (guardedSection === 'finance') {
      return <FinancePanel creditsBalance={creditsBalance} onTransfer={handleFinanceTransfer} />;
    }
    if (guardedSection === 'quests') {
      return <QuestsPanel quests={quests} onClaimReward={claimQuestReward} />;
    }
    if (guardedSection === 'chat') {
      // streamOnline приходит из App: чат должен честно сказать, что связи нет,
      // иначе молчащий канал не отличить от отсутствия сообщений.
      return <ChatPanel streamOnline={streamOnline} />;
    }

    const Component = active?.Component;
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
      <div className="hud-drawer-header flex h-9 shrink-0 items-center gap-1 px-1">
        {section !== 'menu' && (
          <button
            type="button"
            onClick={() => openSection('menu')}
            title="Все разделы"
            className="hud-drawer-btn flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/10"
          >
            <ChevronLeft size={17} />
          </button>
        )}
        {/* Единый заголовок (Scens/17, §5.4): иконка раздела + название + «назад/закрыть». */}
        <span className="hud-drawer-title flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1 text-sm font-bold">
          <GameIcon icon={guardedSection === 'menu' ? 'grid_view' : (active?.icon ?? 'grid_view')} size={15} mono />
          <span className="truncate">{title}</span>
        </span>
        <button
          type="button"
          onClick={handleClose}
          title="Закрыть панель (карта на весь экран)"
          className="hud-drawer-btn flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/10"
        >
          <X size={17} />
        </button>
      </div>

      {/*
        Suspense вокруг раздела, а не вокруг каждой панели: границы загрузки достаточно одной,
        а заглушка одинаковая. Ключ по разделу — чтобы при переключении показывалась заглушка
        нового раздела, а не подвисал предыдущий.
      */}
      <div
        className="hud-drawer-body min-h-0 flex-1 overflow-y-auto"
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
    </aside>
  );
}
