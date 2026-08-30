/**
 * ГЛАВЫ (Scens/15-Новый-сценарий.md, §5).
 *
 * ЗАЧЕМ
 * Первый забег раздавлен: 81 здание за 49 технологий в девяти эрах, и рядом с ними
 * сразу же биржа, контракты, культура, 33 политики, платформы, галактики, флот и
 * мегаструктуры. Порог входа снижается не упрощением механик, а тем, что механики
 * перестают вываливаться на игрока разом.
 *
 * Поэтому престиж — не «сброс ради процентов», а ГЛАВА: каждый следующий забег
 * открывает целую систему. Диегетически это восстановление повреждённого архива
 * ИКАРа, и потому не читается как искусственное удержание.
 *
 * ЧТО ГЕЙТИТСЯ — СИСТЕМЫ, А НЕ ЗДАНИЯ ПОШТУЧНО
 * Проблема не в количестве зданий, а в том, что многие дают «+10 % к тому же самому».
 * Такое здание, переехавшее на третий престиж, останется бессмысленным — просто позже.
 * Правило: новое за престиж должно менять правило, а не процент. Отдельные здания
 * внутри уже открытой системы покупаются за QP — это выбор игрока; сама система
 * открывается автоматически, потому что это глава, её нельзя пропустить.
 *
 * ЧЕГО ЗДЕСЬ НЕТ
 * Раздел, закрытый главой, не показывается ВООБЩЕ. Серая кнопка задаёт вопрос
 * «почему нельзя?», отсутствие раздела — нет.
 */

import type { PanelSectionId } from '../../features/uiStore';

export interface Chapter {
  /** Номер главы; 1 — первый забег. */
  number: number;
  /** Сколько престижей нужно, чтобы глава началась. */
  prestigeRequired: number;
  title: string;
  /** Разделы интерфейса, которые глава открывает. */
  sections: PanelSectionId[];
  /** Что ИКАР говорит в момент открытия. */
  line: string;
}

/**
 * Шесть глав.
 *
 * Порог вознесения опущен с 10 престижей до 6 ровно под этот список: седьмого сюжетного
 * повода нет, а требование «сделай ещё четыре раза» гоняло бы игрока по пустым забегам —
 * повторяемый контент открывается только ПОСЛЕ первого вознесения (см. ascension.ts).
 */
export const CHAPTERS: readonly Chapter[] = [
  {
    number: 1,
    prestigeRequired: 0,
    title: 'Аварийные протоколы',
    // Добыча, энергия, переработка и оборона. Всё, без чего станция не стоит.
    sections: [],
    line: 'Для выживания необходимо развитие станции.',
  },
  {
    number: 2,
    prestigeRequired: 1,
    title: 'Торговый реестр',
    sections: ['market', 'finance', 'logistics'],
    line: 'Восстановлен торговый реестр. Мы не одни.',
  },
  {
    number: 3,
    prestigeRequired: 2,
    title: 'Не только завод',
    sections: ['culture'],
    line: 'Станция может быть не только заводом.',
  },
  {
    number: 4,
    prestigeRequired: 3,
    title: 'Блок управления',
    sections: ['politics'],
    line: 'Восстановлен блок управления. Решения теперь ваши.',
  },
  {
    number: 5,
    prestigeRequired: 4,
    title: 'Границы карты',
    sections: ['galaxies', 'platforms'],
    line: 'Границы карты — не границы.',
  },
  {
    number: 6,
    prestigeRequired: 5,
    title: 'Чертежи',
    sections: ['fleet'],
    line: 'Найдены чертежи. Мы можем уйти отсюда сами.',
  },
  {
    number: 7,
    prestigeRequired: 6,
    title: 'Зачем мы летели',
    sections: ['megastructures'],
    line: 'Я вспомнил, зачем мы летели.',
  },
];

/**
 * Раздел → номер престижа, с которого он существует.
 *
 * Считается из CHAPTERS, а не выписывается вторым списком: расхождение между «что
 * открывает глава» и «что показывает панель» — ровно та ошибка, из-за которой в игре
 * уже жили четыре бонуса гильдии, объявленные в UI и не существующие в коде.
 */
export const SECTION_CHAPTER: Partial<Record<PanelSectionId, number>> = Object.fromEntries(
  CHAPTERS.flatMap((chapter) =>
    chapter.sections.map((section) => [section, chapter.prestigeRequired])
  )
);

/** Доступен ли раздел при таком числе престижей. Незнакомый раздел — доступен всегда. */
export function isSectionUnlocked(section: PanelSectionId, prestigeCount: number): boolean {
  const required = SECTION_CHAPTER[section];
  return required === undefined || prestigeCount >= required;
}

/** Текущая глава по числу престижей. Дальше последней — последняя. */
export function currentChapter(prestigeCount: number): Chapter {
  let chapter = CHAPTERS[0];
  for (const candidate of CHAPTERS) {
    if (prestigeCount >= candidate.prestigeRequired) chapter = candidate;
  }
  return chapter;
}

/** Глава, которая откроется следующей, или `null` если открыты все. */
export function nextChapter(prestigeCount: number): Chapter | null {
  return CHAPTERS.find((chapter) => chapter.prestigeRequired > prestigeCount) ?? null;
}
