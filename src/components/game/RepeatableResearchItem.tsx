/**
 * ПОВТОРЯЕМОЕ ИССЛЕДОВАНИЕ: строкой — уровень, что он даёт и сколько внесено; по нажатию — взнос (bigplan 72, 73).
 * Правила — core/systems/repeatableFunding.ts, списание — стор.
 */
import { useState } from 'react';
import type { RepeatableFundKey, RepeatableResearch } from '../../core/gameTypes';
import { isPaidUp, paidShare } from '../../core/systems/funding';
import { fundingOutlook, slowestText } from '../../core/systems/fundingOutlook';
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

export function RepeatableResearchItem({ research }: { research: RepeatableResearch }) {
  const { id } = research;
  const fund = useGameStore((s) => s.fundRepeatableResearch);
  const [open, setOpen] = useState(false);

  const state = useGameStore.getState();
  const level = repeatableLevel(state.repeatableResearch, id);
  const lines = fundingOutlook(repeatableLines(state.repeatableResearch, id), state);
  const access = canFundRepeatable(id, state);
  const stockOf = (key: RepeatableFundKey) => lines.find((line) => line.key === key)!.stock;
  const plan = (want: RepeatableFunds) => planRepeatablePayment(lines, stockOf, want);
  const slowest = slowestText(lines);
  const canFinish = access.ok && lines.every(({ left, stock }) => stock.gte(left));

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
    <article className="rounded border border-edge text-[0.75rem] leading-snug">
      <button type="button" className="hud-touch flex w-full items-center gap-2.5 p-2.5 text-left hover:bg-white/[0.03]" onClick={() => setOpen(!open)} aria-expanded={open}>
        <GameIcon icon={research.icon} size={18} className="shrink-0 text-info" />
        <span className="min-w-0 flex-1">
          <span className="block text-[0.8125rem] font-semibold text-content-primary">
            {research.name} · ур. {level}
          </span>
          <span className="block text-content-secondary">
            {level > 0 && <>{repeatableEffectText(research, level)} → </>}
            {repeatableEffectText(research, level + 1)}
          </span>
        </span>
        <span className={`shrink-0 text-right ${canFinish ? 'text-accent' : 'text-content-muted'}`}>
          {canFinish ? 'хватает' : `внесено ${Math.floor(paidShare(lines) * 100)} %`}
        </span>
        <GameIcon icon={open ? 'expand_less' : 'expand_more'} size={18} className="shrink-0 text-content-muted" />
      </button>

      {open && (
        <div className="space-y-2 border-t border-edge p-2.5">
          <p className="text-content-secondary">
            <IconText>{research.description}</IconText>
          </p>
          {!access.ok && <p className="text-warning">{access.reason}</p>}
          {access.ok && slowest && <p className="text-content-primary">До уровня {level + 1}: {slowest}</p>}
          {isPaidUp(lines) ? (
            // Бывает, когда цену снизили уже после взноса.
            <button type="button" className="btn-primary hud-touch w-full" disabled={!access.ok} onClick={() => fund(id, {})}>
              Внесено всё — поднять уровень
            </button>
          ) : (
            <FundingForm
              lines={lines}
              plan={plan}
              onFund={(want) => void give(want)}
              locked={!access.ok}
              defaultShare={0.5}
              finish={`Добить до уровня ${level + 1}`}
            />
          )}
        </div>
      )}
    </article>
  );
}
