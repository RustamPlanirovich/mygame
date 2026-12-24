/**
 * Во что обходится мусор и чем его убрать — с кнопками, которые это делают (bigplan 73). Одна строка для
 * «Экологии» и мегаструктур: раньше экран звал построить переработчик, который ещё закрыт технологией,
 * а про «Санитара», готового включиться, молчал.
 */

import { ecologyAdvice, ecologyAlarmLine, type EcologyAction } from '../../core/systems/ecologyAdvice';
import { ecologyCure } from '../../features/ecologyCure';
import { useGameStore } from '../../features/gameStore';
import { GameIcon } from '../ui/icons';

/** `below` — показывать, когда экология ниже этой доли. */
export function EcologyAdviceNote({ below }: { below: number }) {
  // Селекторы отдают строки: стор меняется пять раз в секунду, а строка — нет.
  const text = useGameStore((s) => (s.pollution.efficiencyMultiplier < below ? ecologyAlarmLine(s) : null));
  const actions = useGameStore((s) => ecologyAdvice(s).actions.join(' '));
  if (!text) return null;
  const cures = actions.split(' ').filter(Boolean).map((action) => ecologyCure(action as EcologyAction));
  return (
    <div className="rounded border border-danger/40 bg-danger/10 p-2 text-[0.8125rem] leading-relaxed text-content-primary">
      <GameIcon icon="⚠️" /> {text}
      {cures.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {cures.map((cure, i) => (
            <button key={cure.label} type="button" onClick={cure.run} className={`btn hud-touch flex-1 ${i === 0 ? 'btn-primary' : ''}`}>
              {cure.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
