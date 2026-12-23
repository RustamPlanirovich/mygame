import { Suspense, useCallback, useEffect, useState } from 'react';
import { useOptimizedGameLoop } from './hooks/useOptimizedGameLoop';
import { snapshotWorkingSave, useGameStore } from './features/gameStore';
import { useUiStore } from './features/uiStore';
import { consumeDailyHandoff } from './utils/dailyApi';
import { TopBar } from './components/game/TopBar';
import { FactoryGrid } from './components/game/FactoryGrid';
import { SelectionActionBar } from './components/game/SelectionActionBar';
import { ScenarioGuide } from './components/game/ScenarioGuide';
import { IcarusLog } from './components/game/IcarusLog';
import { BaseAttackOverlay } from './components/game/BaseAttackOverlay';
import { EndingSceneModal } from './components/game/EndingSceneModal';
import { useServerStream } from './hooks/useServerStream';
import { useAudio } from './hooks/useAudio';
import { SidePanel } from './components/game/SidePanel';
import { QuickRail } from './components/game/QuickRail';
import { Toasts } from './components/game/Toasts';
import { MarketOfferToast } from './components/game/MarketOfferToast';
import { SignalOverlay } from './components/game/SignalOverlay';
import { ProductionChainOverlay } from './components/game/ProductionChainOverlay';
import { Minimap } from './components/game/Minimap';
import { FlowLegend } from './components/game/FlowLegend';
import { ConfirmHost } from './components/game/ConfirmHost';
import { AuthForm } from './components/auth/AuthForm';
import { useOfflineTrading } from './components/game/finance/OfflineProfitModal';
import { useAdvisorStore } from './features/advisorStore';
import { usePlansStore } from './features/plansStore';
import { useShowcaseStore } from './features/showcaseStore';
import { useAutosave } from './hooks/useAutosave';
import { useGameHotkeys } from './hooks/useHotkeys';
import { useMarketTransactions } from './hooks/useMarketTransactions';
import { useDevice, useRecommendedSettings } from './hooks/useDevice';
import { cleanupLegacyLocalStorage } from './utils/cleanupLocalStorage';
import { isAuthenticated, getCurrentSession, loadSettingsFromServer, SESSION_UNREACHABLE } from './utils/settingsApi';
import { closeSaveSession, setSaveUser, useSaveSession } from './features/saveRevision';
import { isTemporaryLoadError, loadProblemText } from './features/saveLoader';
import { BootScreen } from './components/game/save/BootScreen';
import { SaveGuard } from './components/game/save/SaveGuard';
import { clearResetTokenFromLocation, readResetTokenFromLocation } from './utils/authApi';
import type { GameSettings } from './core/gameTypes.settings';
import { AnnouncementBanner } from './components/admin';
import { Modal, PanelBoundary, QuietBoundary, WindowBoundary, lazyWithRetry } from './components/ui';
import { setReloadSave } from './utils/reloadPage';
import type { AdminRole } from './utils/adminApi';
import { useHudTheme } from './hooks/useHudTheme';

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
const GameSlotsManager = lazyWithRetry(() => import('./components/game/GameSlotsManager').then((m) => ({ default: m.GameSlotsManager })));
const ProfilePanel = lazyWithRetry(() => import('./components/game/ProfilePanel').then((m) => ({ default: m.ProfilePanel })));
const CheatPanel = lazyWithRetry(() => import('./components/game/CheatPanel').then((m) => ({ default: m.CheatPanel })));
const OfflineProfitModal = lazyWithRetry(() => import('./components/game/finance/OfflineProfitModal').then((m) => ({ default: m.OfflineProfitModal })));
const OfflineMiningModal = lazyWithRetry(() => import('./components/game/OfflineMiningModal').then((m) => ({ default: m.OfflineMiningModal })));
const AdminPanel = lazyWithRetry(() => import('./components/admin').then((m) => ({ default: m.AdminPanel })));

// «Обновить страницу» на экране незагрузившегося раздела сначала записывает игру (п. 8).
setReloadSave(() => useGameStore.getState().saveGame());

function App() {
  const [user, setUser] = useState<{ id: number; email: string; role?: AdminRole } | null>(null);
  /*
   * offline — «не узнали»: сервер молчит, а токен цел. Это не «не вошёл» (аудит 12.2026, п. 116):
   * форма входа на обрыве связи подменяла собой игру, у которой всё в порядке.
   */
  const [authStatus, setAuthStatus] = useState<'checking' | 'offline' | 'done'>('checking');
  const [authBusy, setAuthBusy] = useState(false);
  /*
   * Ссылка сброса пароля (`/#reset=…`, bigplan 55). Форма нового пароля показывается и
   * поверх уже вошедшего игрока: ссылку могли открыть в браузере, где вход ещё жив (или чужой).
   * hashchange — на случай, если ссылку вставили в адресную строку уже открытой вкладки.
   */
  const [resetToken, setResetToken] = useState<string | null>(readResetTokenFromLocation);
  useEffect(() => {
    const onHashChange = () => {
      const token = readResetTokenFromLocation();
      if (token) setResetToken(token);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const leaveReset = useCallback(() => {
    clearResetTokenFromLocation();
    setResetToken(null);
  }, []);

  // Очищаем устаревшие данные из localStorage при первом запуске
  useEffect(() => {
    cleanupLegacyLocalStorage();
  }, []);

  const loadGame = useGameStore(state => state.loadGame);
  const checkAndUpdateDailyLogin = useGameStore(state => state.checkAndUpdateDailyLogin);
  const buildings = useGameStore(state => state.buildings);
  /*
   * Settings are NOT a gameStore slice — `state.settings` does not exist, so this selector
   * always returned undefined and targetFPS silently fell back to the device default,
   * meaning the graphics setting in SettingsPanel had no effect on the game loop at all.
   * They live server-side behind loadSettingsFromServer() (the same source SettingsPanel,
   * ProfilePanel and AuthForm already use).
   */
  const [settings, setSettings] = useState<GameSettings | null>(null);
  // Оформление интерфейса из редактора игры: стиль HUD и фоновое изображение (interfaceParams.ts).
  const hud = useHudTheme();
  
  // Определяем устройство
  const device = useDevice();
  const recommendedSettings = useRecommendedSettings();
  
  // Help modal state
  const [showHelpModal, setShowHelpModal] = useState(false);
  
  // Save manager state
  const [showSaveManager, setShowSaveManager] = useState(false);
  
  // Game slots manager state
  const [showGameSlots, setShowGameSlots] = useState(false);
  
  // Profile modal state
  const [showProfile, setShowProfile] = useState(false);
  
  // Cheat panel state
  const [showCheatPanel, setShowCheatPanel] = useState(false);
  
  // Admin panel state (вход показывается только персоналу)
  const [showAdmin, setShowAdmin] = useState(false);
  const staffRole: AdminRole | null =
    user?.role === 'admin' || user?.role === 'moderator' ? user.role : null;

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
  const closeSaveManager = useCallback(() => setShowSaveManager(false), []);
  const closeProfile = useCallback(() => setShowProfile(false), []);
  const closeGameSlots = useCallback(() => setShowGameSlots(false), []);
  const closeCheatPanel = useCallback(() => setShowCheatPanel(false), []);
  const closeAdmin = useCallback(() => setShowAdmin(false), []);
  const openProfile = useCallback(() => setShowProfile(true), []);
  const openHelpModal = useCallback(() => setShowHelpModal(true), []);
  const openAdmin = useCallback(() => setShowAdmin(true), []);
  const openSaveManagerFromProfile = useCallback(() => {
    setShowProfile(false);
    setShowSaveManager(true);
  }, []);
  const openGameSlotsFromProfile = useCallback(() => {
    setShowProfile(false);
    setShowGameSlots(true);
  }, []);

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
    if (!user) {
      usePlansStore.getState().reset();
      return;
    }
    usePlansStore.getState().load(currentSlotId, true);
  }, [user, currentSlotId]);
  
  // Используем целевой FPS из настроек (по умолчанию 60 для desktop, 30 для mobile)
  const targetFPS = settings?.graphics?.targetFPS ?? recommendedSettings.targetFPS;

  // Initialize optimized game loop with target FPS
  const { getFPS } = useOptimizedGameLoop(targetFPS);
  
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

  /*
   * Звук (bigplan.md, пункты 15, 16): громкости из настроек, фоновая музыка, глушение
   * в неактивной вкладке. Контекст создаётся по первому жесту игрока — иначе браузер
   * заблокирует автоплей.
   */
  useAudio();

  // Горячие клавиши — только на desktop. Хук вызывается ВСЕГДА, а «только для desktop»
  // передаётся флагом: условный вызов хука менял их порядок при смене размера окна.
  useGameHotkeys(device.isDesktop);

  // Проверяем авторизацию при загрузке
  const checkAuth = useCallback(async () => {
    if (isAuthenticated()) {
      setAuthBusy(true);
      const session = await getCurrentSession();
      setAuthBusy(false);
      if (session.error === SESSION_UNREACHABLE) {
        setAuthStatus('offline');
        return;
      }
      if (session.ok && session.user) {
        // Чья это вкладка — до загрузки сейва: по нему отбираются локальные снимки.
        setSaveUser(session.user.id);
        // role приходит из /api/auth/session и решает, показывать ли вход в админку.
        setUser({
          id: session.user.id,
          email: session.user.email,
          role: session.user.role as AdminRole | undefined,
        });
      } else {
        // Токен недействителен, он уже был удален в getCurrentSession
        setUser(null);
      }
    }
    setAuthStatus('done');
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  /** Открыть партию. Всё, что идёт после, — только над настоящей базой, а не над заглушкой. */
  const openGame = useCallback(
    () =>
      loadGame().then((result) => {
        if (!result.ok) {
          if (result.error === 'NOT_AUTHENTICATED') setUser(null);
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
        /*
         * Очередь админских выдач (bigplan.md, пункт 9) — строго ПОСЛЕ загрузки: начисление
         * прибавляется к состоянию в памяти, и сделай мы это раньше, загруженный сейв его бы
         * затёр. Это же единственный путь для игрока, которому выдали, пока он был офлайн.
         */
        void useGameStore.getState().drainPendingGrants();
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
    [loadGame, checkAndUpdateDailyLogin],
  );

  // Load save on mount (только после успешной авторизации)
  useEffect(() => {
    if (user) void openGame();
  }, [user, openGame]);
  
  // Настройки графики/геймплея приходят с сервера; без этого targetFPS из SettingsPanel
  // никогда не доходил до игрового цикла.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    loadSettingsFromServer()
      .then((loaded) => {
        if (!cancelled) setSettings(loaded);
      })
      .catch((e) => console.warn('[App] не удалось загрузить настройки:', e));

    // SettingsPanel сохраняет настройки сам; событие позволяет подхватить их без перезагрузки.
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<GameSettings>).detail;
      if (detail) setSettings(detail);
    };
    window.addEventListener('settingsChanged', onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('settingsChanged', onChanged);
    };
  }, [user]);

  // Применяем рекомендуемые настройки при первом запуске на мобильном
  useEffect(() => {
    if (device.isMobile && !settings) {
      // Здесь можно применить recommendedSettings
      console.log('Mobile device detected, recommended settings:', recommendedSettings);
    }
  }, [device.isMobile, settings, recommendedSettings]);

  /*
   * Витрина карты (bigplan 47) — инструмент администратора. Её стор живёт дольше сессии, и без
   * этого выход из админского аккаунта и вход игроком в той же вкладке оставил бы на экране
   * витрину вместо базы.
   */
  const isAdmin = user?.role === 'admin';
  useEffect(() => {
    if (!isAdmin) useShowcaseStore.getState().close();
  }, [isAdmin]);

  // Ссылка сброса пароля важнее всего остального, включая ещё не законченную проверку входа.
  if (resetToken) {
    return <AuthForm resetToken={resetToken} onLeaveReset={leaveReset} />;
  }

  // Показываем форму авторизации, если не проверили авторизацию или пользователь не залогинен
  if (!user && authStatus !== 'done') {
    const offline = authStatus === 'offline';
    return (
      <BootScreen
        title={offline ? 'Нет связи с сервером' : 'Загрузка...'}
        message={offline ? 'Вы не вышли из аккаунта, база цела. Проверяем снова каждые несколько секунд.' : undefined}
        onRetry={offline ? () => void checkAuth() : undefined}
        autoRetry={offline}
        busy={authBusy}
      />
    );
  }

  if (!user) {
    return <AuthForm />;
  }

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
          {sessionSlotId !== null && (
            <button type="button" className="btn" onClick={() => setShowSaveManager(true)}>
              Сохранения
            </button>
          )}
          <button type="button" className="btn" onClick={() => setShowGameSlots(true)}>
            Мои игры
          </button>
        </BootScreen>
        <Suspense fallback={null}>
          {showSaveManager && <SaveManager isOpen onClose={closeSaveManager} />}
          {showGameSlots && <GameSlotsManager isOpen onClose={closeGameSlots} />}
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
        {hud.background && (
          <div
            className="hud-backdrop-art"
            style={{ backgroundImage: `url("${hud.background.url}")`, opacity: hud.background.opacity }}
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

      {/* Одна строка ресурсов вместо четырёх ярусов панелей (на телефоне — две) */}
      <QuietBoundary label="Верхняя строка">
        <TopBar onOpenProfile={openProfile} compact={device.isMobile} />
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
        <QuietBoundary label="Ориентир">
          <ScenarioGuide />
        </QuietBoundary>
        {/*
          Левый нижний угол — одна КОЛОНКА, а не два элемента по одному адресу.
          Голос ИКАРа (Scens/15, §2) и мини-карта оба стояли на `absolute bottom-3 left-3`
          и перекрывали друг друга; высота мини-карты ещё и удваивается при разворачивании,
          поэтому развести их фиксированным отступом было нельзя — разводит flex.
        */}
        <div
          className={`hud-corner pointer-events-none absolute left-3 z-20 flex flex-col items-start gap-2 ${
            device.isMobile ? 'bottom-14' : 'bottom-3'
          }`}
        >
          {/* Легенда слоя «Потоки»: кнопки слоя на телефоне нет, значит и легенды. */}
          {!device.isMobile && (
            <QuietBoundary label="Мини-карта">
              <FlowLegend />
              <Minimap />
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
        {/* Тревога «на базу напали» (пункт 39): живёт только во время волны */}
        <QuietBoundary label="Тревога">
          <BaseAttackOverlay />
        </QuietBoundary>
        <QuietBoundary label="Правая панель">
          <SidePanel streamOnline={streamStatus === 'open'} />
        </QuietBoundary>
      </main>

      {/* Чужая вкладка, истёкший вход, старая сборка: вопросы о сохранении */}
      <SaveGuard email={user.email} />

      {/* Одна очередь сообщений: уведомления, события, сигнал перехвата, бусты (Scens/17, §3.6) */}
      <QuietBoundary label="Сообщения">
        <Toasts />
      </QuietBoundary>

      {/* Предложения продать по чужой заявке на бирже (пункт 17): клик ведёт в раздел биржи */}
      <QuietBoundary label="Предложения биржи">
        <MarketOfferToast />
      </QuietBoundary>

      {/* Сцена концовки (Scens/16, §6): одна из шести модалок за игру */}
      <QuietBoundary label="Сцена концовки">
        <EndingSceneModal />
      </QuietBoundary>
      
      {/* Signal Interception Overlay */}
      <QuietBoundary label="Перехват сигнала">
        <SignalOverlay />
      </QuietBoundary>
      
      {/* Production Chain Overlay (HelMod-style) */}
      <QuietBoundary label="Производственная цепочка">
        <ProductionChainOverlay buildings={buildings} />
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
      {showSaveManager && (
        <WindowBoundary label="Сохранения" onClose={closeSaveManager}>
          <Suspense fallback={null}>
            <SaveManager isOpen onClose={closeSaveManager} />
          </Suspense>
        </WindowBoundary>
      )}

      {/* Profile Modal */}
      {showProfile && (
        <Modal open onClose={closeProfile} title="Профиль" size="lg">
          <PanelBoundary label="Профиль">
            <Suspense fallback={<div className="p-4 text-xs text-content-faint">Загрузка…</div>}>
              <ProfilePanel
                onShowSaveManager={openSaveManagerFromProfile}
                onShowGameSlots={openGameSlotsFromProfile}
                onClose={closeProfile}
                onShowHelp={openHelpModal}
                onOpenAdmin={staffRole ? openAdmin : undefined}
              />
            </Suspense>
          </PanelBoundary>
        </Modal>
      )}

      {/* Game Slots Manager */}
      {showGameSlots && (
        <WindowBoundary label="Мои игры" onClose={closeGameSlots}>
          <Suspense fallback={null}>
            <GameSlotsManager isOpen onClose={closeGameSlots} />
          </Suspense>
        </WindowBoundary>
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
              setShowAdmin(false);
              // Партия закрыта вместе со входом: форма входа поверх живой сессии сохранения
              // отправила бы старую базу уже с новым токеном.
              snapshotWorkingSave();
              closeSaveSession();
              setUser(null);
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
            <OfflineProfitModal
              onClose={() => setShowOfflineProfit(false)}
              onCollect={() => setShowOfflineProfit(false)}
            />
          </Suspense>
        </WindowBoundary>
      )}
    </div>
  );
}

export default App;
