/**
 * Престиж нельзя жать бесконечно (сообщил Rustam).
 *
 * ЧТО БЫЛО СЛОМАНО
 * Престиж сбрасывал достижения, а их условия читают ПОЖИЗНЕННУЮ статистику (`stats`: убитые
 * враги, отражённые атаки), которую престиж не трогает. Через секунду после сброса игровой цикл
 * снова открывал «Первую кровь», «Убийцу демонов», «Непобедимого» и снова платил награду:
 * 6000 влияния = 6 QP сырого прогресса. Кнопка «Престиж» загоралась опять — без единой постройки.
 *
 * Здесь это воспроизводится ровно так, как в живом сейве: статистика боёв ветерана, престиж,
 * проверка достижений (то, что делает цикл раз в несколько секунд) и снова расчёт QP.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { availableScenarioSteps } from '../core/constants/scenario';
import { checkAchievements } from '../utils/achievementsHelpers';
import { MAP_DEFINITIONS } from '../core/constants/maps';
import { D } from '../core/math/format';

/** Ветеран: сотни отбитых атак и тысяча убитых врагов — как в сейве, где ловился баг. */
const veteranStats = () =>
  useGameStore.setState((s) => ({
    // «Непобедимый» считает атаки на платформы, а не волны базы (аудит 12.2026, п. 167).
    stats: { ...s.stats, enemiesKilled: 1084, attacksDefended: 129, platformDefenseStreak: 129 },
  }));

/** Прогресс забега, за который престиж честно платит, и пройденные шаги главы (ворота, Scens/19). */
const earnRun = () =>
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: s.currency.credits.add(D(5e6)) },
    // Только шаги первой главы: после престижа ворота второй держат QP на нуле — это и проверяется.
    scenario: { ...s.scenario, completedIds: availableScenarioSteps(0).map((step) => step.id) },
  }));

beforeEach(() => {
  useGameStore.getState().resetGame();
  useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 0, availableQuantumPoints: 0 } }));
});

describe('престиж без нового прогресса ничего не даёт', () => {
  it('после престижа достижения не открываются заново и QP = 0', () => {
    veteranStats();
    checkAchievements(useGameStore.getState());
    expect(useGameStore.getState().achievements.unlocked.invincible).toBeDefined();

    earnRun();
    expect(useGameStore.getState().calculatePrestigeGain()).toBeGreaterThan(0);
    useGameStore.getState().performPrestige();
    expect(useGameStore.getState().prestige.prestigeCount).toBe(1);

    // Ровно то, что делает игровой цикл после сброса.
    checkAchievements(useGameStore.getState());

    const state = useGameStore.getState();
    expect(state.achievements.unlocked.invincible).toBeDefined();
    expect(state.calculatePrestigeGain()).toBe(0);

    // Повторный клик ничего не меняет: ни счётчика, ни очков.
    const qpBefore = state.prestige.availableQuantumPoints;
    state.performPrestige();
    expect(useGameStore.getState().prestige.prestigeCount).toBe(1);
    expect(useGameStore.getState().prestige.availableQuantumPoints).toBe(qpBefore);
  });

  it('стартовые кредиты планеты не превращаются в QP', () => {
    const rich = [...MAP_DEFINITIONS].sort((a, b) => b.startingCredits - a.startingCredits)[0];
    expect(rich.startingCredits).toBeGreaterThanOrEqual(500_000);
    // Кредиты ровно те, что дала планета при перелёте.
    useGameStore.setState((s) => ({
      maps: { ...s.maps, currentMapId: rich.id as never },
      currency: { ...s.currency, credits: D(rich.startingCredits) },
    }));
    expect(useGameStore.getState().calculatePrestigeGain()).toBe(0);
  });
});

describe('прохождение карты засчитывается один раз', () => {
  it('на месте крушения (без записи о партии) повторный вызов не растит счётчик', () => {
    const state = useGameStore.getState();
    expect(state.maps.activeMapData).toBeNull();
    const mapId = state.maps.currentMapId!;

    state.completeMap();
    state.completeMap();
    state.completeMap();

    const progress = useGameStore.getState().maps.mapProgress[mapId];
    expect(progress?.completions).toBe(1);
    expect(useGameStore.getState().maps.activeMapData?.completedAt).toBeTruthy();
  });
});
