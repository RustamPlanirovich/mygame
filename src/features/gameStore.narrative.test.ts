/**
 * СКВОЗНАЯ ПРОВЕРКА ПОВЕСТВОВАНИЯ (Scens/15-Новый-сценарий.md).
 *
 * Отдельные модули — реплики, главы, торговец, архив — покрыты своими тестами, но каждый
 * из них чист и ничего не знает про стор. Здесь проверяется то, чего в чистых тестах
 * увидеть нельзя: что игрок, ничего не делая, ПОЛУЧИТ пролог; что престиж действительно
 * запускает репризу; что обмен списывает и начисляет ровно то, что обещал.
 *
 * Именно на стыке это и ломалось раньше: `completeMap` был написан и никем не вызывался,
 * TutorialModal смонтирован не был, `discover_artifact` объявлен и не обрабатывался.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { icarusLineLink } from './icarusLinks';
import { SCENARIO } from '../core/constants/scenario';
import { PROLOGUE_LINES, prologueAnswer } from '../core/icarus/lines';
import { FIRST_DEAL_AMOUNT, TRADER_WANTS } from '../core/constants/npcTrader';
import { D } from '../core/math/format';
import { availableScenarioSteps, currentScenarioStep } from '../core/constants/scenario';
import { isSectionUnlocked } from '../core/constants/chapters';

beforeEach(() => {
  useGameStore.getState().resetGame();
});

/**
 * Прогнать канал повествования N раз. В игре это делает игровой цикл раз в 2 секунды;
 * пауза между репликами пролога отсчитывается по часам, поэтому время двигаем вручную.
 */
function speak(times: number, stepMs = 5_000) {
  const realNow = Date.now;
  let clock = realNow();
  try {
    Date.now = () => clock;
    for (let i = 0; i < times; i++) {
      useGameStore.getState().updateNpcTrader();
      useGameStore.getState().speakIcarus();
      clock += stepMs;
    }
  } finally {
    Date.now = realNow;
  }
}

describe('пролог доходит до игрока', () => {
  it('на чистом старте лог пуст — до первого шага цикла ИКАР молчит', () => {
    expect(useGameStore.getState().icarus.log).toHaveLength(0);
  });

  it('пролог проигрывается целиком и по порядку', () => {
    speak(PROLOGUE_LINES.length + 2);

    const log = useGameStore.getState().icarus.log;
    const prologueSaid = log.filter((entry) => entry.id.startsWith('prologue_'));
    expect(prologueSaid).toHaveLength(PROLOGUE_LINES.length);
    expect(prologueSaid[0].id).toBe('prologue_1');
    expect(prologueSaid[prologueSaid.length - 1].id).toBe('prologue_8');
  });

  it('первая реплика-ответ — та, что для нулевого престижа', () => {
    speak(PROLOGUE_LINES.length + 2);
    const answer = useGameStore.getState().icarus.log.find((e) => e.id === 'prologue_4');
    expect(answer?.text).toBe(prologueAnswer(0));
  });

  it('второй раз пролог не повторяется', () => {
    speak(PROLOGUE_LINES.length + 2);
    const before = useGameStore.getState().icarus.log.length;
    speak(5);
    const after = useGameStore.getState().icarus.log.filter((e) => e.id.startsWith('prologue_'));
    expect(after).toHaveLength(PROLOGUE_LINES.length);
    expect(useGameStore.getState().icarus.log.length).toBeGreaterThanOrEqual(before);
  });
});

describe('реприза при престиже', () => {
  it('после престижа пролог играется заново, и ответ уже другой', () => {
    speak(PROLOGUE_LINES.length + 2);
    expect(useGameStore.getState().icarus.said.prologue_1).toBeDefined();

    // Престижу нужен прогресс: без него performPrestige ничего не делает.
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(1e9) },
      // Ворота главы (Scens/19, этап 0.3): без пройденных шагов престижа нет.
      scenario: { ...s.scenario, completedIds: SCENARIO.map((step) => step.id) },
    }));
    useGameStore.getState().performPrestige();
    expect(useGameStore.getState().prestige.prestigeCount).toBe(1);

    // Сказанное сброшено — иначе реприза не прозвучит никогда.
    expect(useGameStore.getState().icarus.said.prologue_1).toBeUndefined();

    speak(PROLOGUE_LINES.length + 2);
    const answer = useGameStore.getState().icarus.log.find((e) => e.id === 'prologue_4');
    expect(answer?.text).toBe(prologueAnswer(1));
    expect(answer?.text).toBe('Мы уже знакомы.');
  });

  it('журнал архива и плотность речи престиж переживают', () => {
    useGameStore.setState((s) => ({
      icarus: { ...s.icarus, archive: ['archive_manifest'], verbosity: 'critical' },
      currency: { ...s.currency, credits: D(1e9) },
      // Ворота главы (Scens/19, этап 0.3): без пройденных шагов престижа нет.
      scenario: { ...s.scenario, completedIds: SCENARIO.map((step) => step.id) },
    }));

    useGameStore.getState().performPrestige();

    const icarus = useGameStore.getState().icarus;
    expect(icarus.archive).toEqual(['archive_manifest']);
    expect(icarus.verbosity).toBe('critical');
  });
});

describe('главы', () => {
  /*
   * Престиж НЕ сбрасывается новой игрой (это его смысл), поэтому число забегов задаём
   * явно: иначе тест зависел бы от того, что делали предыдущие тесты файла.
   */
  function withPrestige(count: number) {
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: count } }));
  }

  it('на первом забеге текущая цель никогда не ведёт в запертый раздел', () => {
    withPrestige(0);
    const state = useGameStore.getState();
    const step = currentScenarioStep(0, state.scenario.completedIds);
    expect(step).not.toBeNull();
    if (step?.section) expect(isSectionUnlocked(step.section, 0)).toBe(true);
  });

  it('шаг про биржу заперт до второй главы и открывается ровно на ней', () => {
    withPrestige(0);
    const done = availableScenarioSteps(0).map((s) => s.id);
    expect(done).not.toContain('market');
    expect(availableScenarioSteps(1).map((s) => s.id)).toContain('market');
  });

  it('запертая глава не останавливает цепочку: закрыв доступное, игрок ждёт не шаг, а престиж', () => {
    withPrestige(0);
    const doneInChapterOne = availableScenarioSteps(0).map((s) => s.id);
    expect(currentScenarioStep(0, doneInChapterOne)).toBeNull();
    expect(currentScenarioStep(1, doneInChapterOne)?.id).toBe('market');
  });
});

describe('торговец', () => {
  /** Довести состояние до условий встречи: запас нефти и достаточно построек. */
  function readyForTrader() {
    useGameStore.setState((s) => {
      const tiles: Record<string, string> = {};
      for (let i = 0; i < 12; i++) tiles[`${i},0`] = 'generator_mk1';
      return {
        grid: {
          ...s.grid,
          tiles,
          buffers: {
            ...s.grid.buffers,
            base: { ...s.grid.buffers.base, [TRADER_WANTS]: String(FIRST_DEAL_AMOUNT * 2) },
          },
        },
      };
    });
  }

  it('до условий торговца нет', () => {
    useGameStore.getState().updateNpcTrader();
    expect(useGameStore.getState().npcTrader.met).toBe(false);
  });

  it('сцена знакомства выдаёт обучающую сделку один к одному', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();

    const trader = useGameStore.getState().npcTrader;
    expect(trader.met).toBe(true);
    expect(trader.deals).toHaveLength(1);
    expect(trader.deals[0].tutorial).toBe(true);
    expect(trader.deals[0].givesAmount).toBe(trader.deals[0].wantsAmount);
  });

  it('торговец предлагает то, чего на карте действительно нет', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();

    const deal = useGameStore.getState().npcTrader.deals[0];
    const present = new Set<string>(Object.values(useGameStore.getState().grid.deposits ?? {}));
    expect(present.has(deal.gives)).toBe(false);
  });

  /*
   * bigplan 71: в первой главе торговец — единственный, кто платит кредитами за излишек, а узнать об
   * этом можно было только из раздела, о котором говорила строка в журнале.
   */
  it('в первой главе сцена говорит о доходе и зовёт в «Торговца» — один раз и заметно', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();
    useGameStore.getState().updateNpcTrader();

    const log = useGameStore.getState().icarus.log;
    const last = log[log.length - 1];
    expect(last.id).toBe('trader_income');
    expect(last.text).toContain('300');
    expect(last.text).toContain('сталь, стекло, пластик');
    expect(last.text).toContain('30 минут');
    expect(icarusLineLink(last.id)?.target).toEqual({ kind: 'section', section: 'trader' });
    const plaques = useGameStore.getState().galaxies.notifications.filter((n) => n.section === 'trader');
    expect(plaques).toHaveLength(1);
  });

  it('когда биржа уже открыта, плашка не нужна', () => {
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 1 } }));
    readyForTrader();
    useGameStore.getState().updateNpcTrader();
    expect(useGameStore.getState().npcTrader.met).toBe(true);
    expect(useGameStore.getState().galaxies.notifications.some((n) => n.section === 'trader')).toBe(false);
    expect(useGameStore.getState().icarus.log.at(-1)?.id).toBe('trader_offer');
  });

  it('реплики сцены подписаны торговцем, а не приписаны ИКАРу', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();

    const log = useGameStore.getState().icarus.log;
    const offer = log.find((entry) => entry.id === 'trader_offer');
    expect(offer?.speaker).toBeTruthy();
    const discovery = log.find((entry) => entry.id === 'trader_discovery');
    expect(discovery?.speaker).toBeUndefined();
  });

  it('обмен списывает нефть и начисляет груз', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();
    const deal = useGameStore.getState().npcTrader.deals[0];

    const before = D(useGameStore.getState().grid.buffers.base?.[TRADER_WANTS] ?? '0');
    useGameStore.getState().acceptTraderDeal(deal.id);
    const after = useGameStore.getState().grid.buffers.base;

    expect(D(after?.[TRADER_WANTS] ?? '0').toNumber()).toBe(
      before.sub(D(deal.wantsAmount)).toNumber(),
    );
    expect(D(after?.[deal.gives] ?? '0').toNumber()).toBeGreaterThan(0);
    expect(useGameStore.getState().npcTrader.firstDealDone).toBe(true);
  });

  it('сделка без запаса не проходит и ничего не трогает', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();
    const deal = useGameStore.getState().npcTrader.deals[0];

    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, [TRADER_WANTS]: '1' } },
      },
    }));

    useGameStore.getState().acceptTraderDeal(deal.id);
    const base = useGameStore.getState().grid.buffers.base;
    expect(D(base?.[TRADER_WANTS] ?? '0').toNumber()).toBe(1);
    expect(useGameStore.getState().npcTrader.firstDealDone).toBe(false);
  });

  it('несуществующая сделка игнорируется', () => {
    readyForTrader();
    useGameStore.getState().updateNpcTrader();
    expect(() => useGameStore.getState().acceptTraderDeal('deal_from_nowhere')).not.toThrow();
    expect(useGameStore.getState().npcTrader.firstDealDone).toBe(false);
  });
});

describe('фрагменты архива', () => {
  it('первый фрагмент восстанавливается за размер базы и попадает в журнал', () => {
    useGameStore.setState((s) => {
      const tiles: Record<string, string> = {};
      for (let i = 0; i < 10; i++) tiles[`${i},0`] = 'generator_mk1';
      return { grid: { ...s.grid, tiles } };
    });

    speak(3);

    const icarus = useGameStore.getState().icarus;
    expect(icarus.archive).toContain('archive_manifest');
    // В логе — только уведомление; сам текст ждёт в журнале, читать его необязательно.
    expect(icarus.log.some((entry) => entry.id === 'archive_notice_archive_manifest')).toBe(true);
  });

  it('фрагмент не выдаётся дважды', () => {
    useGameStore.setState((s) => {
      const tiles: Record<string, string> = {};
      for (let i = 0; i < 10; i++) tiles[`${i},0`] = 'generator_mk1';
      return { grid: { ...s.grid, tiles } };
    });

    speak(6);
    const count = useGameStore
      .getState()
      .icarus.archive.filter((id) => id === 'archive_manifest').length;
    expect(count).toBe(1);
  });
});
