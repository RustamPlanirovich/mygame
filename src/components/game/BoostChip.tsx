/**
 * Телефон: какой буст идёт и сколько осталось — «×7 · 24с» в шапке (bigplan 77).
 *
 * Строка буста стояла среди сообщений на карте, а открытый раздел закрывает карту целиком: полминуты «×7» проходили
 * незаметно. Нажатие раскрывает список — на случай, когда действует не один.
 */
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ActiveBoost } from '../../core/gameTypes';
import { useGameStore } from '../../features/gameStore';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useNowTicker } from '../../hooks/useNowTicker';
import { boostLabel, formatBoostTimeRemaining } from '../../utils/signalHelpers';

export function BoostChip() {
  const any = useGameStore((s) => s.signalInterception.activeBoosts.length > 0);
  // Часы заводим, только пока есть что отсчитывать.
  return any ? <Running /> : null;
}

const short = (boost: ActiveBoost): string => (boost.multiplier === 1 ? 'энергия' : `×${boost.multiplier}`);

function Running() {
  const boosts = useGameStore((s) => s.signalInterception.activeBoosts);
  const now = useNowTicker(500);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const live = boosts.filter((b) => b.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt);
  if (live.length === 0) return null;
  const [first] = live;

  return (
    <div ref={root} className="flex items-stretch">
      <button
        type="button"
        className="hud-alarm flex h-full items-center px-1"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={`Действует: ${live.map((b) => `${boostLabel(b)}, ещё ${formatBoostTimeRemaining(b)}`).join('; ')}`}
      >
        <span className="badge badge-accent whitespace-nowrap tabular-nums">
          {short(first)} · {formatBoostTimeRemaining(first)}
          {live.length > 1 && ` +${live.length - 1}`}
        </span>
      </button>
      {open && (
        <ul
          className="absolute left-2 top-full z-50 mt-1 flex flex-col gap-1.5 rounded-md border p-2 text-xs shadow-elev-3"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)' }}
        >
          {live.map((boost) => (
            <li key={boost.id} className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="text-content-secondary">{boostLabel(boost)}</span>
              <span className="ml-auto pl-3 font-mono tabular-nums text-accent">{formatBoostTimeRemaining(boost)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
