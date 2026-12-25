/**
 * КОНТРАКТЫ: ЧТО ПРОСЯТ И СКОЛЬКО ПЛАТЯТ (аудит 12.2026, п. 105 и 107).
 *
 * ЧТО ЛОМАЛОСЬ. Награда была числом на сложность: эпический заказ на 72 000 ₡ груза платил
 * 15 000 ₡, и сдать его значило отдать товар за пятую часть цены. А продукцию двенадцати поздних
 * заводов (стриминг, нейросети, орбитальные дома) не принимал никто: ни рынок, ни рецепты.
 *
 * ПРАВИЛО ОПЛАТЫ. Кредиты — доля рыночной цены груза в момент выдачи. Вместе с бонусом за
 * скорость (×1,5) доля по умолчанию даёт 0,975 котировки: сдать груз не хуже, чем продать, а
 * очки исследований и влияние — сверху. Больше единицы нельзя: на общей бирже ресурс покупается
 * почти по котировке, и заказ печатал бы кредиты по кругу «купил — сдал».
 *
 * ПОТОЛОК ПРИ СДАЧЕ. Политики удешевляют покупку, событие рынка роняет котировку вдвое, а
 * награда уже записана в заказ. Поэтому выплата никогда не больше доли от того, во что этот же
 * груз обошёлся бы на рынке базы СЕЙЧАС. Панель берёт сумму отсюда же — показано то, что начислят.
 *
 * ПОЗДНЯЯ ПРОДУКЦИЯ. Заказ на неё приходит, только если на базе есть работающий завод, и просит
 * 40–80 % того, что он успеет сделать за срок. Справочная цена такого товара живёт здесь, а не в
 * таблице рынка: по той считается оценка забега (QP), и новые строки подняли бы престиж.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { balanceNumber, resourceName, tuneFields, tuneRecord } from '../tuning/balance';
import type { Building, Contract, ResourceType } from '../gameTypes';
import type { TradeResourceType } from '../gameTypes.market';
import { buyUnitPrice, marketQuote, sellUnitPrice, type TradeTerms } from './marketPrice';
import { pieces } from './spotDeal';
import { RESEARCH_POINTS_SHORT } from '../i18n/rewardLabel';

type ContractTier = Contract['tier'];

const CONTRACT_TIER_LABEL: Record<ContractTier, string> = {
  easy: 'Лёгкий',
  medium: 'Средний',
  hard: 'Сложный',
  epic: 'Эпический',
};

/** Заголовок карточки: «Сложный контракт», а не «Контракт уровня Сложный» (bigplan 73). */
export const contractTitle = (tier: ContractTier): string => `${CONTRACT_TIER_LABEL[tier] ?? 'Обычный'} контракт`;

interface ContractTierSpec {
  requirementScale: number;
  resourceCount: number;
  researchPoints: number;
  influence: number;
  durationSeconds: number;
}

/**
 * Требования и награды контракта по сложности. Таблица, а не четыре литерала по месту: так
 * её поля становятся параметрами редактора (группа «Контракты», подгруппа — сложность).
 */
export const CONTRACT_TIERS: Record<ContractTier, ContractTierSpec> = {
  easy: { requirementScale: 50, resourceCount: 1, researchPoints: 5, influence: 1, durationSeconds: 180 },
  medium: { requirementScale: 200, resourceCount: 2, researchPoints: 20, influence: 5, durationSeconds: 240 },
  hard: { requirementScale: 800, resourceCount: 3, researchPoints: 100, influence: 25, durationSeconds: 300 },
  epic: { requirementScale: 3000, resourceCount: 4, researchPoints: 500, influence: 150, durationSeconds: 420 },
};

const TIERS = Object.keys(CONTRACT_TIERS) as ContractTier[];

for (const tier of TIERS) {
  tuneFields(CONTRACT_TIERS[tier], {
    prefix: `contracts.${tier}`,
    group: 'Контракты',
    section: `Сложность: ${CONTRACT_TIER_LABEL[tier]}`,
    fields: {
      requirementScale: {
        label: 'Объём поставки на ресурс',
        hint: 'Каждое требование — от половины до полутора этого числа',
        min: 1,
        max: 1e9,
        step: 10,
      },
      resourceCount: {
        label: 'Сколько разных ресурсов требуется',
        hint: 'Из руды, льда, углерода и стали — не больше четырёх',
        min: 1,
        max: 4,
        int: true,
      },
      researchPoints: { label: 'Награда: очки исследований', min: 0, max: 1e9, step: 1 },
      influence: { label: 'Награда: влияние', min: 0, max: 1e9, step: 1 },
      durationSeconds: { label: 'Срок контракта', unit: 'с', min: 10, max: 86400, step: 10 },
    },
  });
}

export const CONTRACT_CREDIT_SHARE = balanceNumber({
  key: 'contracts.credit_share',
  group: 'Контракты',
  section: 'Награда',
  label: 'Награда: доля рыночной цены груза',
  hint: '0.65 с бонусом +50% — почти вся цена. Выше 0.66 груз выгодно купить на общей бирже и сдать',
  default: 0.65,
  min: 0,
  max: 0.86,
  step: 0.01,
});

const CONTRACT_CARGO_SHARE = balanceNumber({
  key: 'contracts.cargo_share',
  group: 'Контракты',
  section: 'Выдача',
  label: 'Груз: не больше доли склада',
  hint: 'Доля вместимости базы на каждый ресурс обычного заказа: 0.8 — четыре пятых',
  default: 0.8,
  min: 0.05,
  max: 1,
  step: 0.05,
});

export const CONTRACT_SPEED_BONUS_SHARE = balanceNumber({
  key: 'contracts.speed_bonus_share',
  group: 'Контракты',
  section: 'Выдача',
  label: 'Бонус за скорость',
  hint: 'Доля награды сверху, если уложиться в половину срока: 0.5 — +50%',
  default: 0.5,
  min: 0,
  max: 10,
  step: 0.05,
});

const CONTRACT_PAYOUT_CAP = balanceNumber({
  key: 'contracts.payout_cap',
  group: 'Контракты',
  section: 'Награда',
  label: 'Предел выплаты: доля цены покупки груза',
  hint: 'Кредиты вместе с бонусом. Меньше единицы, иначе груз выгодно купить на рынке и сдать',
  default: 0.95,
  min: 0,
  max: 0.99,
  step: 0.01,
});

const LATE_GOODS_CHANCE = balanceNumber({
  key: 'contracts.late_goods_chance',
  group: 'Контракты',
  section: 'Поздняя продукция',
  label: 'Шанс заказа на продукцию поздних заводов',
  hint: 'Доля: 0.5 — каждый второй. Только если на базе работает такой завод',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

/**
 * Справочные цены товаров, которых нет на рынке: примерно 1,6 цены сырья и энергии на единицу.
 * Заказ платит долю от них, поэтому сдача без бонуса выходит около своих затрат, с бонусом —
 * в полтора раза выше, как у обычной переработки.
 */
export const LATE_GOODS_PRICES: Partial<Record<ResourceType, Decimal>> = {
  streaming_service: D(7000),
  architecture: D(600),
  social_network: D(12000),
  messaging_app: D(3800),
  search_engine: D(33000),
  cloud_service: D(11500),
  ai_assistant: D(6600),
  bioimplant: D(1400),
  gene_therapy: D(6900),
  cryonics: D(2200),
  orbital_habitat: D(23000),
  dyson_component: D(48000),
};

tuneRecord(LATE_GOODS_PRICES, {
  prefix: 'contracts.late_price',
  group: 'Контракты',
  section: 'Поздняя продукция',
  label: (res) => `Цена в заказе: ${resourceName(res)}`,
  unit: '₡',
  min: 0,
  max: 1e12,
  step: 10,
});

/** Из чего составляют обычный заказ: сырьё первой ступени и сталь. */
const COMMON_GOODS: TradeResourceType[] = ['ore', 'ice', 'carbon', 'steel'];

type Prices = Partial<Record<string, Decimal>>;

export interface LateGoodsGrid {
  tiles: Record<string, string>;
  tileLevels?: Record<string, number>;
  /** Клетки, которые сейчас не работают: выключены или строятся. */
  idle: Record<string, unknown>;
  /** Доля мощности, которую даёт энергосеть: 1 — тока хватает. */
  efficiency: number;
  /** Хватает ли входа: завод без сырья заказ не выполнит. */
  isSupplied: (resource: ResourceType, perSecond: number) => boolean;
}

/**
 * Сколько поздней продукции в секунду база делает сейчас. Бонусы соседства, политик и престижа
 * не учтены намеренно: они только ускоряют сдачу, а заказ обязан быть по силам и без них.
 */
export function lateGoodsOutput(
  grid: LateGoodsGrid,
  buildings: readonly Building[],
): Partial<Record<ResourceType, number>> {
  const makers = new Map<string, Building>();
  for (const b of buildings) {
    if (b.count > 0 && Object.keys(b.production ?? {}).some((res) => res in LATE_GOODS_PRICES)) makers.set(b.id, b);
  }
  const out: Partial<Record<ResourceType, number>> = {};
  if (makers.size === 0) return out;
  for (const [key, id] of Object.entries(grid.tiles)) {
    const maker = makers.get(id);
    if (!maker || grid.idle[key]) continue;
    const level = grid.tileLevels?.[key] ?? 1;
    const supplied = Object.entries(maker.consumption ?? {}).every(
      ([res, need]) => res === 'energy' || !need || grid.isSupplied(res as ResourceType, need.toNumber() * level),
    );
    if (!supplied) continue;
    for (const [res, rate] of Object.entries(maker.production)) {
      if (!(res in LATE_GOODS_PRICES)) continue;
      const type = res as ResourceType;
      out[type] = (out[type] ?? 0) + rate.toNumber() * level * Math.min(1, Math.max(0, grid.efficiency));
    }
  }
  return out;
}

export interface ContractInput {
  now: number;
  /** Цены рынка базы без события: событие кончится раньше, чем заказ сдадут. */
  prices: Prices;
  lateOutput: Partial<Record<ResourceType, number>>;
  /** Ёмкость склада базы: больше неё накопить нельзя. */
  capOf: (resource: ResourceType) => number;
  random?: () => number;
}

const shuffled = <T>(list: readonly T[], random: () => number): T[] =>
  list
    .map((item) => ({ item, order: random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);

/** Заказ на позднюю продукцию: 40–80 % выпуска за срок — запас на просадку сети, — но не больше склада. */
function lateRequirements(input: ContractInput, spec: ContractTierSpec, random: () => number) {
  const requirements: Partial<Record<ResourceType, Decimal>> = {};
  const made = Object.entries(input.lateOutput).filter(([, rate]) => rate > 0) as [ResourceType, number][];
  for (const [res, rate] of shuffled(made, random).slice(0, spec.resourceCount)) {
    const wanted = Math.min(rate * spec.durationSeconds * (0.4 + random() * 0.4), input.capOf(res));
    // Два знака: заказ «1.2734 стриминга» в карточке не читается.
    const amount = Math.floor(wanted * 100) / 100;
    if (amount > 0) requirements[res] = D(amount);
  }
  return requirements;
}

/**
 * Обычный заказ. Просил до 4 500 единиц каждого ресурса, сколько бы ни вмещал склад: на базе новичка
 * такой груз негде собрать, и карточка до конца срока писала «не успеете» (bigplan 71). `share` — какая
 * часть задуманного груза осталась: по ней урезаются очки и влияние, иначе маленький склад превращал
 * бы эпический заказ в подарок.
 */
function commonRequirements(input: ContractInput, spec: ContractTierSpec, random: () => number) {
  const requirements: Partial<Record<ResourceType, Decimal>> = {};
  let asked = 0;
  let planned = 0;
  for (const res of shuffled(COMMON_GOODS, random).slice(0, spec.resourceCount)) {
    const wanted = spec.requirementScale * (0.5 + random());
    const room = input.capOf(res) * CONTRACT_CARGO_SHARE.get();
    // Вместимость неизвестна (0) — не ограничиваем: заказ без груза платил бы ни за что.
    const amount = room > 0 ? Math.min(wanted, room) : wanted;
    requirements[res] = D(amount);
    asked += amount;
    planned += wanted;
  }
  return { requirements, share: planned > 0 ? asked / planned : 1 };
}

/**
 * Единственная фабрика контрактов: и ручной generateContract, и автовыдача в тике идут через неё.
 * Таблица сложностей читается в момент выдачи: правка администратора действует на следующий заказ.
 */
export function createContract(input: ContractInput): Contract {
  const random = input.random ?? Math.random;
  const tier = TIERS[Math.floor(random() * TIERS.length)];
  const spec = CONTRACT_TIERS[tier];

  const late = random() < LATE_GOODS_CHANCE.get() ? lateRequirements(input, spec, random) : {};
  const isLate = Object.keys(late).length > 0;
  const { requirements, share } = isLate ? { requirements: late, share: 1 } : commonRequirements(input, spec, random);

  let cargo = D(0);
  for (const [res, amount] of Object.entries(requirements)) {
    cargo = cargo.add(amount.mul(LATE_GOODS_PRICES[res as ResourceType] ?? input.prices[res] ?? 0));
  }
  const credits = cargo.mul(CONTRACT_CREDIT_SHARE.get());
  const bonusShare = CONTRACT_SPEED_BONUS_SHARE.get();
  const cut = (reward: number) => (share < 1 && reward > 0 ? Math.max(1, Math.round(reward * share)) : reward);
  const researchPoints = cut(spec.researchPoints);
  const influence = cut(spec.influence);

  return {
    id: `contract_${input.now}_${Math.random().toString(36).slice(2, 11)}`,
    title: contractTitle(tier),
    description: isLate ? 'Заказ на продукцию ваших заводов' : 'Сдайте груз со склада базы. Главное в награде — влияние и очки исследований',
    requirements,
    rewards: {
      credits,
      researchPoints: D(researchPoints),
      influence: D(influence),
    },
    // Бонус за скорость: +50% наград, если уложиться в половину срока
    speedBonus: {
      credits: credits.mul(bonusShare),
      researchPoints: D(researchPoints * bonusShare),
      influence: D(influence * bonusShare),
    },
    acceptedAt: input.now, // контракт считается принятым в момент выдачи
    expiresAt: input.now + spec.durationSeconds * 1000,
    tier,
  };
}

/** Успевает ли сдача «сейчас» в половину срока. */
export const hasSpeedBonus = (contract: Contract, now: number): boolean =>
  Boolean(contract.speedBonus) && now - contract.acceptedAt < (contract.expiresAt - contract.acceptedAt) * 0.5;

export interface MarketView {
  prices: Prices;
  eventMultiplier: number | undefined;
  terms: TradeTerms;
}

/**
 * Во что груз обошёлся бы на рынке базы сейчас; null — хотя бы один ресурс там не продаётся, и
 * круга «купил — сдал» нет.
 */
function cargoBuyCost(contract: Contract, market: MarketView): Decimal | null {
  let cost = D(0);
  for (const [res, amount] of Object.entries(contract.requirements)) {
    const price = market.prices[res];
    if (!price) return null;
    cost = cost.add(buyUnitPrice(marketQuote(price, market.eventMultiplier), market.terms, res as ResourceType).mul(amount));
  }
  return cost;
}

/**
 * Сколько дала бы «Торговля» за тот же груз; null — хотя бы один ресурс рынок не берёт. «65 % рыночной цены» под
 * контрактами игроку ни о чём не говорили: цены без наценки и «Маржи» он нигде не видит (bigplan 77).
 */
export function cargoSellValue(contract: Contract, market: MarketView): Decimal | null {
  let value = D(0);
  for (const [res, amount] of Object.entries(contract.requirements)) {
    const price = market.prices[res];
    if (!price) return null;
    value = value.add(sellUnitPrice(marketQuote(price, market.eventMultiplier), market.terms).mul(amount));
  }
  return value;
}

/** Кредиты за сдачу «сейчас»: награда и бонус за скорость отдельно, оба уже с потолком. */
export function contractCredits(
  contract: Contract,
  market: MarketView,
  now: number,
): { reward: Decimal; bonus: Decimal } {
  const cost = cargoBuyCost(contract, market);
  const promised = contract.rewards.credits ?? D(0);
  const extra = hasSpeedBonus(contract, now) ? contract.speedBonus?.credits ?? D(0) : D(0);
  if (!cost) return { reward: promised, bonus: extra };
  const cap = cost.mul(CONTRACT_PAYOUT_CAP.get());
  const reward = promised.min(cap);
  return { reward, bonus: extra.min(cap.sub(reward)) };
}

/**
 * Надбавка за скорость словами; null — срок прошёл или прибавить нечего. Она идёт ко всей награде, а карточка и
 * уведомление называли одни кредиты (bigplan 73). `credits` — из contractCredits: они с потолком.
 */
export function speedBonusText(contract: Contract, credits: Decimal, now: number): string | null {
  if (!hasSpeedBonus(contract, now)) return null;
  const parts = [
    { amount: credits, unit: '₡' },
    { amount: contract.speedBonus?.researchPoints ?? D(0), unit: RESEARCH_POINTS_SHORT },
    { amount: contract.speedBonus?.influence ?? D(0), unit: 'влияния' },
  ].filter((part) => part.amount.gt(0));
  return parts.length > 0 ? parts.map((part) => `+${pieces(part.amount)} ${part.unit}`).join(', ') : null;
}
