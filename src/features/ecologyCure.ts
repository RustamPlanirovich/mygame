/**
 * Кнопка к совету об экологии (core/systems/ecologyAdvice.ts): включить «Санитара» или поставить
 * переработчик. Отдельно от совета, потому что переход знает об экранах, а ядро — нет (bigplan 73).
 */

import type { EcologyAdvice } from '../core/systems/ecologyAdvice';
import type { IcarusLink } from './icarusLinks';

const CURE: Record<NonNullable<EcologyAdvice['action']>, IcarusLink> = {
  scrubber: { label: 'Ядро ИКАРа → Автоматика', target: { kind: 'icarus', tab: 'automation' } },
  recycler: { label: 'Поставить переработчик', target: { kind: 'section', section: 'build', buildCategory: 'other' } },
};

export const ecologyCure = (action: EcologyAdvice['action']): IcarusLink | null => (action ? CURE[action] : null);
