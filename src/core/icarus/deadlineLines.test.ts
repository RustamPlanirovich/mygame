/**
 * Реплики-дедлайны (Scens/19, этап 2): три минуты до волны и жила на исходе.
 *
 * Обе стороны: реплика звучит, когда порог пройден, и молчит, пока нет; волновая гаснет,
 * когда оборона уже стоит.
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { freshSubjects, obsoleteLines, rearmedKeys, saidKeys, selectIcarusLine } from './icarus';
import { DEPOSIT_LOW_RATIO, PROLOGUE_LINES } from './lines';

const prologueDone = Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1]));
const NOW = 1_000_000;

function stateWith(overrides: Record<string, unknown> = {}): GameState {
  const base = {
    grid: { tiles: {}, deposits: {}, depositReserves: {} },
    resources: { energy: { amount: D(500), max: D(500), production: D(0) } },
    currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
    research: { technologies: { basic_mining: true }, levels: {} },
    combat: { enemies: [], baseHp: D(100), baseMaxHp: D(100), shieldMaxHp: D(0), nextWaveAt: 0, waveEndsAt: 0 },
    stats: { attacksDefended: 0, contractsCompleted: 0 },
    prestige: { prestigeCount: 1 },
    politics: { activePolicies: [] },
    scenario: { completedIds: [], unlockedAll: true },
  };
  return { ...base, ...overrides } as unknown as GameState;
}

const pickId = (state: GameState) =>
  selectIcarusLine({ state, said: prologueDone, nowMs: NOW, verbosity: 'all', lastSpokeAt: 0 })?.line.id;

describe('три минуты до волны', () => {
  const combat = (secondsToWave: number) => ({
    enemies: [], baseHp: D(100), baseMaxHp: D(100), shieldMaxHp: D(0),
    nextWaveAt: Date.now() + secondsToWave * 1000, waveEndsAt: 0,
  });

  it('за четыре минуты молчит, за три — говорит', () => {
    expect(pickId(stateWith({ combat: combat(240) }))).not.toBe('wave_in_three_minutes');
    expect(pickId(stateWith({ combat: combat(170) }))).toBe('wave_in_three_minutes');
  });

  it('турель уже стоит — реплика гаснет молча', () => {
    const state = stateWith({ combat: combat(170), grid: { tiles: { '1,1': 'turret_mk1' }, deposits: {}, depositReserves: {} } });
    expect(obsoleteLines(state, prologueDone).map((l) => l.id)).toContain('wave_in_three_minutes');
  });
});

describe('жила на исходе', () => {
  const mined = (ratio: number) =>
    stateWith({
      grid: {
        tiles: { '3,3': 'miner_mk1' },
        deposits: { '3,3': 'ore' },
        depositReserves: { '3,3': { left: String(1000 * ratio), total: '1000' } },
      },
    });

  it('выше порога молчит, ниже — называет жилу и остаток', () => {
    expect(pickId(mined(DEPOSIT_LOW_RATIO + 0.1))).not.toBe('deposit_running_low');
    const state = mined(DEPOSIT_LOW_RATIO - 0.05);
    const picked = selectIcarusLine({ state, said: prologueDone, nowMs: NOW, verbosity: 'all', lastSpokeAt: 0 });
    expect(picked?.line.id).toBe('deposit_running_low');
    expect(picked!.line.dynamicText!(state)).toContain('10 %');
  });

  describe('о каждой клетке — один раз и поимённо (bigplan 73)', () => {
    const cells = (...low: string[]) =>
      stateWith({
        grid: {
          tiles: Object.fromEntries(['3,3', '4,7', '9,1'].map((key) => [key, 'miner_mk1'])),
          deposits: { '3,3': 'ore', '4,7': 'ore', '9,1': 'ore' },
          depositReserves: Object.fromEntries(
            ['3,3', '4,7', '9,1'].map((key) => [key, { left: low.includes(key) ? '100' : '900', total: '1000' }]),
          ),
        },
      });
    const HOUR = 3_600_000;
    const pick = (state: GameState, said: Record<string, number>, nowMs: number) =>
      selectIcarusLine({ state, said: { ...prologueDone, ...said }, nowMs, verbosity: 'all', lastSpokeAt: 0 })?.line;
    const speak = (state: GameState, said: Record<string, number>, nowMs: number) => {
      const line = pick(state, said, nowMs)!;
      expect(line.id).toBe('deposit_running_low');
      const fresh = freshSubjects(line, state, said);
      return { fresh, text: line.dynamicText!(state, fresh), said: { ...said, ...Object.fromEntries(saidKeys(line, fresh).map((k) => [k, nowMs])) } };
    };

    it('назвал клетку — больше о ней молчит, хоть через час', () => {
      const first = speak(cells('3,3'), {}, NOW);
      expect(first.fresh).toEqual(['3,3']);
      expect(pick(cells('3,3'), first.said, NOW + 5 * HOUR)?.id).not.toBe('deposit_running_low');
    });

    it('кончается соседняя — говорит о ней одной', () => {
      const first = speak(cells('3,3'), {}, NOW);
      const second = speak(cells('3,3', '4,7'), first.said, NOW + HOUR);
      expect(second.fresh).toEqual(['4,7']);
      expect(second.text).toMatch(/^Жила на исходе/);
    });

    it('сразу несколько — одной репликой', () => {
      const { text, said } = speak(cells('3,3', '4,7', '9,1'), {}, NOW);
      expect(text).toMatch(/^Жилы на исходе: ([^;]+ — 10 %; ){2}[^;]+ — 10 %\./);
      // Координат игрок нигде не видит — место показывает кнопка (bigplan 77).
      expect(text).not.toMatch(/клетка|\d,/);
      expect(pick(cells('3,3', '4,7', '9,1'), said, NOW + HOUR)?.id).not.toBe('deposit_running_low');
    });
  });

  it('выработанная жила — уже не предупреждение: здание разрушено, говорить не о чем', () => {
    expect(pickId(mined(0))).not.toBe('deposit_running_low');
  });
});

describe('«прочность падает» — раз за беду, а не на каждой волне (bigplan 73)', () => {
  const MIN = 60_000;
  const battle = (hull: number, hullLost: number) =>
    stateWith({
      combat: {
        enemies: [{}], baseHp: D(hull), baseMaxHp: D(100), shieldMaxHp: D(0),
        wave: { power: 1, hullLost, soft: false }, nextWaveAt: 0, waveEndsAt: 0,
      },
      // Первые волны позади: реплики про самую первую не мешают.
      stats: { attacksDefended: 9, contractsCompleted: 0 },
    });
  const id = (state: GameState, said: Record<string, number>, nowMs: number) =>
    selectIcarusLine({ state, said: { ...prologueDone, ...said }, nowMs, verbosity: 'all', lastSpokeAt: 0 })?.line.id;

  it('корпус просел от прошлой волны, а эта ещё ничего не задела — молчит', () => {
    expect(id(battle(50, 0), {}, NOW)).not.toBe('base_under_fire');
    expect(id(battle(50, 20), {}, NOW)).toBe('base_under_fire');
  });

  it('та же беда через час — молчит; починились и снова пробиты — говорит, но не раньше четверти часа', () => {
    const said: Record<string, number> = { base_under_fire: NOW };
    expect(id(battle(40, 30), said, NOW + 60 * MIN)).not.toBe('base_under_fire');
    const healed = rearmedKeys(battle(95, 0), said);
    expect(healed).toEqual(['base_under_fire:rearm']);
    const again = { ...said, [healed[0]]: NOW + 2 * MIN };
    expect(id(battle(40, 30), again, NOW + 5 * MIN)).not.toBe('base_under_fire');
    expect(id(battle(40, 30), again, NOW + 16 * MIN)).toBe('base_under_fire');
  });
});
