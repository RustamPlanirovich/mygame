/**
 * ВЗНОСЫ НА МЕГАСТРУКТУРУ (аудит 12.2026, п. 44): сколько внесено по каждой позиции, сколько есть
 * и кнопки «внести» и «забрать». Правила — core/systems/megastructureFunding.ts, списание — стор.
 */
import { useState } from 'react';
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../features/gameStore';
import type { MegastructureFundKey, MegastructureFunds, MegastructureId } from '../../core/gameTypes';
import { D, formatNumber } from '../../core/math/format';
import { fundLabel } from '../../core/systems/runLoss';
import { fundingLines, fundingShare, hasFunds, isFullyFunded } from '../../core/systems/megastructureFunding';
import { GameIcon } from '../ui/icons';

const SHARES = [
  { value: 0.1, label: '10 %' },
  { value: 0.5, label: '50 %' },
  { value: 1, label: 'всё' },
];

export function MegastructureFunding({ id, locked }: { id: MegastructureId; locked: boolean }) {
  const funds = useGameStore((s) => s.megastructures.funds[id]);
  const currency = useGameStore((s) => s.currency);
  const resources = useGameStore((s) => s.resources);
  const fundMegastructure = useGameStore((s) => s.fundMegastructure);
  const withdraw = useGameStore((s) => s.withdrawMegastructureFunds);
  const start = useGameStore((s) => s.startMegastructure);
  const [share, setShare] = useState(1);
  /** Точное количество за раз; пусто — доля запаса. */
  const [exact, setExact] = useState('');

  const lines = fundingLines(id, funds);
  const stockOf = (key: MegastructureFundKey): Decimal =>
    key === 'credits' || key === 'researchPoints' || key === 'influence'
      ? currency[key]
      : resources[key]?.amount ?? D(0);
  const exactAmount = Number(exact);
  const wantOf = (key: MegastructureFundKey): Decimal =>
    exact !== '' && Number.isFinite(exactAmount) ? D(Math.max(0, exactAmount)) : stockOf(key).mul(share);
  const open = lines.filter((line) => line.left.gt(0));
  const canGive = (key: MegastructureFundKey) => !locked && stockOf(key).gt(0) && wantOf(key).gt(0);

  const giveAll = () => {
    const want: MegastructureFunds = {};
    for (const { key } of open) want[key] = wantOf(key);
    fundMegastructure(id, want);
  };

  return (
    <div className="mt-2 pt-2 border-t border-gray-600">
      <div className="flex justify-between text-[10px] mb-1">
        <span className="font-semibold text-gray-300 uppercase">Взносы</span>
        <span className="text-gray-300">внесено {Math.floor(fundingShare(id, funds) * 100)} %</span>
      </div>

      <div className="space-y-1">
        {lines.map(({ key, price, paid, left, share: done }) => (
          <div key={key} className="text-[10px]">
            <div className="flex items-center gap-1">
              <span className={`flex-1 min-w-0 truncate ${left.lte(0) ? 'text-green-400' : 'text-gray-200'}`}>
                {fundLabel(key)}: {formatNumber(paid)} из {formatNumber(price)}
              </span>
              {left.gt(0) && (
                <>
                  <span className="text-gray-500">есть {formatNumber(stockOf(key))}</span>
                  <button
                    onClick={() => fundMegastructure(id, { [key]: wantOf(key) })}
                    disabled={!canGive(key)}
                    aria-label={`Внести: ${fundLabel(key)}`}
                    className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
                  >
                    Внести
                  </button>
                </>
              )}
            </div>
            <div className="w-full bg-gray-700 rounded-full h-1 mt-0.5">
              <div className={`h-1 rounded-full ${left.lte(0) ? 'bg-green-500' : 'bg-blue-500'}`} style={{ width: `${done * 100}%` }} />
            </div>
          </div>
        ))}
      </div>

      {open.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-1 mt-2 text-[10px] text-gray-400">
            <span>За раз — от запаса:</span>
            {SHARES.map((option) => {
              const chosen = exact === '' && share === option.value;
              return (
                <button
                  key={option.value}
                  onClick={() => {
                    setShare(option.value);
                    setExact('');
                  }}
                  aria-pressed={chosen}
                  className={`px-1.5 py-0.5 rounded ${chosen ? 'bg-cyan-700 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                >
                  {option.label}
                </button>
              );
            })}
            <input
              type="number"
              min={0}
              value={exact}
              onChange={(e) => setExact(e.target.value)}
              placeholder="или число"
              aria-label="Сколько вносить за раз"
              className="w-20 px-1 py-0.5 rounded bg-black/30 border border-gray-600 text-gray-200"
            />
          </div>
          <button
            onClick={giveAll}
            disabled={!open.some((line) => canGive(line.key))}
            className="w-full mt-2 px-3 py-1.5 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            Внести по всем позициям
          </button>
          <p className="text-[10px] text-gray-400 mt-1">Стройка начнётся сама, как только внесено всё.</p>
        </>
      ) : (
        isFullyFunded(id, funds) && (
          <button
            onClick={() => start(id)}
            disabled={locked}
            className="w-full mt-2 px-3 py-1.5 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            <GameIcon icon="🚀" /> Внесено всё — начать строительство
          </button>
        )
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
