/** Цена и нехватка во «Флоте»: одна запись на постройку, улучшение и ремонт. */
import type Decimal from 'break_eternity.js';
import { costLabel } from '../../../core/i18n/costLabel';
import { formatNumber } from '../../../core/math/format';
import type { CostLine } from '../../../core/systems/shipCost';
import type { ShortageRow } from '../../../core/systems/shortage';
import { pieces } from '../../../core/systems/spotDeal';
import { supplyGoalLink } from '../../../features/supplyLinks';
import { BuyMissing } from '../BuyMissing';
import { PlaceLink } from '../PlaceLink';

/** Штуки — без дробей: «Сталь 8.00» читалась восемью сотыми (bigplan 77). Тысячи — сокращённо, как везде. */
const amount = (value: Decimal): string => (value.lt(1000) ? pieces(value) : formatNumber(value));

/** «Сталь 100 · Оружие 1 из 5»: нехватка — цветом и с тем, сколько есть. */
export function CostText({ lines }: { lines: readonly CostLine[] }) {
  return (
    <>
      {lines.map(({ id, need, have, short }, i) => (
        <span key={id} className={short ? 'text-warning' : ''}>
          {i > 0 && ' · '}
          {costLabel(id)} {short ? `${amount(have)} из ` : ''}
          {amount(need)}
        </span>
      ))}
    </>
  );
}

/**
 * Чего не хватает — ссылками: завод на карте, каталог, технология или рынок. `brief` — купить можно сразу, и других
 * способов рядом не называем: списку готовности хватает одной кнопки (bigplan 77).
 */
export function Shortage({ rows, brief = false, title = 'Не хватает:' }: { rows: readonly ShortageRow[]; brief?: boolean; title?: string }) {
  if (rows.length === 0) return null;
  return (
    <div className="text-warning">
      {title}
      <ul className="space-y-0.5">
        {rows.map((row) => {
          const source = row.placedId
            ? { label: 'Показать', target: { to: 'placed', buildingId: row.placedId } as const }
            : row.advice
              ? supplyGoalLink(row.advice)
              : null;
          // Покупка с числом уже рядом: вторая ссылка в ту же «Торговлю» ничего не добавит.
          const target = row.offer && (brief || source?.target.to === 'market') ? null : source;
          return (
            <li key={row.id}>
              {row.label}
              {row.hint && !(brief && row.offer) && <span className="text-content-muted"> — {row.hint}</span>}{' '}
              {row.offer && <BuyMissing offer={row.offer} />}
              {row.offer && target && ' · '}
              {target && <PlaceLink target={target.target}>{target.label}</PlaceLink>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
