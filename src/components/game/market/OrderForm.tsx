/**
 * Форма заявки другим игрокам.
 *
 * Торговать можно только тем, что лежит в СЕЙФЕ БИРЖИ. Поэтому форма показывает покрытие и не даёт отправить
 * заявку, которую сервер всё равно отклонит, — а недостающее довозит со склада сама (VaultTopUp, bigplan 73).
 */

import { useEffect, useMemo, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { useUiStore } from '../../../features/uiStore';
import { amountInText, orderEscrowRequirement, formatAmount } from '../../../features/marketEscrow';
import { D, formatNumber } from '../../../core/math/format';
import { amountFromText } from '../../../core/math/amountDraft';
import { ActionButton, Alert, Segmented } from '../../ui';
import { PlaceLink } from '../PlaceLink';
import { BrokerWarning } from './BrokerWarning';
import { RESOURCE_NAMES, TRADEABLE_RESOURCES } from './resourceLabels';
import type { TradeResourceType } from '../../../core/gameTypes.market';
import { MARKET_CONSTANTS, VAULT_CREDITS } from '../../../core/gameTypes.market';
import { VIP_PARTNER_SHARE, VIP_PRICE_TOLERANCE } from '../../../core/constants/exchangeParams';
import { useSpotPrices } from '../../../hooks/useSpotPrices';
import { useStorageRoom } from '../../../hooks/useStorageRoom';
import { betterOnSpot } from '../../../core/market/spotAdvice';
import { checkStorageRoom, storageRoomNotice } from '../../../core/systems/storageRoom';
import { vaultShortfall } from '../../../core/systems/vaultGoods';
import { VaultTopUp } from './VaultTopUp';

const EMPTY_ROW = { available: '0', locked: '0' };

const SIDES = [
  { id: 'buy', label: 'Купить' },
  { id: 'sell', label: 'Продать' },
] as const;

export function OrderForm() {
  // Узкие селекторы: форма перерисовывается только на своих полях, а не на
  // каждой загрузке книги заявок, истории и лидерборда.
  const type = useMarketStore((s) => s.orderFormType);
  const resource = useMarketStore((s) => s.orderFormResource);
  const quantityText = useMarketStore((s) => s.orderFormQuantity);
  const priceText = useMarketStore((s) => s.orderFormPrice);
  const setOrderFormType = useMarketStore((s) => s.setOrderFormType);
  const setOrderFormResource = useMarketStore((s) => s.setOrderFormResource);
  const setOrderFormQuantity = useMarketStore((s) => s.setOrderFormQuantity);
  const setOrderFormPrice = useMarketStore((s) => s.setOrderFormPrice);
  const setSelectedResource = useMarketStore((s) => s.setSelectedResource);
  const createOrder = useMarketStore((s) => s.createOrder);
  const sending = useMarketStore((s) => s.orderSending);
  const traded = useMarketStore((s) => s.tradedGoods);

  const myFeePercent = useMarketStore((s) => s.myFeePercent);
  const myVipVolume = useMarketStore((s) => s.myVipVolume);
  const vaultLoadedAt = useMarketStore((s) => s.vaultLoadedAt);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const vaultRow = useMarketStore((s) => (s.orderFormResource ? s.vaultBalances[s.orderFormResource] : undefined)) ?? EMPTY_ROW;

  useEffect(() => {
    if (vaultLoadedAt === 0) fetchVault();
  }, [vaultLoadedAt, fetchVault]);

  /*
   * Форма открывается с товаром: пустой список прятал и книгу заявок. Товар «Торговли» — если им торгуют и здесь, иначе
   * первый, на который есть заявки: на пустой книге решали, что пуста вся биржа (bigplan 77).
   */
  useEffect(() => {
    const store = useMarketStore.getState();
    if (store.orderFormResource || !traded) return;
    const spot = useUiStore.getState().spotGood;
    const first = (traded.find((g) => g.resource === spot) ?? traded[0])?.resource ?? spot ?? 'ore';
    store.setOrderFormResource(first);
    store.setSelectedResource(first);
  }, [traded]);

  const selling = type === 'sell';
  const quantity = amountFromText(quantityText);
  const price = amountFromText(priceText);
  const own = selling ? vaultRow : vaultCredits;

  /** Покрытие: что удерживается, сколько нужно и сколько не хватает. */
  const coverage = useMemo(() => {
    const amount = amountFromText(quantityText);
    const unit = amountFromText(priceText);
    if (!resource || amount.lte(0) || unit.lte(0)) return null;
    const requirement = orderEscrowRequirement(type, resource, amount.toString(), unit.toString(), myFeePercent);
    // Оборот в кредитах одинаков для обеих сторон; отличается только, кто платит
    // комиссию из чего: покупатель добавляет к залогу, продавец теряет из выручки.
    const turnover = amount.mul(unit);
    const fee = selling ? turnover.mul(D(myFeePercent)).div(100) : requirement.fee;
    return { ...requirement, shortfall: vaultShortfall(D(requirement.required), D(own.available)), fee, net: turnover.sub(fee) };
  }, [resource, type, quantityText, priceText, myFeePercent, selling, own.available]);

  /*
   * Замечание про склад. Купленное на бирже падает в СЕЙФ, у которого потолка нет, — потерять товар нельзя. Но
   * забрать его на базу можно только в пределах склада, и узнавать об этом после покупки поздно.
   */
  const storage = useStorageRoom(!selling && resource ? resource : null);
  const room =
    selling || !resource || !storage.known
      ? null
      : storageRoomNotice(checkStorageRoom(quantity, storage.held, storage.cap), RESOURCE_NAMES[resource], 'stuck');

  const spot = useSpotPrices(resource);
  const better = spot && betterOnSpot(type, price, myFeePercent, spot);
  const { withOrders, others } = useMemo(() => {
    const ids = new Set(traded?.map((g) => g.resource));
    return { withOrders: TRADEABLE_RESOURCES.filter((id) => ids.has(id)), others: TRADEABLE_RESOURCES.filter((id) => !ids.has(id)) };
  }, [traded]);

  const reason = sending
    ? 'Отправляем…'
    : !resource
      ? 'Выберите товар.'
      : quantity.lte(0)
        ? 'Укажите количество.'
        : quantity.lt(MARKET_CONSTANTS.MIN_ORDER_QUANTITY)
          ? `Не меньше ${MARKET_CONSTANTS.MIN_ORDER_QUANTITY} за заявку.`
          : price.lte(0)
            ? 'Укажите цену — или нажмите на чужую заявку ниже.'
            : coverage?.shortfall.gt(0)
              ? 'Сначала внесите недостающее в сейф.'
              : null;

  const chooseResource = (next: TradeResourceType) => {
    setOrderFormResource(next);
    setSelectedResource(next);
  };

  return (
    <section className="space-y-2.5 rounded-md border border-edge p-2">
      <Segmented items={SIDES} value={type} onChange={setOrderFormType} label="Купить или продать" className="flex w-full" />

      <label className="block space-y-1 text-xs text-content-muted">
        <span className="flex flex-wrap justify-between gap-x-2">
          <span>Товар</span>
          <span>
            в сейфе {selling ? 'его' : ''}{' '}
            <span className="font-mono tabular-nums text-content-primary">
              {formatAmount(own.available)}
              {!selling && ' ₡'}
            </span>
            {D(own.locked).gt(0) && ` · заморожено ${formatAmount(own.locked)}`}
          </span>
        </span>
        <select
          value={resource ?? ''}
          onChange={(e) => chooseResource(e.target.value as TradeResourceType)}
          className="hud-touch w-full px-2 py-1.5 text-sm"
        >
          {!resource && <option value="">Выберите товар…</option>}
          {withOrders.length > 0 && (
            <optgroup label="Есть заявки">
              {withOrders.map((id) => (
                <option key={id} value={id}>
                  {RESOURCE_NAMES[id]}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Заявок пока нет">
            {others.map((id) => (
              <option key={id} value={id}>
                {RESOURCE_NAMES[id]}
              </option>
            ))}
          </optgroup>
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 space-y-1 text-xs text-content-muted">
          <span className="block">Сколько</span>
          <input
            type="text"
            inputMode="decimal"
            value={quantityText}
            onChange={(e) => setOrderFormQuantity(e.target.value)}
            placeholder={`от ${MARKET_CONSTANTS.MIN_ORDER_QUANTITY}`}
            className="hud-touch w-full px-2 py-1.5 font-mono text-sm tabular-nums"
          />
        </label>
        <label className="min-w-0 space-y-1 text-xs text-content-muted">
          <span className="block">Цена за единицу, ₡</span>
          <input
            type="text"
            inputMode="decimal"
            value={priceText}
            onChange={(e) => setOrderFormPrice(e.target.value)}
            placeholder={spot ? formatNumber((selling ? null : spot.buy) ?? spot.sell) : ''}
            className="hud-touch w-full px-2 py-1.5 font-mono text-sm tabular-nums"
          />
        </label>
      </div>

      {spot && resource && (
        <p className="text-xs text-content-muted">
          В <PlaceLink target={{ to: 'market', tab: 'spot', good: resource }}>«Торговле»</PlaceLink> сейчас:{' '}
          {spot.buy ? `купить ${formatNumber(spot.buy)} ₡, ` : ''}продать {formatNumber(spot.sell)} ₡.
          {better && (
            <span className="block text-warning">
              {selling ? 'Там получите больше' : 'Там дешевле'}, и ждать никого не нужно.
            </span>
          )}
        </p>
      )}

      {/* Итог: сколько заморозится и что получится на выходе */}
      {coverage && (
        <p className="text-xs text-content-muted">
          {selling ? (
            <>
              Получите ≈ <span className="font-mono text-accent">{formatAmount(coverage.net)} ₡</span>: комиссия {myFeePercent} % —{' '}
              {formatAmount(coverage.fee)} ₡.
            </>
          ) : (
            <>
              Заморозится <span className="font-mono text-content-primary">{formatAmount(coverage.required)} ₡</span>, из них комиссия{' '}
              {myFeePercent} % — {formatAmount(coverage.fee)} ₡. Купите дешевле — разница вернётся.
            </>
          )}
          {/* Что именно засчитывается, игрок должен узнать до сделки, а не по стоящему счётчику (аудит 12.2026, п. 136) */}
          {myVipVolume !== null && myVipVolume < MARKET_CONSTANTS.VIP_VOLUME_THRESHOLD && (
            <span className="mt-1 block">
              Комиссия {MARKET_CONSTANTS.VIP_FEE_PERCENT} % — после оборота {formatAmount(MARKET_CONSTANTS.VIP_VOLUME_THRESHOLD)} ₡, у вас{' '}
              {formatAmount(myVipVolume)}. Засчитываются сделки не дальше {VIP_PRICE_TOLERANCE.get()} % от рыночной цены
              {VIP_PARTNER_SHARE.get() < 100 &&
                `, с одним игроком — до ${formatAmount((MARKET_CONSTANTS.VIP_VOLUME_THRESHOLD * VIP_PARTNER_SHARE.get()) / 100)} ₡`}
              ; адресные — нет.
            </span>
          )}
        </p>
      )}
      {room && (
        <p className="text-xs text-warning">
          {room.title}. {room.text}
        </p>
      )}
      {resource && coverage?.shortfall.gt(0) && (
        <VaultTopUp resource={selling ? resource : VAULT_CREDITS} shortfall={coverage.shortfall} />
      )}

      {/* Не хватает в сейфе — следующий шаг выше, «Внести»: двух главных кнопок разом быть не должно (bigplan 77). */}
      <ActionButton block tone={coverage?.shortfall.gt(0) ? 'default' : 'primary'} reason={reason} onClick={() => void createOrder()}>
        {selling ? 'Выставить продажу' : 'Выставить покупку'}
      </ActionButton>
      <PlacedOrder />
    </section>
  );
}

/**
 * Чем кончилась заявка — и купленное сразу забирают отсюда же (bigplan 77): «товар уже в сейфе биржи» посылало на другую
 * вкладку, где надо было снова найти товар и набрать количество.
 */
function PlacedOrder() {
  const placed = useMarketStore((s) => s.orderPlaced);
  const takeBought = useMarketStore((s) => s.takeBought);
  const busy = useMarketStore((s) => s.vaultBusy);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => setFailure(null), [placed]);
  if (!placed) return null;
  const { text, bought } = placed;
  return (
    <div className="space-y-1.5">
      <Alert tone="accent">{text}</Alert>
      {bought && (
        <>
          <ActionButton
            block
            reason={busy ? 'Переводим…' : null}
            onClick={() => void takeBought().then((r) => setFailure(r.ok ? null : (r.message ?? 'Не получилось.')))}
          >
            Забрать на базу: {RESOURCE_NAMES[bought.resource]}, {amountInText(bought.amount)}
          </ActionButton>
          <BrokerWarning good={bought.resource} incoming={D(bought.amount)} />
        </>
      )}
      {failure && <p className="text-xs text-danger">{failure}</p>}
    </div>
  );
}
