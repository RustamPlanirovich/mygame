/**
 * Контракты: готовые к сдаче первыми, выполнимые за ними, остальные — одной строкой каждый (bigplan 73).
 *
 * Карточки стояли в порядке выдачи и все в полный рост: ради готовой листали мимо тех, к которым не успеть. А
 * за двадцатью недостающими единицами стали уходили на «Торговлю» с числом в голове — теперь кнопка стоит у строки.
 *
 * У готового полосы не нужны: он занимал 220 точек экрана четырьмя полными полосами, и пять готовых сдавали
 * прокруткой и пятью нажатиями. Теперь груз — одной строкой, а «Сдать все» — над списком (bigplan 77).
 */
import { useEffect, useReducer, useState } from 'react';
import type Decimal from 'break_eternity.js';
import type { Contract, ContractAnalysis, ContractResourceAnalysis, GameState } from '../../core/gameTypes';
import { MAX_ACTIVE_CONTRACTS, contractMarketOf, useGameStore } from '../../features/gameStore';
import {
  CONTRACT_SPEED_BONUS_SHARE,
  cargoSellValue,
  contractCredits,
  contractTitle,
  speedBonusText,
} from '../../core/systems/contracts';
import { byContractStage, contractStage, contractTopUp, topUpVerdict, type ContractTopUp } from '../../core/systems/contractOrder';
import { deliverContracts, deliveryPay } from '../../core/systems/contractDelivery';
import { buyUnitPrice, marketQuote } from '../../core/systems/marketPrice';
import { pieces } from '../../core/systems/spotDeal';
import { isTradeable } from '../../core/systems/spotMarket';
import { resourceLabel } from '../../core/i18n/label';
import { rewardLabel, wholeNumber } from '../../core/i18n/rewardLabel';
import { formatNumber, formatPercent } from '../../core/math/format';
import { analyzeContract, formatTimeRemaining } from '../../utils/contractHelpers';
import { useOpenSpotGoods } from '../../hooks/useSpotGoods';
import { ActionButton, EmptyState, Fold, Meter } from '../ui';

interface Card {
  contract: Contract;
  analysis: ContractAnalysis;
  topUp: ContractTopUp;
  /** Ровно то, что начислит сдача прямо сейчас: сумма зависит от рынка и от срока. */
  reward: string;
  verdict: string | null;
  /** Что дала бы за тот же груз «Торговля»; null — рынок такого не берёт. */
  marketValue: Decimal | null;
  /** Надбавка за скорость и сколько на неё осталось. */
  speed: { text: string; seconds: number } | null;
}

/** Склад и срок меняются постоянно; раз в секунду — достаточно, чтобы решить, и не перерисовывать на каждый шаг. */
function useEverySecond() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  return tick;
}

function readCard(contract: Contract, state: GameState, openToBuy: ReadonlySet<string>, now: number): Card {
  const market = contractMarketOf(state);
  const analysis = analyzeContract(contract, state);
  const topUp = contractTopUp(analysis.perResource, {
    credits: state.currency.credits,
    capacityOf: (r) => state.resources[r].max,
    buyPriceOf: (r) =>
      isTradeable(r) && openToBuy.has(r) ? buyUnitPrice(marketQuote(state.market.prices[r], market.eventMultiplier), market.terms, r) : null,
  });
  const pay = contractCredits(contract, market, now);
  const speedText = speedBonusText(contract, pay.bonus, now);
  const half = contract.acceptedAt + (contract.expiresAt - contract.acceptedAt) / 2;
  return {
    contract,
    analysis,
    topUp,
    reward: rewardLabel({ ...contract.rewards, credits: contract.rewards.credits && pay.reward }),
    verdict: topUpVerdict(topUp.total, pay.reward.add(pay.bonus)),
    marketValue: cargoSellValue(contract, market),
    speed: speedText ? { text: speedText, seconds: (half - now) / 1000 } : null,
  };
}

const cargoText = (contract: Contract): string =>
  Object.entries(contract.requirements).map(([id, amount]) => `${resourceLabel(id)} ${pieces(amount)}`).join(' · ');

/** Когда соберётся само. Готовое молчит: у него полная полоса и кнопка «Сдать». */
function supplyText(row: ContractResourceAnalysis): string {
  if (row.remaining.lte(0)) return 'есть';
  if (row.production.lte(0)) return 'не производится';
  return `+${formatNumber(row.production)}/с, ещё ${formatTimeRemaining(row.etaSeconds)}`;
}

function CargoRow({ row, card, onBuy }: { row: ContractResourceAnalysis; card: Card; onBuy: (card: Card, row: ContractResourceAnalysis) => void }) {
  const offer = card.topUp.offers.find((o) => o.resource === row.resource);
  const enough = row.remaining.lte(0);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0">
          <span className="font-semibold text-content-primary">{resourceLabel(row.resource)}</span>{' '}
          <span className="text-content-muted">{supplyText(row)}</span>
        </span>
        <span className={`shrink-0 font-mono tabular-nums ${enough ? 'text-accent' : 'text-content-secondary'}`}>
          {pieces(row.current)} / {pieces(row.needed)}
        </span>
      </div>
      <Meter
        value={row.needed.gt(0) ? row.current.div(row.needed).toNumber() : 1}
        tone={enough || row.willComplete ? 'accent' : 'warning'}
      />
      {offer && (
        <ActionButton reason={offer.refusal} onClick={() => onBuy(card, row)}>
          Докупить {pieces(offer.amount)} за {wholeNumber(offer.cost.ceil())} ₡
        </ActionButton>
      )}
    </div>
  );
}

function CardBody({
  card,
  main = false,
  onBuy,
  onComplete,
}: {
  card: Card;
  /** Главная кнопка раздела — одна: зелёная «Сдать» стояла на каждой карточке, и у несобранных тоже (bigplan 77). */
  main?: boolean;
  onBuy: (card: Card, row: ContractResourceAnalysis) => void;
  onComplete: (id: string) => void;
}) {
  const { contract, analysis, speed, verdict } = card;
  const missing = analysis.perResource.filter((row) => row.remaining.gt(0));
  return (
    <div className="space-y-2">
      {missing.length === 0 ? (
        <p className="text-xs text-content-secondary">{cargoText(contract)}</p>
      ) : (
        analysis.perResource.map((row) => <CargoRow key={row.resource} row={row} card={card} onBuy={onBuy} />)
      )}
      {verdict && <p className="text-xs text-content-muted">{verdict}</p>}
      <p className="text-xs text-content-muted">
        Награда: <span className="font-semibold text-content-primary">{card.reward || 'нет'}</span>
        {speed && (
          <>
            {' '}
            и <span className="text-accent">{speed.text}</span> за скорость — ещё {formatTimeRemaining(speed.seconds)}
          </>
        )}
        {card.marketValue && (
          <span className="block">«Торговля» за тот же груз даст {wholeNumber(card.marketValue)} ₡.</span>
        )}
      </p>
      <ActionButton
        block
        tone={main ? 'primary' : 'default'}
        reason={missing.length > 0 ? `Не хватает: ${missing.map((r) => `${resourceLabel(r.resource)} ${pieces(r.remaining)}`).join(', ')}.` : null}
        onClick={() => onComplete(contract.id)}
      >
        Сдать
      </ActionButton>
    </div>
  );
}

export function ContractsPanel() {
  const contracts = useGameStore((s) => s.market.contracts);
  const completeContract = useGameStore((s) => s.completeContract);
  const buyResource = useGameStore((s) => s.buyResource);
  const openToBuy = useOpenSpotGoods();
  const refresh = useEverySecond();
  const [told, setTold] = useState<string | null>(null);

  const now = Date.now();
  const state = useGameStore.getState();
  const cards = (contracts ?? [])
    .filter((c) => c.expiresAt > now)
    .map((contract) => {
      const card = readCard(contract, state, openToBuy, now);
      return { ...card, stage: contractStage(card.analysis, card.topUp), expiresAt: contract.expiresAt };
    })
    .sort(byContractStage);
  const late = cards.filter((c) => c.stage === 'late');

  const buy = (card: Card, row: ContractResourceAnalysis) => {
    const offer = card.topUp.offers.find((o) => o.resource === row.resource);
    if (!offer) return;
    buyResource(offer.resource, offer.amount);
    refresh();
  };
  const complete = (id: string | string[]) => {
    setTold(completeContract(id) ?? 'Не сдан: груза на складе уже не хватает.');
    refresh();
  };
  // Готовые могут просить один и тот же груз — считаем, скольким его хватит вместе.
  const all = deliverContracts({
    contracts: cards.filter((c) => c.stage === 'ready').map((c) => c.contract),
    haveOf: (r) => state.resources[r].amount,
    market: contractMarketOf(state),
    now,
  });
  const timeLeft = (contract: Contract) => formatTimeRemaining((contract.expiresAt - now) / 1000);

  return (
    <div className="space-y-2">
      {cards.length === 0 && (
        <EmptyState title="Сейчас контрактов нет" hint="Новый придёт сам в ближайшие минуты. Соберите груз — и сдайте его здесь." />
      )}
      {told && (
        <p role="status" className="text-xs text-accent">
          {told}
        </p>
      )}
      {all.done.length > 1 && (
        <ActionButton block tone="primary" onClick={() => complete(all.done.map((c) => c.id))}>
          <span>
            Сдать все готовые ({all.done.length})
            <span className="block text-xs font-normal">{deliveryPay(all)}</span>
          </span>
        </ActionButton>
      )}
      {cards.filter((c) => c.stage !== 'late').map((card) => (
        <section key={card.contract.id} className={`rounded-md border p-2 ${card.stage === 'ready' ? 'border-accent' : 'border-edge'}`}>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-content-primary">
              {contractTitle(card.contract.tier)}
              {card.stage === 'ready' && <span className="ml-1.5 text-xs text-accent">готов к сдаче</span>}
            </h3>
            <span className="shrink-0 text-xs text-content-muted">осталось {timeLeft(card.contract)}</span>
          </div>
          <CardBody card={card} main={card === cards[0] && card.stage === 'ready' && all.done.length <= 1} onBuy={buy} onComplete={complete} />
        </section>
      ))}

      {late.length > 0 && (
        <div>
          <h3 className="pt-1 text-xs text-content-muted">Не успеете при нынешнем выпуске</h3>
          {late.map((card) => (
            <Fold
              key={card.contract.id}
              title={
                <>
                  <span className="block text-content-primary">{cargoText(card.contract)}</span>
                  <span className="block font-normal text-content-muted">{card.reward}</span>
                </>
              }
              note={timeLeft(card.contract)}
            >
              {card.analysis.overallStatus === 'no_room' && (
                <p className="mb-2 text-xs text-warning">Груз не поместится на склад: его вместимость меньше заказа.</p>
              )}
              <CardBody card={card} onBuy={buy} onComplete={complete} />
            </Fold>
          ))}
        </div>
      )}

      {/* Кредитами заказ платит меньше рынка намеренно (contracts.ts), и сказать об этом надо до сдачи (bigplan 71). */}
      <Fold title="Чем выгодны контракты" note={`${cards.length} из ${MAX_ACTIVE_CONTRACTS.get()}`}>
        <p className="text-xs text-content-muted">
          Влиянием и очками исследований. Кредитами контракт платит меньше «Торговли» — сколько она дала бы за тот же груз,
          написано на карточке. Сдадите в первую половину срока — вся награда больше на{' '}
          {formatPercent(CONTRACT_SPEED_BONUS_SHARE.get(), 0)}.
        </p>
      </Fold>
    </div>
  );
}
