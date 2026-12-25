import { useEffect, useRef, useCallback } from 'react';
import { snapshotWorkingSave, useGameStore } from '../features/gameStore';
import { resumeAfterAway, settleAway } from '../features/saveActions';
import { awayClock, noteSimulated } from '../features/awayClock';
import { WALL_GAP_MS, wallGapMs } from '../features/savePolicy';
import { useFinanceStore } from '../features/financeStore';
import { useAnalyticsStore } from '../features/analyticsStore';
import { getSaveSlotId } from '../features/saveRevision';
import { checkAchievements } from '../utils/achievementsHelpers';
import { playSfx } from '../core/audio/sfx';
import { DAILY_RUN_MS } from '../core/constants/daily';
import { submitDailyScore } from '../utils/dailyApi';
import { getMapDefinition, mapCompletionGoal } from '../core/constants/maps';
import type { GameState } from '../core/gameTypes';
import { createLoopErrorGate, runGuardedFrame } from '../core/systems/loopGuard';
import { createStepClock, isBattleOn, runDueSteps, stepLengthMs } from '../core/systems/stepClock';

/**
 * Пройдена ли текущая карта (bigplan.md, замечание к итерации 11).
 *
 * Критерий — развёрнутая база: сколько зданий стоит на карте против цели по сложности.
 * Проверяется ЗДЕСЬ, в игровом цикле, а не внутри `tick`: `completeMap` — это отдельный
 * `set`, и вызов его из апдейтера был бы вложенным `set` внутри `set` — тем самым
 * шаблоном, который в этом проекте уже молча терял начисления (пункт 36).
 */
function isCurrentMapCompleted(state: GameState): boolean {
  const mapId = state.maps.currentMapId;
  if (!mapId) return false;
  // Уже засчитано за эту партию.
  if (state.maps.activeMapData?.completedAt) return false;

  const goal = mapCompletionGoal(getMapDefinition(mapId));
  if (!Number.isFinite(goal)) return false;

  let placed = 0;
  for (const _key in state.grid.tiles) {
    placed++;
    if (placed >= goal) return true;
  }
  return false;
}

/**
 * Сколько времени, пока вкладка была скрыта, база НЕ СЧИТАЛАСЬ (мс) — вход офлайн-добычи.
 *
 * Не «сколько вкладка была скрыта»: отдельные браузеры продолжают будить rAF в фоне, и за
 * эти кадры выработка уже начислена по полной ставке. Оплачивать их вторым разом по офлайн-
 * ставке значило бы платить дважды, поэтому просчитанное игровое время вычитается.
 *
 * Со знаком: часы могли перевести назад, и что из этого правда, решает сервер (awayClock.ts, bigplan 77).
 */
export function unsimulatedAwayMs(
  hiddenSince: number | null,
  simulatedMs: number,
  now: number,
): number {
  if (hiddenSince === null || !Number.isFinite(hiddenSince) || !Number.isFinite(now)) return 0;
  return now - hiddenSince - Math.max(0, simulatedMs);
}

/** Сколько незавершённых работ на базе. Дёшево: в очереди обычно 0-3 записи. */
function countTileJobs(state: GameState): number {
  const jobs = state.grid.tileJobs;
  if (!jobs) return 0;
  return Object.keys(jobs).length;
}

const loopErrorGate = createLoopErrorGate();

/**
 * Сбой в игровом цикле: в консоль — без повторов, игроку — один раз (аудит 12.2026, п. 5).
 * Само уведомление тоже под защитой: ошибка в нём не должна остановить цикл вместо исходной.
 */
function reportLoopError(where: 'tick' | 'frame', error: unknown): void {
  const verdict = loopErrorGate(where, error, Date.now());
  if (verdict.log) {
    const repeats = verdict.suppressed > 0 ? ` (повторилась ещё ${verdict.suppressed} раз)` : '';
    console.error(`[GameLoop] ошибка в ${where === 'tick' ? 'игровом шаге' : 'кадре'}${repeats}:`, error);
  }
  if (!verdict.notifyPlayer) return;
  try {
    useGameStore.getState().addNotification({
      type: 'warning',
      title: 'Сбой в расчёте базы',
      message:
        'Часть расчётов не выполнилась, игра продолжает идти. Если ресурсы стоят на месте — ' +
        'обновите страницу и сообщите нам, что вы делали перед этим.',
    });
  } catch {
    /* стор сломан сильнее, чем мы думали — запись в консоли уже есть */
  }
}

/**
 * СУПЕР-ОПТИМИЗИРОВАННЫЙ игровой цикл
 * 
 * Ключевые оптимизации для достижения 120 FPS:
 * 1. РАЗДЕЛЕНИЕ логики и рендеринга: tick() вызывается реже (5 раз/сек, в бою 10, см. stepClock.ts)
 * 2. requestAnimationFrame работает на полной скорости для плавного UI
 * 3. Тяжёлые операции (achievements, signals) вынесены в отдельные интервалы
 * 4. Батчинг обновлений состояния
 */
export const useOptimizedGameLoop = () => {
  // ОПТИМИЗАЦИЯ: Получаем функции один раз, не подписываясь на изменения
  const tickRef = useRef(useGameStore.getState().tick);
  // Нужен для сброса сейва при скрытии вкладки (см. эффект visibilitychange ниже).
  const saveGameRef = useRef(useGameStore.getState().saveGame);
  
  const requestRef = useRef<number>();
  const previousTimeRef = useRef<number>();
  const stepClockRef = useRef(createStepClock());
  const achievementCheckRef = useRef<number>(0);
  const signalCheckRef = useRef<number>(0);
  const rulesCheckRef = useRef<number>(0);
  const financeCheckRef = useRef<number>(0);
  const mapCheckRef = useRef<number>(0);
  const icarusCheckRef = useRef<number>(0);
  const dailyCheckRef = useRef<number>(0);
  const dailySubmitInFlightRef = useRef<boolean>(false);
  const frameCountRef = useRef<number>(0);
  const fpsRef = useRef<number>(0);
  const lastFpsUpdateRef = useRef<number>(0);
  const lastLogTimeRef = useRef<number>(0);

  /*
   * Учёт свёрнутой вкладки — вход офлайн-добычи (см. эффект visibilitychange ниже).
   * `hiddenSince` — когда вкладку скрыли, `simulatedWhileHidden` — сколько ИГРОВОГО времени
   * всё-таки успело просчитаться за это время: отдельные браузеры будят rAF и в фоне, и за
   * эти кадры база уже получила своё по полной ставке.
   */
  const isHiddenRef = useRef<boolean>(false);
  const hiddenSinceRef = useRef<number | null>(null);
  const simulatedWhileHiddenRef = useRef<number>(0);
  /** Настенные часы прошлого кадра — см. wallGapMs в animate. */
  const lastWallRef = useRef<number | null>(null);

  // Обновляем ссылки при изменении store
  useEffect(() => {
    const unsubscribe = useGameStore.subscribe((state) => {
      tickRef.current = state.tick;
      saveGameRef.current = state.saveGame;
    });
    return unsubscribe;
  }, []);

  const animate = useCallback((time: number) => {
    if (previousTimeRef.current === undefined) {
      previousTimeRef.current = time;
    }

    const deltaTime = time - previousTimeRef.current;
    previousTimeRef.current = time;

    /*
     * СОН БЕЗ СКРЫТИЯ ВКЛАДКИ (аудит 12.2026, п. 126). Ноутбук засыпает с открытой игрой, и
     * visibilitychange приходит не всегда, а запас непосчитанного времени ниже ограничен: из 78 с
     * сна считалось 3. Разрыв настенных часов между кадрами оплачиваем как офлайн; отрицательный — часы перевели
     * назад, и сроки базы едут за ними.
     */
    const wall = Date.now();
    const gap = wallGapMs(lastWallRef.current, wall, isHiddenRef.current);
    lastWallRef.current = wall;
    if (gap !== 0) void resumeAfterAway(gap);

    /*
     * Непосчитанное время копится и догоняется, а не теряется: сколько шагов и почему столько —
     * core/systems/stepClock.ts (аудит 12.2026, п. 77). Разрыв, который уже оплачен как офлайн,
     * в запас не идёт: иначе его конец начислялся бы дважды.
     */
    if (gap !== 0) stepClockRef.current.backlogMs = 0;

    const step = (dt: number) => {
      // ОПТИМИЗАЦИЯ: Вызываем tick напрямую через ref
      /*
       * Звук завершения стройки/улучшения (bigplan.md, пункты 16, 18, 19). Ловим по уменьшению
       * числа работ в очереди: сам tick — чистый апдейтер, и звать из него звук значило бы
       * тащить сайд-эффект в reducer (тот самый антипаттерн из пункта 36).
       */
      const jobsBefore = countTileJobs(useGameStore.getState());

      // Сломанный шаг не отменяет остального: проверки ниже и следующий кадр идут как обычно.
      try {
        tickRef.current(dt);
      } catch (error) {
        reportLoopError('tick', error);
      }

      if (jobsBefore > 0 && countTileJobs(useGameStore.getState()) < jobsBefore) {
        playSfx('complete');
      }

      /*
       * ЗДЕСЬ БЫЛО ВТОРОЕ АВТОСОХРАНЕНИЕ — и это был не дубль-безобидность, а причина
       * потери прогресса.
       *
       * `useAutosave(30)` в App.tsx уже пишет сейв раз в 30 секунд. Этот таймер писал его
       * ещё раз, со своим отсчётом по игровому времени: в БД шло ДВЕ записи за 30 секунд
       * (видно по game_save.revision — +2 за полминуты), каждая на ~1 МБ. Хуже трафика то,
       * что каждая запись — это ещё один шанс разойтись версиями: проигравшая гонку запись
       * получает 409 SAVE_OUTDATED, а обработчик конфликта перезагружает состояние с
       * сервера и ВЫБРАСЫВАЕТ всё несохранённое. Игрок менял продвинутые настройки здания,
       * ловил 409 — и настройка исчезала вместе с остальными несохранёнными действиями.
       *
       * Автосохранение теперь ровно одно, в App.tsx.
       */

      // Achievement checking - раз в 10 секунд (было 5)
      achievementCheckRef.current += dt;
      if (achievementCheckRef.current >= 10) {
        const state = useGameStore.getState();
        // Запускаем в следующем микротаске чтобы не блокировать текущий кадр
        queueMicrotask(() => checkAchievements(state));
        achievementCheckRef.current = 0;
      }

      // Signal Interception: раз в 1 секунду (было 0.5)
      signalCheckRef.current += dt;
      if (signalCheckRef.current >= 1) {
        // Сброс до вызовов, как у остальных проверок: иначе ошибка звала бы их каждый шаг.
        signalCheckRef.current = 0;
        const signalState = useGameStore.getState();
        signalState.spawnNewSignal();
        signalState.updateSignals();
      }

      /*
       * Правила автоматизации зданий (bigplan 42): раз в 1 секунду.
       * ЗДЕСЬ, а не в `tick`, по той же причине, что и прохождение карты: сработавшее
       * правило может выдать уведомление, а `addNotification` — отдельный `set`, и вызов
       * из апдейтера был бы вложенным `set` внутри `set` (пункт 36). Чаще секунды незачем:
       * правила читают запасы, энергобаланс и цены, а те меняются секундами.
       */
      rulesCheckRef.current += dt;
      if (rulesCheckRef.current >= 1) {
        rulesCheckRef.current = 0;
        useGameStore.getState().applyBuildingRules();
      }

      /*
       * Голос ИКАРа (Scens/15, §2): раз в 2 секунды.
       * ЗДЕСЬ, а не в `tick`, по той же причине, что и правила зданий и completeMap:
       * реплика — это свой `set`, и вызов из апдейтера тика был бы вложенным `set`
       * внутри `set` (bigplan, пункт 36). Реже нельзя — пролог из восьми реплик
       * растянулся бы на минуты; чаще незачем: между репликами и так стоит пауза,
       * и лишние вызовы просто вернут null.
       */
      icarusCheckRef.current += dt;
      if (icarusCheckRef.current >= 2) {
        icarusCheckRef.current = 0;
        const narrative = useGameStore.getState();
        // Торговец проверяется ПЕРЕД репликой: его сцена сама пишет в тот же лог,
        // и пусть она займёт паузу канала, а не перебьёт уже сказанное.
        narrative.updateNpcTrader();
        narrative.speakIcarus();
      }

      /*
       * Прохождение карты: раз в 2 секунды. Реже нельзя — игрок ждал бы отметки после
       * последнего здания; чаще незачем — критерий меняется только при постройке.
       */
      mapCheckRef.current += dt;
      if (mapCheckRef.current >= 2) {
        mapCheckRef.current = 0;
        const mapState = useGameStore.getState();
        if (isCurrentMapCompleted(mapState)) mapState.completeMap();
      }

      /*
       * КАРТА ДНЯ (Scens/19, этап 7): через 30 минут забега пик производства уходит в таблицу.
       * Здесь, а не в tick: отправка — побочка с сетью, а tick чистый. Отметка «отправлено»
       * ставится ТОЛЬКО по ok от сервера: упавший запрос (500, сеть) повторяется каждые пять
       * секунд, дубли безвредны — сервер хранит максимум. Отказ по форме или дню (4xx) —
       * забег недействителен, отмечаем, чтобы не долбить сервер; новая попытка — с панели.
       */
      dailyCheckRef.current += dt;
      if (dailyCheckRef.current >= 5) {
        dailyCheckRef.current = 0;
        const s = useGameStore.getState();
        if (
          s.daily.day &&
          s.daily.submittedScore === null &&
          !dailySubmitInFlightRef.current &&
          Date.now() - s.daily.startedAt >= DAILY_RUN_MS
        ) {
          const day = s.daily.day;
          const score = s.prestige.runPeakValuePerSec.toNumber();
          dailySubmitInFlightRef.current = true;
          submitDailyScore(day, score)
            .then((res) => {
              if (res.ok || res.error === 'DAY_CLOSED' || res.error === 'BAD_SCORE') {
                useGameStore.getState().markDailySubmitted(score);
              } else {
                console.warn('[daily] сервер отклонил счёт, повторим:', res.error);
              }
            })
            .catch((e) => console.warn('[daily] отправка счёта не удалась, повторим:', e))
            .finally(() => {
              dailySubmitInFlightRef.current = false;
            });
        }
      }
      // Finance update: раз в 5 секунд (обновление акций, процентов, кредитов)
      financeCheckRef.current += dt;
      if (financeCheckRef.current >= 5) {
        // Долг за отсутствие, на который сервер ещё не ответил: связи не было, а теперь, может, есть.
        if (awayClock.owedMs !== 0 && navigator.onLine !== false) void settleAway();
        const financeStore = useFinanceStore.getState();
        queueMicrotask(() => financeStore.updateFinance());
        useGameStore.getState().refreshRetention(); // новый день и контейнеры (аудит 12.2026, п. 48)
        // История для «Аналитики» копится всегда, а не только при открытой панели (там же, п. 168).
        // Отдельной задачей: переполненное хранилище браузера не должно ронять шаг игры.
        queueMicrotask(() => useAnalyticsStore.getState().collect(useGameStore.getState(), getSaveSlotId()));
        financeCheckRef.current = 0;
      }

      // Просчитанное в фоне игровое время вычтется из офлайна: платить дважды не за что.
      if (isHiddenRef.current) simulatedWhileHiddenRef.current += dt * 1000;
      noteSimulated(awayClock, dt * 1000);
    };

    runDueSteps(stepClockRef.current, {
      elapsedMs: gap !== 0 ? 0 : deltaTime,
      stepMs: stepLengthMs(isBattleOn(useGameStore.getState(), wall)),
      now: () => performance.now(),
      step,
    });

    // Подсчет FPS
    frameCountRef.current++;
    if (time - lastFpsUpdateRef.current >= 1000) {
      fpsRef.current = frameCountRef.current;
      frameCountRef.current = 0;
      lastFpsUpdateRef.current = time;

      // Логируем только если FPS < 30 и не чаще раза в 5 секунд
      if (fpsRef.current < 30 && time - lastLogTimeRef.current >= 5000) {
        console.warn(`[GameLoop] Low FPS: ${fpsRef.current}`);
        lastLogTimeRef.current = time;
      }
    }
  }, []);

  useEffect(() => {
    // Следующий кадр планируется всегда, даже если этот упал (аудит 12.2026, п. 5).
    const loop = (time: number) =>
      runGuardedFrame(
        () => {
          requestRef.current = requestAnimationFrame(loop);
        },
        () => animate(time),
        (error) => reportLoopError('frame', error),
      );
    requestRef.current = requestAnimationFrame(loop);
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [animate]);

  /*
   * СБРОС ПРИ УХОДЕ СО СТРАНИЦЫ: на сервер и в локальный снимок.
   *
   * Автосейв — таймер на 30 секунд, и других записей не было вообще. Всё, что игрок сделал в
   * последние полминуты, до сервера не доезжало: «изменил настройку здания → перезагрузил
   * страницу → настройка слетела». Для ресурсов это незаметно (их пересчитывает тик и офлайн-
   * добыча), а вот одиночный клик — режим работы, приоритет, правило автоматизации — терялся
   * целиком, потому что восстановить его не из чего.
   *
   * На сервер пишем при скрытии (`visibilitychange`): при переключении вкладки и сворачивании
   * страница ещё жива, и запрос успевает уйти. При F5 и закрытии — НЕ успевает (аудит 12.2026,
   * п. 17): скрытие приходит уже во время выгрузки и fetch отменяется, а у `keepalive` лимит
   * тела 64 КБ, сейв развитой базы больше. Поэтому рядом синхронный снимок в localStorage —
   * и на скрытие (телефон убивает фоновую вкладку без всяких событий), и на `pagehide`.
   * Загрузка применит его, только если на сервере с тех пор никто не писал (saveLoader.ts).
   *
   * Запись до загрузки сейва отсекает сама `saveGame`: спрятанная во время загрузки вкладка
   * раньше отправляла на сервер стартовую базу (п. 117).
   *
   * ВОЗВРАЩЕНИЕ К СВЁРНУТОЙ ВКЛАДКЕ — ТОЖЕ ОФЛАЙН (второе назначение этого же эффекта).
   *
   * rAF в скрытой вкладке браузер не вызывает, а запас непосчитанного времени ограничен
   * секундами (stepClock.ts): база стоит намертво. При этом отчёт об офлайн-добыче считался
   * ТОЛЬКО в `loadGame`, то есть при перезагрузке страницы. Игрок, который свернул вкладку
   * (или закрыл крышку ноутбука) на четверть часа и вернулся в ту же вкладку, не получал
   * ничего: ни выработки, потому что тик не шёл, ни компенсации, потому что сейв не грузился.
   * Ровно так офлайн-добыча и выглядела «неработающей».
   *
   * Считаем не «сколько вкладка была скрыта», а сколько времени НЕ БЫЛО ПРОСЧИТАНО:
   * фоновые кадры, если браузер их всё-таки дал, уже начислены по полной ставке.
   *
   * Начисляется всё, что шаги не догонят, — с трёх секунд, а окно открывает только отлучка, о которой есть что
   * сказать (isWorthTelling). Раньше между тремя секундами и минутой время просто пропадало (bigplan 77).
   */
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        isHiddenRef.current = true;
        hiddenSinceRef.current = Date.now();
        simulatedWhileHiddenRef.current = 0;

        /*
         * Открытое окно «С возвращением» ничего не держит: всё, о чём в нём сказано, уже начислено.
         */
        void saveGameRef.current('hide');
        snapshotWorkingSave();
        return;
      }

      isHiddenRef.current = false;
      const now = Date.now();
      const gap = unsimulatedAwayMs(hiddenSinceRef.current, simulatedWhileHiddenRef.current, now);
      const away = Math.abs(gap) >= WALL_GAP_MS ? gap : 0;
      hiddenSinceRef.current = null;
      simulatedWhileHiddenRef.current = 0;
      // Это время посчитано здесь: следующий кадр не должен принять его за сон.
      lastWallRef.current = now;
      // Оплаченное офлайном в догоняющие шаги не идёт; короче порога — игра догонит, сколько может.
      if (away !== 0) {
        previousTimeRef.current = undefined;
        stepClockRef.current.backlogMs = 0;
      }

      // Сначала сверка версии: пока вкладка спала, партию могли продолжить на телефоне (п. 13).
      void resumeAfterAway(away);
    };

    const onPageHide = () => {
      snapshotWorkingSave();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  return {
    getFPS: () => fpsRef.current,
  };
};

/**
 * Вариант с переменным временем шага (более простой, но менее точный)
 */
export const useVariableGameLoop = () => {
  const tick = useGameStore(state => state.tick);
  const saveGame = useGameStore(state => state.saveGame);
  
  const requestRef = useRef<number>();
  const previousTimeRef = useRef<number>();
  const saveTimeRef = useRef<number>(0);
  const achievementCheckRef = useRef<number>(0);

  const animate = (time: number) => {
    if (previousTimeRef.current !== undefined) {
      const deltaTime = (time - previousTimeRef.current) / 1000;
      
      // Ограничиваем deltaTime для предотвращения огромных скачков
      const cappedDelta = Math.min(deltaTime, 0.1);
      
      // Пропускаем кадр если он слишком маленький (> 120 FPS)
      if (deltaTime < 0.008) {
        requestRef.current = requestAnimationFrame(animate);
        return;
      }
      
      tick(cappedDelta);

      saveTimeRef.current += cappedDelta;
      if (saveTimeRef.current >= 30) {
        void saveGame();
        saveTimeRef.current = 0;
      }

      achievementCheckRef.current += cappedDelta;
      if (achievementCheckRef.current >= 2) {
        const state = useGameStore.getState();
        checkAchievements(state);
        achievementCheckRef.current = 0;
      }
    }
    
    previousTimeRef.current = time;
    requestRef.current = requestAnimationFrame(animate);
  };

  useEffect(() => {
    requestRef.current = requestAnimationFrame(animate);
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, []);
};
