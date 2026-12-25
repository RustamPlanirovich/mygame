/**
 * Строка ИКАРа держит тревогу целиком, пока причина не ушла (bigplan 73): совет при нуле энергии обрывался на
 * «Накопитель пуст. Здани…», а предупреждение перед волной уезжало из-под следующей реплики.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { useGameStore } from '../../features/gameStore';
import { icarusLineLink } from '../../features/icarusLinks';
import { spokenBy, standingEntry } from './icarus';
import { ICARUS_LINES, PROLOGUE_LINES } from './lines';

const S = () => useGameStore.getState();
const patch = (p: Partial<GameState>) => useGameStore.setState(p);
const log = (...ids: string[]) => ids.map((id, i) => ({ id, text: id, at: i + 1 }));
const idOf = (...ids: string[]) => standingEntry(log(...ids), S())?.id ?? null;

const energy = (amount: number, production: number) =>
  patch({ resources: { ...S().resources, energy: { ...S().resources.energy, amount: D(amount), max: D(500), production: D(production) } } });

beforeEach(() => {
  S().resetGame();
  patch({ grid: { ...S().grid, tiles: { '1,1': 'ore_miner_mk1' } } });
});

describe('строка ИКАРа', () => {
  it('держит тревогу и под более новой репликой, пока причина не ушла', () => {
    energy(0, -2);
    expect(idOf('energy_starving')).toBe('energy_starving');
    expect(idOf('energy_starving', 'quests_ready', 'research_points')).toBe('energy_starving');
    energy(0, 3);
    expect(idOf('energy_starving', 'quests_ready')).toBeNull();
    energy(400, -2);
    expect(idOf('energy_starving')).toBeNull();
  });

  it('из двух тревог показывает последнюю, чья причина в силе', () => {
    energy(0, -2);
    patch({ combat: { ...S().combat, baseHp: D(20), baseMaxHp: D(100) } });
    expect(idOf('energy_starving', 'base_under_fire')).toBe('base_under_fire');
    patch({ combat: { ...S().combat, baseHp: D(100) } });
    expect(idOf('energy_starving', 'base_under_fire')).toBe('energy_starving');
  });

  it('обычную реплику не раскрывает, а знакомство — раскрывает', () => {
    energy(400, 2);
    expect(idOf('quests_ready')).toBeNull();
    expect(idOf('prologue_1', 'prologue_2')).toBe('prologue_2');
    expect(idOf('prologue_8', 'quests_ready')).toBeNull();
    // Просьбу пролога выполнили — раскрытой ей держаться незачем.
    const asked = PROLOGUE_LINES.find((line) => line.settled) as Required<(typeof PROLOGUE_LINES)[number]>;
    const settled = vi.spyOn(asked, 'settled');
    settled.mockReturnValue(false);
    expect(idOf(asked.id)).toBe(asked.id);
    settled.mockReturnValue(true);
    expect(idOf(asked.id)).toBeNull();
    settled.mockRestore();
    expect(standingEntry([], S())).toBeNull();
  });

  it('у каждой тревоги есть кнопка: раскрытая реплика без дороги — только место на карте', () => {
    const alarms = ICARUS_LINES.filter((line) => line.alarm);
    expect(alarms.length).toBeGreaterThanOrEqual(5);
    expect(alarms.filter((line) => !icarusLineLink(line.id)).map((line) => line.id)).toEqual([]);
  });
});

describe('автор реплики', () => {
  it('слова носителя не приписаны ИКАРу', () => {
    expect(spokenBy({ text: '— Кто здесь?' })).toEqual({ name: 'Вы', text: 'Кто здесь?' });
    expect(spokenBy({ text: 'Запуск протоколов.' }).name).toBe('ИКАР');
    expect(spokenBy({ text: 'Есть сталь?', speaker: 'Торговец' }).name).toBe('Торговец');
  });
});
