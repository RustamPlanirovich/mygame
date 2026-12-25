/**
 * «Одному игроку» — прямые предложения игрокам.
 *
 * Книга заявок анонимна и сводит только «ресурс за кредиты». Здесь — адресные
 * сделки: продажа за кредиты И обмен «ресурс на ресурс», с сообщением и сроком.
 * Обе ноги проходят через сейф: товар продавца замораживается при создании
 * предложения, а обмен выполняется одной серверной транзакцией — поэтому
 * «принял и не заплатил» здесь невозможно.
 *
 * Один список с заголовками «Вам», «Всем», «Ваши» вместо четвёртого ряда вкладок (bigplan 77).
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, EmptyState, Fold, Modal, SkeletonRows } from '../../ui';
import { useMarketStore } from '../../../features/marketStore';
import { formatAmount, formatExactAmount, formatTimeLeft } from '../../../features/marketEscrow';
import { displayPlayerName } from '../../../utils/marketApi';
import { D } from '../../../core/math/format';
import { VAULT_CREDITS } from '../../../core/gameTypes.market';
import type {
  DirectOfferDTO,
  DirectOfferStatus,
  TradeResourceType,
  VaultResource,
} from '../../../core/gameTypes.market';
import { vaultShortfall } from '../../../core/systems/vaultGoods';
import { vaultResourceName } from './resourceLabels';
import { shortDateTime } from './shortDate';
import { PlaceLink } from '../PlaceLink';
import { VaultTopUp } from './VaultTopUp';
import { CreateOffer } from './CreateOffer';

/** Как часто перечитывать предложения, пока вкладка открыта. */
const OFFERS_POLL_MS = 30_000;

const STATUS_LABELS: Record<DirectOfferStatus, { text: string; tone: 'accent' | 'info' | 'warning' | 'danger' | 'neutral' }> = {
  open: { text: 'Ждёт ответа', tone: 'info' },
  accepted: { text: 'Принято', tone: 'accent' },
  cancelled: { text: 'Отменено', tone: 'neutral' },
  expired: { text: 'Истекло', tone: 'warning' },
  declined: { text: 'Отклонено', tone: 'danger' },
};

/** Что получит и что отдаст ПОКУПАТЕЛЬ (принимающая сторона). */
function payLeg(offer: DirectOfferDTO): { resource: VaultResource; amount: string } {
  return offer.kind === 'sale'
    ? { resource: VAULT_CREDITS, amount: offer.wantCredits ?? '0' }
    : { resource: (offer.wantResource ?? 'ore') as TradeResourceType, amount: offer.wantAmount ?? '0' };
}

export function DirectOffers() {
  const offersPublic = useMarketStore((s) => s.offersPublic);
  const offersIncoming = useMarketStore((s) => s.offersIncoming);
  const offersOutgoing = useMarketStore((s) => s.offersOutgoing);
  const offersLoading = useMarketStore((s) => s.offersLoading);
  const offersError = useMarketStore((s) => s.offersError);
  const offerBusyId = useMarketStore((s) => s.offerBusyId);
  const fetchOffers = useMarketStore((s) => s.fetchOffers);
  const acceptDirectOffer = useMarketStore((s) => s.acceptDirectOffer);
  const declineDirectOffer = useMarketStore((s) => s.declineDirectOffer);
  const cancelDirectOffer = useMarketStore((s) => s.cancelDirectOffer);

  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const vaultBalances = useMarketStore((s) => s.vaultBalances);
  const vaultLoadedAt = useMarketStore((s) => s.vaultLoadedAt);
  const fetchVault = useMarketStore((s) => s.fetchVault);

  /** Форма стоит на месте списка: четвёртый ряд вкладок сдвигал её за нижний край (bigplan 77). */
  const [creating, setCreating] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState<
    { action: 'accept' | 'decline' | 'cancel'; offer: DirectOfferDTO } | null
  >(null);
  const [note, setNote] = useState<{ tone: 'accent' | 'warning' | 'danger'; text: string; take?: TradeResourceType } | null>(null);

  useEffect(() => {
    fetchOffers();
    if (vaultLoadedAt === 0) fetchVault();
    // Предложения создают и принимают другие игроки, поэтому пока вкладка
    // открыта — периодическое обновление списков.
    const timer = setInterval(fetchOffers, OFFERS_POLL_MS);
    return () => clearInterval(timer);
  }, [fetchOffers, fetchVault, vaultLoadedAt]);

  // Обратный отсчёт до истечения: раз в 30 с достаточно, а перерисовок мало.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const sections = useMemo(() => {
    const open = (offers: DirectOfferDTO[]) => offers.filter((o) => o.status === 'open');
    return {
      toMe: open(offersIncoming),
      // Сервер присылает сюда и адресованные мне — они уже стоят выше.
      toAll: offersPublic.filter((o) => o.isPublic),
      mine: open(offersOutgoing),
      closed: [...offersIncoming, ...offersOutgoing].filter((o) => o.status !== 'open').sort((a, b) => b.createdAt - a.createdAt),
    };
  }, [offersIncoming, offersPublic, offersOutgoing]);

  const availableOf = (resource: VaultResource): string =>
    resource === VAULT_CREDITS ? vaultCredits.available : vaultBalances[resource]?.available ?? '0';

  const runAction = async () => {
    if (!confirming) return;
    const { action, offer } = confirming;
    setConfirming(null);
    const result =
      action === 'accept'
        ? await acceptDirectOffer(offer.id)
        : action === 'decline'
          ? await declineDirectOffer(offer.id)
          : await cancelDirectOffer(offer.id);

    if (result.ok) {
      setNote({
        tone: result.warning ? 'warning' : 'accent',
        text:
          result.warning ??
          (action === 'accept'
            ? 'Сделка прошла, товар в сейфе биржи.'
            : action === 'decline'
              ? 'Предложение отклонено, товар вернулся продавцу.'
              : 'Предложение отменено, товар вернулся в ваш сейф.'),
        ...(action === 'accept' && { take: offer.offerResource as TradeResourceType }),
      });
    } else {
      setNote({ tone: 'danger', text: result.message ?? 'Не удалось выполнить действие.' });
    }
  };

  const confirmingPay = confirming?.action === 'accept' ? payLeg(confirming.offer) : null;
  const confirmingShortfall = confirmingPay ? vaultShortfall(D(confirmingPay.amount), D(availableOf(confirmingPay.resource))) : D(0);
  const confirmingShort = confirmingShortfall.gt(0);
  const shortHint = (offer: DirectOfferDTO) => {
    const pay = payLeg(offer);
    const lack = vaultShortfall(D(pay.amount), D(availableOf(pay.resource)));
    if (lack.lte(0)) return null;
    const what = pay.resource === VAULT_CREDITS ? `${formatAmount(lack)} ₡` : `${vaultResourceName(pay.resource)}, ${formatAmount(lack)}`;
    return `В сейфе не хватает: ${what}. Внести можно, нажав «Принять».`;
  };

  const button = (action: 'accept' | 'decline' | 'cancel', offer: DirectOfferDTO, label: string, tone: string) => (
    <button
      type="button"
      className={`btn ${tone} hud-touch text-xs`}
      disabled={offerBusyId === offer.id}
      onClick={() => setConfirming({ action, offer })}
    >
      {label}
    </button>
  );
  const empty = sections.toMe.length + sections.toAll.length + sections.mine.length === 0;

  if (creating) {
    return (
      <CreateOffer
        onBack={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          setNote({ tone: 'accent', text: 'Предложение создано. Когда на него ответят, придёт уведомление.' });
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        className="btn btn-primary btn-block hud-touch text-xs"
        onClick={() => {
          setNote(null);
          setCreating(true);
        }}
      >
        Создать предложение
      </button>

      {offersError && !note && <Alert tone="danger">{offersError}</Alert>}
      {note && (
        <Alert tone={note.tone} onDismiss={() => setNote(null)}>
          {note.text}
          {note.take && (
            <div>
              <PlaceLink target={{ to: 'market', tab: 'global', players: 'vault', good: note.take }}>Забрать на базу</PlaceLink>
            </div>
          )}
        </Alert>
      )}

      {empty && offersLoading && offersIncoming.length + offersOutgoing.length === 0 && <SkeletonRows rows={3} />}
      {empty && !offersLoading && (
        <EmptyState
          title="Предложений пока нет"
          hint="Продайте товар одному игроку за кредиты или обменяйте на другой. Предложенное вам появится здесь же."
        />
      )}

      <OfferList
        title="Вам"
        offers={sections.toMe}
        now={now}
        payHint={shortHint}
        renderActions={(offer) => (
          <div className="flex gap-1.5">
            {button('accept', offer, 'Принять', 'btn-primary')}
            {button('decline', offer, 'Отклонить', 'btn-ghost')}
          </div>
        )}
      />
      <OfferList
        title="Всем"
        offers={sections.toAll}
        now={now}
        payHint={shortHint}
        renderActions={(offer) => button('accept', offer, 'Принять', 'btn-primary')}
      />
      <OfferList title="Ваши" offers={sections.mine} now={now} renderActions={(offer) => button('cancel', offer, 'Отменить', 'btn-danger')} />
      {sections.closed.length > 0 && (
        <Fold title="Завершённые" note={sections.closed.length}>
          <OfferList offers={sections.closed} now={now} />
        </Fold>
      )}

      {/* Подтверждение действия */}
      <Modal
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        title={
          confirming?.action === 'accept'
            ? 'Принять предложение?'
            : confirming?.action === 'decline'
              ? 'Отклонить предложение?'
              : 'Отменить предложение?'
        }
        size="sm"
        dismissOnBackdrop={false}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost hud-touch text-xs" onClick={() => setConfirming(null)}>
              Не сейчас
            </button>
            <button
              type="button"
              className={`btn hud-touch text-xs ${confirming?.action === 'accept' ? 'btn-primary' : 'btn-danger'}`}
              onClick={runAction}
              disabled={confirming?.action === 'accept' && confirmingShort}
            >
              {confirming?.action === 'accept' ? 'Принять' : 'Подтвердить'}
            </button>
          </div>
        }
      >
        {confirming && (
          <div className="space-y-2 p-4 text-xs">
            <p className="text-content-secondary">
              {vaultResourceName(confirming.offer.offerResource)}:{' '}
              <span className="font-mono tabular-nums">{formatAmount(confirming.offer.offerAmount)}</span>
            </p>
            {confirming.action === 'accept' && confirmingPay && (
              <>
                <p className="text-content-secondary">
                  Вы заплатите:{' '}
                  <span className="font-mono tabular-nums">
                    {formatAmount(confirmingPay.amount)} {confirmingPay.resource === VAULT_CREDITS ? '₡' : vaultResourceName(confirmingPay.resource)}
                  </span>
                </p>
                <p className="text-xs text-content-muted">Оплата и товар проходят через сейф биржи: на базу купленное заберёте оттуда.</p>
                {confirmingShort && <VaultTopUp resource={confirmingPay.resource} shortfall={confirmingShortfall} />}
              </>
            )}
            {confirming.action === 'decline' && (
              <p className="text-xs text-content-muted">Товар вернётся в сейф продавца.</p>
            )}
            {confirming.action === 'cancel' && (
              <p className="text-xs text-content-muted">
                Замороженный товар снова станет свободным в вашем сейфе.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ==========================================================================
   Список предложений
   ========================================================================== */

function OfferList({
  title,
  offers,
  now,
  renderActions,
  payHint,
}: {
  title?: string;
  offers: DirectOfferDTO[];
  now: number;
  renderActions?: (offer: DirectOfferDTO) => React.ReactNode;
  payHint?: (offer: DirectOfferDTO) => string | null;
}) {
  if (offers.length === 0) return null;
  return (
    <section className="space-y-1.5">
      {title && <h3 className="text-sm font-semibold text-content-primary">{title}</h3>}
      {offers.map((offer) => {
        const status = STATUS_LABELS[offer.status];
        const hint = payHint?.(offer) ?? null;
        return (
          <div key={offer.id} className="card space-y-1.5 p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={offer.kind === 'sale' ? 'accent' : 'info'}>
                {offer.kind === 'sale' ? 'Продажа' : 'Обмен'}
              </Badge>
              {offer.status !== 'open' && <Badge tone={status.tone}>{status.text}</Badge>}
              <span className="ml-auto text-xs text-content-muted">
                {offer.status === 'open'
                  ? `истекает через ${formatTimeLeft(offer.expiresAt, now)}`
                  : shortDateTime(offer.createdAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
              <span className="text-content-muted">Отдаёт</span>
              <span className="font-mono tabular-nums text-accent" title={formatExactAmount(offer.offerAmount)}>
                {formatAmount(offer.offerAmount)} {vaultResourceName(offer.offerResource)}
              </span>
              <span className="text-content-muted">за</span>
              <span className="font-mono tabular-nums text-warning">
                {offer.kind === 'sale'
                  ? `${formatAmount(offer.wantCredits ?? '0')} ₡`
                  : `${formatAmount(offer.wantAmount ?? '0')} ${vaultResourceName(offer.wantResource ?? '')}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs text-content-muted">
                {offer.isMine
                  ? offer.isPublic
                    ? 'Ваше предложение · любому игроку'
                    : `Ваше предложение · игроку ${displayPlayerName(offer.buyerName)}`
                  : `От игрока ${displayPlayerName(offer.sellerName)}`}
              </span>
              {renderActions?.(offer)}
            </div>

            {offer.message && (
              <p className="rounded-md bg-surface-3 px-2 py-1 text-xs italic text-content-muted">
                «{offer.message}»
              </p>
            )}
            {hint && <p className="text-xs text-warning">{hint}</p>}
          </div>
        );
      })}
    </section>
  );
}
