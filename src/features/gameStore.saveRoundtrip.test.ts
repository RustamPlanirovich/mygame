/**
 * Из сейва возвращается ровно то, что было сохранено, — и одинаково на обоих путях загрузки
 * (аудит 12.2026, п. 6, 14, 15, 16, 124, 125, 146, 161).
 *
 * Партия с заполненным КАЖДЫМ полем прогоняется через serializeGame → JSON → загрузку. Поля,
 * которые намеренно не возвращаются, перечислены в TEMPORARY: всё остальное, что не совпало,
 * — потеря прогресса.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { fullGameState } from './saveRoundtrip.fixture';
import { D } from '../core/math/format';
import { EMPTY_ENERGY_FLOW } from '../core/systems/energyBalance';
import { setTuningOverrides } from '../core/tuning/tuning';
import { serializeFinance, useFinanceStore } from './financeStore';
import type { GameState } from '../core/gameTypes';

const S = () => useGameStore.getState();
const NOW = new Date('2026-12-23T12:00:00Z').getTime();

/**
 * Сознательно временное: загрузка обязана НЕ вернуть это из сейва.
 * Путь → почему.
 */
const TEMPORARY: Record<string, string> = {
  'stats.sessionsCount': 'загрузка — это новый сеанс: на один больше',
  'endgame.endings.liberator.epilogue': 'текст каталога: экраны читают его из GAME_ENDINGS',
  offlineMining: 'отчёт о возвращении считается при загрузке',
  energyDemonRent: 'расход последнего шага',
  energyOther: 'расход последнего шага',
  energyFlow: 'показания последнего шага',
};
/** Поля GameState, которых в сейве нет вовсе, и что загрузка ставит вместо них. */
const NOT_SAVED: Record<string, unknown> = {
  offlineMining: null, energyDemonRent: D(0), energyOther: D(0), energyFlow: EMPTY_ENERGY_FLOW,
};

const isTemporary = (difference: string): boolean =>
  Object.keys(TEMPORARY).some((path) => difference.startsWith(`${path}:`));

const isDecimal = (v: unknown): v is { toString(): string; isNan(): boolean } =>
  typeof v === 'object' && v !== null && typeof (v as { isNan?: unknown }).isNan === 'function';

/** Пути, по которым значения разошлись. Строка вместо Decimal — тоже расхождение. */
function diff(expected: unknown, actual: unknown, path: string, out: string[] = []): string[] {
  if (typeof expected === 'function') return out;
  if (isDecimal(expected) || isDecimal(actual)) {
    if (!isDecimal(expected) || !isDecimal(actual)) out.push(`${path}: Decimal против ${typeof actual}`);
    else if (expected.toString() !== actual.toString()) out.push(`${path}: ${expected.toString()} → ${actual.toString()}`);
    return out;
  }
  if (typeof expected === 'object' && expected !== null && typeof actual === 'object' && actual !== null) {
    if (Array.isArray(expected) !== Array.isArray(actual)) out.push(`${path}: список против карты`);
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const k of keys) {
      diff((expected as Record<string, unknown>)[k], (actual as Record<string, unknown>)[k], path ? `${path}.${k}` : k, out);
    }
    return out;
  }
  if (!Object.is(expected, actual)) out.push(`${path}: ${JSON.stringify(expected)} → ${JSON.stringify(actual)}`);
  return out;
}

const data = (state: GameState): Record<string, unknown> =>
  Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));

const wire = (state: GameState): Record<string, unknown> =>
  JSON.parse(JSON.stringify({ ...serializeGame(state), finance: serializeFinance() }));

const fakeLocalStorage = () => {
  const map = new Map<string, string>([['authToken', 'test-token']]);
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
};

const serve = (save: unknown) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      new Response(
        JSON.stringify(
          String(url).startsWith('/api/saves/')
            ? { ok: true, save: { id: 1, revision: 1, data: save }, working: { id: 1, revision: 1, data: save } }
            : { ok: true },
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
};

/** Два пути, которыми сейв попадает в игру. */
const LOADERS = {
  'обычная загрузка': async () => void (await S().loadGame()),
  '«Загрузить» из списка': async () => expect(await S().loadGameFromSave(1)).toEqual({ ok: true }),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('localStorage', fakeLocalStorage());
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  S().resetGame();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setTuningOverrides({});
  S().resetGame();
  vi.useRealTimers();
});

describe('полнота образца', () => {
  it('в образце есть каждое поле состояния — или оно в списке несохраняемых', () => {
    const covered = new Set([...Object.keys(fullGameState(NOW)), ...Object.keys(NOT_SAVED)]);
    expect(Object.keys(data(S())).filter((k) => !covered.has(k))).toEqual([]);
  });

  it('каждая секция образца отличается от начальной: иначе потерю не увидеть', () => {
    const initial = data(S());
    const same = Object.entries(fullGameState(NOW)).flatMap(([slice, value]) => {
      const base = initial[slice];
      if (typeof value !== 'object' || value === null || isDecimal(value)) {
        return diff(value, base, '').length === 0 ? [slice] : [];
      }
      return Object.entries(value)
        .filter(([k, v]) => diff(v, (base as Record<string, unknown>)[k], '').length === 0)
        .map(([k]) => `${slice}.${k}`);
    });
    // Числа зданий в каталоге нули у всех, кроме стоящих; остальное обязано отличаться.
    expect(same.filter((p) => !p.startsWith('buildings.')).sort()).toEqual([
      'ascension.requirements', // правила из констант, а не прогресс
      'demons.oracleRecommendationId', // совет Оракула пересчитывает первый шаг
      'demons.oracleRecommendationRoiSeconds',
      'demons.rentPaid', // аренда за шаг
      'expedition.kind', // единственное значение типа
      'grid.activeTransports', // живут один шаг
      'grid.highlightedBuildingId', // наводка мыши
      'grid.selectedBuildId', // рука после загрузки пуста (bigplan 77)
      'lastTick', // ставится на момент загрузки
      'stats.currentSessionStart', // начало сеанса — момент загрузки
    ].sort());
  });
});

describe.each(Object.entries(LOADERS))('%s', (_name, load) => {
  it('возвращает каждое поле, заполненное в партии', async () => {
    const saved = fullGameState(NOW);
    useGameStore.setState(saved);
    // Лимиты складов в сейве — следствие зданий и бонусов; настоящие считает игра.
    applyLoadedSave(wire(S()));
    const before = data(S());
    const lost = diff(saved, before, '').filter((d) => !/^resources\.\w+\.max:/.test(d));
    expect(lost.filter((d) => !isTemporary(d))).toEqual([]);

    const payload = wire(S());
    S().resetGame();
    serve(payload);
    await load();

    const after = data(S());
    expect(diff(before, after, '')).toEqual(['stats.sessionsCount: 13 → 14']);
    expect(diff(NOT_SAVED, Object.fromEntries(Object.keys(NOT_SAVED).map((k) => [k, after[k]])), '')).toEqual([]);
  });

  it('ничего не берёт из партии, открытой до загрузки', async () => {
    const payload = wire(S());
    S().resetGame();
    applyLoadedSave(payload);
    const clean = data(S());

    // Открыта другая, полностью заполненная партия.
    useGameStore.setState({ ...fullGameState(NOW), energyDemonRent: D(9) });
    serve(payload);
    await load();
    expect(diff(clean, data(S()), '')).toEqual([]);
  });
});

describe('правки администратора и финансы', () => {
  it('каталог зданий загруженной партии — с правками, а не из кода', () => {
    const payload = wire(S());
    const key = 'building.miner_mk1.costFactor';
    const fromCode = S().buildings.find((b) => b.id === 'miner_mk1')!.costFactor;
    setTuningOverrides({ [key]: fromCode + 0.05 });
    applyLoadedSave(payload);
    expect(S().buildings.find((b) => b.id === 'miner_mk1')!.costFactor).toBeCloseTo(fromCode + 0.05, 6);
  });

  it('вклад, кредиты и портфель возвращаются вместе с партией', () => {
    useFinanceStore.setState((f) => ({ bank: { ...f.bank, savingsBalance: '4321' } }));
    const payload = wire(S());
    S().resetGame();
    expect(useFinanceStore.getState().bank.savingsBalance).toBe('0');
    applyLoadedSave(payload);
    expect(useFinanceStore.getState().bank.savingsBalance).toBe('4321');
  });
});

describe('лимиты складов при загрузке', () => {
  /*
   * Загрузка считала склад без ёмкости артефактов и политики аккумуляторов, а тик — с ними:
   * всё, что лежало между двумя лимитами, при перезагрузке страницы исчезало.
   */
  it('те же, что считает шаг игры: бонус артефакта и политики не срезает накопленное', () => {
    const full = fullGameState(NOW);
    // Влияние — чтобы политику было чем содержать: на нуле первый же шаг её отключит (п. 165).
    useGameStore.setState({ artifacts: full.artifacts, politics: full.politics, currency: full.currency });
    S().tick(0.05);
    const max = S().resources.energy.max;
    expect(max.gt(1000)).toBe(true);
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: max.toString() } } },
      resources: { ...s.resources, energy: { ...s.resources.energy, amount: max } },
    }));
    const payload = wire(S());
    S().resetGame();
    applyLoadedSave(payload);
    expect(S().resources.energy.max.toString()).toBe(max.toString());
    expect(S().resources.energy.amount.toString()).toBe(max.toString());
  });
});

describe('связи внутри сейва', () => {
  it('открытая платформа, которой нет, закрывается, а её корабль свободен (п. 146)', () => {
    useGameStore.setState(fullGameState(NOW));
    const payload = wire(S()) as { galaxies: { platforms: unknown[] }; fleet: { ships: Record<string, unknown>[] } };
    payload.galaxies.platforms = [];
    payload.fleet.ships[0].homePost = undefined;
    applyLoadedSave(payload);
    expect(S().galaxies.activePlatformId).toBeUndefined();
    expect(S().fleet.ships[0].assignedTo).toBeUndefined();
    expect(S().fleet.ships[0].status).toBe('idle');
  });

  it('охранник пропавшего каравана встаёт на прежний пост, а если нет и поста — свободен (bigplan 73)', () => {
    const guardAfterLoad = (homePost: string) => {
      useGameStore.setState(fullGameState(NOW));
      const payload = wire(S()) as { fleet: { ships: Record<string, unknown>[] } };
      Object.assign(payload.fleet.ships[0], { assignedTo: 'caravan_gone', onCall: false, homePost });
      applyLoadedSave(payload);
      return S().fleet.ships[0];
    };
    expect(guardAfterLoad('main_base')).toMatchObject({ assignedTo: 'main_base', status: 'defending' });
    expect(guardAfterLoad('main_base').homePost).toBeUndefined();
    const free = guardAfterLoad('platform_gone');
    expect([free.assignedTo, free.homePost, free.status]).toEqual([undefined, undefined, 'idle']);
  });

  it('список принятых политик не портится, сколько раз ни загружай (п. 161)', () => {
    useGameStore.setState((s) => ({ stats: { ...s.stats, uniquePoliciesActivated: ['eco_friendly', 'war_economy'] } }));
    for (let i = 0; i < 3; i++) applyLoadedSave(wire(S()));
    expect(S().stats.uniquePoliciesActivated).toEqual(['eco_friendly', 'war_economy']);
  });

  it('испорченный список старого сейва восстанавливается по времени включения', () => {
    const payload = wire(S()) as Record<string, Record<string, unknown>> & { saveVersion: unknown };
    payload.saveVersion = 5 as never;
    payload.stats.uniquePoliciesActivated = ['[object Object]', '[object Object]', 'war_economy'];
    payload.politics.lastActivated = { eco_friendly: 5 };
    applyLoadedSave(payload);
    expect(S().stats.uniquePoliciesActivated).toEqual(['war_economy', 'eco_friendly']);
  });
});

describe('старые сейвы', () => {
  /** Сейв до gameSave.ts: без версии, без буферов, запасов жил и десятка секций. */
  const ancient = () => ({
    resources: { ore: { amount: '321', max: '1000' }, energy: { amount: '111', max: '500' } },
    buildings: [{ id: 'miner_mk1', count: 9 }],
    currency: { credits: '777', researchPoints: '5', influence: '6' },
    grid: { width: 18, height: 18, tiles: { '2,2': 'miner_mk1' }, deposits: { '2,2': 'ore' } },
    lastTick: NOW - 1000,
  });

  it('сейв без версии открывается со своим складом, зданиями и свежими запасами жил', () => {
    applyLoadedSave(ancient());
    expect(S().currency.credits.toNumber()).toBe(777);
    expect(S().resources.ore.amount.toNumber()).toBe(321);
    expect(S().resources.energy.amount.toNumber()).toBe(111);
    expect(S().buildings.find((b) => b.id === 'miner_mk1')!.count).toBe(1);
    expect(S().grid.tileLevels).toEqual({ '2,2': 1 });
    expect(Number(S().grid.depositReserves!['2,2'].left)).toBeGreaterThan(0);
    // Застроенная база пролог нового забега слышать не должна.
    expect(Object.keys(S().icarus.said).length).toBeGreaterThan(0);
    expect(() => S().tick(0.05)).not.toThrow();
  });

  it.each([0, 1, 2, 3, 4, 5])('сейв версии %i открывается, и следующий шаг идёт', (version) => {
    useGameStore.setState(fullGameState(NOW));
    const payload = { ...wire(S()), saveVersion: version };
    S().resetGame();
    applyLoadedSave(payload);
    expect(S().currency.credits.toString()).toBe(D('1.5e30').toString());
    expect(S().market.orders).toHaveLength(1);
    expect(() => S().tick(0.05)).not.toThrow();
  });

  it('кубиты и Quantum Net старого сейва не читаются, а партия открывается той же (п. 162)', () => {
    useGameStore.setState(fullGameState(NOW));
    const payload = wire(S()) as Record<string, Record<string, unknown>>;
    applyLoadedSave(payload);
    const without = data(S());

    applyLoadedSave({
      ...payload,
      meta: { ...payload.meta, qubits: '500' },
      quantumNet: { levels: { chrono_shift: 3, memory_preservation: 1 }, preservedBuildingId: 'smelter_mk1' },
    });
    expect(diff(without, data(S()), '')).toEqual([]);
    expect(wire(S())).not.toHaveProperty('quantumNet');
    expect(wire(S()).meta).not.toHaveProperty('qubits');
    expect(() => S().tick(0.05)).not.toThrow();
  });
});

describe('порченый сейв', () => {
  it.each<[string, unknown]>([
    ['пустой ответ', null],
    ['строка', 'сейв'],
    ['чужой JSON', { ok: true }],
  ])('%s — исключение, а партия остаётся прежней', (_name, raw) => {
    useGameStore.setState(fullGameState(NOW));
    const before = data(S());
    expect(() => applyLoadedSave(raw)).toThrow('SAVE_UNREADABLE');
    expect(diff(before, data(S()), '')).toEqual([]);
  });

  it('«Загрузить» сообщает об ошибке и не трогает открытую партию', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useGameStore.setState(fullGameState(NOW));
    const before = data(S());
    serve({ ok: true });
    expect((await S().loadGameFromSave(1)).ok).toBe(false);
    expect(diff(before, data(S()), '')).toEqual([]);
  });

  it('клетки и настройки зданий приходят в том виде, в каком их перебирают панели', () => {
    useGameStore.setState(fullGameState(NOW));
    const payload = wire(S()) as { grid: Record<string, Record<string, unknown>> };
    payload.grid.tiles['5,5'] = null;
    payload.grid.tileSettings = { '3,3': { mode: 'economy' }, '4,3': null };
    applyLoadedSave(payload);
    expect(Object.keys(S().grid.tiles)).not.toContain('5,5');
    expect(Object.keys(S().grid.tileSettings!)).toEqual(['3,3']);
    expect(S().grid.tileSettings!['3,3']).toMatchObject({ mode: 'economy', autoSell: [], rules: [] });
  });

  type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  it.each<[string, (save: Loose) => void]>([
    ['платформа без поля и боя', (s) => { delete s.galaxies.platforms[0].grid; delete s.galaxies.platforms[0].combat; }],
    ['null в работах на клетках', (s) => { s.grid.tileJobs = { '1,1': null, '4,4': 7 }; }],
    ['null вместо здания на клетке', (s) => { s.grid.tiles['5,5'] = null; }],
    ['настройки здания без списков', (s) => { s.grid.tileSettings = { '3,3': { mode: 'economy' }, '4,3': null }; }],
    ['счастье без списка причин', (s) => { s.culture.happiness = { current: 40 }; }],
    ['кредиты «NaN»', (s) => { s.currency.credits = 'NaN'; }],
    ['нет половины секций', (s) => { for (const k of ['politics', 'fleet', 'market', 'culture', 'maps', 'research']) delete s[k]; }],
    ['секции не того вида', (s) => { for (const k of ['politics', 'fleet', 'market', 'culture', 'quests', 'stats']) s[k] = 'мусор'; }],
  ])('%s — игра идёт дальше на обоих путях', async (_name, spoil) => {
    for (const load of Object.values(LOADERS)) {
      S().resetGame();
      useGameStore.setState(fullGameState(NOW));
      const payload = wire(S()) as Loose;
      spoil(payload);
      serve(payload);
      await load();
      // По секунде за шаг: медленные подсистемы (культура, редкие события) тоже обязаны пройти.
      expect(() => { for (let i = 0; i < 6; i++) S().tick(1); }).not.toThrow();
      expect(S().currency.credits.isNan()).toBe(false);
      expect(() => serializeGame(S())).not.toThrow();
    }
  });
});
