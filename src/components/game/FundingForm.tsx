/**
 * ФОРМА ВЗНОСОВ — общая для мегаструктур и повторяемых исследований (bigplan 72): у каждой позиции — сколько
 * осталось, как быстро прибывает и через сколько закроется, а если не прибывает — чем её делают (bigplan 73).
 * Что можно внести, решает `plan` того, за что платят; форма только спрашивает его и показывает ответ.
 */
import { useState } from 'react';
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../../core/math/format';
import { costLabel } from '../../core/i18n/costLabel';
import { roughTime } from '../../core/i18n/roughTime';
import type { Funds } from '../../core/systems/funding';
import type { FundingOutlook } from '../../core/systems/fundingOutlook';
import { Meter } from '../ui';
import { PlaceLink } from './PlaceLink';

const SHARES = [
  { value: 0.1, label: '10 %' },
  { value: 0.5, label: '50 %' },
  { value: 1, label: 'всё' },
];

interface FundingFormProps<K extends string> {
  lines: FundingOutlook<K>[];
  /** Сколько на самом деле спишется, если хотеть `want`. Пусто — вносить нечего. */
  plan: (want: Funds<K>) => Funds<K>;
  onFund: (want: Funds<K>) => void;
  locked: boolean;
  /** Какая доля запаса выбрана сразу. */
  defaultShare: number;
  /** Кнопка, когда запаса хватает на весь остаток: «Добить до уровня». */
  finish: string;
}

export function FundingForm<K extends string>({ lines, plan, onFund, locked, defaultShare, finish }: FundingFormProps<K>) {
  const [share, setShare] = useState(defaultShare);
  /** Точное количество за раз; пусто — доля запаса. */
  const [exact, setExact] = useState('');

  const exactAmount = Number(exact);
  const wantOf = ({ stock }: FundingOutlook<K>): Decimal =>
    exact !== '' && Number.isFinite(exactAmount) ? D(Math.max(0, exactAmount)) : stock.mul(share);
  const one = (line: FundingOutlook<K>) => ({ [line.key]: wantOf(line) }) as Funds<K>;

  const open = lines.filter((line) => line.left.gt(0));
  const closed = lines.filter((line) => line.left.lte(0));
  const rest = Object.fromEntries(open.map((line) => [line.key, line.left])) as Funds<K>;
  const finishing = plan(rest);
  const canFinish = !locked && open.length > 0 && open.every(({ key, left }) => finishing[key]?.gte(left));
  const everything = Object.assign({}, ...open.map(one)) as Funds<K>;
  // Запас с десятикратным избытком: любая доля закроет остаток, и выбирать её незачем.
  const hasStock = !locked && open.some((line) => line.stock.gt(0) && line.stock.mul(SHARES[0].value).lt(line.left));

  return (
    <div className="space-y-2 text-[0.75rem] leading-snug">
      {canFinish && (
        <button type="button" className="btn-primary hud-touch w-full" onClick={() => onFund(rest)}>
          {finish}
          {open.length <= 2 && `: ${open.map(({ key, left }) => `${costLabel(key)} ${formatNumber(left)}`).join(', ')}`}
        </button>
      )}

      <ul className="space-y-2">
        {open.map((line) => {
          const planned = locked ? undefined : plan(one(line))[line.key];
          // Единственная позиция закрывается целиком — это уже сделала кнопка сверху.
          const amount = canFinish && open.length === 1 && planned?.gte(line.left) ? undefined : planned;
          return (
            <li key={line.key}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2">
                    <span className="min-w-0 text-content-primary">{costLabel(line.key)}</span>
                    <span className="shrink-0 tabular-nums text-content-secondary">
                      {formatNumber(line.paid)} из {formatNumber(line.price)}
                    </span>
                  </p>
                  <Meter value={line.share} tone="info" className="mt-0.5" />
                </div>
                {amount && (
                  <button
                    type="button"
                    className="btn hud-touch shrink-0 px-2 py-0.5 text-[0.75rem] tabular-nums md:min-h-[26px]"
                    onClick={() => onFund(one(line))}
                    aria-label={`Внести: ${costLabel(line.key)} ${formatNumber(amount)}`}
                  >
                    Внести {formatNumber(amount)}
                  </button>
                )}
              </div>
              <Outlook line={line} />
            </li>
          );
        })}
      </ul>
      {closed.length > 0 && (
        <p className="text-accent">
          Внесено целиком: {closed.map(({ key, price }) => `${costLabel(key)} ${formatNumber(price)}`).join(', ')}.
        </p>
      )}

      {hasStock && (
        <div className="flex flex-wrap items-center gap-1.5 text-content-secondary">
          <span>За раз от запаса:</span>
          {SHARES.map((option) => {
            const chosen = exact === '' && share === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setShare(option.value);
                  setExact('');
                }}
                aria-pressed={chosen}
                className={`hud-touch rounded border px-2 py-0.5 ${
                  chosen ? 'border-accent text-accent' : 'border-edge text-content-secondary hover:text-content-primary'
                }`}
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
            className="hud-touch w-24 rounded border border-edge bg-black/30 px-1.5 py-0.5 text-content-primary"
          />
        </div>
      )}
      {/* У одной позиции эта кнопка повторила бы ту, что в строке. */}
      {hasStock && !canFinish && open.length > 1 && (
        <button
          type="button"
          className="btn-primary hud-touch w-full"
          disabled={Object.keys(plan(everything)).length === 0}
          onClick={() => onFund(everything)}
        >
          {exact === '' && share === 1 ? 'Внести всё, что есть' : 'Внести по всем позициям'}
        </button>
      )}
    </div>
  );
}

/** «осталось 987M, есть 4.2M · +20.1/с — ещё ≈ 13 ч» или «не производится · делает «Завод…» ▸». */
function Outlook({ line: { left, stock, full, waits, perSecond, seconds, source } }: { line: FundingOutlook }) {
  return (
    <p className="mt-1 text-content-muted">
      осталось {formatNumber(left)}, {stock.gt(0) ? `есть ${formatNumber(stock)}` : 'в запасе пусто'}
      {seconds === 0 ? (
        <span className="text-accent"> · хватает</span>
      ) : seconds !== null ? (
        <>
          {' '}
          · <span className="text-accent">+{formatNumber(perSecond)}/с</span> — ещё ≈ {roughTime(seconds)}
          {/* Срок — от выпуска, который сейчас стоит: пока склад полон, он не идёт. */}
          {full && <span className="text-warning">, как только внесёте: склад полон</span>}
        </>
      ) : (
        source && (
          <span className="text-warning">
            {' '}
            · {source.text} {source.link && <PlaceLink target={source.link.target}>{source.link.label}</PlaceLink>}
          </span>
        )
      )}
      {waits && <span className="text-warning"> · склад полон, выпуск стоит: внесите — пойдёт дальше</span>}
      {full && source && <span className="text-warning"> · склад полон</span>}
    </p>
  );
}
