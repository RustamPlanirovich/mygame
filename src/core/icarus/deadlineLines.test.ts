/**
 * Реплики-дедлайны (Scens/19, этап 2): три минуты до волны и жила на исходе.
 *
 * Обе стороны: реплика звучит, когда порог пройден, и молчит, пока нет; волновая гаснет,
 * когда оборона уже стоит.
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { obsoleteLines, selectIcarusLine } from './icarus';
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

  it('выработанная жила — уже не предупреждение: здание разрушено, говорить не о чем', () => {
    expect(pickId(mined(0))).not.toBe('deposit_running_low');
  });
});
