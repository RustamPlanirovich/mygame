/**
 * СЧАСТЬЕ → ВЫПУСК ЗАВОДОВ (аудит 12.2026, п. 163).
 *
 * Что было. Сценарий, ИКАР и справка обещали «множитель ко всему производству от ×0,7 до ×1,3», а
 * счастье действовало только на сами культурные здания. Владелец решил (24.12.2026) подключить
 * его мягко: обычное счастье не меняет ничего, крайности давали до ±10 %.
 *
 * Почему теперь +30/−10 (решение владельца 26.12.2026, bigplan 79). При ±10 % счастье почти ничего не весило: форсаж всей
 * базы приносил +50 % и отнимал 0–2 %, а четыре культурных здания окупались часами. Растёт только награда: наказание
 * сильнее ударило бы по грязным базам без культуры, а +30 % — столько же, сколько у «Сверхурочной работы».
 *
 * Что считать обычным. Полоса 40–60 сверена прогоном бота по главам 1–6: база без культуры держит
 * 50–52, с накопившимся мусором 44–47 и уходит ниже 40, когда мусора больше 600. Одна библиотека
 * поднимает до 60 часов за семь, дальше — только новые культурные здания. Поэтому ни новичок, ни
 * тот, кто культурой не занимается, на чистой базе ничего не теряет.
 *
 * Берётся ТЕКУЩЕЕ, сглаженное счастье, а не цель, к которой оно идёт: иначе волна врагов (−20…−30)
 * роняла бы выпуск в ту же секунду, хотя панель ещё показывает «Нейтрально».
 */

import { balanceNumber } from '../tuning/balance';

const GROUP = 'Культура';
const SECTION = 'Счастье и производство';

const MAX_BONUS = balanceNumber({
  key: 'culture.happiness_production_bonus',
  group: GROUP,
  section: SECTION,
  label: 'Прибавка к выпуску заводов при счастье 100',
  hint: 'Доля: 0.3 — +30%; 0 — счастье выпуск не поднимает',
  default: 0.3,
  min: 0,
  max: 2,
  step: 0.01,
});

const MAX_PENALTY = balanceNumber({
  key: 'culture.happiness_production_penalty',
  group: GROUP,
  section: SECTION,
  label: 'Потеря выпуска заводов при счастье 0',
  hint: 'Доля: 0.1 — −10%; 0 — счастье выпуск не режет',
  default: 0.1,
  min: 0,
  max: 0.9,
  step: 0.01,
});

const NORMAL_FROM = balanceNumber({
  key: 'culture.happiness_normal_from',
  group: GROUP,
  section: SECTION,
  label: 'Обычное счастье: от',
  hint: 'Внутри полосы «от — до» выпуск не меняется, ниже — падает',
  default: 40,
  min: 0,
  max: 100,
  step: 1,
});

const NORMAL_TO = balanceNumber({
  key: 'culture.happiness_normal_to',
  group: GROUP,
  section: SECTION,
  label: 'Обычное счастье: до',
  hint: 'Выше этой границы выпуск растёт',
  default: 60,
  min: 0,
  max: 100,
  step: 1,
});

/** Множитель выпуска (кроме энергии) при таком счастье. */
export function happinessProductionMultiplier(happiness: number): number {
  if (!Number.isFinite(happiness)) return 1;
  const level = Math.max(0, Math.min(100, happiness));
  const from = NORMAL_FROM.get();
  // Границы правят по одной, и «от» на миг может оказаться выше «до»: полосы тогда просто нет.
  const to = Math.max(from, NORMAL_TO.get());
  if (level < from) return 1 - MAX_PENALTY.get() * ((from - level) / from);
  if (level > to) return 1 + MAX_BONUS.get() * ((level - to) / (100 - to));
  return 1;
}

/** Числа для подписей: пределы в долях и полоса обычного счастья. */
export const happinessProductionLimits = () => ({
  bonus: MAX_BONUS.get(),
  penalty: MAX_PENALTY.get(),
  from: NORMAL_FROM.get(),
  to: Math.max(NORMAL_FROM.get(), NORMAL_TO.get()),
});
