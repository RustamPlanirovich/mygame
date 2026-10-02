/**
 * Видимость эр в дереве технологий.
 *
 * Случай, с которого всё началось: глава 5 (потолок — 6-я эра), в 3-й эре не изучена только
 * «Автоматизация производства». Каталог на платформе писал «нужна технология „Защитные
 * системы“», а 4-й эры в дереве не было — игрок решил, что до неё нужен престиж.
 */

import { describe, expect, it } from 'vitest';
import { TECHNOLOGIES, getTechnologiesByEra } from '../constants/technologies';
import type { TechnologyId } from '../gameTypes';
import { nearestEntry, techTreeEras } from './techTreeEras';

const researchedOf = (ids: TechnologyId[]) => Object.fromEntries(ids.map((id) => [id, true]));

/** Всё из эр 1–3, кроме «Автоматизации», — как в сейве, где нашли ошибку. */
const ALL_BUT_AUTOMATION = researchedOf(
  Object.values(TECHNOLOGIES)
    .filter((tech) => tech.era <= 3 && tech.id !== 'automation')
    .map((tech) => tech.id),
);

const eraOf = (eras: ReturnType<typeof techTreeEras>, era: number) => eras.find((e) => e.era === era);

describe('techTreeEras', () => {
  it('показывает все эры до потолка главы и ни одной выше', () => {
    const eras = techTreeEras(6, { basic_mining: true });
    expect(eras.map((e) => e.era)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('эра технологии, которую называет каталог, видна, пока до неё не дошли', () => {
    const military = eraOf(techTreeEras(6, ALL_BUT_AUTOMATION), TECHNOLOGIES.defense_systems.era);
    expect(military).toBeDefined();
    expect(military!.techs.map((t) => t.id)).toContain('defense_systems');
    expect(military!.open).toBe(false);
    expect(military!.opensAfter).toEqual(['automation']);
  });

  it('эра наступает, когда изучен вход в неё, и подсказка «откроется после» пропадает', () => {
    const eras = techTreeEras(6, { ...ALL_BUT_AUTOMATION, automation: true });
    expect(eraOf(eras, 4)).toMatchObject({ open: true, opensAfter: [] });
    expect(eraOf(eras, 3)).toMatchObject({ open: true, done: 5 });
  });

  it('у каждой ненаступившей эры есть подсказка, и ведёт она в более раннюю эру', () => {
    // Свежая игра: ненаступивших эр больше всего. Пустая подсказка — это та же закрытая дверь
    // без таблички, а подсказка на ту же или более позднюю эру — путь, по которому не пройти.
    const eras = techTreeEras(9, { basic_mining: true });
    const future = eras.filter((e) => !e.open);
    expect(future.length).toBeGreaterThan(0);
    for (const e of future) {
      expect(e.opensAfter.length, `эра ${e.era}`).toBeGreaterThan(0);
      for (const id of e.opensAfter) expect(TECHNOLOGIES[id].era, `эра ${e.era} → ${id}`).toBeLessThan(e.era);
    }
  });

  it('подсказка не зависит от порядка технологий в данных', () => {
    // В обратном порядке первыми идут технологии, которым тоже не хватает одной предпосылки, —
    // но из той же эры, а её не изучить, пока эра не наступила.
    const reversed = [...getTechnologiesByEra(4)].reverse();
    expect(nearestEntry(4, reversed, ALL_BUT_AUTOMATION)).toEqual(['automation']);
  });

  it('первая эра и эры с изученными технологиями наступили', () => {
    const eras = techTreeEras(9, {});
    expect(eraOf(eras, 1)!.open).toBe(true);
    expect(eraOf(techTreeEras(9, { automation: true }), 3)!.open).toBe(true);
  });
});
