/**
 * ФОРМА КАРАВАНА: откуда → куда → груз → шанс дойти → охрана → отправить (раскладка — bigplan 73).
 *
 * Порядок полей — прежний, его хвалили. Нового два: получатель подставлен, и прошлый рейс можно повторить —
 * топливо на платформу возят одним и тем же грузом раз за разом. Почему нельзя отправить, написано под
 * кнопкой: раньше об этом говорило сообщение, которое пропадало через пять секунд.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { megastructureEffects } from '../../../core/constants/megastructures';
import type { GalaxyId, ResourceState, ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { plural } from '../../../core/i18n/plural';
import { BASE_ID, defaultDestination, draftCargo, firstCargoRows, platformNeeds, repeatOffer, takesStationFuel } from '../../../core/logistics/caravanForm';
import {
  destinationRoom,
  fitCargoToDestination,
  incomingCargo,
  parseCargoAmount,
  planCargo,
  trimCargoToCapacity,
  type Incoming,
} from '../../../core/logistics/cargoInput';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import { aggregatePolicyEffects } from '../../../core/production/policyEffects';
import { caravanArrivalChance, caravanCapacity, caravanSeconds, overCapacity } from '../../../core/systems/caravanBattle';
import { orderShip } from '../../../core/systems/fleetBattle';
import { fleetPosts, shipTitle, strongestFirst } from '../../../core/systems/fleetStatus';
import { formatRemaining } from '../../../core/systems/jobs';
import { totalTransportFuel } from '../../../core/systems/transportFuel';
import { useGameStore } from '../../../features/gameStore';
import { useUiStore } from '../../../features/uiStore';
import { useDevice } from '../../../hooks/useDevice';
import { notify } from '../../../utils/notifications';
import { ActionButton, Alert } from '../../ui';
import { PlaceLink } from '../PlaceLink';

type Stock = Partial<Record<ResourceType, ResourceState>>;
type CargoInput = Partial<Record<string, string>>;

const HOME_GALAXY: GalaxyId = 'galaxy_1_nebula_beginning';
/** Караван, которого ещё нет: нужен только спросить, куда вернётся охранник. */
const NEXT_CARAVAN = { id: 'next_caravan' };
const ZERO = D(0);
/** 10 кредитов за единицу — см. buyFuel в сторе; меньше десяти единиц не продаём: рейс всё равно возьмёт больше. */
const FUEL_PRICE = 10;
const MIN_FUEL_PACK = 10;
/** Ниже этого шанса советуем охрану. */
const SAFE_CHANCE = 0.8;

/** Общий пустой склад: новый `{}` на каждой отрисовке пересчитывал бы груз заново. */
const EMPTY: Stock = {};
const NO_NEEDS: readonly ResourceType[] = [];
const SMALL = 'btn hud-touch px-2.5 py-1 text-[0.75rem]';
const FIELD = 'input hud-touch w-full min-w-0 py-1 pl-2 text-[0.75rem]';

const sumOf = (amounts: Decimal[]): Decimal => amounts.reduce((sum, amount) => sum.add(amount), ZERO);

export function CaravanForm() {
  const logistics = useGameStore((s) => s.intergalacticLogistics);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  const fuelReserve = useGameStore((s) => s.galaxies.fuelReserve);
  const baseStock = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const ships = useGameStore((s) => s.fleet.ships);
  const viaGate = useGameStore((s) => megastructureEffects(s.megastructures.built).instantCaravans);
  const { sendCaravan, assignShip, buyFuel } = useGameStore.getState();

  const catalog = useGameStore((s) => s.buildings);
  const draft = useUiStore((s) => s.caravanDraft);

  const formState = { platforms, activePlatformId, lastTrip: logistics.lastTrip, olderTrips: logistics.olderTrips };
  const [from, setFrom] = useState(BASE_ID);
  const [to, setTo] = useState(() => defaultDestination(BASE_ID, formState));
  const [input, setInput] = useState<CargoInput>({});
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [escortId, setEscortId] = useState('');

  const placeOf = (id: string) => platforms.find((p) => p.id === id);
  const missing = (id: string) => id !== '' && id !== BASE_ID && !platforms.some((p) => p.id === id);
  // Платформа погибла, пока набирали груз: склад под ней исчез, и числа относятся к ничему.
  const fromGone = missing(from);
  const toGone = missing(to);
  useEffect(() => {
    if (fromGone) setFrom(BASE_ID);
    if (fromGone || toGone) setTo('');
  }, [fromGone, toGone]);

  /*
   * Список груза — со склада ИСТОЧНИКА, а не базы: при отправке с платформы ресурсы, которых на базе нет,
   * в список не попадали, а у остальных бралось чужое ограничение.
   */
  const stock: Stock = from === BASE_ID ? baseStock : (placeOf(from)?.resources ?? EMPTY);
  /*
   * Склад ПРИЁМНИКА: груз сверх его вместимости сгорает при разгрузке, а топливо за него уже списано. Поэтому
   * свободное место стоит у поля ввода, а не в сообщении после рейса. null — получатель не выбран.
   */
  const destStock: Stock | null = to === '' ? null : to === BASE_ID ? baseStock : (placeOf(to)?.resources ?? null);
  // Груз, который туда уже едет, место тоже займёт: второй такой же рейс сгорал при разгрузке (bigplan 77).
  const incoming = useMemo(() => incomingCargo(logistics.caravans, to), [logistics.caravans, to]);
  const receiver = placeOf(to);
  const needs = useMemo(
    () => (receiver ? platformNeeds(receiver, new Map(catalog.map((b) => [b.id, b]))) : NO_NEEDS),
    [receiver, catalog],
  );
  const nameOf = (id: string) => (id === BASE_ID ? 'Главная база' : (placeOf(id)?.name ?? ''));
  const fromGalaxy = placeOf(from)?.galaxyId ?? HOME_GALAXY;
  const toGalaxy = placeOf(to)?.galaxyId ?? HOME_GALAXY;

  // Что реально уедет: положительные количества, обрезанные по складу источника.
  const cargo = useMemo(() => planCargo(input as Record<string, string>, stock), [input, stock]);
  const total = useMemo(() => sumOf(cargo.map(([, amount]) => amount)), [cargo]);
  const fits = useMemo(() => fitCargoToDestination(cargo, destStock, incoming), [cargo, destStock, incoming]);
  const excess = useMemo(() => sumOf(fits.map((fit) => fit.excess)), [fits]);

  /*
   * Вместимость, время и шанс дойти — те же функции, по которым караван потом едет (аудит 12.2026, п. 148).
   */
  const { speed, capacity: capacityLevel, defense: defenseLevel } = logistics.upgrades;
  const capacity = caravanCapacity(capacityLevel);
  const overloaded = overCapacity(total, capacityLevel);
  const seconds = caravanSeconds(fromGalaxy, toGalaxy, speed, viaGate);
  const arrival = useMemo(
    () => caravanArrivalChance({ from: fromGalaxy, to: toGalaxy, seconds, defenseLevel }),
    [fromGalaxy, toGalaxy, seconds, defenseLevel],
  );

  // Та же формула, что в sendCaravan, вместе со скидкой политики: иначе спросили бы топливо, которого стор не возьмёт.
  const abroad = fromGalaxy !== toGalaxy;
  const discount = abroad ? aggregatePolicyEffects(activePolicies).specials.interTradeCost : 1;
  const fuelCost = total.mul(0.01).mul(abroad ? 3 : 1).mul(discount);
  /*
   * Топливо одно на караваны и автовывоз (bigplan 45): резерв за кредиты, потом жидкое топливо и бензин со
   * склада базы — даже для рейсов между платформами.
   */
  const liquidFuel = baseStock.liquid_fuel?.amount ?? ZERO;
  const gasoline = baseStock.gasoline?.amount ?? ZERO;
  const fuel = totalTransportFuel({ reserve: fuelReserve, liquidFuel, gasoline });
  const fuelLack = fuelCost.sub(fuel);

  const repeat = repeatOffer(formState, to, (id) => (id === BASE_ID ? baseStock : (placeOf(id)?.resources ?? EMPTY)));
  const fromPlatform = placeOf(from);
  const lastFuel = fromPlatform ? takesStationFuel(fromPlatform, cargo) : [];

  /*
   * Пришли по ссылке «нет топлива» или «не хватает сырья»: получатель и груз уже известны, остаётся отправить
   * (bigplan 77). Числа берутся в эту секунду — дальше их правит игрок.
   */
  useEffect(() => {
    if (!draft) return;
    const { resources, galaxies, intergalacticLogistics } = useGameStore.getState();
    const target = galaxies.platforms.find((p) => p.id === draft.platformId);
    useUiStore.getState().clearCaravanDraft();
    if (!target) return;
    setFrom(BASE_ID);
    setTo(target.id);
    setQuery('');
    setInput(
      draftCargo({
        wanted: draft.cargo.split(',').filter(Boolean) as ResourceType[],
        stock: resources,
        destStock: target.resources,
        incoming: incomingCargo(intergalacticLogistics.caravans, target.id),
        capacity: caravanCapacity(intergalacticLogistics.upgrades.capacity),
      }),
    );
  }, [draft]);

  /*
   * Охрану выбирают до отправки (bigplan 72): рейс внутри галактики длится полминуты, и приписать корабль через
   * «Флот» игрок не успевал. Чинящийся в доке не полетит, поэтому выбрать его нельзя.
   */
  const posts = fleetPosts(platforms, logistics.caravans);
  const escort = ships.find((ship) => ship.id === escortId && ship.status !== 'repairing');
  const escortHome = escort && orderShip(escort, NEXT_CARAVAN.id, [...logistics.caravans, NEXT_CARAVAN]).homePost;
  const homeName = posts.find((p) => p.id === escortHome)?.name;

  const changeFrom = (next: string) => {
    setFrom(next);
    setTo(defaultDestination(next, formState));
    // Количества относились к другому складу — переносить их на новый источник нельзя.
    setInput({});
  };

  /** «Всё» — сколько ещё поместится в караван рядом с уже набранным. */
  const maxFor = (id: ResourceType, sendable: Decimal): Decimal =>
    sendable.min(capacity.sub(sumOf(cargo.filter(([type]) => type !== id).map(([, amount]) => amount))).max(0));

  const send = () => {
    const before = logistics.caravans.length;
    sendCaravan(from, to, Object.fromEntries(cargo));
    // sendCaravan синхронный: караван либо добавился, либо стор отказал по своей проверке.
    const sent = useGameStore.getState().intergalacticLogistics.caravans;
    if (sent.length <= before) {
      notify.error('Не удалось отправить караван');
      return;
    }
    if (escort) assignShip(escort.id, sent[sent.length - 1].id);
    setInput({});
    setEscortId('');
    notify.success(escort ? `Караван отправлен, охрана — ${shipTitle(escort)}` : 'Караван отправлен');
  };

  const reason =
    to === ''
      ? 'Выберите, куда отправить'
      : cargo.length === 0
        ? 'Впишите, сколько и чего отправить'
        : overloaded
          ? `Караван увезёт не больше ${formatNumber(capacity)} ед.`
          : fuelLack.gt(0)
            ? `Не хватает топлива: ${formatNumber(fuelLack)}`
            : null;

  return (
    <section className="space-y-2.5 rounded border border-edge p-3">
      {repeat && (
        <ActionButton
          block
          reason={repeat.reason}
          onClick={() => {
            setFrom(repeat.fromId);
            setTo(repeat.toId);
            setInput(repeat.input);
          }}
        >
          Повторить: {repeat.label}
        </ActionButton>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-content-muted">Откуда</span>
          <select value={from} onChange={(e) => changeFrom(e.target.value)} className={FIELD}>
            <Places platforms={platforms} />
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-content-muted">Куда</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={FIELD}>
            <option value="">Выберите</option>
            <Places platforms={platforms} except={from} />
          </select>
        </label>
      </div>

      <Cargo
        stock={stock}
        destStock={destStock}
        incoming={incoming}
        needs={needs}
        input={input}
        setInput={setInput}
        query={query}
        setQuery={setQuery}
        showEmpty={showEmpty}
        setShowEmpty={setShowEmpty}
        maxFor={maxFor}
        filled={cargo.length > 0}
      />

      <div className="space-y-1">
        <p>
          В грузе {cargo.length} {plural(cargo.length, 'вид', 'вида', 'видов')},{' '}
          <span className={overloaded ? 'text-danger' : ''}>
            {formatNumber(total)} из {formatNumber(capacity)} ед.
          </span>{' '}
          · топливо{' '}
          <span className={fuelLack.gt(0) ? 'text-danger' : 'text-accent'}>
            {formatNumber(fuelCost)} из {formatNumber(fuel)}
          </span>
        </p>
        {to !== '' && (
          <p>
            В пути {formatRemaining(seconds * 1000)} · дойдёт без охраны:{' '}
            <b className={arrival >= SAFE_CHANCE ? 'text-accent' : arrival >= 0.5 ? 'text-warning' : 'text-danger'}>
              {formatPercent(arrival, 0)}
            </b>
            {arrival < SAFE_CHANCE && (
              <>
                {' '}
                — поднимите «Защиту» ниже или{' '}
                {ships.length > 0 ? (
                  'выберите охрану'
                ) : (
                  <PlaceLink target={{ to: 'section', section: 'fleet' }}>постройте корабль охраны</PlaceLink>
                )}
              </>
            )}
          </p>
        )}
      </div>

      {ships.length > 0 && (
        <label className="flex items-center gap-2">
          <span className="text-content-muted">Охрана</span>
          <select value={escort?.id ?? ''} onChange={(e) => setEscortId(e.target.value)} className={FIELD}>
            <option value="">Без охраны</option>
            {/* Тип — первым, сильные — выше: по имени «CSS Guardian-485» не понять, корвет это или дредноут (bigplan 77). */}
            {strongestFirst(ships).map((ship) => {
              const post = posts.find((p) => p.id === ship.assignedTo)?.name;
              const docked = ship.status === 'repairing';
              return (
                <option key={ship.id} value={ship.id} disabled={docked}>
                  {shipTitle(ship)}, ур. {ship.level} — {docked ? 'в доке' : post && !ship.onCall ? `пост: ${post}` : 'в резерве'}
                </option>
              );
            })}
          </select>
        </label>
      )}
      {escort && (
        <p className="text-content-muted">
          Пока караван в пути, {shipTitle(escort)} защищает только его, потом {homeName ? `вернётся на пост: ${homeName}` : 'уйдёт в резерв'}.
        </p>
      )}

      {fromPlatform && lastFuel.length > 0 && (
        <Alert tone="warning">
          {lastFuel.map(resourceLabel).join(', ')} — топливо станций «{fromPlatform.name}». Увезёте — встанут станции, а с ними и турели.
        </Alert>
      )}
      {overloaded && (
        <Alert tone="danger">
          <p>Груз больше вместимости каравана: {formatNumber(capacity)} ед.</p>
          <button
            type="button"
            className={`${SMALL} mt-1.5`}
            onClick={() => setInput(Object.fromEntries(trimCargoToCapacity(cargo, capacity).map(([id, amount]) => [id, amount.toString()])))}
          >
            Обрезать по вместимости
          </button>
        </Alert>
      )}
      {/* Перебор виден ДО отправки: топливо спишется за весь груз, а лишнее сгорит при разгрузке. */}
      {excess.gt(0) && (
        <Alert tone="danger">
          <p>
            Не влезет в «{nameOf(to)}»: {formatNumber(excess)} ед. Этот груз пропадёт при разгрузке, а топливо за него спишется.
          </p>
          <button
            type="button"
            className={`${SMALL} mt-1.5`}
            onClick={() =>
              setInput((prev) => ({
                ...prev,
                ...Object.fromEntries(fits.filter((fit) => fit.excess.gt(0)).map((fit) => [fit.resType, fit.fits.toString()])),
              }))
            }
          >
            Обрезать по приёмнику
          </button>
        </Alert>
      )}
      {/* Кнопка покупки прямо здесь: резерв продаётся в «Платформах», и об этом не догадывались. */}
      {fuelLack.gt(0) && <BuyFuel lack={fuelLack} credits={credits} buy={buyFuel} />}

      {/* На телефоне кнопка держится у нижнего края: до неё листали весь список груза (bigplan 77). */}
      <div className="sticky bottom-0 z-10 -mx-3 border-t border-edge bg-surface-1 px-3 py-2 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <ActionButton block tone="primary" onClick={send} reason={reason}>
          Отправить караван
        </ActionButton>
      </div>
      <p className="text-content-muted">
        Топливо: резерв {formatNumber(fuelReserve)} → {resourceLabel('liquid_fuel').toLowerCase()} {formatNumber(liquidFuel)} →{' '}
        {resourceLabel('gasoline').toLowerCase()} {formatNumber(gasoline)}, в этом порядке
      </p>
    </section>
  );
}

function Places({ platforms, except }: { platforms: readonly { id: string; name: string }[]; except?: string }) {
  return (
    <>
      {[{ id: BASE_ID, name: 'Главная база' }, ...platforms]
        .filter(({ id }) => id !== except)
        .map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
    </>
  );
}

function BuyFuel({ lack, credits, buy }: { lack: Decimal; credits: Decimal; buy: (amount: number) => void }) {
  const amount = Math.max(MIN_FUEL_PACK, Math.ceil(lack.toNumber()));
  const short = D(amount * FUEL_PRICE).sub(credits);
  return (
    <Alert tone="warning">
      <p>Не хватает топлива: {formatNumber(lack)}. Резерв за кредиты есть на любой планете, даже там, где нет нефти.</p>
      <ActionButton className="mt-1.5" onClick={() => buy(amount)} reason={short.gt(0) ? `Не хватает ${formatNumber(short)} ₡` : null}>
        Купить {formatNumber(amount)} за {formatNumber(amount * FUEL_PRICE)} ₡
      </ActionButton>
    </Alert>
  );
}

interface CargoProps {
  stock: Stock;
  destStock: Stock | null;
  /** Уже едет к получателю. */
  incoming: Incoming;
  /** Топливо и сырьё получателя: эти строки — первыми. */
  needs: readonly ResourceType[];
  input: CargoInput;
  setInput: (next: (prev: CargoInput) => CargoInput) => void;
  query: string;
  setQuery: (query: string) => void;
  showEmpty: boolean;
  setShowEmpty: (show: boolean) => void;
  maxFor: (id: ResourceType, sendable: Decimal) => Decimal;
  filled: boolean;
}

function Cargo({ stock, destStock, incoming, needs, input, setInput, query, setQuery, showEmpty, setShowEmpty, maxFor, filled }: CargoProps) {
  const rows = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    return (Object.keys(stock) as ResourceType[])
      .map((id) => {
        const available = stock[id]?.amount ?? ZERO;
        // room === null — у приёмника нет лимита по этому ресурсу (или получатель ещё не выбран).
        const room = destStock ? destinationRoom(destStock, id, incoming) : null;
        return { id, available, room, sendable: room === null ? available : available.min(room) };
      })
      // Нужное получателю видно и при пустом складе: иначе не понять, почему везти нечего.
      .filter((row) => showEmpty || row.available.gt(0) || needs.includes(row.id))
      .filter((row) => !wanted || resourceLabel(row.id).toLowerCase().includes(wanted) || row.id.includes(wanted))
      .sort(
        (a, b) =>
          Number(needs.includes(b.id)) - Number(needs.includes(a.id)) ||
          // Сначала то, что есть на складе: пустые строки нужны только для справки.
          Number(b.available.gt(0)) - Number(a.available.gt(0)) || resourceLabel(a.id).localeCompare(resourceLabel(b.id), 'ru'),
      );
  }, [stock, destStock, incoming, needs, query, showEmpty]);
  /*
   * На телефоне у списка нет своей прокрутки: палец застревал в окошке посреди формы (bigplan 77). Вместо неё — самое
   * нужное и «Показать все». Поиск и «показать и то, чего нет» просят весь список сами.
   */
  const { isMobile } = useDevice();
  const [all, setAll] = useState(false);
  const short = isMobile && !all && !showEmpty && query.trim() === '';
  const first = short
    ? firstCargoRows(rows.map((row) => row.id), { stock, keep: (id) => needs.includes(id) || Boolean(input[id]) })
    : null;
  const shown = first ? rows.filter((row) => first.has(row.id)) : rows;
  const needed = shown.filter((row) => needs.includes(row.id)).length;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Груз: найти ресурс"
          aria-label="Найти ресурс"
          className={`${FIELD} min-w-[8rem] flex-1`}
        />
        <label className="hud-touch flex shrink-0 cursor-pointer items-center gap-1.5 text-content-muted">
          <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
          показать и то, чего нет
        </label>
        {filled && (
          <button type="button" className={SMALL} onClick={() => setInput(() => ({}))}>
            Очистить
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="text-content-muted">
          {query.trim() ? 'По запросу ничего не найдено.' : 'Склад отправителя пуст.'}
        </p>
      ) : (
        <ul className="divide-y divide-edge rounded border border-edge md:max-h-64 md:overflow-y-auto">
          {shown.map(({ id, available, room, sendable }, index) => {
            const empty = available.lte(0);
            // Перебор красим сразу у поля.
            const overflow = room !== null && parseCargoAmount(input[id]).min(available).gt(room);
            const coming = incoming[id];
            return (
              <Fragment key={id}>
                {needed > 0 && (index === 0 || index === needed) && (
                  <li className="bg-surface-2 px-2 py-1 text-content-muted">{index < needed ? 'Нужно получателю' : 'Остальное'}</li>
                )}
                <li className={`flex items-center gap-2 px-2 py-1 ${empty ? 'opacity-50' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{resourceLabel(id)}</p>
                    <p className="text-content-muted">
                      есть {formatNumber(available)}
                      {destStock && room !== null && (
                        <span className={room.lte(0) ? 'text-danger' : ''}> · влезет {formatNumber(room)}</span>
                      )}
                      {coming?.gt(0) && <> · уже едет {formatNumber(coming)}</>}
                    </p>
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={input[id] ?? ''}
                    disabled={empty}
                    onChange={(e) => setInput((prev) => ({ ...prev, [id]: e.target.value }))}
                    aria-label={`Сколько отправить: ${resourceLabel(id)}`}
                    aria-invalid={overflow}
                    className={`input hud-touch w-20 shrink-0 px-2 py-1 text-[0.75rem] ${overflow ? 'text-danger' : ''}`}
                    placeholder="0"
                  />
                  <button
                    type="button"
                    className={`${SMALL} shrink-0`}
                    disabled={empty}
                    title="Сколько влезет и получателю, и в караван"
                    onClick={() => setInput((prev) => ({ ...prev, [id]: maxFor(id, sendable).toString() }))}
                  >
                    Всё
                  </button>
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
      {shown.length < rows.length && (
        <button type="button" className={`${SMALL} w-full`} onClick={() => setAll(true)}>
          Показать все ({rows.length})
        </button>
      )}
    </div>
  );
}
