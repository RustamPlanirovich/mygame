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
 * ПО УМОЛЧАНИЮ — ОДНА СТРОКА (Scens/17, §3.3). Текст «зачем / где» читают один раз, а плашка
 * висит всю партию поверх карты. Свёрнутый вид — заголовок-проблема и счётчик; клик
 * разворачивает объяснение. Выполненный шаг вспыхивает «✓ +300 ₡» на две секунды, и следующий
 * приходит уже свёрнутым. На телефоне подсказка свёрнута всегда: развёрнутая закрывала
 * половину экрана, и сохранённое «развёрнуто» с десктопа там не действует.
 */

import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Target, X } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { showDepositTile } from '../../features/mapNavigation';
import {
  SCENARIO,
  SCENARIO_DONE_TITLE,
  availableScenarioSteps,
  currentScenarioStep,
  type ScenarioStep,
} from '../../core/constants/scenario';
import { formatNumber } from '../../core/math/format';
import { D } from '../../core/math/format';
import { selectChapterPrestige } from '../../core/constants/chapters';
import { isSandboxMap } from '../../core/constants/maps';
import { useDevice } from '../../hooks/useDevice';

/** Сколько живёт вспышка выполненного шага. */
const FLASH_MS = 2000;

function rewardText(reward: ScenarioStep['reward']): string {
  if (!reward) return '';
  return [
    reward.credits && `+${formatNumber(D(reward.credits))} ₡`,
    reward.researchPoints && `+${formatNumber(D(reward.researchPoints))} иссл.`,
    reward.influence && `+${formatNumber(D(reward.influence))} вл.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function ScenarioGuide() {
  const scenario = useGameStore((s) => s.scenario);
  // Глава — по престижам или уликам (Scens/18, §5), как и у всех панелей.
  const prestigeCount = useGameStore(selectChapterPrestige);
  const setCollapsed = useGameStore((s) => s.setScenarioCollapsed);
  const dismiss = useGameStore((s) => s.dismissScenario);
  const openSection = useUiStore((s) => s.open);
  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps?.currentMapId));
  const { isMobile } = useDevice();
  // На телефоне — своё «развёрнуто» на время показа, не трогающее сохранённое.
  const [mobileOpen, setMobileOpen] = useState(false);

  /*
   * Вспышка выполненного шага. Признак — свежее уведомление тика «Цель выполнена», а не рост
   * completedIds: загрузка сейва тоже «добавляет» шаги, и по росту массива вспыхивало бы всё
   * пройденное раньше. У уведомления есть время — старое из сейва не вспыхнет.
   */
  const latest = useGameStore((s) => s.galaxies.notifications[0]);
  const [flash, setFlash] = useState<{ title: string; reward: string } | null>(null);
  useEffect(() => {
    if (!latest || latest.title !== SCENARIO_DONE_TITLE) return;
    if (Date.now() - latest.timestamp > FLASH_MS) return;
    const step = SCENARIO.find((candidate) => candidate.title === latest.message);
    setFlash({ title: latest.message, reward: rewardText(step?.reward) });
    const timer = setTimeout(() => {
      setFlash(null);
      // Следующий шаг приходит свёрнутым: развёрнутым его оставил бы прошлый шаг.
      setCollapsed(true);
      setMobileOpen(false);
    }, FLASH_MS);
    return () => clearTimeout(timer);
  }, [latest, setCollapsed]);

  // В песочнице шаги не засчитываются (аудит 12.2026, п. 68) — подсказка звала бы сделать невозможное.
  if (scenario.dismissed || inSandbox) return null;

  const collapsed = isMobile ? !mobileOpen : scenario.collapsed;
  const toggleCollapsed = () => (isMobile ? setMobileOpen((v) => !v) : setCollapsed(!scenario.collapsed));

  /*
   * Считаем от доступных шагов, а не от всей цепочки: часть шагов заперта до своих глав
   * (Scens/15, §5). «3/14», когда достижимо десять, — тот же обман, что серая кнопка
   * запертого раздела.
   */
  const available = availableScenarioSteps(prestigeCount);
  const step = currentScenarioStep(prestigeCount, scenario.completedIds);
  const done = step === null;
  const doneCount = available.filter((s) => scenario.completedIds.includes(s.id)).length;

  return (
    /*
     * На десктопе слева стоит быстрая панель (QuickRail, 36px + отступ): подсказка лежала
     * ровно поверх её верхних кнопок, и «Строительство» с «Инспектором» были недоступны,
     * пока игрок не свернёт цепочку (Scens/17, §1.1). md — тот же порог, что isMobile.
     * В стилях HUD рельс шире — отступ задаёт hud.css (.hud-guide).
     */
    <div className="hud-guide pointer-events-auto absolute left-3 top-3 z-20 w-[min(22rem,calc(100vw-1.5rem))] md:left-12">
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
          <span className="min-w-0 flex-1 truncate text-xs text-cyber-green">
            {done ? 'Цели этой главы пройдены' : step!.title}
          </span>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-cyber-text-dim">
            {doneCount}/{available.length}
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
            {done ? (
              <p className="text-[11px] leading-snug text-cyber-text-dim">
                Игра бесконечная: дальше растут престиж, вознесение, повторяемые исследования и
                процедурные галактики. Когда рост встанет — почти всегда мешает одно узкое место,
                его видно во вкладке «Цепочки».
              </p>
            ) : (
              <>
                {/* Зачем: собственно обучение механике */}
                <p className="text-[11px] leading-snug text-cyber-text">{step!.why}</p>

                {/* Где: ровно то, что просили в задании */}
                {step!.where && (
                  <p className="mt-1.5 text-[11px] leading-snug text-cyber-text-dim">
                    <span className="text-cyber-blue">Где: </span>
                    {step!.where}
                  </p>
                )}

                {step!.reward && (
                  <p className="mt-1.5 font-mono text-[10px] tabular-nums text-cyber-text-dim">
                    Награда: {rewardText(step!.reward)}
                  </p>
                )}

                <div className="mt-2 flex items-center gap-2">
                  {step!.section && (
                    <button
                      type="button"
                      className="btn-primary btn-xs"
                      onClick={() => {
                        if (step!.id === 'mining' && showDepositTile('ore')) return;
                        // Шаг про культуру ведёт сразу на нужную вкладку каталога, а не на «Все».
                        if (step!.buildCategory) setUiPrefs({ buildPanel: { category: step!.buildCategory } });
                        openSection(step!.section!);
                      }}
                    >
                      Показать где
                    </button>
                  )}
                  {/* Застрявшему в первой главе спросить больше негде: чат открывает вторая (bigplan 65). */}
                  <button type="button" className="btn btn-xs" onClick={() => openSection('contact')}>
                    Спросить
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs flex items-center gap-1"
                    onClick={dismiss}
                    // В первом забеге разделы открывает цепочка (Scens/19, этап 1.3): «закрыть» —
                    // это ещё и «открыть всё сразу», и кнопка обязана это говорить.
                    title={
                      prestigeCount === 0
                        ? 'Скрыть подсказки и открыть все разделы сразу (вернуть подсказки можно в настройках)'
                        : 'Скрыть подсказки сценария (вернуть можно в настройках)'
                    }
                  >
                    <X size={11} /> {prestigeCount === 0 ? 'Открыть всё' : 'Не нужно'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
