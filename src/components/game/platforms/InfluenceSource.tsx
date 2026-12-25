/**
 * ГДЕ ВЗЯТЬ ВЛИЯНИЕ И СКОЛЬКО ЖДАТЬ (bigplan 77). «Не хватает: влияния 300» при приходе +0.00/с не открылось бы
 * никогда, а источники называла одна «Политика».
 */
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../../../core/math/format';
import { formatRemaining } from '../../../core/systems/jobs';
import { PlaceLink } from '../PlaceLink';
import { useInfluenceFlow } from '../useInfluenceFlow';

/** «накопится за 5м 00с»; не копится — null. `flow` — приход за вычетом содержания политик. */
export const influenceWait = (lack: Decimal | number, flow: number): string | null =>
  flow > 0 && D(lack).gt(0) ? `накопится за ${formatRemaining(D(lack).div(flow).toNumber() * 1000)}` : null;

/** `lack` — сколько не хватает на одну покупку; без него — только источники и приход (список галактик). */
export function InfluenceSource({ lack }: { lack?: Decimal | number }) {
  const { income, upkeep } = useInfluenceFlow();
  const flow = income - upkeep;
  const wait = lack === undefined ? null : influenceWait(lack, flow);
  return (
    <p className="text-content-muted">
      Влияние дают <PlaceLink target={{ to: 'market', tab: 'contracts' }}>контракты</PlaceLink> и{' '}
      <PlaceLink target={{ to: 'building', buildingId: 'political_center_mk1' }}>Политический Центр</PlaceLink>. Сейчас приход{' '}
      {flow < 0 ? '−' : '+'}
      {formatNumber(D(Math.abs(flow)))}/с{wait ? `: ${wait}` : flow > 0 ? '' : ': само не накопится'}.
    </p>
  );
}
