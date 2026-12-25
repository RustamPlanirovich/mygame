/**
 * ОРИЕНТИР «ЧТО ДЕЛАТЬ ДАЛЬШЕ» (bigplan.md, пункты 20, 29)
 *
 * Задание просило не обучение, а помощь в прохождении: «чтобы обучить его как играть и где что
 * находится». Поэтому здесь не модальное окно, которое закрывают и забывают, а компактная
 * полоса, которая живёт всю игру и всегда отвечает на три вопроса: что сделать, зачем это нужно
 * и где это находится. Кнопка «Показать где» приводит к тому, что названо в задании (goalLinks.ts).
 *
 * ПЕРВОЙ СТРОКОЙ — ЗАДАНИЕ (bigplan 71). Заголовком стояла реплика ИКАРа, и свёрнутая карточка не
 * говорила, что делать. Теперь там задание со счётчиком (core/systems/scenarioGoal.ts), реплика и
 * объяснение — ниже. В первой главе карточка приходит развёрнутой, со второй — одной строкой, как
 * раньше (Scens/17, §3.3): текст «зачем / где» читают один раз, а плашка висит поверх карты всю
 * партию.
 *
 * НА ТЕЛЕФОНЕ, стоймя и боком, карточка свёрнута всегда и сворачивается сама, когда взяли здание в
 * руку или открыли раздел: развёрнутая закрывала половину поля, а сохранённое «развёрнуто» с
 * компьютера там не действует. «Назад» сворачивает её, а не уводит из игры (bigplan 73).
 *
 * СОВСЕМ НЕ ИСЧЕЗАЕТ (bigplan 73): в настройках от неё можно оставить одну строку «Цель: …». Кнопка,
 * которая прятала цели и заодно открывала все разделы, тоже там.
 *
 * ПОСЛЕ ДОЛГОГО ПЕРЕРЫВА карточка приходит развёрнутой, как бы её ни оставили: вернувшийся через три недели видел
 * обрезанную строку и не помнил, на чём остановился (bigplan 77). Сохранённое «свёрнуто» при этом не меняется.
 */

import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Check, ChevronDown, ChevronUp, Gift, Target } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { followGoalLink } from '../../features/goalNavigation';
import { SCENARIO } from '../../core/constants/scenario';
import { isSectionOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { readyQuestRewards } from '../../core/constants/quests';
import { isSandboxMap } from '../../core/constants/maps';
import { STEP_DONE } from '../../core/constants/scenarioDone';
import { activeGridOf } from '../../core/systems/activeGrid';
import { goalLinks } from '../../core/systems/goalLinks';
import { FLASH_MS, flashLeft, lastStepDone } from '../../core/systems/scenarioFlash';
import { isLongAway, rewardText, scenarioGoal } from '../../core/systems/scenarioGoal';
import { OWN_DIALOG, goalDraft } from '../../utils/contactDraft';
import { useBackLayer } from '../../hooks/useBackLayer';
import { GoalSteps, useGoalSteps } from './GoalSteps';
import { ONE_CARD_SCREEN, useMediaQuery } from '../../hooks/useMediaQuery';

/** Телефон стоймя или боком: карточка в полный рост закрывает поле. */
const SMALL_SCREEN = '(max-width: 767px), (max-height: 500px)';

export function ScenarioGuide() {
  const dismissed = useGameStore((s) => s.scenario.dismissed);
  const savedCollapsed = useGameStore((s) => s.scenario.collapsed);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps?.currentMapId));
  // В песочнице шаги не засчитываются (аудит 12.2026, п. 68) — подсказка звала бы сделать невозможное.
  const goal = useGameStore(useShallow((s) => (isSandboxMap(s.maps?.currentMapId) ? null : scenarioGoal(s))));
  const quests = useGameStore(
    useShallow((s) =>
      isSectionOpen('quests', selectChapterPrestige(s), s.scenario) ? readyQuestRewards(s.quests.activeQuests) : null,
    ),
  );
  const steps = useGoalSteps(goal);
  const setCollapsed = useGameStore((s) => s.setScenarioCollapsed);
  const restore = useGameStore((s) => s.restoreScenario);
  const openSection = useUiStore((s) => s.open);
  // На платформе — тоже строкой: цели про базу, а поле там маленькое, и карточка закрывала его угол (bigplan 77).
  const onPlatform = useGameStore((s) => Boolean(s.galaxies.activePlatformId));
  const phone = useMediaQuery(SMALL_SCREEN);
  const small = phone || onPlatform;
  const low = useMediaQuery(ONE_CARD_SCREEN);
  // На телефоне — своё «развёрнуто» на время показа, не трогающее сохранённое.
  const [mobileOpen, setMobileOpen] = useState(false);
  const sectionOpen = useUiStore((s) => s.section !== null);
  const inHand = useGameStore((s) => Boolean(activeGridOf(s).grid.selectedBuildId));
  const longAway = useGameStore(isLongAway);
  const [reminding, setReminding] = useState(longAway);
  useEffect(() => {
    if (longAway) setReminding(true);
  }, [longAway]);
  useEffect(() => {
    // На компьютере раздел стоит сбоку и карточке не мешает, а открыт он бывает уже при загрузке — прошлым сеансом:
    // напоминание сворачивалось, не успев показаться (bigplan 77).
    if (!inHand && !(small && sectionOpen)) return;
    setMobileOpen(false);
    setReminding(false);
  }, [small, sectionOpen, inHand]);
  useBackLayer(small && (mobileOpen || reminding), () => {
    setMobileOpen(false);
    setReminding(false);
  });
  // Невысокое окно: места хватает одному — раскрыли реплики ИКАРа, карточка сворачивается (bigplan 77).
  const icarusOpen = useGameStore((s) => s.uiPrefs.layout.icarusLogExpanded);
  useEffect(() => {
    if (!low || !icarusOpen) return;
    setMobileOpen(false);
    setReminding(false);
  }, [low, icarusOpen]);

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
  const doneStep = doneNote && SCENARIO.find((candidate) => candidate.title === doneNote.message);
  const flash =
    doneNote && flashLeft(doneNote, now) > 0
      ? {
          title: `Готово: ${(doneStep && STEP_DONE[doneStep.id]) ?? doneNote.message}`,
          reward: rewardText(doneStep?.reward),
        }
      : null;

  if (inSandbox || !goal) return null;

  const collapsed = !reminding && (dismissed || (small ? !mobileOpen : savedCollapsed));
  const toggleCollapsed = () => {
    if (reminding) {
      setReminding(false);
      setMobileOpen(false);
      if (!dismissed) setCollapsed(true);
      return;
    }
    if (dismissed) restore();
    if (small) setMobileOpen((v) => dismissed || !v);
    else if (!dismissed) setCollapsed(!savedCollapsed);
    // Невысокое окно: развёрнутый лог ИКАРа не оставил бы карточке места (bigplan 77).
    if (collapsed && low) useGameStore.getState().setUiPrefs({ layout: { icarusLogExpanded: false } });
  };

  /** Открывалось пустое поле, и вопрос начинали с пересказа цели. Начатое письмо не трогаем (bigplan 77). */
  const askAboutGoal = () => {
    const { contactDrafts, setContactDraft } = useUiStore.getState();
    setContactDraft(OWN_DIALOG, goalDraft(contactDrafts[OWN_DIALOG] ?? '', goal.brief));
    openSection('contact');
  };

  return (
      <div className="rounded border border-cyber-green/40 bg-cyber-black/95 shadow-lg">
        {/* Заголовок: виден всегда, в том числе в свёрнутом виде */}
        {flash ? (
          <div className="flex w-full items-center gap-2 bg-cyber-green/15 px-2.5 py-1.5" role="status">
            <Check size={13} className="shrink-0 text-cyber-green" />
            <span className="min-w-0 flex-1 truncate text-xs text-cyber-green">{flash.title}</span>
            {flash.reward && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-cyber-green">{flash.reward}</span>
            )}
          </div>
        ) : (
        <button
          type="button"
          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
          onClick={toggleCollapsed}
          title={collapsed ? 'Развернуть' : 'Свернуть'}
          aria-expanded={!collapsed}
        >
          <Target size={13} className="shrink-0 text-cyber-green" />
          <span className={`min-w-0 flex-1 text-xs leading-snug text-cyber-green ${collapsed && dismissed ? 'truncate' : ''}`}>
            {/* Развёрнутой хватает самого задания: с чего начать, стоит под ним по порядку. */}
            {collapsed && dismissed ? `Цель: ${goal.task}` : !collapsed && steps.length > 0 ? goal.brief : goal.task}
          </span>
          <span
            className="shrink-0 font-mono text-[11px] tabular-nums text-cyber-text-dim"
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
          <div className="hud-guide-body border-t border-cyber-green/20 px-2.5 py-2">
            <p className="text-[11px] italic leading-snug text-cyber-text-dim">{goal.title}</p>
            {/* Зачем: собственно обучение механике */}
            <p className="mt-1 text-[11px] leading-snug text-cyber-text">{goal.why}</p>

            {steps.length > 0 && <GoalSteps steps={steps} />}

            {/* Где: ровно то, что просили в задании. У порядка действий место — ссылка в каждой строке. */}
            {goal.where && steps.length === 0 && (
              <p className="mt-1.5 text-[11px] leading-snug text-cyber-text-dim">
                <span className="text-cyber-blue">Где: </span>
                {goal.where}
              </p>
            )}

            {goal.reward && (
              <p className="mt-1.5 font-mono text-[11px] tabular-nums text-cyber-text-dim">Награда: {goal.reward}</p>
            )}

            {/* Деньги первой главы лежат в «Поручениях», а говорил о них только значок в меню (bigplan 71). */}
            {quests && quests.count > 0 && (
              <button
                type="button"
                className="hud-touch mt-2 flex w-full items-center gap-1.5 rounded border border-warning/40 px-2 py-1 text-left text-[11px] text-warning hover:bg-warning/10"
                onClick={() => openSection('quests')}
              >
                <Gift size={12} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  В «Поручениях» готово: {quests.count}. Заберите {rewardText(quests)}
                </span>
              </button>
            )}

            <div className="hud-guide-actions mt-2 flex flex-wrap items-center gap-2">
              {goalLinks(useGameStore.getState(), goal).map((link, index) => (
                <button
                  key={link.label}
                  type="button"
                  className={`hud-touch btn-xs ${index === 0 ? 'btn-primary' : 'btn'}`}
                  onClick={() => followGoalLink(link)}
                >
                  {link.label}
                </button>
              ))}
              {/* Застрявшему в первой главе спросить больше негде: чат открывает вторая (bigplan 65). */}
              <button type="button" className="hud-touch btn btn-xs" onClick={askAboutGoal}>
                Спросить
              </button>
            </div>
          </div>
        )}
      </div>
  );
}
