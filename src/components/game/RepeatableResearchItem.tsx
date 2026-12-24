/**
 * КАРТОЧКА ПОВТОРЯЕМОГО ИССЛЕДОВАНИЯ: уровень, что он даёт и взносы на следующий (bigplan 72).
 * Правила — core/systems/repeatableFunding.ts, списание — стор.
 */
import React from 'react';
import type Decimal from 'break_eternity.js';
import { useShallow } from 'zustand/react/shallow';
import type { RepeatableFundKey, RepeatableResearch } from '../../core/gameTypes';
import { D } from '../../core/math/format';
import { isPaidUp } from '../../core/systems/funding';
import {
  canFundRepeatable,
  emptiedBy,
  planRepeatablePayment,
  repeatableEffectText,
  repeatableLevel,
  repeatableLines,
  type RepeatableFunds,
} from '../../core/systems/repeatableFunding';
import { repeatableEmptyMessage } from '../../core/systems/confirmTexts';
import { askConfirm } from '../../features/confirmStore';
import { useGameStore } from '../../features/gameStore';
import { GameIcon, IconText } from '../ui/icons';
import { FundingForm } from './FundingForm';

export const RepeatableResearchItem: React.FC<{ research: RepeatableResearch }> = ({ research }) => {
  const { id } = research;
  const repeatable = useGameStore((s) => s.repeatableResearch);
  const credits = useGameStore((s) => s.currency.credits);
  const resources = useGameStore((s) => s.resources);
  const quantumPoints = useGameStore((s) => s.prestige.availableQuantumPoints);
  const access = useGameStore(useShallow((s) => canFundRepeatable(id, s)));
  const fund = useGameStore((s) => s.fundRepeatableResearch);

  const level = repeatableLevel(repeatable, id);
  const lines = repeatableLines(repeatable, id);
  const stockOf = (key: RepeatableFundKey): Decimal => {
    if (key === 'credits') return credits;
    if (key === 'quantumPoints') return D(quantumPoints);
    return resources[key]?.amount ?? D(0);
  };
  const plan = (want: RepeatableFunds) => planRepeatablePayment(lines, stockOf, want);

  // Взнос назад не отдаётся, поэтому о пустом складе спрашиваем до него.
  const give = async (want: RepeatableFunds) => {
    const emptied = emptiedBy(plan(want), stockOf);
    if (emptied.length > 0) {
      const agreed = await askConfirm({
        title: `Внести на «${research.name}»?`,
        message: repeatableEmptyMessage(emptied),
        confirmText: 'Внести',
        type: 'warning',
      });
      if (!agreed) return;
    }
    fund(id, want);
  };

  return (
    <div className="repeatable-research-item bg-gray-800/50 border border-gray-700 rounded-lg p-3 space-y-2">
      <div className="flex items-center gap-3">
        <span className="text-2xl"><GameIcon icon={research.icon} /></span>
        <div className="min-w-0">
          <h4 className="text-white font-semibold">{research.name}</h4>
          <span className="text-gray-400 text-xs">Уровень {level}</span>
        </div>
      </div>

      <p className="text-gray-300 text-xs"><IconText>{research.description}</IconText></p>

      <div className="text-xs">
        {level > 0 && (
          <div className="text-gray-400">
            Сейчас: <span className="text-green-400 font-semibold">{repeatableEffectText(research, level)}</span>
          </div>
        )}
        <div className="text-gray-400">
          Со следующим уровнем: <span className="text-cyan-400">{repeatableEffectText(research, level + 1)}</span>
        </div>
      </div>

      <div className="pt-2 border-t border-gray-700">
        {!access.ok && <p className="text-[11px] text-yellow-300 mb-1">{access.reason}</p>}
        <FundingForm
          lines={lines}
          stockOf={stockOf}
          plan={plan}
          onFund={(want) => void give(want)}
          locked={!access.ok}
          defaultShare={0.5}
          note="Внесено всё — уровень поднимется сам. Взносы переживают престиж, но назад не отдаются, а при вознесении сгорают вместе с уровнями."
        />
        {isPaidUp(lines) && (
          // Бывает, когда цену снизили уже после взноса.
          <button
            onClick={() => fund(id, {})}
            disabled={!access.ok}
            className="w-full mt-2 px-3 py-1.5 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            Внесено всё — поднять уровень
          </button>
        )}
      </div>
    </div>
  );
};
