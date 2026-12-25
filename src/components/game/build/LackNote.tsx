/**
 * ЧЕГО НЕ ХВАТАЕТ НА ЦЕНУ И КАК ЭТО ЗАКРЫТЬ (bigplan 77) — одна подпись на каталог и улучшение здания.
 *
 * «Не хватает: Руда 20, Углерод 60» было просто текстом: рынок продавал это за 400 ₡, но узнавали об этом случайно, а
 * числа держали в голове. Теперь рядом — покупка ровно недостающего. Склад мал — ссылка на то, что его увеличит.
 */
import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { D, formatPrice } from '../../../core/math/format';
import { buildingGateOf, isInCatalog } from '../../../core/systems/buildingAccess';
import { missingOffer, type MissingOffer } from '../../../core/systems/missingGoods';
import { shortageNote, storageBuildingFor } from '../../../core/systems/priceWait';
import { costLines } from '../../../core/systems/shipCost';
import { shortageRows } from '../../../core/systems/shortage';
import { useGameStore } from '../../../features/gameStore';
import { BuyMissing } from '../BuyMissing';
import { Shortage } from '../fleet/Cost';
import { PlaceLink } from '../PlaceLink';
import { shortageNow, type Cost } from './useShortage';

interface Props {
  cost: Cost;
  credits: Decimal;
  /** Чья цена: само себе место здание не прибавит. */
  buildingId: string;
  onPlatform: boolean;
}

/** Числа идут раз в секунду: чаще их не прочитать, а таких подписей на экране десятки. */
const useSecond = () => useGameStore((s) => Math.floor(s.lastTick / 1000));

export function LackNote({ cost, credits, buildingId, onPlatform, offers = true }: Props & { offers?: boolean }) {
  useSecond();
  const state = useGameStore.getState();
  const shortage = shortageNow(cost, credits, state);
  const lack = shortageNote(shortage, (r) => state.resources[r]?.production ?? D(0));
  if (lack === '') return null;

  // Место мало — «не хватает» звало бы ждать того, что не наступит никогда.
  const small = Object.keys(shortage.tooSmall ?? {})[0] as ResourceType | undefined;
  if (small) {
    const gate = buildingGateOf(state);
    const storage = storageBuildingFor(small, state.buildings.filter((b) => isInCatalog(b, gate)));
    return (
      <p className="text-warning">
        {small === 'energy' ? 'Накопитель мал' : `Склад мал для ресурса «${resourceLabel(small)}»`}: помещается{' '}
        {formatPrice(shortage.tooSmall![small]!.cap)}
        {storage && storage.id !== buildingId && (
          <>
            {' — нужен '}
            {onPlatform ? (
              `«${storage.name}» на базе`
            ) : (
              <PlaceLink target={{ to: 'building', buildingId: storage.id }}>«{storage.name}»</PlaceLink>
            )}
          </>
        )}
      </p>
    );
  }

  const goods = offers
    ? (Object.keys(shortage.missing) as ResourceType[])
        .map((r) => missingOffer(r, cost[r] ?? D(0), state.resources[r]?.amount ?? D(0), state))
        .filter((offer): offer is MissingOffer => offer !== null)
    : [];
  return (
    <>
      <p className="text-warning">не хватает: {lack}</p>
      {goods.length > 0 && (
        <p className="flex flex-wrap gap-x-3">
          {goods.map((offer) => (
            <span key={offer.good}>
              {goods.length > 1 && `${resourceLabel(offer.good)}: `}
              <BuyMissing offer={offer} />
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** То же подробно, для раскрытой строки: где взять каждое — завод на карте, каталог, технология или рынок. */
export function LackSources({ cost, credits }: Pick<Props, 'cost' | 'credits'>) {
  useSecond();
  const state = useGameStore.getState();
  const lines = costLines({ ...cost, credits }, (id) =>
    id === 'credits' ? state.currency.credits : state.resources[id as ResourceType]?.amount,
  );
  return <Shortage rows={shortageRows(lines, state)} title="Где взять недостающее:" />;
}
