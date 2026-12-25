/**
 * Движок реплик ИКАРа (Scens/15, §2).
 *
 * Тестируется ровно то, из-за чего умерло прошлое обучение: порядок, однократность и
 * молчание. Слайды можно было проскроллить и закрыть навсегда — здесь «сказано один раз»
 * и «сейчас молчим» должны быть свойствами, а не надеждой.
 */
import { describe, it, expect } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import {
  MIN_GAP_MS,
  NEWS_GAP_MS,
  PROLOGUE_GAP_MS,
  isAdviceSettled,
  markPrologueSeen,
  obsoleteLines,
  rearmedKeys,
  selectIcarusLine,
} from './icarus';
import { ICARUS_LINES, PROLOGUE_ANSWERS, PROLOGUE_LINES, prologueAnswer } from './lines';

/**
 * Минимальный срез состояния: движок читает только эти поля, а собирать полный
 * GameState ради проверки порядка реплик значило бы тестировать конструктор стора.
 */
function stateWith(overrides: Record<string, unknown> = {}): GameState {
  const base = {
    grid: { tiles: {} },
    resources: {
      energy: { amount: D(500), max: D(500), production: D(0) },
    },
    currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
    research: { technologies: { basic_mining: true }, levels: {} },
    combat: {
      enemies: [],
      baseHp: D(100),
      baseMaxHp: D(100),
      shieldMaxHp: D(0),
      nextWaveAt: 0,
    },
    stats: { attacksDefended: 0, contractsCompleted: 0 },
    prestige: { prestigeCount: 0 },
    politics: { activePolicies: [] },
  };
  return { ...base, ...overrides } as unknown as GameState;
}

const ALL = 'all' as const;

describe('пролог', () => {
  it('идёт строго по порядку и начинается с первой реплики', () => {
    const picked = selectIcarusLine({
      state: stateWith(),
      said: {},
      nowMs: 1000,
      verbosity: ALL,
      lastSpokeAt: 0,
    });
    expect(picked?.isPrologue).toBe(true);
    expect(picked?.line.id).toBe('prologue_1');
  });

  it('следующая реплика ждёт паузу и не перескакивает через сказанные', () => {
    const said = { prologue_1: 1000 };
    const tooEarly = selectIcarusLine({
      state: stateWith(),
      said,
      nowMs: 1000 + PROLOGUE_GAP_MS - 1,
      verbosity: ALL,
      lastSpokeAt: 1000,
    });
    expect(tooEarly).toBeNull();

    const onTime = selectIcarusLine({
      state: stateWith(),
      said,
      nowMs: 1000 + PROLOGUE_GAP_MS,
      verbosity: ALL,
      lastSpokeAt: 1000,
    });
    expect(onTime?.line.id).toBe('prologue_2');
  });

  it('пролог идёт даже при плотности «только важное» — это canon, а не подсказка', () => {
    const picked = selectIcarusLine({
      state: stateWith(),
      said: {},
      nowMs: 0,
      verbosity: 'critical',
      lastSpokeAt: 0,
    });
    expect(picked?.line.id).toBe('prologue_1');
  });

  it('ответ на «Покажись!» меняется с престижем и не выходит за список', () => {
    expect(prologueAnswer(0)).toContain('Запрос не реализуем');
    expect(prologueAnswer(1)).toBe('Мы уже знакомы.');
    // Дальше списка — последний ответ, какой бы он ни был: проверяем правило, а не текст.
    expect(prologueAnswer(999)).toBe(PROLOGUE_ANSWERS[PROLOGUE_ANSWERS.length - 1]);
    expect(prologueAnswer(-5)).toContain('Запрос не реализуем');
  });

  it('markPrologueSeen гасит пролог целиком и не трогает остальное', () => {
    const said = markPrologueSeen({ energy_balance: 42 }, 1000);
    for (const line of PROLOGUE_LINES) expect(said[line.id]).toBe(1000);
    expect(said.energy_balance).toBe(42);
  });
});

describe('реплики по триггеру', () => {
  const prologueDone = Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1]));

  it('молчит, когда ни одно условие не выполнено', () => {
    const picked = selectIcarusLine({
      state: stateWith(),
      said: prologueDone,
      nowMs: 1_000_000,
      verbosity: ALL,
      lastSpokeAt: 0,
    });
    expect(picked).toBeNull();
  });

  it('реплика без кулдауна звучит ровно один раз', () => {
    const state = stateWith({ grid: { tiles: { a: 'x', b: 'y', c: 'z' } } });
    const first = selectIcarusLine({
      state,
      said: prologueDone,
      nowMs: 1_000_000,
      verbosity: ALL,
      lastSpokeAt: 0,
    });
    expect(first).not.toBeNull();

    const again = selectIcarusLine({
      state,
      said: { ...prologueDone, [first!.line.id]: 1_000_000 },
      nowMs: 1_000_000 + 10 * 60 * 60 * 1000,
      verbosity: ALL,
      lastSpokeAt: 0,
    });
    expect(again?.line.id).not.toBe(first!.line.id);
  });

  it('критическое пробивает паузу, обычное — ждёт', () => {
    const calm = stateWith({ grid: { tiles: { a: 'x', b: 'y' } } });
    const muted = selectIcarusLine({
      state: calm,
      said: prologueDone,
      nowMs: 1_000_000,
      verbosity: ALL,
      lastSpokeAt: 1_000_000 - MIN_GAP_MS + 1,
    });
    expect(muted).toBeNull();

    const danger = stateWith({
      grid: { tiles: { a: 'x' } },
      resources: { energy: { amount: D(1), max: D(500), production: D(0) } },
    });
    const urgent = selectIcarusLine({
      state: danger,
      said: prologueDone,
      nowMs: 1_000_000,
      verbosity: ALL,
      lastSpokeAt: 1_000_000 - 1,
    });
    expect(urgent?.line.channel).toBe('critical');
  });

  /*
   * bigplan 77: рынок, контракты, влияние и культура пришли за 38 секунд — ни одну реплику не успели дочитать.
   */
  it('объяснения идут не чаще раза в минуту с лишним, новость — раньше, тревога — сразу', () => {
    const after = (state: GameState, silence: number) =>
      selectIcarusLine({ state, said: prologueDone, nowMs: 1_000_000, verbosity: ALL, lastSpokeAt: 1_000_000 - silence })?.line.id;
    const calm = stateWith({ grid: { tiles: { a: 'x', b: 'y' } } });
    expect(MIN_GAP_MS).toBeGreaterThanOrEqual(60_000);
    expect(after(calm, NEWS_GAP_MS)).toBeUndefined();
    expect(after(calm, MIN_GAP_MS)).toBe('energy_balance');

    // Отбитая волна — новость: через минуту она уже не новость.
    const repelled = stateWith({ grid: { tiles: { a: 'x', b: 'y' } }, stats: { attacksDefended: 1, contractsCompleted: 0 } });
    expect(after(repelled, NEWS_GAP_MS - 1)).toBeUndefined();
    expect(after(repelled, NEWS_GAP_MS)).toBe('first_wave_repelled');

    // Критическая без беды (глава открылась) ждёт короткую паузу, а не перебивает пролог.
    const chapter = stateWith({ prestige: { prestigeCount: 1 } });
    expect(after(chapter, NEWS_GAP_MS - 1)).toBeUndefined();
    expect(after(chapter, NEWS_GAP_MS)).toBe('chapter_2');
  });

  it('плотность «только важное» отсекает объяснения механик', () => {
    const state = stateWith({ grid: { tiles: { a: 'x', b: 'y', c: 'z' } } });
    const picked = selectIcarusLine({
      state,
      said: prologueDone,
      nowMs: 1_000_000,
      verbosity: 'critical',
      lastSpokeAt: 0,
    });
    expect(picked).toBeNull();
  });

  it('«новое» пропускает объяснения, но не атмосферу', () => {
    const state = stateWith({ grid: { tiles: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`t${i}`, 'x'])
    ) } });
    const said = { ...prologueDone };
    const channels = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const picked = selectIcarusLine({
        state,
        said,
        nowMs: 1_000_000 + i * MIN_GAP_MS * 2,
        verbosity: 'new',
        lastSpokeAt: 0,
      });
      if (!picked) break;
      channels.add(picked.line.channel);
      said[picked.line.id] = 1_000_000 + i * MIN_GAP_MS * 2;
    }
    expect(channels.has('system')).toBe(true);
    expect(channels.has('flavor')).toBe(false);
  });

  it('игрок разобрался сам — реплика гасится молча, а не звучит позже', () => {
    // Технологий исследовано больше одной: рассказывать про очки исследований поздно.
    const state = stateWith({
      currency: { credits: D(0), researchPoints: D(50), influence: D(0) },
      research: { technologies: { basic_mining: true, simple_power: true }, levels: {} },
    });
    const obsolete = obsoleteLines(state, {});
    expect(obsolete.map((line) => line.id)).toContain('research_points');

    const picked = selectIcarusLine({
      state,
      said: Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1])),
      nowMs: 1_000_000,
      verbosity: ALL,
      lastSpokeAt: 0,
    });
    expect(picked?.line.id).not.toBe('research_points');
  });
});

describe('Архивариус (Scens/18, §9)', () => {
  const archivist = ICARUS_LINES.find((line) => line.id === 'archivist_hint')!;
  const sixBuildings = { grid: { tiles: Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`${i},0`, 'solar_panel_mk1'])) } };

  const learned = (technologiesResearched: number) => ({
    stats: { attacksDefended: 0, contractsCompleted: 0, mastery: { technologiesResearched } },
  });

  it('говорит, когда накопитель полон и излишек пропадает', () => {
    expect(archivist.when(stateWith({ ...sixBuildings, ...learned(3) }))).toBe(true);
  });

  it('закрытую подпрограмму не советует: по кнопке был бы замок (bigplan 77)', () => {
    expect(archivist.when(stateWith({ ...sixBuildings, ...learned(2) }))).toBe(false);
  });

  it('молчит, пока в накопителе есть место', () => {
    const half = { resources: { energy: { amount: D(200), max: D(500), production: D(0) } } };
    expect(archivist.when(stateWith({ ...sixBuildings, ...learned(3), ...half }))).toBe(false);
  });

  it('гаснет, если Архивариус уже включён', () => {
    expect(archivist.obsolete!(stateWith({ demons: { active: { archivist: true } } }))).toBe(true);
    expect(archivist.obsolete!(stateWith({ demons: { active: {} } }))).toBe(false);
  });
});

describe('данные реплик', () => {
  it('все id уникальны — иначе «сказано» пометит чужую реплику', () => {
    const ids = [...PROLOGUE_LINES, ...ICARUS_LINES].map((line) => line.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('у пролога сплошная нумерация без дыр', () => {
    const orders = PROLOGUE_LINES.map((line) => line.order ?? 0).sort((a, b) => a - b);
    expect(orders).toEqual(Array.from({ length: PROLOGUE_LINES.length }, (_, i) => i + 1));
  });

  it('ни одна реплика не пустая', () => {
    for (const line of [...PROLOGUE_LINES, ...ICARUS_LINES]) {
      expect(line.text.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('устойчивость', () => {
  it('упавшее условие не лишает игрока всех остальных реплик', () => {
    // Состояние без половины секций: условия, читающие их, бросят.
    const broken = { grid: { tiles: { a: 'x' } } } as unknown as GameState;
    expect(() =>
      selectIcarusLine({
        state: broken,
        said: Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1])),
        nowMs: 1_000_000,
        verbosity: ALL,
        lastSpokeAt: 0,
      })
    ).not.toThrow();
    expect(() => obsoleteLines(broken, {})).not.toThrow();
  });
});

/*
 * bigplan 71: сорок одинаковых реплик «один из складов заполнен» за вечер — склад так и стоял полным,
 * а говорил о нём таймер.
 */
describe('реплика о полном складе — одна, пока склад не разгрузили', () => {
  const HOUR = 3_600_000;
  const withOre = (amount: number) =>
    stateWith({
      grid: { tiles: { '1,1': 'miner_mk1' } },
      buildings: [{ id: 'miner_mk1', production: { ore: D(1) } }],
      resources: {
        energy: { amount: D(100), max: D(500), production: D(5) },
        ore: { amount: D(amount), max: D(1000), production: D(0) },
      },
    });
  /** Часы игры: на каждом проходе — взвод, выбор и запись сказанного, как в сторе. */
  const play = (amounts: number[]) => {
    let said: Record<string, number> = { ...markPrologueSeen({}, 1) };
    const spoken: number[] = [];
    amounts.forEach((amount, i) => {
      const now = (i + 1) * HOUR;
      const state = withOre(amount);
      said = { ...said, ...Object.fromEntries(rearmedKeys(state, said).map((key) => [key, now])) };
      const picked = selectIcarusLine({ state, said, nowMs: now + 1, verbosity: 'new', lastSpokeAt: 0 });
      if (picked) said[picked.line.id] = now + 1;
      if (picked?.line.id === 'storage_caps') spoken.push(i);
    });
    return spoken;
  };

  it('полный час за часом — одна реплика; разгрузили и снова набрался — ещё одна', () => {
    expect(play([1000, 1000, 1000, 1000])).toEqual([0]);
    // 950 из 1000 — ещё не «разгрузили»: склад у потолка дышит, и это не новость.
    expect(play([1000, 950, 1000, 1000])).toEqual([0]);
    expect(play([1000, 300, 1000, 1000])).toEqual([0, 2]);
  });
});

describe('совет исполнен — кнопка больше не зовёт (bigplan 71)', () => {
  const buildings = [{ id: 'generator_mk1', production: { energy: D(5) } }, { id: 'miner_mk1', production: { ore: D(1) } }];
  const at = (tiles: Record<string, string>, energy = 500, production = 0) =>
    stateWith({ buildings, grid: { tiles }, resources: { energy: { amount: D(energy), max: D(500), production: D(production) } } });

  it('«Поставить генератор» из пролога гаснет, когда станция стоит', () => {
    expect(isAdviceSettled('prologue_8', at({ '0,0': 'miner_mk1' }))).toBe(false);
    expect(isAdviceSettled('prologue_8', at({ '0,0': 'generator_mk1' }))).toBe(true);
  });

  it('при пустом накопителе — когда он снова наполняется, а не когда генератор просто есть', () => {
    expect(isAdviceSettled('energy_starving', at({ '0,0': 'generator_mk1' }, 0, 0))).toBe(false);
    expect(isAdviceSettled('energy_starving', at({ '0,0': 'generator_mk1' }, 0, 3))).toBe(true);
  });

  it('объяснять уже нечего — реплика тоже отзвучала (bigplan 77)', () => {
    const learned = stateWith({ research: { technologies: { basic_mining: true, simple_power: true }, levels: {} } });
    expect(isAdviceSettled('research_points', learned)).toBe(true);
  });

  it('реплика без такого условия и незнакомая из старого сейва кнопку сохраняют', () => {
    expect(isAdviceSettled('research_points', at({}))).toBe(false);
    expect(isAdviceSettled('из_старого_сейва', at({}))).toBe(false);
  });
});
