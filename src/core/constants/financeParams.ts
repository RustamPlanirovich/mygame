/**
 * ЧИСЛА БАЛАНСА ФИНАНСОВ, которые правит администратор («Редактор игры», группа «Финансы»).
 *
 * Собраны в одном месте, потому что их читают и стор, и панели: подпись «осталось купить» и
 * сама проверка обязаны брать одно и то же число.
 *
 * Чего здесь нет: размаха цен на бирже. Цены считает сервер (server/market-sim/universe.js,
 * PRICE_TICK_SCALE), а он правок редактора не читает — ползунок ничего бы не менял.
 */
import { defineInt, defineNumber } from '../tuning/tuning';

const GROUP = 'Финансы';

/**
 * Сколько акций можно купить за сутки, в процентах от чистой стоимости игрока.
 *
 * Аудит 12.2026, п. 129: лимита не было вовсе, и правило «дёшево купил — дорого продал»
 * умножало капитал в 7–10 раз за 10 дней. Спокойный рынок (server/market-sim) сбивает саму
 * прибыль, а лимит — скорость, с которой ею можно пользоваться: даже торговля точно по прогнозу
 * сервера даёт с ним 3–5% в неделю вместо 24%. Продажа не ограничена: выйти из бумаги игрок
 * может всегда.
 */
export const STOCK_DAILY_BUY_PERCENT = defineNumber({
  key: 'finance.stock_daily_buy_percent',
  group: GROUP,
  section: 'Акции',
  label: 'Покупка акций за сутки, % от чистой стоимости',
  hint: 'Больше — выгоднее играть на колебаниях цен. Продажа не ограничена.',
  unit: '%',
  default: 20,
  min: 1,
  max: 1000,
  step: 1,
});

/** Нижняя граница лимита: на старте 20% от пустого счёта не хватило бы ни на одну бумагу. */
export const STOCK_DAILY_BUY_FLOOR = defineInt({
  key: 'finance.stock_daily_buy_floor',
  group: GROUP,
  section: 'Акции',
  label: 'Покупка акций за сутки: не меньше',
  unit: '₡',
  default: 5000,
  min: 0,
  max: 1_000_000_000,
});

/**
 * Стоимость портфеля, с которой платят дивиденды.
 *
 * Доходность бумаг — 0.5–6% В НЕДЕЛЮ (п. 40). Пока таймер обнулялся при каждой загрузке,
 * дивиденды почти не приходили; починенный таймер без потолка — это ×4.6 в год на любой сумме.
 * Потолок тот же, что у вклада (SAVINGS_INTEREST_PRINCIPAL_CAP), и по той же причине.
 */
export const DIVIDEND_PRINCIPAL_CAP = defineInt({
  key: 'finance.dividend_principal_cap',
  group: GROUP,
  section: 'Акции',
  label: 'Дивиденды начисляются с первых',
  hint: 'Стоимость портфеля сверх этой суммы дивидендов не приносит.',
  unit: '₡',
  default: 1_000_000,
  min: 0,
  max: 1_000_000_000_000,
});

/**
 * Доля движения корзины акций, которая доходит до пая. 0.1 стояло в формуле и раньше; фонд
 * задуман спокойнее своих бумаг, а доходность берёт из «годовой», указанной на карточке.
 */
export const FUND_STOCK_SHARE = defineNumber({
  key: 'finance.fund_stock_share',
  group: GROUP,
  section: 'Фонды',
  label: 'Влияние цен акций на пай',
  hint: '0.1 — рост бумаг фонда на 10% поднимает пай на 1%.',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.05,
});

/** Залог по бизнес- и мегакредиту: доля суммы кредита, которая замораживается на вкладе (п. 41). */
export const LOAN_COLLATERAL_PERCENT = defineNumber({
  key: 'finance.loan_collateral_percent',
  group: GROUP,
  section: 'Кредиты',
  label: 'Залог, % от суммы кредита',
  hint: 'Замораживается на сберегательном счёте до погашения; при дефолте банк его забирает.',
  unit: '%',
  default: 50,
  min: 0,
  max: 100,
  step: 5,
});

/** Штраф за один пропущенный платёж, % от остатка долга. */
export const LOAN_MISSED_PENALTY_PERCENT = defineNumber({
  key: 'finance.loan_missed_penalty_percent',
  group: GROUP,
  section: 'Кредиты',
  label: 'Штраф за пропущенный платёж, % от остатка',
  unit: '%',
  default: 5,
  min: 0,
  max: 100,
  step: 1,
});

/** Сколько даётся до следующей просрочки, когда срок уже вышел или игрок вернулся после отсутствия. */
export const LOAN_GRACE_DAYS = defineNumber({
  key: 'finance.loan_grace_days',
  group: GROUP,
  section: 'Кредиты',
  label: 'Отсрочка после пропуска',
  hint: 'Дефолт наступает после третьего пропуска.',
  unit: 'дн.',
  default: 7,
  min: 0.1,
  max: 60,
  step: 0.5,
});

/** Сколько банк не выдаёт новых кредитов после дефолта. */
export const LOAN_DEFAULT_LOCK_DAYS = defineNumber({
  key: 'finance.loan_default_lock_days',
  group: GROUP,
  section: 'Кредиты',
  label: 'Без новых кредитов после дефолта',
  unit: 'дн.',
  default: 7,
  min: 0,
  max: 365,
  step: 1,
});

/**
 * Сколько кредит должен прожить, чтобы его закрытие подняло рейтинг. Без этого «взял минимум —
 * тут же погасил» давало бы +5 рейтинга за копейки, то есть та же накрутка, что платежи по
 * 0.01 ₡ (п. 132), только другой кнопкой.
 */
export const LOAN_HISTORY_MIN_DAYS = defineNumber({
  key: 'finance.loan_history_min_days',
  group: GROUP,
  section: 'Кредиты',
  label: 'Закрытый кредит поднимает рейтинг, если прожил',
  unit: 'дн.',
  default: 3,
  min: 0,
  max: 60,
  step: 1,
});
