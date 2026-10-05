/**
 * Сигнал роста уровня культуры (AGENT_SCENARIO_IMPLEMENTATION, P1.2; bigplan 59).
 *
 * Уровень рос молча («TODO: notification»). Требования документа: одно уведомление на рост, не
 * на каждом тике; скачок через несколько уровней — тоже одно; после сохранения и загрузки
 * повтора нет. Клик ведёт в раздел культуры.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { deserializeGame, serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { cultureBuildingsUnlockedBetween, cultureLevelUpNotice } from '../core/systems/cultureLevelSignal';
import { CULTURE_BUILDINGS } from '../core/constants/cultureBuildings';
import { getCultureLevelByNumber } from '../core/constants/cultureLevels';

describe('cultureLevelUpNotice', () => {
  it('уровень не вырос — сообщения нет', () => {
    expect(cultureLevelUpNotice(3, 3)).toBeNull();
    expect(cultureLevelUpNotice(4, 2)).toBeNull();
  });

  it('рост — название уровня, ссылка на раздел культуры', () => {
    const notice = cultureLevelUpNotice(1, 2)!;
    expect(notice.title).toContain(getCultureLevelByNumber(2).name);
    expect(notice.section).toBe('culture');
  });

  it('скачок 1 → 4 — одно сообщение о четвёртом уровне со зданиями всех пройденных', () => {
    const notice = cultureLevelUpNotice(1, 4)!;
    expect(notice.title).toContain(getCultureLevelByNumber(4).name);
    const ids = cultureBuildingsUnlockedBetween(1, 4);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      expect(notice.message).toContain(CULTURE_BUILDINGS[id as keyof typeof CULTURE_BUILDINGS].name);
    }
  });
});

describe('на настоящем тике', () => {
  const S = () => useGameStore.getState();
  const cultureNotices = () => S().galaxies.notifications.filter((n) => n.section === 'culture');
  /** Культура копится в медленной фазе тика: прогоняем достаточно кадров, чтобы она наступила. */
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) S().tick(1 / 20);
  };

  beforeEach(() => {
    S().resetGame();
  });

  it('одно уведомление на скачок через уровни, и не на каждом тике', () => {
    // Культуры хватает на 4-й уровень, а записан 1-й — так выглядит скачок за одну фазу.
    useGameStore.setState((s) => ({ culture: { ...s.culture, culture: D(60_000), currentLevel: 1 } }));
    run(10);
    expect(S().culture.currentLevel).toBe(4);
    expect(cultureNotices()).toHaveLength(1);
    expect(cultureNotices()[0].title).toContain(getCultureLevelByNumber(4).name);
    run(10);
    expect(cultureNotices()).toHaveLength(1);
  });

  it('после сохранения и загрузки уведомление не повторяется, а ссылка сохраняется', () => {
    useGameStore.setState((s) => ({ culture: { ...s.culture, culture: D(15_000), currentLevel: 1 } }));
    run(10);
    expect(cultureNotices()).toHaveLength(1);

    const restored = deserializeGame(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(restored.culture?.currentLevel).toBe(3);
    expect(restored.galaxies?.notifications.filter((n) => n.section === 'culture')).toHaveLength(1);

    S().resetGame();
    useGameStore.setState({ culture: restored.culture!, galaxies: restored.galaxies! });
    run(10);
    expect(cultureNotices()).toHaveLength(1);
  });
});
