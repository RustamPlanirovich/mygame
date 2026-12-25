/**
 * «Создать предложение»: кому, что отдаю, что взамен (bigplan 73, 77).
 *
 * «Кому» стояло внизу формы списком имён, в котором были только торговавшие на бирже: на вкладке «Одному игроку»
 * выбрать одного игрока было нельзя, и почему — не сказано. Теперь это первый вопрос, а игрока ищут по имени.
 */
import { useMemo, useState } from 'react';
import { ActionButton, Alert, EmptyState, Segmented } from '../../ui';
import { useMarketStore } from '../../../features/marketStore';
import { formatAmount } from '../../../features/marketEscrow';
import { parseAmountInput } from '../../../features/vaultBridge';
import { D } from '../../../core/math/format';
import { MARKET_CONSTANTS } from '../../../core/gameTypes.market';
import type { TradeResourceType } from '../../../core/gameTypes.market';
import { RESOURCE_NAMES, TRADEABLE_RESOURCES } from './resourceLabels';
import { BuyerPicker, type Buyer } from './BuyerPicker';

type Audience = 'one' | 'any';

const AUDIENCES = [
  { id: 'one', label: 'Одному игроку' },
  { id: 'any', label: 'Любому' },
] as const;

const KINDS = [
  { id: 'sale', label: 'Кредиты' },
  { id: 'barter', label: 'Другой товар' },
] as const;

const DURATIONS = [
  { hours: 1, label: '1 час' },
  { hours: 6, label: '6 часов' },
  { hours: 24, label: '24 часа' },
  { hours: 72, label: '3 дня' },
  { hours: 168, label: '7 дней' },
];

export function CreateOffer({ onBack, onCreated }: { onBack: () => void; onCreated: () => void }) {
  const vaultBalances = useMarketStore((s) => s.vaultBalances);
  const createDirectOffer = useMarketStore((s) => s.createDirectOffer);
  const setActiveTab = useMarketStore((s) => s.setActiveTab);

  const [kind, setKind] = useState<'sale' | 'barter'>('sale');
  const [offerResource, setOfferResource] = useState<TradeResourceType | ''>('');
  const [offerAmount, setOfferAmount] = useState('');
  const [wantCredits, setWantCredits] = useState('');
  const [wantResource, setWantResource] = useState<TradeResourceType | ''>('');
  const [wantAmount, setWantAmount] = useState('');
  const [audience, setAudience] = useState<Audience>('one');
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [message, setMessage] = useState('');
  const [durationHours, setDurationHours] = useState<number>(MARKET_CONSTANTS.DEFAULT_OFFER_HOURS);
  const [error, setError] = useState<string | null>(null);
  // Своё, а не offersLoading: список перечитывается раз в полминуты, и кнопка мигала бы «Отправляем…».
  const [sending, setSending] = useState(false);

  /** Отдавать можно только то, что свободно лежит в сейфе. */
  const sellable = useMemo(
    () =>
      TRADEABLE_RESOURCES.filter((resource) => {
        const row = vaultBalances[resource];
        return row && D(row.available).gt(0);
      }),
    [vaultBalances],
  );

  const available = offerResource ? vaultBalances[offerResource]?.available ?? '0' : '0';
  const parsedOffer = offerAmount ? parseAmountInput(offerAmount) : null;
  const tooMuch = parsedOffer && 'amount' in parsedOffer && D(parsedOffer.amount).gt(D(available));

  const submit = async () => {
    setError(null);
    if (!offerResource) {
      setError('Выберите ресурс, который отдаёте.');
      return;
    }
    const offer = parseAmountInput(offerAmount);
    if ('error' in offer) {
      setError(`Количество: ${offer.error}`);
      return;
    }
    if (D(offer.amount).gt(D(available))) {
      setError(`В сейфе свободно только ${formatAmount(available)}.`);
      return;
    }

    let want: { wantCredits?: string; wantResource?: TradeResourceType; wantAmount?: string };
    if (kind === 'sale') {
      const price = parseAmountInput(wantCredits);
      if ('error' in price) {
        setError(`Цена: ${price.error}`);
        return;
      }
      want = { wantCredits: price.amount };
    } else {
      if (!wantResource) {
        setError('Выберите ресурс, который хотите получить.');
        return;
      }
      if (wantResource === offerResource) {
        setError('Обмен ресурса на самого себя не имеет смысла.');
        return;
      }
      const amount = parseAmountInput(wantAmount);
      if ('error' in amount) {
        setError(`Количество обмена: ${amount.error}`);
        return;
      }
      want = { wantResource, wantAmount: amount.amount };
    }

    setSending(true);
    const result = await createDirectOffer({
      offerResource,
      offerAmount: offer.amount,
      ...want,
      buyerId: audience === 'one' ? (buyer?.id ?? null) : null,
      message: message.trim() || undefined,
      durationHours,
    });
    setSending(false);

    if (result.ok) {
      onCreated();
    } else {
      setError(result.message ?? 'Не удалось создать предложение.');
    }
  };

  const submitReason = sending
    ? 'Отправляем…'
    : audience === 'one' && !buyer
      ? 'Выберите игрока — или предложите любому.'
      : !offerResource
        ? 'Выберите, что отдаёте.'
        : !offerAmount
          ? 'Укажите, сколько отдаёте.'
          : tooMuch
            ? 'В сейфе столько нет.'
            : !(kind === 'sale' ? wantCredits : wantAmount)
              ? 'Укажите, что хотите получить.'
              : null;

  const back = (
    <button type="button" className="btn btn-ghost hud-touch text-xs" onClick={onBack}>
      ← К списку
    </button>
  );

  if (sellable.length === 0) {
    return (
      <div className="space-y-2">
        {back}
        <EmptyState
          title="В сейфе нет свободного товара"
          hint="Предложить можно только то, что лежит в сейфе: сначала внесите товар со склада."
          action={
            <button type="button" className="btn btn-primary hud-touch text-xs" onClick={() => setActiveTab('vault')}>
              Открыть «Сейф»
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {back}
      <div className="card space-y-2 p-2.5">
        <h4 className="text-xs font-semibold text-content-primary">Кому</h4>
        <Segmented items={AUDIENCES} value={audience} onChange={setAudience} label="Кому предложить" className="flex w-full" />
        {audience === 'one' && <BuyerPicker value={buyer} onChange={setBuyer} />}
      </div>

      <div className="grid grid-cols-1 gap-2">
        {/* Отдаю */}
        <div className="card space-y-2 p-2.5">
          <h4 className="text-xs font-semibold text-content-primary">Отдаю</h4>
          <select
            value={offerResource}
            onChange={(e) => setOfferResource(e.target.value as TradeResourceType)}
            className="hud-touch w-full px-2 py-1.5 text-sm"
          >
            <option value="">Товар из сейфа…</option>
            {sellable.map((resource) => (
              <option key={resource} value={resource}>
                {RESOURCE_NAMES[resource]} ({formatAmount(vaultBalances[resource]?.available ?? '0')})
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <input
              type="text"
              inputMode="decimal"
              value={offerAmount}
              onChange={(e) => setOfferAmount(e.target.value)}
              placeholder="Количество"
              className="hud-touch w-full min-w-0 px-2 py-1.5 text-sm"
            />
            <button
              type="button"
              className="btn btn-ghost hud-touch text-xs shrink-0"
              disabled={!offerResource}
              onClick={() => setOfferAmount(available)}
            >
              Всё
            </button>
          </div>
          {offerResource && (
            <p className="text-xs text-content-muted">
              Свободно в сейфе: {formatAmount(available)}
            </p>
          )}
          {parsedOffer && 'error' in parsedOffer && (
            <p className="text-xs text-danger">{parsedOffer.error}</p>
          )}
          {tooMuch && <p className="text-xs text-danger">Больше, чем свободно в сейфе.</p>}
        </div>

        {/* Хочу */}
        <div className="card space-y-2 p-2.5">
          <h4 className="text-xs font-semibold text-content-primary">Хочу получить</h4>
          <Segmented items={KINDS} value={kind} onChange={setKind} label="Что взамен" className="flex w-full" />
          {kind === 'sale' ? (
            <>
              <input
                type="text"
                inputMode="decimal"
                value={wantCredits}
                onChange={(e) => setWantCredits(e.target.value)}
                placeholder="Цена в кредитах"
                className="hud-touch w-full px-2 py-1.5 text-sm"
              />
              <p className="text-xs text-content-muted">
                Покупатель заплатит ровно эту сумму; комиссию биржи платите вы, из полученных
                кредитов.
              </p>
            </>
          ) : (
            <>
              <select
                value={wantResource}
                onChange={(e) => setWantResource(e.target.value as TradeResourceType)}
                className="hud-touch w-full px-2 py-1.5 text-sm"
              >
                <option value="">Товар…</option>
                {TRADEABLE_RESOURCES.filter((r) => r !== offerResource).map((resource) => (
                  <option key={resource} value={resource}>
                    {RESOURCE_NAMES[resource]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                value={wantAmount}
                onChange={(e) => setWantAmount(e.target.value)}
                placeholder="Количество"
                className="hud-touch w-full px-2 py-1.5 text-sm"
              />
              <p className="text-xs text-content-muted">С обмена комиссии нет.</p>
            </>
          )}
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-content-muted">Срок</span>
        <select
          value={durationHours}
          onChange={(e) => setDurationHours(Number(e.target.value))}
          className="hud-touch w-full px-2 py-1.5 text-sm"
        >
          {DURATIONS.map((d) => (
            <option key={d.hours} value={d.hours}>
              {d.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-content-muted">
          Сообщение (необязательно)
        </span>
        <textarea
          value={message}
          maxLength={500}
          rows={2}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Например: обменяю на титан по курсу 1:3"
          className="w-full resize-none px-2 py-1.5 text-sm"
        />
      </label>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="space-y-2">
        <ActionButton block tone="primary" reason={submitReason} onClick={() => void submit()}>
          Создать предложение
        </ActionButton>
        <p className="text-xs text-content-muted">
          Товар заморозится в сейфе сразу и вернётся, если отменить или выйдет срок.
        </p>
      </div>
    </div>
  );
}
