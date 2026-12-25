import { Suspense, useCallback, useEffect, useState } from 'react';
import { useOptimizedGameLoop } from './hooks/useOptimizedGameLoop';
import { snapshotWorkingSave, useGameStore } from './features/gameStore';
import { useUiStore } from './features/uiStore';
import { consumeDailyHandoff } from './utils/dailyApi';
import { consumeSandboxHandoff } from './utils/sandboxHandoff';
import { OWN_DIALOG, recallContactDraft } from './utils/contactDraft';
import { TopBar } from './components/game/TopBar';
import { FactoryGrid } from './components/game/FactoryGrid';
import { SelectionActionBar } from './components/game/SelectionActionBar';
import { PlanStrip } from './components/game/plans/PlanStrip';
import { ScenarioGuide } from './components/game/ScenarioGuide';
import { IcarusLog } from './components/game/IcarusLog';
import { BaseAttackOverlay } from './components/game/BaseAttackOverlay';
import { EndingSceneModal } from './components/game/EndingSceneModal';
import { ChapterIntroModal } from './components/game/ChapterIntroModal';
import { SandboxIntro } from './components/game/SandboxIntro';
import { useServerStream } from './hooks/useServerStream';
import { useAudio } from './hooks/useAudio';
import { SidePanel } from './components/game/SidePanel';
import { QuickRail } from './components/game/QuickRail';
import { Toasts } from './components/game/Toasts';
import { MarketOfferToast } from './components/game/MarketOfferToast';
import { SignalOverlay } from './components/game/SignalOverlay';
import { Minimap } from './components/game/Minimap';
import { FlowLegend } from './components/game/FlowLegend';
import { ConfirmHost } from './components/game/ConfirmHost';
import { useOfflineTrading } from './hooks/useOfflineTrading';
import { useAdvisorStore } from './features/advisorStore';
import { usePlansStore } from './features/plansStore';
import { fetchPlayerNotices } from './features/playerNotices';
import { useShowcaseStore } from './features/showcaseStore';
import { useAutosave } from './hooks/useAutosave';
import { useGameHotkeys } from './hooks/useHotkeys';
import { useMarketTransactions } from './hooks/useMarketTransactions';
import { useDevice } from './hooks/useDevice';
import { useGuideBelowNotices } from './hooks/useClearTop';
import { closeSaveSession, getSaveSession, useSaveSession } from './features/saveRevision';
import { useCornerRoom } from './hooks/useCornerRoom';
import { isTemporaryLoadError, loadProblemText } from './features/saveLoader';
import { BootScreen } from './components/game/save/BootScreen';
import { SaveGuard } from './components/game/save/SaveGuard';
// Напрямую, а не через components/admin: сборный файл тянул каждому игроку всю админку (аудит 12.2026, п. 84).
import { AnnouncementBanner } from './components/admin/AnnouncementBanner';
import { closeAdmin, openAdmin, useAdminWindow } from './features/adminWindow';
import { NameOffer } from './components/game/NameOffer';
import { Modal, PanelBoundary, QuietBoundary, WindowBoundary, lazyWithRetry } from './components/ui';
import { setReloadSave } from './utils/reloadPage';
import { reportCrashToContact } from './features/crashToContact';
import { useSectionsAhead } from './hooks/useSectionsAhead';
import type { AdminRole } from './utils/adminApi';
import type { useHudTheme } from './hooks/useHudTheme';

/*
 * ЛЕНИВАЯ ЗАГРУЗКА МОДАЛЬНЫХ ОКОН (bigplan.md, пункт 34)
 *
 * Все они открываются редко (некоторые — никогда: админку видит только персонал, чит-панель
 * живёт лишь в dev), а грузились в главном чанке до первого кадра. Каждое окно теперь
 * монтируется ТОЛЬКО когда открыто: без этого lazy-чанк подтянулся бы сразу и смысла не было.
 *
 * `lazyWithRetry` и границы вокруг каждого окна — аудит 12.2026, п. 8: после выкатки новой версии
 * файла окна на сервере уже нет, и без границы отказ загрузки уносил всю игру на экран сбоя.
 */
const HelpModal = lazyWithRetry(() => import('./components/game/help/HelpPanel').then((m) => ({ default: m.HelpModal })));
const SaveManager = lazyWithRetry(() => import('./components/game/SaveManager').then((m) => ({ default: m.SaveManager })));
const ProfilePanel = lazyWithRetry(() => import('./components/game/ProfilePanel').then((m) => ({ default: m.ProfilePanel })));
const CheatPanel = lazyWithRetry(() => import('./components/game/CheatPanel').then((m) => ({ default: m.CheatPanel })), { ahead: false });
const OfflineProfitModal = lazyWithRetry(() => import('./components/game/finance/OfflineProfitModal').then((m) => ({ default: m.OfflineProfitModal })));
const OfflineMiningModal = lazyWithRetry(() => import('./components/game/OfflineMiningModal').then((m) => ({ default: m.OfflineMiningModal })));
const AdminPanel = lazyWithRetry(() => import('./components/admin/AdminPanel').then((m) => ({ default: m.AdminPanel })), { ahead: false });
const TrialEditsBar = lazyWithRetry(() => import('./components/admin/TrialEditsBar').then((m) => ({ default: m.TrialEditsBar })), { ahead: false });

// «Обновить страницу» на экране незагрузившегося раздела сначала записывает игру (п. 8).
setReloadSave(() => useGameStore.getState().saveGame());

// Команды консоли для отладки: в рабочую сборку не попадают.
if (import.meta.env.DEV) void import('./utils/testCommands');

export interface SignedInUser {
  id: number;
  email: string;
  role?: AdminRole;
}

export interface GameAppProps {
  user: SignedInUser;
  /** Поверх открыта форма нового пароля: игра идёт, но не показывается. */
  covered: boolean;
  /** Фон из редактора игры. Стиль интерфейса ставит App: он нужен и форме входа. */
  background: ReturnType<typeof useHudTheme>['background'];
  /** Вход больше не действует: App покажет форму входа. */
  onSignedOut: () => void;
}

/**
 * Сама игра: всё, что нужно только вошедшему игроку.
 *
 * Отдельным файлом от App (аудит 12.2026, п. 83): форма входа ждала, пока скачается и выполнится
 * весь мегабайт игры. App грузит этот файл лениво и монтирует его, только когда игрок известен,
 * поэтому игровой цикл, автосейв и поток сервера до входа не запускаются вовсе. Писать сейв до
 * загрузки базы по-прежнему запрещает `loaded` (features/savePolicy.ts), а не порядок монтирования.
 */
export function GameApp({ user, covered, background, onSignedOut }: GameAppProps) {
  const loadGame = useGameStore(state => state.loadGame);
  const checkAndUpdateDailyLogin = useGameStore(state => state.checkAndUpdateDailyLogin);

  // Определяем устройство
  const device = useDevice();
  useGuideBelowNotices();
  const cornerRef = useCornerRoom();
  
  // Help modal state
  const [showHelpModal, setShowHelpModal] = useState(false);
  
  // «Сохранения» и «Профиль»: их открывают из меню, шапки, настроек и друг из друга — поэтому стор (bigplan 73).
  const appWindow = useUiStore((s) => s.appWindow);
  const openWindow = useUiStore((s) => s.openWindow);
  const closeWindow = useUiStore((s) => s.closeWindow);
  
  // Cheat panel state
  const [showCheatPanel, setShowCheatPanel] = useState(false);
  
  // Admin panel state (вход показывается только персоналу)
  const showAdmin = useAdminWindow((s) => s.open);
  const staffRole: AdminRole | null =
    user.role === 'admin' || user.role === 'moderator' ? user.role : null;

  /*
   * Стабильные обработчики закрытия окон.
   *
   * App перерисовывается на каждом тике игры (подписка на buildings), а инлайновая
   * стрелка `onClose={() => setShowX(false)}` — новая ссылка на каждый рендер. Modal
   * держит onClose в ref, так что это уже не ломает фокус, но новая ссылка всё равно
   * заставляет каждое окно перерисовываться вместе с App впустую. useCallback с пустыми
   * зависимостями (сеттеры useState стабильны) даёт одну ссылку на всё время жизни App.
   */
  const closeHelpModal = useCallback(() => setShowHelpModal(false), []);
  const closeCheatPanel = useCallback(() => setShowCheatPanel(false), []);
  const openSaves = useCallback(() => openWindow('saves'), [openWindow]);
  const openHelpModal = useCallback(() => setShowHelpModal(true), []);

  // Offline profit modal state
  const [showOfflineProfit, setShowOfflineProfit] = useState(true);
  const offlineProfit = useAdvisorStore(state => state.offlineProfit);

  /*
   * Офлайн-добыча. Своего локального «показать/скрыть» здесь нет намеренно: признак —
   * сам отчёт в сторе, а гасит его выдача (claimOfflineMining). Иначе после смены слота
   * окно с новой добычей не открылось бы, потому что флаг остался бы сброшенным.
   */
  const offlineMining = useGameStore(state => state.offlineMining);
  
  /*
   * Слот — из памяти этой вкладки и только у загруженной партии (аудит 12.2026, п. 12). Раньше он
   * читался из localStorage, общего на все вкладки: планы и офлайн-торговля одной игры
   * подключались к другой, открытой рядом.
   */
  const gameLoaded = useSaveSession(state => state.loaded);
  const loadError = useSaveSession(state => state.loadError);
  const gameLoading = useSaveSession(state => state.loading);
  const sessionSlotId = useSaveSession(state => state.slotId);
  const currentSlotId = gameLoaded ? sessionSlotId : null;
  
  // Offline trading hook - автоматически сохраняет состояние и считает прибыль
  useOfflineTrading(currentSlotId);

  /*
   * Списки производства (bigplan.md, пункт 37) грузим на входе и перезагружаем при смене слота.
   * Не по открытию раздела: счётчик закреплённых пунктов висит на кнопке в быстрой панели, и без
   * загрузки он бы загорался только после того, как игрок сам зайдёт в раздел — то есть никогда
   * не напомнил бы. Планы привязаны к слоту, поэтому при переключении читаем заново (force).
   */
  useEffect(() => {
    usePlansStore.getState().load(currentSlotId, true);
  }, [user, currentSlotId]);
  
  const { getFPS } = useOptimizedGameLoop();
  
  // FPS монитор (только в dev режиме)
  const [showFPS, setShowFPS] = useState(false);
  
  useEffect(() => {
    if (import.meta.env.DEV) {
      // В dev режиме показываем FPS по нажатию F3
      const handler = (e: KeyboardEvent) => {
        if (e.key === 'F3') {
          setShowFPS(prev => !prev);
        }
        // Ctrl+K для открытия чит-панели
        if (e.ctrlKey && e.key === 'k') {
          e.preventDefault();
          setShowCheatPanel(prev => !prev);
        }
      };
      window.addEventListener('keydown', handler);
      return () => window.removeEventListener('keydown', handler);
    }
  }, []);
  
  // Хоткей F1 для открытия справки
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setShowHelpModal(prev => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Autosave every 30 seconds
  useAutosave(30, true);
  
  // Обработка pending транзакций биржи
  useMarketTransactions();

  /*
   * Единый realtime-канал (bigplan.md, пункт 24): чат, чат гильдии и уведомления о заказах
   * на бирже. Один SSE-поток на вкладку вместо трёх независимых опросов.
   */
  const streamStatus = useServerStream();
  useSectionsAhead();
  useEffect(reportCrashToContact, []);

  /*
   * Звук (bigplan.md, пункты 15, 16): громкости из настроек, фоновая музыка, глушение
   * в неактивной вкладке. Контекст создаётся по первому жесту игрока — иначе браузер
   * заблокирует автоплей.
   */
  useAudio(user.id);

  // Горячие клавиши — только на desktop. Хук вызывается ВСЕГДА, а «только для desktop»
  // передаётся флагом: условный вызов хука менял их порядок при смене размера окна.
  useGameHotkeys(device.isDesktop);

  /** Открыть партию. Всё, что идёт после, — только над настоящей базой, а не над заглушкой. */
  const openGame = useCallback(
    () =>
      loadGame().then((result) => {
        if (!result.ok) {
          if (result.error === 'NOT_AUTHENTICATED') onSignedOut();
          return;
        }
        // Проверяем и обновляем daily login после загрузки
        checkAndUpdateDailyLogin();
        /*
         * КАРТА ДНЯ (Scens/19, этап 7): метка из панели переживает перезагрузку при смене слота;
         * забег стартует только в свежем слоте (в нём ещё нет карты дня), иначе повторный вход в
         * тот же слот начинал бы его заново и стирал базу.
         */
        const handoff = consumeDailyHandoff();
        if (handoff) {
          const daily = useGameStore.getState().daily;
          // Свежий слот — забег стартует; тот же слот с отправленным счётом — новая попытка;
          // тот же слот посреди забега — ничего: повторный вход не стирает базу.
          if (daily.day !== handoff.day || daily.submittedScore !== null) {
            useGameStore.getState().startDailyRun(handoff.day, handoff.seed);
          }
        }
        // «Новая игра» → «Песочница»: только в той самой свежей игре, где ещё нет ни одной записи (bigplan 77).
        const sandboxSlot = consumeSandboxHandoff();
        const { slotId: openedSlot, saveId } = getSaveSession();
        if (sandboxSlot !== null && sandboxSlot === openedSlot && saveId === null) useGameStore.getState().startSandboxRun();
        /*
         * Очередь админских выдач (bigplan.md, пункт 9) — строго ПОСЛЕ загрузки: начисление
         * прибавляется к состоянию в памяти, и сделай мы это раньше, загруженный сейв его бы
         * затёр. Это же единственный путь для игрока, которому выдали, пока он был офлайн.
         */
        void useGameStore.getState().drainPendingGrants();
        // Что случилось на бирже, с займами и в гильдии без игрока — туда же и по той же причине (bigplan 77).
        void fetchPlayerNotices();
        /*
         * Выбранная клетка лежит в сохранении, а на телефоне правая панель занимает весь
         * экран: без сброса игрок при входе видел инспектор клетки, на которой закончил
         * прошлую сессию, вместо своей фабрики. Ширину читаем здесь, а не через useDevice,
         * чтобы поворот экрана не перезапускал загрузку сохранения.
         */
        if (window.matchMedia('(max-width: 767px)').matches) {
          useGameStore.getState().selectTile(null);
          useUiStore.getState().close();
        }
      }),
    [loadGame, checkAndUpdateDailyLogin, onSignedOut],
  );

  // Load save on mount (только после успешной авторизации)
  useEffect(() => {
    void openGame();
  }, [user, openGame]);
  
  /*
   * Витрина карты (bigplan 47) — инструмент администратора. Её стор живёт дольше сессии, и без
   * этого выход из админского аккаунта и вход игроком в той же вкладке оставил бы на экране
   * витрину вместо базы.
   */
  const isAdmin = user.role === 'admin';
  useEffect(() => {
    if (!isAdmin) useShowcaseStore.getState().close();
  }, [isAdmin]);

  // Письмо в «Связь», которое писали до перезагрузки страницы.
  useEffect(() => {
    const draft = recallContactDraft();
    if (draft) useUiStore.getState().setContactDraft(OWN_DIALOG, draft);
  }, []);

  // Вышли — личное прежнего игрока не должно дождаться следующего.
  useEffect(
    () => () => {
      usePlansStore.getState().reset();
      useShowcaseStore.getState().close();
      useUiStore.getState().clearContactDrafts();
      closeAdmin();
    },
    [],
  );

  if (covered) return null;

  /*
   * Без загруженной базы игру не показываем (аудит 12.2026, п. 10). На экране была бы стартовая
   * заглушка: игрок принимал её за потерянную партию и строил заново — в то, что не сохранится.
   */
  if (!gameLoaded) {
    if (!loadError) return <BootScreen title="Загрузка базы..." />;
    const outdated = loadError === 'CLIENT_OUTDATED';
    return (
      <>
        <BootScreen
          title={outdated ? 'Игра обновилась' : 'База не открылась'}
          message={loadProblemText(loadError)}
          retryText={outdated ? 'Обновить страницу' : 'Повторить'}
          onRetry={outdated ? () => window.location.reload() : () => void openGame()}
          autoRetry={isTemporaryLoadError(loadError)}
          busy={gameLoading}
        >
          <button type="button" className="btn btn-block hud-touch" onClick={openSaves}>
            Сохранения
          </button>
        </BootScreen>
        <Suspense fallback={null}>
          {appWindow === 'saves' && <SaveManager isOpen onClose={closeWindow} />}
        </Suspense>
      </>
    );
  }

  return (
    <div className="hud-shell flex h-[100dvh] flex-col overflow-hidden bg-cyber-black text-cyber-text">
      {/*
        Подложка стиля (космос, звёзды) и фон из редактора. Слой под всем остальным внутри
        оболочки, а не `position: relative` у каждого ребёнка: у части детей своё `fixed`.
      */}
      <div className="hud-backdrop" aria-hidden="true">
        {background && (
          <div
            className="hud-backdrop-art"
            style={{ backgroundImage: `url("${background.url}")`, opacity: background.opacity }}
          />
        )}
      </div>
      {/* FPS Counter (F3 в dev режиме) */}
      {showFPS && (
        <div className="fixed bottom-2 left-1/2 z-50 -translate-x-1/2 rounded bg-black/80 px-2 py-1 font-mono text-xs text-green-400">
          FPS: {getFPS()}
        </div>
      )}

      {/*
        Объявления администрации — НАД шапкой, в потоке страницы (Scens/17, §3.6): висящий
        поверх карты баннер закрывал её верх и спорил с очередью сообщений за угол.
      */}
      <AnnouncementBanner />
      {isAdmin && (
        <QuietBoundary label="Пробные правки">
          <Suspense fallback={null}><TrialEditsBar /></Suspense>
        </QuietBoundary>
      )}
      <QuietBoundary label="Имя в игре">
        <NameOffer />
      </QuietBoundary>

      {/* Шапка: две строки, а с 1700 px — одна (bigplan 73) */}
      <QuietBoundary label="Верхняя строка">
        <TopBar compact={device.isMobile} />
      </QuietBoundary>

      {/*
        Карта занимает всё остальное место, а правая панель лежит НАД ней (как в
        Industry Idle). Раньше панель была колонкой во флексе: открытие/закрытие
        меняло ширину канваса, Pixi пересобирал сцену и камера прыгала.
      */}
      <main className="hud-map relative min-h-0 flex-1 overflow-hidden">
        <PanelBoundary label="Карта">
          <FactoryGrid />
        </PanelBoundary>
        {/* Рамка поля «Командного центра»; в остальных стилях её нет (hud.css). */}
        <div className="hud-map-frame" aria-hidden="true">
          <i />
        </div>
        {/* На телефоне быстрой панели слева нет места — там она нижней полосой (Scens/17, §3.10). */}
        <QuietBoundary label="Быстрая панель">
          <QuickRail variant={device.isMobile ? 'bottom' : 'rail'} showcaseAllowed={isAdmin} />
        </QuietBoundary>
        {/* Ориентир «что делать дальше» (пункты 20, 29): постоянный, а не одноразовое обучение */}
        {/*
          Отступ от быстрой панели задаёт hud.css (.hud-guide): подсказка лежала ровно поверх её верхних
          кнопок (Scens/17, §1.1). Под целью главы — закреплённый игроком список (bigplan 73).
        */}
        <div className="hud-guide pointer-events-none absolute left-3 top-3 z-20 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-1.5 [&>*]:pointer-events-auto">
          <QuietBoundary label="Ориентир">
            <ScenarioGuide />
          </QuietBoundary>
          <QuietBoundary label="Закреплённый список">
            <PlanStrip />
          </QuietBoundary>
        </div>
        {/*
          Левый нижний угол — одна КОЛОНКА, а не два элемента по одному адресу.
          Голос ИКАРа (Scens/15, §2) и мини-карта оба стояли на `absolute bottom-3 left-3`
          и перекрывали друг друга; высота мини-карты ещё и удваивается при разворачивании,
          поэтому развести их фиксированным отступом было нельзя — разводит flex.
        */}
        <div
          ref={cornerRef}
          className="hud-corner pointer-events-none absolute bottom-3 left-3 z-20 flex flex-col items-start gap-2"
        >
          {/* Легенда слоя «Потоки»: кнопки слоя на телефоне нет, значит и легенды. */}
          {!device.isMobile && (
            <QuietBoundary label="Мини-карта">
              {/* Рядом, а не столбиком: вместе с репликой ИКАРа они доставали до карточки цели (bigplan 77). */}
              <div className="flex flex-wrap items-end gap-2">
                <Minimap />
                <FlowLegend />
              </div>
            </QuietBoundary>
          )}
          <QuietBoundary label="Журнал ИКАРа">
            <IcarusLog />
          </QuietBoundary>
        </div>
        {/* Панель массовых действий: появляется только при непустом выделении (пункты 10, 28) */}
        <QuietBoundary label="Массовые действия">
          <SelectionActionBar />
        </QuietBoundary>
        {/*
          Всё, что всплывает над картой, живёт в её свободной части — без открытой панели (.hud-free,
          hud.css) — и внутри <main>, а не поверх страницы: плашки накрывали крестик и вкладки
          панели, «← На базу» и шапку (bigplan 71).
        */}
        {/* Тревога «на базу напали» (пункт 39): живёт только во время волны */}
        <div className="hud-free" data-map-notice="">
          <QuietBoundary label="Тревога">
            <BaseAttackOverlay />
          </QuietBoundary>
        </div>
        <div className="hud-free">
          <QuietBoundary label="Перехват сигнала">
            <SignalOverlay />
          </QuietBoundary>
          {/* Одна очередь сообщений: уведомления, события, сигнал перехвата, бусты (Scens/17, §3.6) */}
          <QuietBoundary label="Сообщения">
            <Toasts />
          </QuietBoundary>
          {/* Предложения продать по чужой заявке на бирже (пункт 17): клик ведёт в раздел биржи */}
          <QuietBoundary label="Предложения биржи">
            <MarketOfferToast />
          </QuietBoundary>
        </div>
        <QuietBoundary label="Правая панель">
          <SidePanel streamOnline={streamStatus === 'open'} />
        </QuietBoundary>
      </main>

      {/* Чужая вкладка, истёкший вход, старая сборка: вопросы о сохранении */}
      <SaveGuard email={user.email} />

      {/* Сцена концовки (Scens/16, §6): одна из шести модалок за игру */}
      <QuietBoundary label="Сцена концовки">
        <EndingSceneModal />
        <ChapterIntroModal />
        <SandboxIntro />
      </QuietBoundary>
      
      {/* Help Modal - открывается по F1 */}
      {showHelpModal && (
        <WindowBoundary label="Справка" onClose={closeHelpModal}>
          <Suspense fallback={null}>
            <HelpModal isOpen onClose={closeHelpModal} />
          </Suspense>
        </WindowBoundary>
      )}

      {/* Save Manager */}
      {appWindow === 'saves' && (
        <WindowBoundary label="Сохранения" onClose={closeWindow}>
          <Suspense fallback={null}>
            <SaveManager isOpen onClose={closeWindow} />
          </Suspense>
        </WindowBoundary>
      )}

      {/* Profile Modal */}
      {appWindow === 'profile' && (
        <Modal open onClose={closeWindow} title="Профиль" size="lg">
          <PanelBoundary label="Профиль">
            <Suspense fallback={<div className="p-4 text-xs text-content-faint">Загрузка…</div>}>
              <ProfilePanel
                onShowSaveManager={openSaves}
                onClose={closeWindow}
                onShowHelp={openHelpModal}
                onOpenAdmin={staffRole ? () => openAdmin() : undefined}
              />
            </Suspense>
          </PanelBoundary>
        </Modal>
      )}

      {/* Cheat Panel - только в dev режиме */}
      {import.meta.env.DEV && showCheatPanel && (
        <Suspense fallback={null}>
          <CheatPanel onClose={closeCheatPanel} />
        </Suspense>
      )}
      
      {/*
        Выбора карты здесь больше нет (Scens/17, §4.7): перелёт на другую планету — часть
        перезапуска протокола, и экран выбора живёт в панели престижа.
      */}

      {/* Админ-панель — только для admin и moderator */}
      {/* Монтируем только когда открыта: иначе lazy-чанк админки подтянется у персонала сразу. */}
      {staffRole && showAdmin && (
        <WindowBoundary label="Админка" onClose={closeAdmin}>
          <Suspense fallback={null}>
          <AdminPanel
            open
            onClose={closeAdmin}
            role={staffRole}
            // currentUserId нужен панели, чтобы отличить собственный аккаунт:
            // «выйти со всех устройств» и смена пароля на себе гасят текущий вход.
            currentUserId={user.id}
            // Сессия умерла (в том числе если админ сам её погасил) — токен уже
            // стёрт из localStorage, показываем форму входа.
            onAuthLost={() => {
              closeAdmin();
              // Партия закрыта вместе со входом: форма входа поверх живой сессии сохранения
              // отправила бы старую базу уже с новым токеном.
              snapshotWorkingSave();
              closeSaveSession();
              onSignedOut();
            }}
          />
          </Suspense>
        </WindowBoundary>
      )}

      {/* Офлайн-добыча: что наработала база, пока игрока не было (core/systems/offlineProgress.ts).
          Отчёт появляется в сторе после загрузки сейва и исчезает, когда игрок забрал добычу. */}
      {offlineMining && (
        // Закрыть сломанное окно = забрать добычу: крестик в целом окне делает то же самое.
        <WindowBoundary
          label="Офлайн-добыча"
          onClose={() => useGameStore.getState().claimOfflineMining()}
        >
          <Suspense fallback={null}>
            <OfflineMiningModal />
          </Suspense>
        </WindowBoundary>
      )}

      {/* «Точно?» перед сносом, престижем, загрузкой (features/confirmStore.ts) */}
      <ConfirmHost />

      {/* Offline Profit Modal */}
      {showOfflineProfit && offlineProfit?.hasOfflineProfit && (
        <WindowBoundary label="Прибыль за отсутствие" onClose={() => setShowOfflineProfit(false)}>
          <Suspense fallback={null}>
            <OfflineProfitModal onClose={() => setShowOfflineProfit(false)} />
          </Suspense>
        </WindowBoundary>
      )}
    </div>
  );
}
