/** Случайные события в настоящем шаге: счётчики и открытая технология (аудит 12.2026, п. 74). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { EVENT_CONFIGS } from '../core/constants/randomEvents';
import { TECHNOLOGIES } from '../core/constants/technologies';
import { chapterEvidencePrestige, maxEraForPrestige } from '../core/constants/chapters';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { RandomEventType, TechnologyId } from '../core/gameTypes';

const S = () => useGameStore.getState();

/** Случается ровно это событие: веса остальных — ноль. */
const offer = (type: RandomEventType) => {
  setTuningOverrides(
    Object.fromEntries(Object.keys(EVENT_CONFIGS).map((id) => [`events.${id}.weight`, id === type ? 5 : 0])),
  );
  useGameStore.setState((s) => ({ randomEvents: { ...s.randomEvents, eventsEnabled: true, nextEventAt: Date.now() - 1 } }));
  S().tick(0.05);
};
const happen = (type: RandomEventType) => {
  offer(type);
  expect(S().randomEvents.eventHistory[0]?.type).toBe(type);
};
const known = () => (Object.keys(S().research.technologies) as TechnologyId[]).filter((id) => S().research.technologies[id]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  S().resetGame();
});
afterEach(() => {
  setTuningOverrides({});
  S().resetGame();
  vi.useRealTimers();
});

describe('событие применяет шаг игры, и считать его должен он же', () => {
  it('цепная реакция засчитывается «Выжившему»', () => {
    happen('chain_reaction');
    expect(S().stats.chainReactionsSurvived).toBe(1);
    expect(S().stats.rareEventRewards).toBe(0);
  });

  it('открытие действительно открывает технологию — из этой главы, с изученными предпосылками', () => {
    const before = known();
    happen('synergy_discovery');
    const opened = known().filter((id) => !before.includes(id));
    expect(opened).toHaveLength(1);
    expect(TECHNOLOGIES[opened[0]].prerequisites.every((id) => before.includes(id))).toBe(true);
    // Чужая эра была бы «уликой» и перенесла бы игрока через главы.
    expect(chapterEvidencePrestige(S())).toBe(0);
    expect(S().stats.rareEventRewards).toBe(1);
  });

  it('эпоха изучена целиком — следующую событие не открывает', () => {
    const era = maxEraForPrestige(0);
    const mine = Object.values(TECHNOLOGIES).filter((tech) => tech.era <= era).map((tech) => tech.id);
    // Проверка чего-то стоит, только если в чужой эре есть технология с готовыми предпосылками.
    expect(Object.values(TECHNOLOGIES).some((tech) => tech.era > era && tech.prerequisites.every((id) => mine.includes(id)))).toBe(true);
    useGameStore.setState((s) => ({
      research: { ...s.research, technologies: Object.fromEntries(mine.map((id) => [id, true])) as typeof s.research.technologies },
    }));
    offer('synergy_discovery');
    expect(known().sort()).toEqual([...mine].sort());
  });

  it('«Журнал» хранит то же, что было в уведомлении: сколько дали и какую технологию открыли (bigplan 74)', () => {
    const said = () => S().galaxies.notifications.map((n) => n.message);
    happen('scientific_breakthrough');
    expect(S().randomEvents.eventHistory[0].details).toMatch(/Вы получили \d+ очк(о|а|ов) исследований\.$/);
    expect(said()).toContain(S().randomEvents.eventHistory[0].details);

    vi.advanceTimersByTime(1000);
    const before = known();
    happen('synergy_discovery');
    const [opened] = known().filter((id) => !before.includes(id));
    expect(S().randomEvents.eventHistory[0].details).toContain(`Это «${TECHNOLOGIES[opened].name}».`);
    expect(S().randomEvents.eventHistory).toHaveLength(2);
  });

  it('обычное событие в счётчики не идёт', () => {
    happen('resource_cache');
    // Вес в этом тесте занижен до редкого — поэтому смотрим на настоящий каталог.
    setTuningOverrides({});
    expect(EVENT_CONFIGS.resource_cache.weight).toBeGreaterThan(5);
    expect(S().stats.chainReactionsSurvived).toBe(0);
  });
});
