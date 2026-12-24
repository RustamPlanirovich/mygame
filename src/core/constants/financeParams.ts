/**
 * ЧИСЛА БАЛАНСА ФИНАНСОВ, которые правит администратор («Редактор игры», группа «Финансы»).
 *
 * Собраны в одном месте, потому что их читают и стор, и панели: подпись «осталось купить» и
 * сама проверка обязаны брать одно и то же число.
 *
 * Чего здесь нет: размаха цен на бирже. Цены считает сервер (server/market-sim/universe.js,
 * PRICE_TICK_SCALE), а симулятор правок редактора не читает — ползунок ничего бы не менял.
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
 * Как часто приходит доход с вложений — дивиденды и выплаты фондов. Раньше дивиденды шли раз в
 * неделю, а забег короче: полчаса — чтобы вложивший увидел доход в тот же вечер (bigplan 72).
 */
export const INCOME_PAYOUT_MINUTES = defineNumber({
  key: 'finance.income_payout_minutes',
  group: GROUP,
  section: 'Акции',
  label: 'Выплата дивидендов и дохода фондов раз в',
  hint: 'Столько же времени засчитывается вернувшемуся игроку за всё его отсутствие.',
  unit: 'мин',
  default: 30,
  min: 5,
  max: 1440,
  step: 5,
});

/** За сколько часов бумага отдаёт свою дивидендную ставку (ставки 0,5–6% назначает биржа). */
export const DIVIDEND_YIELD_HOURS = defineNumber({
  key: 'finance.dividend_yield_hours',
  group: GROUP,
  section: 'Акции',
  label: 'Дивидендная ставка бумаги выплачивается за',
  hint: 'Меньше — дивиденды крупнее: при 4 часах бумага со ставкой 4% приносит 1% в час.',
  unit: 'ч',
  default: 4,
  min: 0.5,
  max: 720,
  step: 0.5,
});

/**
 * Стоимость портфеля, с которой платят дивиденды. Был миллион при ставке ЗА НЕДЕЛЮ; ставка за
 * часы на миллионе давала бы больше, чем вклад и база начала игры вместе (bigplan 72). И с
 * меньшим потолком портфель любого размера приносит в сутки больше прежнего.
 */
export const DIVIDEND_PRINCIPAL_CAP = defineInt({
  key: 'finance.dividend_principal_cap',
  group: GROUP,
  section: 'Акции',
  label: 'Дивиденды начисляются с первых',
  hint: 'Стоимость портфеля сверх этой суммы дивидендов не приносит.',
  unit: '₡',
  default: 200_000,
  min: 0,
  max: 1_000_000_000_000,
});

/** Стоимость паёв, с которой фонды платят доход. Без потолка любой капитал рос бы сам (bigplan 72). */
export const FUND_PRINCIPAL_CAP = defineInt({
  key: 'finance.fund_principal_cap',
  group: GROUP,
  section: 'Фонды',
  label: 'Фонды платят доход с первых',
  hint: 'Один предел на все фонды вместе. Паи сверх этой суммы дохода не приносят.',
  unit: '₡',
  default: 200_000,
  min: 0,
  max: 1_000_000_000_000,
});

/**
 * Во сколько раз движение бумаг за сутки отражается на выплате фонда. Корзины ходят за сутки на
 * 1–3%, поэтому при 20 спокойный фонд платит ±17% от обычного, а рискованный — ±60%.
 */
export const FUND_DAY_SENSITIVITY = defineNumber({
  key: 'finance.fund_day_sensitivity',
  group: GROUP,
  section: 'Фонды',
  label: 'Влияние роста бумаг за сутки на выплату',
  hint: '20 — бумаги фонда выросли на 1%, выплата больше на 20%. Пределы: от нуля до двойной.',
  default: 20,
  min: 0,
  max: 200,
  step: 1,
});

/**
 * Доля движения корзины акций, которая доходит до пая. 0.1 стояло в формуле и раньше; фонд
 * задуман спокойнее своих бумаг, а доход платит отдельно, выплатами (core/systems/investmentIncome.ts).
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
