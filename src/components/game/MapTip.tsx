/** Подпись жилы под курсором: что за жила и сколько в ней осталось (bigplan 77). */
import type { DepositType } from '../../core/gameTypes';
import { depositLabel } from '../../core/i18n/label';
import { formatPercent } from '../../core/math/format';
import { activeGridOf } from '../../core/systems/activeGrid';
import { depositView } from '../../core/systems/mapSignature';
import { useGameStore } from '../../features/gameStore';
import { useMapTip } from '../../features/mapTip';

export function MapTip() {
  const tip = useMapTip((s) => s.tip);
  const text = useGameStore((s) => {
    if (!tip) return null;
    const { grid } = activeGridOf(s);
    const deposit = grid.deposits?.[tip.key] as DepositType | undefined;
    if (!deposit || grid.tiles[tip.key]) return null;
    const { exhausted, left } = depositView(grid.depositReserves, tip.key);
    return `${depositLabel(deposit)} · ${exhausted ? 'выработана' : `запас ${formatPercent(left, 0)}`}`;
  });
  if (!tip || !text) return null;
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded border border-edge bg-surface-2/95 px-2 py-1 text-xs text-content"
      style={{ left: tip.x, top: tip.y - 4 }}
    >
      {text}
    </div>
  );
}
