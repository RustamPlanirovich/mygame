/**
 * ОРИЕНТИР «ЧТО ДЕЛАТЬ ДАЛЬШЕ» (bigplan.md, пункты 20, 29)
 *
 * Задание просило не обучение, а помощь в прохождении: «чтобы обучить его как играть и где что
 * находится». Поэтому здесь не модальное окно, которое закрывают и забывают, а компактная
 * полоса, которая живёт всю игру и всегда отвечает на три вопроса: что сделать, зачем это нужно
 * и где это находится. Кнопка «Показать» открывает нужную панель — это и есть ответ на «где».
 *
 * Панель не мешает: её можно свернуть до одной строки или закрыть совсем (вернуть — в настройках
 * сценария внизу подсказки).
 *
 * ПЕРВОЙ СТРОКОЙ — ЗАДАНИЕ (bigplan 71). Заголовком стояла реплика ИКАРа, и свёрнутая карточка не
 * говорила, что делать. Теперь там задание со счётчиком (core/systems/scenarioGoal.ts), реплика и
 * объяснение — ниже. В первой главе карточка приходит развёрнутой, со второй — одной строкой, как
 * раньше (Scens/17, §3.3): текст «зачем / где» читают один раз, а плашка висит поверх карты всю
 * партию. На телефоне подсказка свёрнута всегда: развёрнутая закрывала половину экрана, и
 * сохранённое «развёрнуто» с десктопа там не действует.
 */

import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Check, ChevronDown, ChevronUp, Gift, Target, X } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { showDepositTile } from '../../features/mapNavigation';
import { askConfirm } from '../../features/confirmStore';
import { SCENARIO } from '../../core/constants/scenario';
import { isSectionOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { readyQuestRewards } from '../../core/constants/quests';
import { isSandboxMap } from '../../core/constants/maps';
import { FLASH_MS, flashLeft, lastStepDone } from '../../core/systems/scenarioFlash';
import { rewardText, scenarioGoal } from '../../core/systems/scenarioGoal';
import { useDevice } from '../../hooks/useDevice';

export function ScenarioGuide() {
  const dismissed = useGameStore((s) => s.scenario.dismissed);
  const savedCollapsed = useGameStore((s) => s.scenario.collapsed);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps?.currentMapId));
  // В песочнице шаги не засчитываются (аудит 12.2026, п. 68) — подсказка звала бы сделать невозможное.
  const goal = useGameStore(
    useShallow((s) => (s.scenario.dismissed || isSandboxMap(s.maps?.currentMapId) ? null : scenarioGoal(s))),
  );
  const quests = useGameStore(
    useShallow((s) =>
      isSectionOpen('quests', selectChapterPrestige(s), s.scenario) ? readyQuestRewards(s.quests.activeQuests) : null,
    ),
  );
  // «Открыть всё» — только пока цепочка что-то запирает: первый забег без снятого замка.
  const locksSections = useGameStore((s) => selectChapterPrestige(s) === 0 && !s.scenario.unlockedAll);
  const setCollapsed = useGameStore((s) => s.setScenarioCollapsed);
  const dismiss = useGameStore((s) => s.dismissScenario);
  const openSection = useUiStore((s) => s.open);
  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  const { isMobile } = useDevice();
  // На телефоне — своё «развёрнуто» на время показа, не трогающее сохранённое.
  const [mobileOpen, setMobileOpen] = useState(false);

  /*
   * Вспышка выполненного шага. Признак — свежее уведомление тика «Цель выполнена», а не рост
   * completedIds: загрузка сейва тоже «добавляет» шаги, и по росту массива вспыхивало бы всё
   * пройденное раньше. Сама вспышка не хранится, хранится только «сейчас»: см. scenarioFlash.ts.
   */
  const doneNote = useGameStore((s) => lastStepDone(s.galaxies.notifications));
  const [now, setNow] = useState(() => Date.now());
  const lateChapter = (goal?.chapter ?? 1) > 1;
  useEffect(() => {
    setNow(Date.now());
    const left = flashLeft(doneNote, Date.now());
    if (!doneNote || left <= 0) return;
    const timer = setTimeout(() => {
      setNow(Math.max(Date.now(), doneNote.timestamp + FLASH_MS));
      // Со второй главы следующий шаг приходит свёрнутым: развёрнутым его оставил бы прошлый.
      if (lateChapter) setCollapsed(true);
      setMobileOpen(false);
    }, left);
    return () => clearTimeout(timer);
  }, [doneNote, lateChapter, setCollapsed]);
  const flash =
    doneNote && flashLeft(doneNote, now) > 0
      ? {
          title: doneNote.message,
          reward: rewardText(SCENARIO.find((candidate) => candidate.title === doneNote.message)?.reward),
        }
      : null;

  if (dismissed || inSandbox || !goal) return null;

  const collapsed = isMobile ? !mobileOpen : savedCollapsed;
  const toggleCollapsed = () => (isMobile ? setMobileOpen((v) => !v) : setCollapsed(!savedCollapsed));

  // Замок назад не вернуть, а кнопка стоит рядом с «Показать где» и нажималась мимоходом (bigplan 71).
  const askDismiss = async () => {
    const agreed =
      !locksSections ||
      (await askConfirm({
        title: 'Открыть всё сразу?',
        message:
          'Все разделы первой главы появятся в меню сразу, без объяснений, а карточка целей исчезнет. Карточку можно вернуть в «Настройках», разделы обратно не закроются.',
        confirmText: 'Открыть всё',
      }));
    if (agreed) dismiss();
  };

  return (
    /*
     * На десктопе слева стоит быстрая панель (QuickRail, 36px + отступ): подсказка лежала
     * ровно поверх её верхних кнопок, и «Строительство» с «Инспектором» были недоступны,
     * пока игрок не свернёт цепочку (Scens/17, §1.1). md — тот же порог, что isMobile.
     * Отступ от неё задаёт hud.css (.hud-guide): ширина полосы своя у каждого стиля и экрана.
     */
    <div className="hud-guide pointer-events-auto absolute left-3 top-3 z-20 w-[min(22rem,calc(100vw-1.5rem))]">
      <div className="rounded border border-cyber-green/40 bg-cyber-black/95 shadow-lg">
        {/* Заголовок: виден всегда, в том числе в свёрнутом виде */}
        {flash ? (
          <div className="flex w-full items-center gap-2 bg-cyber-green/15 px-2.5 py-1.5" role="status">
            <Check size={13} className="shrink-0 text-cyber-green" />
            <span className="min-w-0 flex-1 truncate text-xs text-cyber-green">{flash.title}</span>
            {flash.reward && (
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-cyber-green">{flash.reward}</span>
            )}
          </div>
        ) : (
        <button
          type="button"
          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
          onClick={toggleCollapsed}
          title={collapsed ? 'Развернуть' : 'Свернуть'}
        >
          <Target size={13} className="shrink-0 text-cyber-green" />
          <span className="min-w-0 flex-1 text-xs leading-snug text-cyber-green">{goal.task}</span>
          <span
            className="shrink-0 font-mono text-[10px] tabular-nums text-cyber-text-dim"
            title={`Глава ${goal.chapter}: пройдено целей`}
          >
            {goal.done}/{goal.total}
          </span>
          {collapsed ? (
            <ChevronDown size={13} className="shrink-0 text-cyber-text-dim" />
          ) : (
            <ChevronUp size={13} className="shrink-0 text-cyber-text-dim" />
          )}
        </button>
        )}

        {!collapsed && !flash && (
          <div className="border-t border-cyber-green/20 px-2.5 py-2">
            <p className="text-[11px] italic leading-snug text-cyber-text-dim">{goal.title}</p>
            {/* Зачем: собственно обучение механике */}
            <p className="mt-1 text-[11px] leading-snug text-cyber-text">{goal.why}</p>

            {/* Где: ровно то, что просили в задании */}
            {goal.where && (
              <p className="mt-1.5 text-[11px] leading-snug text-cyber-text-dim">
                <span className="text-cyber-blue">Где: </span>
                {goal.where}
              </p>
            )}

            {goal.reward && (
              <p className="mt-1.5 font-mono text-[10px] tabular-nums text-cyber-text-dim">Награда: {goal.reward}</p>
            )}

            {/* Деньги первой главы лежат в «Поручениях», а говорил о них только значок в меню (bigplan 71). */}
            {quests && quests.count > 0 && (
              <button
                type="button"
                className="mt-2 flex w-full items-center gap-1.5 rounded border border-warning/40 px-2 py-1 text-left text-[11px] text-warning hover:bg-warning/10"
                onClick={() => openSection('quests')}
              >
                <Gift size={12} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  В «Поручениях» готово: {quests.count}. Заберите {rewardText(quests)}
                </span>
              </button>
            )}

            <div className="mt-2 flex items-center gap-2">
              {goal.section && (
                <button
                  type="button"
                  className="btn-primary btn-xs"
                  onClick={() => {
                    // Шаг про руду показывает саму жилу, а не каталог (bigplan 71).
                    if (goal.stepId === 'mining' && showDepositTile('ore')) return;
                    // Шаг про культуру ведёт сразу на нужную вкладку каталога, а не на «Все».
                    if (goal.buildCategory) setUiPrefs({ buildPanel: { category: goal.buildCategory } });
                    openSection(goal.section!);
                  }}
                >
                  {goal.button}
                </button>
              )}
              {/* Застрявшему в первой главе спросить больше негде: чат открывает вторая (bigplan 65). */}
              <button type="button" className="btn btn-xs" onClick={() => openSection('contact')}>
                Спросить
              </button>
              <button
                type="button"
                className="btn btn-xs flex items-center gap-1"
                onClick={() => void askDismiss()}
                // В первом забеге разделы открывает цепочка (Scens/19, этап 1.3): «закрыть» —
                // это ещё и «открыть всё сразу», и кнопка обязана это говорить.
                title={
                  locksSections
                    ? 'Скрыть подсказки и открыть все разделы сразу (вернуть подсказки можно в настройках)'
                    : 'Скрыть подсказки сценария (вернуть можно в настройках)'
                }
              >
                <X size={11} /> {locksSections ? 'Открыть всё' : 'Не нужно'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
