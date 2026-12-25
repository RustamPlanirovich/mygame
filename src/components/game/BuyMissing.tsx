/** «Купить 5 за 834 ₡ ▸» — одна ссылка на каталог, флот, платформы и цель; открывает «Торговлю» с товаром и числом (bigplan 77). */
import { formatNumber } from '../../core/math/format';
import type { MissingOffer } from '../../core/systems/missingGoods';
import { pieces } from '../../core/systems/spotDeal';
import { PlaceLink } from './PlaceLink';

export function BuyMissing({ offer, onGo }: { offer: MissingOffer; onGo?: () => void }) {
  const { good, amount, credits, affordable } = offer;
  return (
    <PlaceLink target={{ to: 'market', tab: 'spot', good, amount: amount.toString() }} onGo={onGo}>
      {/* Не хватает и кредитов — цена остаётся: по ней решают, копить или строить завод. */}
      Купить {pieces(amount)} {affordable ? 'за' : '— нужно'} {formatNumber(credits)} ₡
    </PlaceLink>
  );
}
