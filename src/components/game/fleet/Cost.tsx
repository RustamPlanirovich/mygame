/** Цена и нехватка во «Флоте»: одна запись на постройку, улучшение и ремонт. */
import { costLabel } from '../../../core/i18n/costLabel';
import { formatHave, formatPrice } from '../../../core/math/format';
import type { CostLine } from '../../../core/systems/shipCost';
import type { ShortageRow } from '../../../core/systems/shortage';
import { supplyGoalLink } from '../../../features/supplyLinks';
import { BuyMissing } from '../BuyMissing';
import { PlaceLink } from '../PlaceLink';

/**
 * «Сталь 100 · Оружие 5»: нехватка — цветом. Сколько есть, говорим (`have`) только там, где рядом не стоит «Не хватает»:
 * иначе одно и то же недостающее было написано дважды (bigplan 77).
 */
export function CostText({ lines, have: showHave = false }: { lines: readonly CostLine[]; have?: boolean }) {
  // Ремонт царапины берёт тысячную долю корпуса, и в цене стояло «Космический корабль 0» (bigplan 77).
  const shown = lines.filter(({ need, short }) => short || formatPrice(need) !== '0');
  return (
    <>
      {shown.map(({ id, need, have, short }, i) => (
        <span key={id} className={short ? 'text-warning' : ''}>
          {i > 0 && ' · '}
          {costLabel(id)} {short && showHave ? `${formatHave(have)} из ` : ''}
          {formatPrice(need)}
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
