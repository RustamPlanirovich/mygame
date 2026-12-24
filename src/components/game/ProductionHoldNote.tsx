/**
 * «Держит выпуск: полные склады (−740 ₡/с)» — одна строка для «Цепочек» и «Аналитики» (bigplan 73).
 *
 * Причину выбирает core/systems/productionHold.ts, и та же стоит в шапке: пока каждый экран считал её
 * сам, шапка звала искать хром, «Цепочки» — строить завод, а держали склады.
 */

import type { ProductionHold } from '../../core/systems/productionHold';
import { D, formatNumber } from '../../core/math/format';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { GameIcon } from '../ui/icons';

/** Куда идти чинить. Сырью кнопка не нужна: его строка стоит здесь же, ниже. */
function openCure(hold: ProductionHold): void {
  const ui = useUiStore.getState();
  if (hold.kind === 'storage') {
    ui.setWarehouseOpen(true);
    return;
  }
  if (hold.kind === 'energy') useGameStore.getState().setUiPrefs({ buildPanel: { category: 'energy' } });
  ui.open(hold.kind === 'ecology' ? 'power' : 'build');
}

const CURE_LABEL: Partial<Record<ProductionHold['kind'], string>> = {
  storage: 'Открыть склад',
  energy: 'Электростанции',
  ecology: 'Экология',
};

export function ProductionHoldNote({ hold }: { hold: ProductionHold | null }) {
  if (!hold) return null;
  const cure = CURE_LABEL[hold.kind];
  return (
    <div className="rounded border border-amber-700/40 bg-amber-900/20 p-3 text-xs text-amber-300">
      <div className="font-semibold">
        <GameIcon icon="⚠️" /> Держит выпуск: {hold.label} (−{formatNumber(D(hold.lossPerSec))} ₡/с)
      </div>
      <div className="mt-1 leading-relaxed text-cyber-text">{hold.advice}</div>
      {cure && (
        <button onClick={() => openCure(hold)} className="btn btn-sm mt-2 min-h-[44px] md:min-h-0">
          {cure}
        </button>
      )}
    </div>
  );
}
