/**
 * КАКИЕ ЭРЫ ПОКАЗЫВАЕТ ДЕРЕВО ТЕХНОЛОГИЙ.
 *
 * Потолок задаёт глава (chapters.ts, maxEra): эры старше него не показываются вовсе. Внутри
 * потолка видны ВСЕ эры — сворачивается только та, что ещё не наступила, и в шапке у неё
 * написано, после чего она откроется.
 *
 * Почему не прятать будущую эру целиком. Так было с 1 октября (коммит 5698fe4, стили
 * интерфейса): эра показывалась, только если в ней что-то изучено, или на что-то в ней хватает
 * очков, или изучена вся предыдущая. А каталог стройки, карта галактик, чертежи и планы при этом
 * называли технологии из этих эр: на платформе — «Защитная турель: нужна технология „Защитные
 * системы“», а в дереве не было 4-й эры вообще, и игрок решил, что до неё нужен престиж. Ровно
 * этого «подсказка ведёт в пустоту» и избегает потолок главы — новое правило вернуло это внутри
 * потолка. Вдобавок эра появлялась и исчезала вместе с запасом очков: потратил RP на другое —
 * эра пропала.
 *
 * Поэтому «наступила ли эра» не зависит от очков: только от того, что изучено.
 */

import { TECHNOLOGIES, getTechnologiesByEra } from '../constants/technologies';
import type { Technology, TechnologyId } from '../gameTypes';

export interface TechTreeEra {
  era: number;
  techs: Technology[];
  /** Сколько технологий эры изучено. */
  done: number;
  /**
   * Эра наступила: это первая эра, в ней что-то изучено или у какой-то её технологии изучены
   * все предпосылки. Ненаступившая эра видна, но по умолчанию свёрнута.
   */
  open: boolean;
  /**
   * Для ненаступившей эры — ближайший вход в неё: неизученные предпосылки той её технологии,
   * которой не хватает меньше всего. Эра наступит, когда они будут изучены. У наступившей — пусто.
   */
  opensAfter: TechnologyId[];
}

type Researched = Partial<Record<TechnologyId, boolean>>;

const missingPrereqs = (tech: Technology, researched: Researched): TechnologyId[] =>
  tech.prerequisites.filter((id) => !researched[id]);

/**
 * Ближайший вход в эру. Входом считается технология, чьи предпосылки лежат вне эры: предпосылку
 * из той же эры не изучить, пока эра не наступила, и такая технология входом быть не может.
 * Без этого правила подсказка зависела бы от порядка технологий в данных: у «Защитных систем»
 * тоже не хватает одной предпосылки, но это «Продвинутое оружие» из той же 4-й эры.
 */
export function nearestEntry(era: number, techs: Technology[], researched: Researched): TechnologyId[] {
  let best: TechnologyId[] | null = null;
  for (const tech of techs) {
    if (tech.prerequisites.some((id) => TECHNOLOGIES[id]?.era === era)) continue;
    const missing = missingPrereqs(tech, researched);
    if (best === null || missing.length < best.length) best = missing;
  }
  return best ?? [];
}

/** Эры дерева до потолка главы включительно, по возрастанию; пустые эры пропускаются. */
export function techTreeEras(maxEra: number, researched: Researched): TechTreeEra[] {
  const result: TechTreeEra[] = [];
  for (let era = 1; era <= maxEra; era++) {
    const techs = getTechnologiesByEra(era);
    if (techs.length === 0) continue;

    const done = techs.filter((tech) => researched[tech.id]).length;
    const open =
      era === 1 || done > 0 || techs.some((tech) => missingPrereqs(tech, researched).length === 0);

    result.push({
      era,
      techs,
      done,
      open,
      opensAfter: open ? [] : nearestEntry(era, techs, researched),
    });
  }
  return result;
}
