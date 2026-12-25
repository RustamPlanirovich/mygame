/**
 * Кнопки к совету об экологии (core/systems/ecologyAdvice.ts). Отдельно от совета, потому что действие знает
 * об экранах и сторе, а ядро — нет (bigplan 73).
 */

import { DEMON_DEFS } from '../core/constants/progression';
import { formatNumber } from '../core/math/format';
import type { EcologyAction } from '../core/systems/ecologyAdvice';
import { followGoalLink } from './goalNavigation';
import { useGameStore } from './gameStore';

export interface EcologyCure {
  label: string;
  run: () => void;
}

const SCRUBBER = `«${DEMON_DEFS.scrubber.name}»`;

const CURES: Record<EcologyAction, EcologyCure> = {
  // «Включить» включает, а не ведёт туда, где включают: за этим одним нажатием сюда и шли.
  scrubber: { label: `Включить ${SCRUBBER} · от ${formatNumber(DEMON_DEFS.scrubber.energyPerSecond)} ⚡/с`, run: () => useGameStore.getState().toggleDemon('scrubber') },
  scrubber_locked: { label: `Как открыть ${SCRUBBER}`, run: () => followGoalLink({ target: { to: 'icarus', tab: 'automation' } }) },
  recycler: { label: 'Поставить Переработчик', run: () => followGoalLink({ target: { to: 'building', buildingId: 'recycler_mk1' } }) },
};

export const ecologyCure = (action: EcologyAction): EcologyCure => CURES[action];
