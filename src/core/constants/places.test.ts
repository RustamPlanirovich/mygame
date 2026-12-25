import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { useGameStore } from '../../features/gameStore';
import { openPlaces, PLACES } from './places';
import { SECTION_LABEL } from './sectionLabels';

const gameAt = (prestige: number): GameState => {
  const state = useGameStore.getState();
  return { ...state, prestige: { ...state.prestige, prestigeCount: prestige } };
};
const open = (prestige: number) => openPlaces(gameAt(prestige), prestige).map((p) => p.id);

describe('места игры для поиска и справки (bigplan 77)', () => {
  it('id уникальны, у каждого места есть имя, дорога и слова, которыми о нём спросят', () => {
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
    for (const place of PLACES) {
      expect(place.title && place.path && place.asks, place.id).toBeTruthy();
    }
  });

  it('дорога начинается с того, что подписано на экране: раздела, окна или «Склада»', () => {
    const known = new Set([...Object.values(SECTION_LABEL), 'Склад', 'Профиль', 'Сохранения']);
    for (const { id, path } of PLACES) expect(known.has(path.split(' → ')[0]), `${id}: ${path}`).toBe(true);
  });

  it('место из закрытой главы не предлагается', () => {
    expect(open(0)).toContain('sound');
    expect(open(0)).not.toContain('contracts');
    expect(open(1)).toContain('contracts');
    // Раздел открыт, а планет до пятой главы нет.
    expect(open(1)).toContain('restart');
    expect(open(1)).not.toContain('planet');
    expect(open(4)).toContain('planet');
    // Брокера нет, пока нет рынка.
    expect(open(0)).not.toContain('demon-smart_broker');
  });
});
