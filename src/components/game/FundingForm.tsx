/**
 * ФОРМА ВЗНОСОВ — общая для мегаструктур и повторяемых исследований (bigplan 72): сколько внесено по
 * каждой позиции, сколько осталось, сколько есть и кнопки «внести». Что можно внести, решает `plan` того,
 * за что платят; форма только спрашивает его и показывает ответ.
 */
import { useState } from 'react';
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../../core/math/format';
import { costLabel } from '../../core/i18n/costLabel';
import { laggingLine, paidShare, type FundingLine, type Funds } from '../../core/systems/funding';

const SHARES = [
  { value: 0.1, label: '10 %' },
  { value: 0.5, label: '50 %' },
  { value: 1, label: 'всё' },
];

interface FundingFormProps<K extends string> {
  lines: FundingLine<K>[];
  stockOf: (key: K) => Decimal;
  /** Сколько на самом деле спишется, если хотеть `want`. Пусто — кнопка не нажимается. */
  plan: (want: Funds<K>) => Funds<K>;
  onFund: (want: Funds<K>) => void;
  locked: boolean;
  /** Какая доля запаса выбрана сразу. */
  defaultShare: number;
  /** Что случится, когда внесут всё, и что будет со взносами. */
  note: string;
}

export function FundingForm<K extends string>({ lines, stockOf, plan, onFund, locked, defaultShare, note }: FundingFormProps<K>) {
  const [share, setShare] = useState(defaultShare);
  /** Точное количество за раз; пусто — доля запаса. */
  const [exact, setExact] = useState('');

  const exactAmount = Number(exact);
  const wantOf = (key: K): Decimal =>
    exact !== '' && Number.isFinite(exactAmount) ? D(Math.max(0, exactAmount)) : stockOf(key).mul(share);
  const one = (key: K) => ({ [key]: wantOf(key) }) as Funds<K>;
  const open = lines.filter((line) => line.left.gt(0));
  const everything = Object.assign({}, ...open.map(({ key }) => one(key))) as Funds<K>;
  // Что держит остальное: по нему считаются вехи седьмой главы, а среднее об этом молчит (bigplan 73).
  const worst = laggingLine(lines);
  const uneven = worst.share < paidShare(lines);
  const canGive = (want: Funds<K>) => !locked && Object.keys(plan(want)).length > 0;

  return (
    <>
      <div className="flex justify-between text-[10px] mb-1">
        <span className="font-semibold text-gray-300 uppercase">Взносы</span>
        <span className="text-gray-300">
          внесено {Math.floor(paidShare(lines) * 100)} %
          {uneven && ` · отстаёт ${costLabel(worst.key)}, ${Math.floor(worst.share * 100)} %`}
        </span>
      </div>

      <div className="space-y-1">
        {lines.map(({ key, price, paid, left, share: done }) => (
          <div key={key} className="text-[10px]">
            <div className="flex items-center gap-1">
              <span className={`flex-1 min-w-0 ${left.lte(0) ? 'text-green-400' : 'text-gray-200'}`}>
                {costLabel(key)}: {formatNumber(paid)} из {formatNumber(price)}
                {left.gt(0) && <span className="text-gray-400"> · осталось {formatNumber(left)}, есть {formatNumber(stockOf(key))}</span>}
              </span>
              {left.gt(0) && (
                <button
                  onClick={() => onFund(one(key))}
                  disabled={!canGive(one(key))}
                  aria-label={`Внести: ${costLabel(key)}`}
                  className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
                >
                  Внести
                </button>
              )}
            </div>
            <div className="w-full bg-gray-700 rounded-full h-1 mt-0.5">
              <div className={`h-1 rounded-full ${left.lte(0) ? 'bg-green-500' : 'bg-blue-500'}`} style={{ width: `${done * 100}%` }} />
            </div>
          </div>
        ))}
      </div>

      {open.length > 0 && (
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
            onClick={() => onFund(everything)}
            disabled={!canGive(everything)}
            className="w-full mt-2 px-3 py-1.5 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            {exact === '' && share === 1 ? 'Внести всё, что есть' : 'Внести по всем позициям'}
          </button>
          <p className="text-[10px] text-gray-400 mt-1">{note}</p>
        </>
      )}
    </>
  );
}
