/**
 * Бонусы гильдии — единственный источник правды (Scens/15-Новый-сценарий.md, §7).
 *
 * ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ
 * Список бонусов был объявлен трижды: в server/guilds.js, в src/core/gameTypes.market.ts
 * и подписями в GuildPanel.tsx. При этом РЕАЛИЗАЦИЯ была написана мимо самого списка:
 *   - extended_order_time работал, но по «сырому» сравнению `level >= 7` в market.js;
 *   - скидка на комиссию давалась за сам факт членства (`!!guildId`), а не за бонус
 *     trade_fee_reduction — то есть уровень гильдии на неё не влиял вовсе;
 *   - priority_orders и bulk_discount не читала НИ ОДНА строка сервера, хотя панель
 *     гильдии показывала их игроку как действующие.
 * Пока пороги дублируются, любая правка баланса разъезжается с тем, что обещано в UI.
 * Поэтому пороги живут здесь, а market.js/market-vault.js/guilds.js только спрашивают.
 */

import { serverNumber } from './game-params.js';

/** Уровень гильдии, с которого действует бонус. */
export const GUILD_BONUS_LEVEL = {
  trade_fee_reduction: 1,
  priority_orders: 3,
  bulk_discount: 5,
  extended_order_time: 7,
};

/** Список бонусов, действующих на данном уровне. Порядок — по возрастанию порога. */
export function getGuildBonuses(level) {
  const lvl = Number(level) || 0;
  return Object.keys(GUILD_BONUS_LEVEL).filter((bonus) => lvl >= GUILD_BONUS_LEVEL[bonus]);
}

/** Действует ли конкретный бонус. `level = 0/null` — игрок без гильдии. */
export function hasGuildBonus(level, bonus) {
  const threshold = GUILD_BONUS_LEVEL[bonus];
  if (threshold === undefined) return false;
  return (Number(level) || 0) >= threshold;
}

/**
 * Лестница комиссии.
 *
 * Все значения — половинки, поэтому вычитание BULK_DISCOUNT точное в double и
 * toUnits(String(percent), 2) не теряет знаков. Если появится значение вроде 1.3 —
 * считать проценты придётся в юнитах, как всё остальное в market.js.
 */
export const GUILD_FEE = {
  BASE_PERCENT: 2,
  /** trade_fee_reduction */
  MEMBER_PERCENT: 1.5,
  /** объём торгов игрока, а не гильдии */
  VIP_PERCENT: 1,
  /** Оборот для VIP, ₡. Что в него идёт — market-vip.js; сравнивает isVipVolume в market-vault.js. */
  VIP_VOLUME: 1_000_000,
  /** bulk_discount вычитается из уже выбранной ставки */
  BULK_DISCOUNT: 0.5,
  MIN_PERCENT: 0.5,
  /**
   * Порог «крупного ордера» в кредитах по номиналу (количество × цена).
   * Взят на два порядка выше типичной ранней сделки: бонус 5-го уровня должен
   * ощущаться на оптовых партиях, а не капать с каждой продажи десяти руды.
   */
  BULK_ORDER_VALUE: 100_000,
};

/**
 * Итоговый процент комиссии.
 *
 * @param {object}  opts
 * @param {boolean} opts.isVip       оборот для VIP перевалил за порог (market-vip.js)
 * @param {number}  opts.guildLevel  0, если игрок вне гильдии
 * @param {boolean} opts.isBulk      номинал ордера ≥ BULK_ORDER_VALUE
 * @param {number}  opts.discount    скидка «Торговой сети» из казны гильдии, п. п. (guild-boosts.js)
 */
export function feePercentFor({ isVip = false, guildLevel = 0, isBulk = false, discount = 0 } = {}) {
  let percent = GUILD_FEE.BASE_PERCENT;
  if (isVip) {
    percent = GUILD_FEE.VIP_PERCENT;
  } else if (hasGuildBonus(guildLevel, 'trade_fee_reduction')) {
    percent = GUILD_FEE.MEMBER_PERCENT;
  }
  // Оптовая скидка складывается с VIP: это разные заслуги — личный объём и уровень гильдии.
  if (isBulk && hasGuildBonus(guildLevel, 'bulk_discount')) {
    percent -= GUILD_FEE.BULK_DISCOUNT;
  }
  // Скидку правит администратор: 2 − 0,3 в double — не всегда 1,7, а toUnits ждёт два знака.
  return Math.max(GUILD_FEE.MIN_PERCENT, Math.round((percent - discount) * 100) / 100);
}

/**
 * Ранг ордера в книге при равной цене. Пишется В ОРДЕР при постановке — по той же
 * причине, что и fee_percent: уровень гильдии может измениться между постановкой и
 * исполнением, и тогда порядок в книге поехал бы задним числом.
 */
export function orderPriorityRank(guildLevel) {
  return hasGuildBonus(guildLevel, 'priority_orders') ? 1 : 0;
}

/**
 * ОПЫТ ГИЛЬДИИ (Scens/15-Новый-сценарий.md, §7).
 *
 * Было: `XP = внесённые кредиты / 100`, и это единственный источник опыта. Такая шкала
 * ломается о Decimal-экономику игры сразу: до 10-го уровня нужно ~511 000 XP, то есть
 * 51 млн кредитов. На первом забеге сумма непосильна, а уже на третьем престиже ОДИН
 * игрок закрывает гильдию до максимума за минуту — и дальше вклад бессмыслен навсегда.
 *
 * Правило: величина, по которой считается вклад, не должна инфлировать вместе с
 * экономикой. Поэтому:
 *   - взносы в казну дают ЛОГАРИФМ её суммы (казна 1 000 ₡ — 6 XP, 1e9 — 18, 1e30 — 60):
 *     богатая казна всё ещё лучше бедной, но не в 1e27 раз;
 *   - основной источник — ДЕЙСТВИЯ: закрытая сделка на бирже даёт фиксированный опыт
 *     каждому участнику, состоящему в гильдии. Число сделок растёт линейно со временем
 *     игрока, а не экспоненциально с его прогрессом.
 */
export const GUILD_XP = {
  /** Опыт за одну закрытую сделку каждой стороне, состоящей в гильдии. */
  PER_TRADE: 5,
  /** Сколько сделок с одним партнёром за сутки дают опыт: дальше это уже перекладывание между своими. */
  PARTNER_TRADES: serverNumber('guild.trade_xp_partner_daily', { default: 10, min: 0, max: 1000 }),
  /** Множитель логарифма казны: log10(1 + сумма) × это. Правится в «Редакторе игры». */
  DEPOSIT: serverNumber('guild.deposit_xp', { default: 2, min: 0, max: 1000 }),
};

/** Сколько всего опыта даёт казна такого размера. */
function treasuryExperience(text) {
  const total = Number(text);
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.floor(Math.log10(1 + total) * GUILD_XP.DEPOSIT.get());
}

/**
 * Опыт за взнос: насколько выросла «стоимость» казны от суммы ДО к сумме ПОСЛЕ.
 *
 * Раньше логарифм брался от самого взноса, и дробить его было выгодно: сто взносов по 10 ₡ давали
 * 200 опыта, один на 1000 ₡ — 6. Разность зависит только от итога: на сколько частей ни дели, в
 * сумме выходит одно и то же (аудит 12.2026, п. 204). Считаем от казны, а не от вклада участника:
 * вклад обнуляется при выходе, и тот же опыт набирали бы повторным вступлением.
 *
 * «Казна» здесь — внесено за всё время (guilds.treasury_total), а не остаток: иначе «потратил и внёс
 * снова» опять стало бы источником опыта.
 *
 * Суммы приходят строкой из NUMERIC и бывают больше Number.MAX_SAFE_INTEGER; логарифму хватит
 * приблизительного значения.
 */
export function depositExperience(beforeText, afterText) {
  return Math.max(0, treasuryExperience(afterText) - treasuryExperience(beforeText));
}

/**
 * Порог опыта для перехода на следующий уровень. Значение КУМУЛЯТИВНОЕ: `experience`
 * при повышении уровня не обнуляется.
 *
 * Было `1000 × 2^(уровень−1)`: до 10-го уровня 256 000 XP, а опыт капал только с
 * взносов по курсу «кредит/100» — то есть 25,6 млн кредитов, сумма, которая на третьем
 * престиже набирается одним игроком мгновенно. С опытом за действия такая кривая, наоборот,
 * стала бы недостижимой: 51 000 сделок.
 *
 * Квадрат вместо степени двойки: рост заметный, но не взрывной. Активная гильдия на
 * десяток игроков проходит все десять уровней за месяцы, а не за минуту и не за годы.
 *
 * ⚠️ Гильдии, накопившие опыт по старой шкале, при первом же начислении подпрыгнут на
 * несколько уровней. Это разовый эффект и он в пользу игроков — отнимать уже полученное
 * хуже, чем выдать его раньше.
 */
export function guildLevelExperience(level) {
  return 1000 * level * level;
}

/** Потолок уровня. */
export const MAX_GUILD_LEVEL = 10;

/** Сколько мест для живых участников на этом уровне. */
export const guildSeats = (level) => 10 + (level - 1) * 5;
