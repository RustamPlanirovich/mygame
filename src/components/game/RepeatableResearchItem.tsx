/**
 * ПОВТОРЯЕМОЕ ИССЛЕДОВАНИЕ: строкой — уровень, что он даёт и сколько внесено; по нажатию — взнос (bigplan 72, 73).
 * Правила — core/systems/repeatableFunding.ts, списание — стор.
 */
import { Fragment, useState } from 'react';
import type Decimal from 'break_eternity.js';
import type { RepeatableFundKey, RepeatableResearch } from '../../core/gameTypes';
import { formatNumber } from '../../core/math/format';
import { costLabel } from '../../core/i18n/costLabel';
import { plural } from '../../core/i18n/plural';
import { isPaidUp, paidShare } from '../../core/systems/funding';
import { fundingOutlook, slowestText } from '../../core/systems/fundingOutlook';
import {
  canFundRepeatable,
  emptiedBy,
  planRepeatablePayment,
  repeatableBulk,
  repeatableLevel,
  repeatableLines,
  repeatablePercentText,
  type RepeatableFunds,
} from '../../core/systems/repeatableFunding';
import { repeatableEmptyMessage } from '../../core/systems/confirmTexts';
import { askConfirm } from '../../features/confirmStore';
import { useGameStore } from '../../features/gameStore';
import { useClickGuard } from '../../hooks/useClickGuard';
import { GameIcon, IconText } from '../ui/icons';
import { FundingForm } from './FundingForm';

/** Валюты — значком: в строке рядом с ценой им тесно. */
const UNIT: Record<string, string> = { credits: '₡', quantumPoints: 'QP' };
const amountText = (key: RepeatableFundKey, amount: Decimal) =>
  UNIT[key] ? `${formatNumber(amount)} ${UNIT[key]}` : `${costLabel(key)} ${formatNumber(amount)}`;

/** `atOnce` — сколько уровней поднимать за раз, выбирают над списком. */
export function RepeatableResearchItem({ research, atOnce }: { research: RepeatableResearch; atOnce: number }) {
  const { id } = research;
  const fund = useGameStore((s) => s.fundRepeatableResearch);
  const raise = useGameStore((s) => s.raiseRepeatableResearch);
  const [open, setOpen] = useState(false);
  // Уровень поднят — под пальцем уже другая кнопка: второй щелчок вносил деньги, которых не вернуть (bigplan 77).
  const [guarded, guard] = useClickGuard();

  const state = useGameStore.getState();
  const level = repeatableLevel(state.repeatableResearch, id);
  const lines = fundingOutlook(repeatableLines(state.repeatableResearch, id), state);
  const access = canFundRepeatable(id, state);
  const stockOf = (key: RepeatableFundKey) => lines.find((line) => line.key === key)!.stock;
  const plan = (want: RepeatableFunds) => planRepeatablePayment(lines, stockOf, want);
  const slowest = slowestText(lines);
  const bulk = open && access.ok && atOnce > 1 ? repeatableBulk(state, id, stockOf, atOnce) : null;
  const paid = Math.floor(paidShare(lines) * 100);

  // Взнос назад не отдаётся, поэтому о пустом складе спрашиваем до него.
  const give = async (payment: RepeatableFunds, pay: () => void) => {
    const emptied = emptiedBy(payment, stockOf);
    if (emptied.length > 0) {
      const agreed = await askConfirm({
        title: `Внести на «${research.name}»?`,
        message: repeatableEmptyMessage(emptied),
        confirmText: 'Внести',
        type: 'warning',
      });
      if (!agreed) return;
    }
    guard(pay)();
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
            {research.effect.label} {level > 0 && <>{repeatablePercentText(research, level)} → </>}
            {repeatablePercentText(research, level + 1)}
          </span>
          {/* Цена — в строке: выбирая, что поднять дешевле, открывали по очереди все шесть (bigplan 77). */}
          <span className="block tabular-nums text-content-muted">
            {lines.filter((line) => line.left.gt(0)).map(({ key, left, stock }, i) => (
              <Fragment key={key}>
                {i > 0 && ' · '}
                <span className={access.ok && stock.gte(left) ? 'text-accent' : ''}>{amountText(key, left)}</span>
              </Fragment>
            ))}
          </span>
        </span>
        {paid > 0 && <span className="shrink-0 text-right text-content-muted">внесено {paid} %</span>}
        <GameIcon icon={open ? 'expand_less' : 'expand_more'} size={18} className="shrink-0 text-content-muted" />
      </button>

      {open && (
        <div className={`space-y-2 border-t border-edge p-2.5 ${guarded ? 'pointer-events-none' : ''}`}>
          <p className="text-content-secondary">
            <IconText>{research.description}</IconText>
          </p>
          {!access.ok && <p className="text-warning">{access.reason}</p>}
          {access.ok && slowest && <p className="text-content-primary">До уровня {level + 1}: {slowest}</p>}
          {bulk && bulk.levels > 1 && (
            <button type="button" className="btn-primary hud-touch w-full" onClick={() => void give(bulk.cost, () => raise(id, atOnce))}>
              +{bulk.levels} {plural(bulk.levels, 'уровень', 'уровня', 'уровней')}:{' '}
              {(Object.entries(bulk.cost) as Array<[RepeatableFundKey, Decimal]>).map(([key, amount]) => amountText(key, amount)).join(', ')}
            </button>
          )}
          {isPaidUp(lines) ? (
            // Бывает, когда цену снизили уже после взноса.
            <button type="button" className="btn-primary hud-touch w-full" disabled={!access.ok} onClick={() => fund(id, {})}>
              Внесено всё — поднять уровень
            </button>
          ) : (
            <FundingForm
              lines={lines}
              plan={plan}
              onFund={(want) => void give(plan(want), () => fund(id, want))}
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
