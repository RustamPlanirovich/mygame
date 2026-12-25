/**
 * «Держит выпуск: полные склады (−740 ₡/с)» — одна строка для «Цепочек» и «Аналитики» (bigplan 73).
 *
 * Причину выбирает core/systems/productionHold.ts, и та же стоит в шапке: пока каждый экран считал её
 * сам, шапка звала искать хром, «Цепочки» — строить завод, а держали склады.
 */

import type { ProductionHold } from '../../core/systems/productionHold';
import { D, formatNumber } from '../../core/math/format';
import { ecologyAdvice, type EcologyAction } from '../../core/systems/ecologyAdvice';
import { ecologyCure } from '../../features/ecologyCure';
import { followGoalLink } from '../../features/goalNavigation';
import { useGameStore } from '../../features/gameStore';
import { holdCure } from '../../features/holdCure';
import { GameIcon } from '../ui/icons';

export function ProductionHoldNote({ hold }: { hold: ProductionHold | null }) {
  /*
   * Совет «Включите „Санитара“» стоял здесь, а кнопка вела в общий раздел: искать её приходилось ниже края
   * экрана (bigplan 77). Селектор отдаёт строку: стор меняется пять раз в секунду, а она — нет.
   */
  const actions = useGameStore((s) => (hold?.kind === 'ecology' ? ecologyAdvice(s).actions.join(' ') : ''));
  if (!hold) return null;
  const place = holdCure(hold.kind);
  const cures = actions.split(' ').filter(Boolean).map((action) => ecologyCure(action as EcologyAction));
  return (
    <div className="rounded border border-amber-700/40 bg-amber-900/20 p-3 text-xs text-amber-300">
      <div className="font-semibold">
        <GameIcon icon="⚠️" /> Держит выпуск: {hold.label} (−{formatNumber(D(hold.lossPerSec))} ₡/с)
      </div>
      <div className="mt-1 leading-relaxed text-cyber-text">{hold.advice}</div>
      {(cures.length > 0 || place) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {cures.map((cure, i) => (
            <button key={cure.label} type="button" onClick={cure.run} className={`btn btn-sm hud-touch ${i === 0 ? 'btn-primary' : ''}`}>
              {cure.label}
            </button>
          ))}
          {place && (
            <button type="button" onClick={() => followGoalLink({ target: place.target })} className="btn btn-sm hud-touch">
              {place.label}
              {hold.kind === 'ecology' && <span aria-hidden="true"> ▸</span>}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
