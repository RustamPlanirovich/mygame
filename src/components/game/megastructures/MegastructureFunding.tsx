/**
 * ВЗНОСЫ НА МЕГАСТРУКТУРУ (аудит 12.2026, п. 44): готовность, форма взносов, запуск стройки и «Забрать внесённое».
 * Правила — core/systems/megastructureFunding.ts, списание — стор.
 */
import { useGameStore } from '../../../features/gameStore';
import { askConfirm } from '../../../features/confirmStore';
import { MEGASTRUCTURES } from '../../../core/constants/megastructures';
import type { MegastructureId } from '../../../core/gameTypes';
import { roughTime } from '../../../core/i18n/roughTime';
import { withdrawQuestion } from '../../../core/systems/confirmTexts';
import { costLabel } from '../../../core/i18n/costLabel';
import { isPaidUp, laggingLine, paidShare } from '../../../core/systems/funding';
import { fundingOutlook, slowestText, type FundingOutlook } from '../../../core/systems/fundingOutlook';
import { fundingLines, hasFunds, planContribution } from '../../../core/systems/megastructureFunding';
import { Fold } from '../../ui';
import { FundingForm } from '../FundingForm';

export function MegastructureFunding({ id, locked, open }: { id: MegastructureId; locked: boolean; open: boolean }) {
  const fund = useGameStore((s) => s.fundMegastructure);
  const withdraw = useGameStore((s) => s.withdrawMegastructureFunds);
  const start = useGameStore((s) => s.startMegastructure);

  // Панель перерисовывает карточки раз в секунду и сразу после взноса: подписка на склад дёргала бы их пять раз.
  const state = useGameStore.getState();
  const funds = state.megastructures.funds[id];
  const lines = fundingOutlook(fundingLines(id, funds), state);
  const stockOf = (key: FundingOutlook['key']) => lines.find((line) => line.key === key)!.stock;
  const paid = Math.floor(paidShare(lines) * 100);
  // Цель главы считает по отстающей, а карточка говорила только среднее: «0 %» рядом с «53 %» (bigplan 77).
  const lagging = laggingLine(lines);
  const behind = Math.floor(lagging.share * 100);
  const slowest = locked ? '' : slowestText(lines);

  const takeBack = async () => {
    if (await askConfirm({ ...withdrawQuestion(id, useGameStore.getState()), confirmText: 'Забрать', type: 'warning' })) withdraw(id);
  };

  return (
    <div className="space-y-2 border-t border-edge pt-2 text-[0.75rem] leading-snug">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0 text-content-secondary">
          <p>
            <b className="text-content-primary">Внесено {paid} %</b>
            {behind < paid && ` · отстаёт ${costLabel(lagging.key)}, ${behind} %`}
          </p>
          {slowest && <p>{slowest.charAt(0).toUpperCase() + slowest.slice(1)}</p>}
        </div>
        {/* В стороне и с вопросом: рядом с «Внести» её нажимали по ошибке, и часы копления уезжали на склад. */}
        {hasFunds(funds) && (
          <button type="button" className="place-link shrink-0 text-content-muted" onClick={() => void takeBack()}>
            Забрать внесённое…
          </button>
        )}
      </div>

      {isPaidUp(lines) ? (
        <button type="button" className="btn-primary hud-touch w-full" disabled={locked} onClick={() => start(id)}>
          Внесено всё — начать строительство
        </button>
      ) : (
        <Fold title={locked ? 'Цена' : 'Взносы'} note={`${lines.filter((line) => line.left.gt(0)).length} из ${lines.length} не закрыто`} defaultOpen={open}>
          <FundingForm
            lines={lines}
            plan={(want) => planContribution(id, funds, stockOf, want)}
            onFund={(want) => fund(id, want)}
            locked={locked}
            defaultShare={1}
            finish="Внести остаток — стройка начнётся"
          />
        </Fold>
      )}
      <p className="text-content-muted">
        Стройка начнётся сама после последнего взноса и займёт {roughTime(MEGASTRUCTURES[id].buildTime)}.
      </p>
    </div>
  );
}
