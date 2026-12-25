/**
 * ГДЕ ВЗЯТЬ ВЛИЯНИЕ И СКОЛЬКО ЖДАТЬ (bigplan 77). «Не хватает: влияния 300» при приходе +0.00/с не открылось бы
 * никогда, а источники называла одна «Политика».
 */
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../../../core/math/format';
import { formatRemaining } from '../../../core/systems/jobs';
import { PlaceLink } from '../PlaceLink';
import { useInfluenceFlow } from '../useInfluenceFlow';

export function InfluenceSource({ lack }: { lack: Decimal | number }) {
  const { income, upkeep } = useInfluenceFlow();
  const flow = income - upkeep;
  const rate = `${flow < 0 ? '−' : '+'}${formatNumber(D(Math.abs(flow)))}/с`;
  return (
    <p className="text-content-muted">
      Влияние дают <PlaceLink target={{ to: 'market', tab: 'contracts' }}>контракты</PlaceLink> и{' '}
      <PlaceLink target={{ to: 'building', buildingId: 'political_center_mk1' }}>Политический Центр</PlaceLink>.{' '}
      {flow > 0 ? `При ${rate} накопится за ${formatRemaining(D(lack).div(flow).toNumber() * 1000)}.` : `Сейчас приход ${rate}: само не накопится.`}
    </p>
  );
}
