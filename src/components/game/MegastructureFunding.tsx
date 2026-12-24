/**
 * ВЗНОСЫ НА МЕГАСТРУКТУРУ (аудит 12.2026, п. 44): форма взносов, запуск стройки и кнопка «забрать».
 * Правила — core/systems/megastructureFunding.ts, списание — стор.
 */
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../features/gameStore';
import type { MegastructureFundKey, MegastructureId } from '../../core/gameTypes';
import { D } from '../../core/math/format';
import { fundingLines, hasFunds, isFullyFunded, planContribution } from '../../core/systems/megastructureFunding';
import { GameIcon } from '../ui/icons';
import { FundingForm } from './FundingForm';

export function MegastructureFunding({ id, locked }: { id: MegastructureId; locked: boolean }) {
  const funds = useGameStore((s) => s.megastructures.funds[id]);
  const currency = useGameStore((s) => s.currency);
  const resources = useGameStore((s) => s.resources);
  const fundMegastructure = useGameStore((s) => s.fundMegastructure);
  const withdraw = useGameStore((s) => s.withdrawMegastructureFunds);
  const start = useGameStore((s) => s.startMegastructure);

  const stockOf = (key: MegastructureFundKey): Decimal =>
    key === 'credits' || key === 'researchPoints' || key === 'influence'
      ? currency[key]
      : resources[key]?.amount ?? D(0);

  return (
    <div className="mt-2 pt-2 border-t border-gray-600">
      <FundingForm
        lines={fundingLines(id, funds)}
        stockOf={stockOf}
        plan={(want) => planContribution(id, funds, stockOf, want)}
        onFund={(want) => fundMegastructure(id, want)}
        locked={locked}
        defaultShare={1}
        note="Стройка начнётся сама, как только внесено всё."
      />

      {isFullyFunded(id, funds) && (
        <button
          onClick={() => start(id)}
          disabled={locked}
          className="w-full mt-2 px-3 py-1.5 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
        >
          <GameIcon icon="🚀" /> Внесено всё — начать строительство
        </button>
      )}

      {hasFunds(funds) && (
        <button
          onClick={() => withdraw(id)}
          className="w-full mt-1 px-3 py-1 rounded-lg text-[11px] bg-gray-700 hover:bg-gray-600 text-gray-200"
          title="Вернётся ровно внесённое. Что не влезет на склад, останется во взносах"
        >
          Забрать внесённое
        </button>
      )}
    </div>
  );
}
