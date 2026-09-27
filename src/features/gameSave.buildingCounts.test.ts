/**
 * Миграция v4: счётчики зданий пересчитываются по реально стоящим зданиям.
 *
 * Проверяем ровно то, из-за чего миграция появилась: игрок ушёл с Тренировочной Площадки
 * на «Бесплодную Луну», поле стёрлось, а счётчики остались — и Малый Конденсатор стал
 * стоить больше, чем весь лимит энергии, который он же и поднимает.
 */
import { describe, it, expect } from 'vitest';
import { migrateSave, SAVE_VERSION } from './gameSave';

const save = (over: Record<string, unknown>) => ({
  saveVersion: 3,
  buildings: [
    { id: 'battery_mk1', count: 21 },
    { id: 'generator_mk1', count: 9 },
  ],
  ...over,
});

const countOf = (out: any, id: string) =>
  (out.buildings as any[]).find((b) => b.id === id)?.count;

describe('миграция сейва v3 -> v4: счётчики зданий', () => {
  it('счётчик становится равен числу зданий на поле', () => {
    const out = migrateSave(
      save({ grid: { tiles: { '1,1': 'battery_mk1', '2,2': 'generator_mk1', '3,3': 'generator_mk1' } } }),
    );

    expect(countOf(out, 'battery_mk1')).toBe(1);
    expect(countOf(out, 'generator_mk1')).toBe(2);
    expect(out.saveVersion).toBe(SAVE_VERSION);
  });

  it('здания, которых на поле не осталось, обнуляются — цена возвращается к базовой', () => {
    const out = migrateSave(save({ grid: { tiles: { '2,2': 'generator_mk1' } } }));
    expect(countOf(out, 'battery_mk1')).toBe(0);
  });

  it('здания на орбитальных платформах считаются наравне с базой', () => {
    const out = migrateSave(
      save({
        grid: { tiles: { '1,1': 'battery_mk1' } },
        galaxies: {
          platforms: [
            { id: 'p1', grid: { tiles: { '0,0': 'battery_mk1', '0,1': 'generator_mk1' } } },
          ],
        },
      }),
    );

    expect(countOf(out, 'battery_mk1')).toBe(2);
    expect(countOf(out, 'generator_mk1')).toBe(1);
  });

  it('без единой клетки счётчики не трогаем: доказательств раздутия нет', () => {
    const out = migrateSave(save({ grid: { tiles: {} } }));
    expect(countOf(out, 'battery_mk1')).toBe(21);
    expect(out.saveVersion).toBe(SAVE_VERSION);
  });

  it('битый сейв без списка зданий не роняет миграцию', () => {
    const out = migrateSave({ saveVersion: 3, buildings: 'мусор', grid: { tiles: { '1,1': 'battery_mk1' } } });
    expect(out.saveVersion).toBe(SAVE_VERSION);
  });
});
