/**
 * Товар между складом базы и сейфом: один выбор, слева «внести», справа «забрать» (bigplan 73).
 *
 * Стояли две формы одна под другой, у каждой свой список товаров: чтобы понять, сколько стали на складе и сколько
 * в сейфе, её выбирали дважды. Баланс сейфа под формой теперь нажимается — это и есть выбор товара.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import type { TradeResourceType, VaultBalanceDTO } from '../../../core/gameTypes.market';
import { amountFromText, snapToAll } from '../../../core/math/amountDraft';
import { D } from '../../../core/math/format';
import { goodsWithdrawCheck } from '../../../core/systems/vaultGoods';
import { formatAmount, formatExactAmount } from '../../../features/marketEscrow';
import { useMarketStore, type VaultOpResult } from '../../../features/marketStore';
import { useUiStore } from '../../../features/uiStore';
import { floorToDepositable } from '../../../features/vaultBridge';
import { depositGoodsRefusal, heldOnBase } from '../../../features/vaultGoods';
import { useStorageRoom } from '../../../hooks/useStorageRoom';
import { ActionButton, Alert, EmptyState, SkeletonRows } from '../../ui';
import { AmountRow } from '../finance/MoneyForm';
import { BrokerWarning } from './BrokerWarning';
import { RESOURCE_NAMES, TRADEABLE_RESOURCES, vaultAmountText } from './resourceLabels';

/** Как часто пересчитывать, что лежит на складе. */
const HELD_REFRESH_MS = 2000;

/**
 * Какие товары есть на складе базы. Читается по таймеру: подписка на grid.buffers.base перерисовывала бы панель
 * на каждом тике игрового цикла.
 */
function useGoodsOnBase(): string {
  const read = useCallback(() => TRADEABLE_RESOURCES.filter((id) => heldOnBase(id).gte(0.01)).join(' '), []);
  const [ids, setIds] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setIds(read()), HELD_REFRESH_MS);
    return () => clearInterval(timer);
  }, [read]);
  return ids;
}

function Column({
  title,
  have,
  max,
  tone,
  action,
  verdict,
  onRun,
}: {
  title: string;
  have: ReactNode;
  max: Decimal;
  tone: 'primary' | 'default';
  action: string;
  verdict: (amount: Decimal) => { refusal: string | null; note: string | null };
  onRun: (amount: Decimal) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const amount = snapToAll(amountFromText(text), max);
  const { refusal, note } = verdict(amount);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="text-xs text-content-muted">
        <span className="block">{title}</span>
        <span className="font-mono text-sm font-semibold tabular-nums text-content-primary" title={formatExactAmount(max)}>
          {have}
        </span>
      </div>
      <AmountRow value={text} onChange={setText} max={max} placeholder="Сколько" label={`${title}: сколько`} />
      <ActionButton block tone={tone} reason={refusal} onClick={() => void onRun(amount).then((ok) => ok && setText(''))}>
        {action}
      </ActionButton>
      {note && <p className="text-xs text-warning">{note}</p>}
    </div>
  );
}

/**
 * Товар в сейфе: нажатие выбирает его для формы, «Забрать» — забирает всё свободное сразу (bigplan 77). Через форму
 * это были четыре нажатия, а купленное у игроков забирают почти всегда целиком.
 */
function VaultRow({
  id,
  balance,
  selected,
  blocked,
  onPick,
  onTake,
}: {
  id: TradeResourceType;
  balance: VaultBalanceDTO;
  selected: boolean;
  blocked: string | null;
  onPick: () => void;
  onTake: (amount: Decimal) => void;
}) {
  const room = useStorageRoom(id);
  const available = D(balance.available);
  const frozen = D(balance.locked);
  const refusal = goodsWithdrawCheck({ amount: available, available, room: room.known ? room.cap.sub(room.held).max(0) : available }).refusal;
  const free = available.gt(0);
  return (
    <li className="border-b border-edge py-1 last:border-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-pressed={selected}
          onClick={onPick}
          className={`hud-touch flex min-w-0 flex-1 items-baseline justify-between gap-2 px-1 py-1.5 text-left text-xs hover:bg-surface-3 ${
            selected ? 'text-content-primary' : 'text-content-secondary'
          }`}
        >
          <span className="min-w-0 truncate">{RESOURCE_NAMES[id]}</span>
          <span className="shrink-0 text-right font-mono tabular-nums" title={formatExactAmount(available)}>
            <span className="text-accent">{formatAmount(available)}</span>
            {frozen.gt(0) && <span className="block text-warning">заморожено {formatAmount(frozen)}</span>}
          </span>
        </button>
        {free && (
          <button type="button" className="btn hud-touch shrink-0 px-2 text-xs" disabled={Boolean(blocked ?? refusal)} onClick={() => onTake(available)}>
            Забрать
          </button>
        )}
      </div>
      {/* Для выбранного то же самое уже сказано под формой. */}
      {free && !selected && (refusal ? <p className="px-1 text-xs text-content-muted">{refusal}</p> : <BrokerWarning good={id} incoming={available} />)}
    </li>
  );
}

export function VaultGoods({ waiting }: { waiting: boolean }) {
  const balances = useMarketStore((s) => s.vaultBalances);
  const loading = useMarketStore((s) => s.vaultLoading && s.vaultLoadedAt === 0);
  const busy = useMarketStore((s) => s.vaultBusy);
  const depositToVault = useMarketStore((s) => s.depositToVault);
  const withdrawFromVault = useMarketStore((s) => s.withdrawFromVault);
  const onBase = useGoodsOnBase();
  const [picked, setPicked] = useState<TradeResourceType | null>(null);
  const [note, setNote] = useState<{ tone: 'accent' | 'warning' | 'danger'; text: string } | null>(null);

  const inVault = useMemo(() => TRADEABLE_RESOURCES.filter((id) => D(balances[id]?.total ?? 0).gt(0)), [balances]);
  const goods = useMemo(() => {
    const ids = new Set<string>([...onBase.split(' '), ...inVault]);
    return TRADEABLE_RESOURCES.filter((id) => ids.has(id));
  }, [onBase, inVault]);

  /*
   * Сюда приходят за купленным, поэтому форма открывается на том, что лежит в сейфе (bigplan 77): сначала товар последней
   * заявки или уведомления, потом товар «Торговли». Сейф пуст — вносить будут их же.
   */
  const orderGood = useMarketStore((s) => s.orderFormResource);
  const spotGood = useUiStore((s) => s.spotGood);
  const likely = [orderGood, spotGood];
  const good =
    picked ?? likely.find((id) => id && inVault.includes(id)) ?? inVault[0] ?? likely.find((id) => id && goods.includes(id)) ?? goods[0] ?? null;
  // Уведомление привело к другому товару, пока «Сейф» открыт: прежний выбор уступает.
  useEffect(() => setPicked(null), [orderGood]);
  const room = useStorageRoom(good);
  const row = good ? balances[good] : undefined;
  const available = D(row?.available ?? 0);
  const locked = D(row?.locked ?? 0);

  if (loading) return <SkeletonRows rows={4} />;
  if (!good) {
    return <EmptyState title="Вносить пока нечего" hint="Добудьте или произведите товар — он появится здесь, и его можно будет продать игрокам." />;
  }

  const blocked = busy ? 'Переводим…' : waiting ? 'Ждём ответа сервера.' : null;

  const run = async (kind: 'deposit' | 'withdraw', amount: Decimal, id = good): Promise<boolean> => {
    setNote(null);
    // Забрали последнее — форма остаётся на этом товаре, а не прыгает на соседний.
    setPicked(id);
    const text = floorToDepositable(amount);
    const move: (resource: TradeResourceType, sum: string) => Promise<VaultOpResult> = kind === 'deposit' ? depositToVault : withdrawFromVault;
    const result = await move(id, text);
    if (!result.ok) {
      setNote({ tone: result.pending ? 'warning' : 'danger', text: result.message ?? 'Не получилось.' });
      return false;
    }
    const done = kind === 'deposit' ? 'Внесено в сейф' : 'На склад базы';
    setNote(result.warning ? { tone: 'warning', text: result.warning } : { tone: 'accent', text: `${done}: ${vaultAmountText(id, text)}.` });
    return true;
  };

  return (
    <section className="space-y-2 rounded-md border border-edge p-2">
      <label className="block space-y-1 text-xs text-content-muted">
        <span className="text-sm font-semibold text-content-primary">Товары</span>
        <select
          value={good}
          onChange={(e) => {
            setPicked(e.target.value as TradeResourceType);
            setNote(null);
          }}
          className="hud-touch w-full px-2 py-1.5 text-sm"
        >
          {/* Внесли всё до нуля — выбранный товар остаётся в списке, иначе select молча показал бы соседний. */}
          {(goods.includes(good) ? goods : [good, ...goods]).map((id) => (
            <option key={id} value={id}>
              {RESOURCE_NAMES[id]}
            </option>
          ))}
        </select>
      </label>

      {/* Ключ — товар: набранное для стали не должно остаться в поле, когда выбрали титан. */}
      <div key={good} className="grid grid-cols-2 gap-2">
        <Column
          title="На складе базы"
          have={formatAmount(room.held)}
          max={room.held}
          tone={room.held.gt(0) ? 'primary' : 'default'}
          action="Внести в сейф"
          verdict={(amount) => ({ refusal: blocked ?? depositGoodsRefusal(good, amount), note: null })}
          onRun={(amount) => run('deposit', amount)}
        />
        <Column
          title={locked.gt(0) ? `В сейфе · ${formatAmount(locked)} заморожено` : 'В сейфе'}
          have={formatAmount(available)}
          max={available}
          tone={room.held.gt(0) ? 'default' : 'primary'}
          action="Забрать на базу"
          verdict={(amount) => {
            // Склад ещё не прочитан — место неизвестно, и «склад полон» было бы неправдой.
            const check = goodsWithdrawCheck({ amount, available, room: room.known ? room.cap.sub(room.held).max(0) : available });
            return { refusal: blocked ?? check.refusal, note: blocked ? null : check.note };
          }}
          onRun={(amount) => run('withdraw', amount)}
        />
      </div>
      <BrokerWarning good={good} incoming={available} />
      {note && (
        <Alert tone={note.tone} onDismiss={() => setNote(null)}>
          {note.text}
        </Alert>
      )}

      <div>
        <h3 className="mb-1 text-xs text-content-muted">
          {inVault.length === 0 ? 'В сейфе пока нет товаров: внесите первый — и его можно будет выставить игрокам.' : 'Всё, что лежит в сейфе:'}
        </h3>
        <ul>
          {inVault.map((id) => (
            <VaultRow
              key={id}
              id={id}
              balance={balances[id]}
              selected={id === good}
              blocked={blocked}
              onPick={() => setPicked(id)}
              onTake={(amount) => void run('withdraw', amount, id)}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}
