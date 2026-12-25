/**
 * График цены на «Торговле»: свёрнут, но в заголовке — сейчас, самая низкая и самая высокая (bigplan 73).
 *
 * Рисуем цену ПРОДАЖИ игрока. Котировка — третья цена на экране, и «8.74» под «Продать по 14.0» сравнить было не с
 * чем (bigplan 77).
 */
import { D, formatNumber } from '../../../core/math/format';
import { Fold } from '../../ui';

function Line({ points }: { points: readonly number[] }) {
  const min = Math.min(...points);
  const span = Math.max(...points) - min || 1;
  const at = (price: number, i: number) => ({ x: (i / (points.length - 1)) * 100, y: 100 - ((price - min) / span) * 100 });
  const last = at(points[points.length - 1], points.length - 1);
  return (
    <svg viewBox="0 0 100 100" className="h-20 w-full text-content-faint" role="img" aria-label="График цены">
      <rect x={0} y={0} width={100} height={100} fill="transparent" stroke="currentColor" opacity={0.4} />
      {[25, 50, 75].map((y) => (
        <line key={y} x1={0} y1={y} x2={100} y2={y} stroke="currentColor" opacity={0.25} />
      ))}
      <polyline
        points={points.map((p, i) => at(p, i)).map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        className="text-accent"
      />
      <circle cx={last.x} cy={last.y} r={2.2} fill="currentColor" className="text-accent" />
    </svg>
  );
}

export function SpotPriceChart({ quotes, sellMultiplier }: { quotes: readonly number[]; sellMultiplier: number }) {
  const points = quotes.map((quote) => quote * sellMultiplier);
  const ready = points.length > 1;
  const price = (value: number) => formatNumber(D(value));
  return (
    <Fold
      title="Почём продавали"
      note={ready ? `сейчас ${price(points[points.length - 1])} · была от ${price(Math.min(...points))} до ${price(Math.max(...points))}` : undefined}
    >
      {ready ? <Line points={points} /> : <p className="text-xs text-content-muted">График появится со следующим обновлением цен.</p>}
    </Fold>
  );
}
