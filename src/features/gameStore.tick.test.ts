/**
 * Тик не должен пересоздавать то, что не менялось (bigplan.md, пункт 22).
 *
 * Это не косметика и не микрооптимизация. Zustand будит подписчика при смене ССЫЛКИ, а
 * тик выполняется 20 раз в секунду: срез, который пересобирается впустую, перерисовывает
 * свою панель 20 раз в секунду на пустом месте. Раньше так вели себя загрязнение,
 * культура, случайные события, мегаструктуры, meta и логистика — все сразу.
 *
 * Тест закрепляет ровно это свойство: на базе, где ничего не происходит, ссылки стоят.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';

const FRAME = 1 / 20;

beforeEach(() => {
  useGameStore.getState().resetGame();
});

/** Прогнать N кадров игрового цикла. */
function run(seconds: number) {
  const frames = Math.round(seconds / FRAME);
  for (let i = 0; i < frames; i++) useGameStore.getState().tick(FRAME);
}

describe('стабильность ссылок в тике', () => {
  it('на старте один кадр не подменяет срезы, которым нечего менять', () => {
    // Первый кадр может отработать фазу расписания — пропускаем его.
    useGameStore.getState().tick(FRAME);
    const before = useGameStore.getState();

    useGameStore.getState().tick(FRAME);
    const after = useGameStore.getState();

    expect(after.pollution).toBe(before.pollution);
    expect(after.culture).toBe(before.culture);
    expect(after.randomEvents).toBe(before.randomEvents);
    expect(after.megastructures).toBe(before.megastructures);
    expect(after.intergalacticLogistics).toBe(before.intergalacticLogistics);
    expect(after.fleet).toBe(before.fleet);
    expect(after.quests).toBe(before.quests);
    expect(after.scenario).toBe(before.scenario);
  });

  it('за 5 секунд редкие подсистемы меняют ссылку СИЛЬНО реже, чем идут кадры', () => {
    run(1); // разогрев: пусть фазы расписания разойдутся

    let pollutionChanges = 0;
    let cultureChanges = 0;
    let logisticsChanges = 0;

    let prev = useGameStore.getState();
    const frames = Math.round(5 / FRAME);
    for (let i = 0; i < frames; i++) {
      useGameStore.getState().tick(FRAME);
      const next = useGameStore.getState();
      if (next.pollution !== prev.pollution) pollutionChanges++;
      if (next.culture !== prev.culture) cultureChanges++;
      if (next.intergalacticLogistics !== prev.intergalacticLogistics) logisticsChanges++;
      prev = next;
    }

    // 100 кадров за 5 секунд. Раньше каждый из этих срезов менялся все 100 раз.
    expect(pollutionChanges).toBeLessThanOrEqual(6);
    expect(cultureChanges).toBeLessThanOrEqual(4);
    // Караванов нет вовсе — ссылка не должна меняться НИ РАЗУ.
    expect(logisticsChanges).toBe(0);
  });

  /** Бой, демоны, галактики, счётчики престижа и запасы жил — аудит 12.2026, п. 173. */
  const quiet = () => {
    const s = useGameStore.getState();
    return {
      combat: s.combat,
      demons: s.demons,
      galaxies: s.galaxies,
      meta: s.meta,
      depositReserves: s.grid.depositReserves,
    };
  };
  const changed = (before: ReturnType<typeof quiet>) => {
    const after = quiet();
    return (Object.keys(before) as Array<keyof typeof before>).filter((k) => before[k] !== after[k]);
  };

  it('в тишине бой, демоны, галактики и запасы жил остаются прежними объектами (п. 173)', () => {
    run(1);
    const before = quiet();
    run(5);
    expect(changed(before)).toEqual([]);
  });

  it('меняется ровно тот срез, в котором что-то произошло (п. 173)', () => {
    run(1);

    // Демон включён, и на аренду хватает: первый оплаченный шаг ставит отметку «оплачено».
    useGameStore.setState((s) => {
      const base = getBasePos(s.grid);
      return {
        demons: { ...s.demons, active: { ...s.demons.active, overclocker: true } },
        grid: { ...s.grid, buffers: { ...s.grid.buffers, [`${base.x},${base.y}`]: { energy: '100000' } } },
      };
    });
    let before = quiet();
    useGameStore.getState().tick(FRAME);
    expect(useGameStore.getState().demons.rentPaid.overclocker).toBe(true);
    expect(changed(before)).toEqual(['demons']);

    // Оплачен и дальше — снова прежний объект.
    before = quiet();
    useGameStore.getState().tick(FRAME);
    expect(changed(before)).toEqual([]);

    // База ранена и чинится сама: здоровье идёт — бой обязан обновляться.
    useGameStore.setState((s) => ({ combat: { ...s.combat, baseHp: s.combat.baseMaxHp.div(2), lastDamageAt: 0 } }));
    // Второй шаг лечения, а не первый: на первом меняется и скорость починки, на втором — только здоровье.
    useGameStore.getState().tick(FRAME);
    before = quiet();
    useGameStore.getState().tick(FRAME);
    expect(changed(before)).toEqual(['combat']);
    expect(useGameStore.getState().combat.baseHp.gt(before.combat.baseHp)).toBe(true);
  });

  it('пока идёт волна, бой меняется каждый шаг, и ещё раз — когда она кончилась (п. 173)', () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    try {
      const step = () => {
        vi.setSystemTime(Date.now() + 50);
        const before = useGameStore.getState().combat;
        useGameStore.getState().tick(FRAME);
        return useGameStore.getState().combat !== before;
      };
      step();
      step();
      expect(step()).toBe(false);

      // Волна без врагов: числа боя не меняются вовсе, но плашка атаки ведёт по нему отсчёт.
      const endsAt = Date.now() + 1000;
      useGameStore.setState((s) => ({
        combat: { ...s.combat, waveEndsAt: endsAt, nextSpawnAt: endsAt + 60_000, nextWaveAt: endsAt + 600_000 },
      }));
      while (Date.now() + 50 < endsAt) expect(step()).toBe(true);
      expect(step()).toBe(true); // шаг, на котором волна кончилась: плашка снимается
      expect(Date.now()).toBeGreaterThanOrEqual(endsAt);
      step();
      expect(step()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('уведомление меняет галактики, а пустой список платформ остаётся прежним (п. 173)', () => {
    run(1);
    // Волна на базе без обороны — единственный повод для уведомления в этой партии.
    useGameStore.setState((s) => ({ combat: { ...s.combat, nextWaveAt: 1 } }));
    const before = useGameStore.getState().galaxies;
    useGameStore.getState().tick(FRAME);
    const noticed = useGameStore.getState().galaxies;
    expect(noticed.notifications.length).toBe(before.notifications.length + 1);
    expect(noticed.platforms).toBe(before.platforms);
  });

  it('лимиты складов считаются не каждым шагом, а когда изменились (аудит 12.2026, п. 79)', () => {
    useGameStore.getState().tick(FRAME);
    const max = () => useGameStore.getState().resources.ore.max;
    const before = max();
    run(1);
    // Тот же объект — таблица не пересчитывалась ни разу за двадцать шагов.
    expect(max()).toBe(before);

    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { ...s.grid.tiles, '1,1': 'warehouse_mk1' } } }));
    useGameStore.getState().tick(FRAME);
    const built = max();
    expect(built.gt(before)).toBe(true);

    useGameStore.setState((s) => ({ grid: { ...s.grid, tileLevels: { ...s.grid.tileLevels, '1,1': 3 } } }));
    useGameStore.getState().tick(FRAME);
    expect(max().gt(built)).toBe(true);
  });

  it('сетка и ресурсы продолжают обновляться каждый кадр', () => {
    // Обратная проверка: экономия не должна незаметно заморозить саму симуляцию.
    const before = useGameStore.getState();
    useGameStore.getState().tick(FRAME);
    const after = useGameStore.getState();

    expect(after.lastTick).toBeGreaterThanOrEqual(before.lastTick);
    expect(after.resources).not.toBe(before.resources);
  });
});
