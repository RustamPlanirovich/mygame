/**
 * КУДА ИДТИ ЧИНИТЬ ТО, ЧТО ДЕРЖИТ ВЫПУСК (bigplan 77): одна кнопка на причину — у карточки в «Цепочках» и
 * «Аналитике» и у числа в шапке. Сырью кнопка не нужна: его строка стоит рядом с карточкой.
 */
import type { GoalTarget } from '../core/systems/goalLinks';
import type { HoldKind } from '../core/systems/productionHold';

export interface HoldCure {
  label: string;
  /** То же слово для подсказки шапки: «Клик: склад». */
  place: string;
  target: GoalTarget;
}

const IDLE: HoldCure = { label: 'Показать здания', place: 'эти здания', target: { to: 'buildings', filter: 'stuck' } };

const CURES: Partial<Record<HoldKind, HoldCure>> = {
  storage: { label: 'Открыть склад', place: 'склад', target: { to: 'warehouse' } },
  energy: { label: 'Электростанции', place: 'электростанции', target: { to: 'catalog', category: 'energy' } },
  ecology: { label: 'Подробнее', place: 'экология', target: { to: 'ecology' } },
  offgrid: IDLE,
  ruined: IDLE,
};

export const holdCure = (kind: HoldKind): HoldCure | null => CURES[kind] ?? null;
