/**
 * Во что обходится мусор и чем его убрать — с кнопкой туда, где это делают (bigplan 73). Одна строка для
 * «Экологии» и мегаструктур: раньше экран звал построить переработчик, который ещё закрыт технологией,
 * а про «Санитара», готового включиться, молчал.
 */

import { ecologyAdvice, ecologyAlarmLine } from '../../core/systems/ecologyAdvice';
import { ecologyCure } from '../../features/ecologyCure';
import { useGameStore } from '../../features/gameStore';
import { followIcarusLink } from '../../features/icarusLinks';
import { GameIcon } from '../ui/icons';

/** `below` — показывать, когда экология ниже этой доли. */
export function EcologyAdviceNote({ below }: { below: number }) {
  // Селекторы отдают строки: стор меняется пять раз в секунду, а строка — нет.
  const text = useGameStore((s) => (s.pollution.efficiencyMultiplier < below ? ecologyAlarmLine(s) : null));
  const action = useGameStore((s) => ecologyAdvice(s).action);
  if (!text) return null;
  const cure = ecologyCure(action);
  return (
    <div className="rounded border border-red-700/40 bg-red-900/20 p-2 text-[11px] leading-relaxed text-cyber-text">
      <GameIcon icon="⚠️" /> {text}
      {cure && (
        <button
          type="button"
          onClick={() => followIcarusLink(cure.target)}
          className="btn btn-sm mt-1.5 min-h-[44px] w-full md:min-h-0"
        >
          {cure.label}
        </button>
      )}
    </div>
  );
}
