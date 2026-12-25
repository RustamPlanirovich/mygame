/**
 * ОБЕЩАННОЕ ДО ПЕРЕЗАПУСКА И СЛУЧИВШЕЕСЯ ПОСЛЕ (bigplan 73).
 *
 * Вознесение молча сжигало квантовые чертежи и концовки, а «Начать новый забег?» не называл планету и не
 * предупреждал, что снесёт мегаструктуры, нужные вознесению. Списки сверяются с самим сбросом: строка
 * «уйдёт», которой сброс не подтверждает, — такая же ошибка, как и умолчание.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { resetRunFinance } from './financeStore';
import { patchSaveSession } from './saveRevision';
import { ascensionSummaryNow, prestigeSummaryNow, sandboxExitSummaryNow } from './restartFacts';
import { D } from '../core/math/format';
import { SCENARIO_IDS } from '../core/constants/scenario';
import { CHAPTERS } from '../core/constants/chapters';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { SANDBOX_MAP_ID, SANDBOX_RULES } from '../core/constants/maps';
import { ascensionMultipliersFor, ascensionUnlocksFor } from '../core/constants/ascension';
import { ascensionRewardLines, megastructureWarning, restartQuestion, waitAdvice } from '../core/systems/restartSummary';
import type { MegastructureId } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const IDS = Object.keys(MEGASTRUCTURES) as MegastructureId[];
const built = (ids: MegastructureId[]) =>
  Object.fromEntries(ids.map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }]));

/** Седьмая глава пройдена: куплены чертежи и улучшение, достигнута концовка. */
const veteran = (structures: MegastructureId[], ascensionCount = 0) =>
  useGameStore.setState((s) => ({
    scenario: { ...s.scenario, completedIds: [...SCENARIO_IDS] },
    currency: { credits: D(5e6), researchPoints: D(1e6), influence: D(5e3) },
    megastructures: { ...s.megastructures, built: built(structures) },
    ascension: { ...s.ascension, ascensionCount, multipliers: ascensionMultipliersFor(ascensionCount), unlocks: ascensionUnlocksFor(ascensionCount) },
    prestige: {
      ...s.prestige,
      prestigeCount: 6,
      paidChapters: [1, 2, 3, 4, 5, 6],
      lifetimeQuantumPoints: 200_000,
      availableQuantumPoints: 1_234,
      upgrades: { quantum_production: 1 },
      blueprints: ['bp_logistics_hub', 'bp_bitcoin_farm'],
      stats: { ...s.prestige.stats, endingsAchieved: ['digital_god'] },
    },
  }));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  S().resetGame();
  resetRunFinance();
});
afterEach(() => vi.restoreAllMocks());

describe('вопрос «Начать новый забег?»', () => {
  it('первой строкой — планета, на которой он и начнётся', () => {
    veteran([]);
    const target: MapId = 'map_barren_moon';
    expect(restartQuestion(prestigeSummaryNow(target)).message.split('\n')[0]).toContain('Луна');
    S().performPrestige(target);
    expect(S().maps.currentMapId).toBe(target);
  });

  it('песочница — с её правилами, обычная планета — без них', () => {
    veteran([]);
    useGameStore.setState((s) => ({ maps: { ...s.maps, unlockedMaps: [...s.maps.unlockedMaps, SANDBOX_MAP_ID] } }));
    const sandbox = restartQuestion(prestigeSummaryNow(SANDBOX_MAP_ID)).message.split('\n').filter(Boolean);
    expect(sandbox[0]).toContain('песочница');
    expect(sandbox[1]).toBe(SANDBOX_RULES);
    expect(restartQuestion(prestigeSummaryNow('map_barren_moon')).message).not.toContain(SANDBOX_RULES);
  });

  it('планету называет ту, что решит стор, а не ту, что попросили', () => {
    // Первая глава: выбор планеты ещё не открыт, и сброс вернёт на стартовую.
    expect(prestigeSummaryNow('map_barren_moon').planet).toBe(prestigeSummaryNow(undefined).planet);
  });

  it('построенные мегаструктуры — предупреждением над всем остальным, с числом', () => {
    veteran(IDS.slice(0, 2));
    const first = restartQuestion(prestigeSummaryNow(undefined)).warning;
    expect(first).toContain('снесёт мегаструктуры');
    expect(first).toContain(`построено 2 из ${IDS.length}`);
    expect(first).toContain(`нужны все ${IDS.length}`);
    veteran([]);
    expect(megastructureWarning(S())).toBeNull();
  });

  it('готовому к вознесению говорит, что вознестись можно сейчас', () => {
    veteran(IDS);
    expect(S().checkAscensionRequirements()).toBe(true);
    expect(megastructureWarning(S())).toContain('Вознестись можно уже сейчас');
  });

  it('обещанные QP, чертежи и концовки остаются', () => {
    veteran(IDS.slice(0, 1));
    const { keep, rows } = prestigeSummaryNow(undefined);
    const expected = S().calculatePrestigeGain();
    expect(rows.at(-1)!.label).toBe('Итого');
    expect(rows.at(-1)!.value.replace(/\s/g, '')).toBe(`${expected}QP`);
    expect(prestigeSummaryNow(undefined).prize[0].replace(/\s/g, '')).toContain(`${expected}QP`);
    expect(keep).toContain('квантовые чертежи: 2');
    expect(keep.join()).toContain('концовки: 1');
    S().performPrestige();
    expect(S().prestige.availableQuantumPoints).toBe(1_234 + expected);
    expect(S().prestige.blueprints).toHaveLength(2);
    expect(S().prestige.stats.endingsAchieved).toEqual(['digital_god']);
  });
});

describe('песочница отдельной игрой (bigplan 77)', () => {
  it('начинается на «Творческом режиме» с открытыми разделами и с чистого листа', () => {
    veteran([]);
    S().startSandboxRun();
    expect(S().maps.currentMapId).toBe(SANDBOX_MAP_ID);
    expect(S().scenario.unlockedAll).toBe(true);
    // Не продолжение прежней партии: ни её престижей, ни очков.
    expect([S().prestige.prestigeCount, S().prestige.availableQuantumPoints]).toEqual([0, 0]);
  });
});

it('склад партии из чужого файла престиж не переносит — и список «уйдёт» говорит об этом (bigplan 77)', () => {
  veteran([]);
  useGameStore.setState((s) => ({ prestige: { ...s.prestige, upgrades: { quantum_production: 1, quantum_resource_retention: 5 } } }));
  const stock = () => prestigeSummaryNow(undefined).lose.find((line) => line.startsWith('склад'));
  expect(stock()).toContain('останется 50 %');
  patchSaveSession({ fileRun: { prestiges: 6, ascensions: 0 } });
  expect(stock()).toMatch(/весь запас.*чужого файла/);
  patchSaveSession({ fileRun: null });
});

describe('«Получите» и окно вопроса (bigplan 73)', () => {
  it('пять источников видны и на пустом забеге — с тарифом, а не только те, что уже платят', () => {
    const { rows } = prestigeSummaryNow(undefined);
    expect(rows.map((row) => row.label.split(/ [\d]/)[0])).toEqual([
      'Пик производства',
      'Технологии',
      'Кредиты забега',
      'Остаток очков исследований',
      'Влияние',
      'Итого',
    ]);
    expect(rows.slice(0, 5).every((row) => row.idle && row.value === '0' && row.note !== '')).toBe(true);
    expect(rows[2].note).toBe('1 QP за 500K ₡ · до +1 — ещё 500K ₡');
  });

  it('говорит, ради чего перезапуск: глава, её награда — пока не выплачена, — и на что хватит очков (bigplan 77)', () => {
    const { chapter, prize } = prestigeSummaryNow(undefined);
    expect(chapter[0]).toContain('глава 2');
    expect(chapter[1]).toMatch(/^за пройденную главу: .*50/);
    expect(prize.slice(1)).toEqual(chapter);
    useGameStore.setState((s) => ({
      scenario: { ...s.scenario, completedIds: [...SCENARIO_IDS] },
      prestige: { ...s.prestige, availableQuantumPoints: 11 },
    }));
    const paid = prestigeSummaryNow(undefined);
    expect(paid.chapter.join()).not.toContain('за пройденную');
    expect(paid.chapter).toHaveLength(1);
    expect(paid.prize[0]).toContain('хватит на «');
  });

  it('стартовый подарок назван, когда он заметен рядом со своим', () => {
    const start = { credits: D(1_000), researchPoints: D(0), influence: D(500), technologies: false };
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, runStart: start },
      currency: { credits: D(5e6), researchPoints: D(0), influence: D(1_670) },
    }));
    const { rows } = prestigeSummaryNow(undefined);
    expect(rows[4]).toMatchObject({ label: 'Влияние 1.17K', value: '+1' });
    expect(rows[4].note).toBe('без стартовых 500 · 1 QP за 1K · до +2 — ещё 830');
    expect(rows[2].note).not.toContain('без стартовых');
  });

  it('слагаемые таблицы складываются в то, что платит кнопка', () => {
    veteran(IDS.slice(0, 2));
    const { rows } = prestigeSummaryNow(undefined);
    const number = (text: string) => Number(text.replace(/[^\d]/g, ''));
    const terms = rows.filter((row) => row.value.startsWith('+') && row.label !== 'Глава пройдена');
    const subtotal = terms.reduce((sum, row) => sum + number(row.value), 0);
    const chapter = number(rows.find((row) => row.label === 'Глава пройдена')?.value ?? '0');
    expect(rows.some((row) => row.label.startsWith('Мегаструктуры'))).toBe(true);
    // Множителей в этой партии нет: итог — сумма со штрафом за шесть престижей и наградой за главу.
    expect(Math.floor(subtotal * 0.92 ** 6) + chapter).toBe(S().calculatePrestigeGain());
  });

  it('в вопросе — те же три блока, а предупреждение и планета стоят над ними', () => {
    veteran(IDS.slice(0, 2));
    const summary = prestigeSummaryNow('map_barren_moon');
    const { warning, message, blocks, note } = restartQuestion(summary);
    expect(warning).toContain('снесёт мегаструктуры');
    expect(message).toContain('Луна');
    expect(blocks.map((b) => b.tone)).toEqual(['gain', 'lose', 'keep']);
    expect(blocks[1].items).toEqual(summary.lose);
    expect(blocks[2].items).toEqual(summary.keep);
    expect(note).toContain('Вернуться назад');
  });
});

describe('вопрос «Вознестись?»', () => {
  it('называет чертежи, концовки и улучшения — и сброс их действительно сжигает', () => {
    veteran(IDS);
    const { lose } = ascensionSummaryNow();
    const text = lose.join('\n');
    expect(text).toContain('квантовые чертежи: 2');
    expect(text).toContain('концовки: «Цифровой Бог»');
    expect(text).toContain('улучшения престижа: 1 купленное');
    expect(text.replace(/\s/g, '')).toContain('1234QPсосчёта');
    // «1 купленное» не говорило, что именно сгорит.
    expect(text).toMatch(/1 купленное \(.*\d.*\)/);
    expect(text).toContain('Сфера Дайсона');
    expect(text).toContain('разделы закроются до своих глав');

    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
    expect(S().prestige.blueprints ?? []).toEqual([]);
    expect(S().prestige.stats.endingsAchieved).toEqual([]);
    expect(S().prestige.upgrades).toEqual({});
    expect(S().prestige.availableQuantumPoints).toBe(0);
  });

  it('без чертежей и концовок о них молчит', () => {
    veteran(IDS);
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, blueprints: [], stats: { ...s.prestige.stats, endingsAchieved: [] } } }));
    expect(ascensionSummaryNow().lose.join()).not.toMatch(/чертежи: 0|концовки|повторяемые/);
  });

  it('повторяемые исследования и взносы на них — если они есть', () => {
    veteran(IDS, 1);
    useGameStore.setState((s) => ({
      repeatableResearch: { ...s.repeatableResearch, funds: { quantum_computing: { credits: D(5) } } },
    }));
    expect(ascensionSummaryNow().lose.join()).toContain('повторяемые исследования: взносы на них');
  });

  it('прибавки «было → стало» — те же, что получит игрок, и до нажатия, и в окне нового круга', () => {
    for (const before of [0, 1, 2]) {
      S().resetGame();
      veteran(IDS, before);
      const promised = ascensionSummaryNow().prize;
      const points = S().calculateAscensionGain();
      S().performAscension();
      const { ascension } = S();
      expect(ascension.ascensionCount).toBe(before + 1);
      expect(promised[0]).toContain(`+${points} AP (Ascension Points)`);
      const m = ascension.multipliers;
      const text = promised.join('\n');
      expect(text).toContain(`производство: x${(1 + before * 0.1).toFixed(2)} → x${m.globalProduction.toFixed(2)}`);
      expect(text).toContain(`получение QP: x${(1 + before * 0.5).toFixed(2)} → x${m.qpGain.toFixed(2)}`);
      expect(text).toContain(`скорость исследований: x${(1 + before * 0.2).toFixed(2)} → x${m.researchSpeed.toFixed(2)}`);
      expect(text.replace(/\s/g, '')).toContain(`→${m.startingCredits}₡`);
      // Открывается ровно одна система, и названа именно она.
      const system = ['повторяемые исследования', 'эволюция зданий', 'процедурные галактики'][before];
      expect(promised.filter((line) => line.startsWith('откроется'))).toHaveLength(1);
      expect(text).toContain(`откроется: ${system}`);
      expect(Object.values(ascension.unlocks).filter(Boolean)).toHaveLength(before + 1);
      const after = ascensionRewardLines(before + 1, ascension.upgrades, 'открылось');
      expect(after[0]).toContain(`открылось: ${system}`);
      expect(after.slice(1)).toEqual(promised.slice(2, 1 + after.length));
    }
  });

  it('раздел «Галактики» новый круг закрывает — награда третьего вознесения говорит, до какой главы', () => {
    const chapter = CHAPTERS.find((c) => c.sections.includes('galaxies'))!.number;
    expect(ascensionRewardLines(3, {})[0]).toContain(`с главы ${chapter}`);
  });

  it('четвёртое вознесение ничего нового не открывает и не обещает', () => {
    expect(ascensionRewardLines(4, {}).join()).not.toContain('откроется');
    // Слоты артефактов растут раз в пять вознесений — и строка появляется только тогда.
    expect(ascensionRewardLines(4, {}).join()).not.toContain('слоты');
    expect(ascensionRewardLines(5, {}).join()).toContain('слоты артефактов: 2 → 3');
  });
});

describe('выход из песочницы', () => {
  it('Quantum Points не обещает, планету и прежние очки называет', () => {
    veteran([]);
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: SANDBOX_MAP_ID } }));
    const { message, blocks, note } = restartQuestion(sandboxExitSummaryNow('map_crash_site'));
    const [gain, , keep] = blocks.map((block) => block.items.join('\n'));
    expect(gain).toContain('не начисляются');
    expect(message).toContain('планета «');
    expect(keep.replace(/\s/g, '')).toContain('1234QP');
    expect(note).toContain('Вернуться назад');
  });
});

describe('совет ждать', () => {
  it('«больше не станет» — только когда не прибавляют и два часа', () => {
    expect(waitAdvice({ now: 7, inHour: 7, inTwoHours: 7 })).toContain('больше не станет');
    const slow = waitAdvice({ now: 7, inHour: 7, inTwoHours: 8 });
    expect(slow).not.toContain('больше не станет');
    expect(slow).toContain('прибавится 1 QP');
    expect(waitAdvice({ now: 7, inHour: 10, inTwoHours: 12 })).toContain('примерно 3 QP');
  });
});
