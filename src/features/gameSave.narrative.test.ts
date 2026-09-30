/**
 * Круговорот сейва для новых секций повествования (Scens/15).
 *
 * Проверяем ровно то, что ломается тихо: секция, добавленная в состояние, но забытая в
 * сериализации, работает всю сессию и исчезает при первой перезагрузке. Игрок увидел бы
 * пролог заново на развитой базе и потерял бы собранный журнал.
 *
 * Плюс главное свойство deserializeGame: она ТОТАЛЬНА — не бросает и не пишет undefined
 * ни на каком мусоре.
 */
import { describe, it, expect } from 'vitest';
import { serializeGame, deserializeGame } from './gameSave';
import { useGameStore } from './gameStore';

/** Сейв текущего состояния стора и обратно. */
function roundTrip() {
  const before = useGameStore.getState();
  const payload = JSON.parse(JSON.stringify(serializeGame(before)));
  return deserializeGame(payload);
}

/**
 * Секция сейва, которая обязана быть.
 *
 * deserializeGame ТОТАЛЬНА: у каждой секции есть fallback на INITIAL_*, undefined она не
 * пишет. Тип возврата этого не выражает, поэтому проверку делает helper — заодно
 * закрепляя саму инвариантность: секция, ставшая undefined, должна ронять тест здесь,
 * а не превращаться в «пролог заново» у игрока.
 */
function section<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`секция «${name}» потерялась при загрузке`);
  return value;
}

describe('голос ИКАРа переживает сохранение', () => {
  it('сказанные реплики, журнал, автор реплики и плотность возвращаются как были', () => {
    useGameStore.getState().resetGame();
    useGameStore.setState((s) => ({
      icarus: {
        said: { prologue_1: 1000, energy_balance: 2000 },
        log: [
          { id: 'prologue_1', text: '— Что произошло… где я?', at: 1000 },
          { id: 'trader_offer', text: 'Меняюсь один к одному.', at: 2000, speaker: 'Сельм' },
        ],
        archive: ['archive_manifest', 'archive_protocol'],
        verbosity: 'critical',
        lastSpokeAt: 2000,
      },
      npcTrader: { ...s.npcTrader },
    }));

    const restored = roundTrip();

    const icarus = section(restored.icarus, 'icarus');
    expect(icarus.said).toEqual({ prologue_1: 1000, energy_balance: 2000 });
    expect(icarus.archive).toEqual(['archive_manifest', 'archive_protocol']);
    expect(icarus.verbosity).toBe('critical');
    expect(icarus.log).toHaveLength(2);
    // Без автора сцена торговца после перезагрузки стала бы речью ИКАРа.
    expect(icarus.log[1].speaker).toBe('Сельм');
    expect(icarus.log[0].speaker).toBeUndefined();
  });

  it('неизвестная плотность речи молча становится умолчанием, а не ломает загрузку', () => {
    const restored = deserializeGame({ icarus: { verbosity: 'ОРАТЬ', said: 'мусор', log: 7 } });
    const icarus = section(restored.icarus, 'icarus');
    expect(icarus.verbosity).toBe('new');
    expect(icarus.said).toEqual({});
    expect(icarus.log).toEqual([]);
    expect(icarus.archive).toEqual([]);
  });
});

describe('торговец переживает сохранение', () => {
  it('встреча и сделки возвращаются', () => {
    useGameStore.getState().resetGame();
    useGameStore.setState({
      npcTrader: {
        met: true,
        firstDealDone: true,
        wants: 'oil',
        deals: [
          { id: 'deal_0', gives: 'titanium', givesAmount: 120, wants: 'oil', wantsAmount: 700 },
        ],
        refreshAt: 5000,
        demand: { steel: 120, glass: 0 },
      },
    });

    const restored = roundTrip();

    const trader = section(restored.npcTrader, 'npcTrader');
    expect(trader.met).toBe(true);
    expect(trader.firstDealDone).toBe(true);
    expect(trader.deals).toHaveLength(1);
    expect(trader.deals[0].gives).toBe('titanium');
    expect(trader.deals[0].wantsAmount).toBe(700);
    // Остаток спроса на кредиты (Scens/17, §4.2) — и нулевой остаток тоже: он значит «уже выкуплено».
    expect(trader.demand).toEqual({ steel: 120, glass: 0 });
  });

  it('сейв до сбыта за кредиты: знакомому торговцу — свежий спрос, незнакомому — никакого', () => {
    const met = section(deserializeGame({ npcTrader: { met: true, firstDealDone: true } }).npcTrader, 'npcTrader');
    expect(met.demand.steel).toBeGreaterThan(0);
    const stranger = section(deserializeGame({ npcTrader: { met: false } }).npcTrader, 'npcTrader');
    expect(stranger.demand).toEqual({});
  });

  it('непокупаемая сделка из битого сейва отбрасывается, а не мусорит панель', () => {
    const restored = deserializeGame({
      npcTrader: {
        met: true,
        deals: [
          { id: 'ok', gives: 'titanium', givesAmount: 10, wants: 'oil', wantsAmount: 10 },
          { id: 'нет объёма', gives: 'titanium', givesAmount: 0, wants: 'oil', wantsAmount: 10 },
          { gives: 'titanium', givesAmount: 10, wants: 'oil', wantsAmount: 10 },
          'вообще не сделка',
        ],
      },
    });

    expect(section(restored.npcTrader, 'npcTrader').deals.map((d) => d.id)).toEqual(['ok']);
  });

  it('сейв без секций повествования грузится в умолчания', () => {
    const restored = deserializeGame({ saveVersion: 3 });
    expect(section(restored.npcTrader, 'npcTrader').met).toBe(false);
    expect(section(restored.npcTrader, 'npcTrader').deals).toEqual([]);
    expect(section(restored.icarus, 'icarus').archive).toEqual([]);
  });
});

describe('культура в сейве (bigplan 52)', () => {
  it('наука и сводные эффекты старого сейва отбрасываются, культура остаётся', () => {
    useGameStore.getState().resetGame();
    const payload = JSON.parse(JSON.stringify(serializeGame(useGameStore.getState())));
    payload.culture = {
      ...payload.culture,
      culture: '1234',
      currentLevel: 3,
      science: '999',
      sciencePerSecond: '5',
      totalScienceProduced: '999',
      aggregatedEffects: { globalProductivity: 7, buildingCost: 0.5 },
    };
    const culture = section(deserializeGame(payload).culture, 'culture');
    expect(culture.culture.toString()).toBe('1234');
    expect(culture.currentLevel).toBe(3);
    expect('science' in culture).toBe(false);
    expect('aggregatedEffects' in culture).toBe(false);
  });
});

