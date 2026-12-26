/**
 * ПАРАМЕТРЫ ОБЩЕЙ БИРЖИ И ГИЛЬДИЙ («Редактор игры», группа «Общая биржа»).
 *
 * Решения по ним принимает СЕРВЕР: он читает те же ключи в server/game-params.js. Клиент их
 * объявляет, чтобы они появились в редакторе, и показывает числа в подсказках. Менять границы или
 * значение по умолчанию — в обоих местах: совпадение проверяет server/game-params.test.js.
 */
import { defineNumber } from '../tuning/tuning';

const GROUP = 'Общая биржа';

/** Аудит 12.2026, п. 136: скидку VIP покупали одной сделкой «10 руды по 100 000 ₡» между своими. */
export const VIP_PRICE_TOLERANCE = defineNumber({
  key: 'market.vip_price_tolerance',
  group: GROUP,
  section: 'Скидка VIP',
  label: 'Засчитывать сделку, если цена отличается от рыночной не больше чем на',
  hint: 'Рыночная — котировка сервера. Меньше 45% — выпадет почти вся торговля с гильдией торговцев: она продаёт на 35–45% дороже рынка.',
  unit: '%',
  default: 50,
  min: 1,
  max: 1000,
  step: 1,
});

export const VIP_PARTNER_SHARE = defineNumber({
  key: 'market.vip_partner_share',
  group: GROUP,
  section: 'Скидка VIP',
  label: 'Сделки с одним игроком дают не больше',
  hint: 'Доля порога VIP (1 млн ₡). 25% — нужны хотя бы четыре разных партнёра, 100% — без ограничения. На гильдию торговцев не действует. Уже полученный VIP остаётся.',
  unit: '%',
  default: 25,
  min: 1,
  max: 100,
  step: 1,
});

/** bigplan 77: крупную заявку разбирают десятками мелких сделок, и уведомление о каждой завалило бы «Журнал». */
export const MARKET_NOTICE_EVERY = defineNumber({
  key: 'market.notice_every_min',
  group: GROUP,
  section: 'Уведомления',
  label: 'Об одной заявке, исполненной частью, писать не чаще чем раз в',
  hint: 'То же — о предложениях от одного игрока. О полном исполнении и об истёкшем сроке пишем сразу. 0 — о каждой сделке.',
  unit: 'мин',
  default: 10,
  min: 0,
  max: 1440,
  step: 1,
});

/** Аудит 12.2026, п. 204: сто взносов по 10 ₡ давали в тридцать раз больше опыта, чем один на 1000 ₡. */
export const GUILD_DEPOSIT_XP = defineNumber({
  key: 'guild.deposit_xp',
  group: GROUP,
  section: 'Гильдии',
  label: 'Опыт гильдии за рост казны в 10 раз',
  hint: 'Считается от всей казны, поэтому дробить взнос бесполезно. Для сравнения: сделка на бирже даёт 5, а второй уровень стоит 1000. 0 — взносы опыта не дают.',
  default: 2,
  min: 0,
  max: 1000,
  step: 1,
});

/** bigplan 69: два своих аккаунта за вечер поднимали гильдию до десятого уровня сделками по копейке. */
export const GUILD_TRADE_XP_PARTNER = defineNumber({
  key: 'guild.trade_xp_partner_daily',
  group: GROUP,
  section: 'Гильдии',
  label: 'Сделки с одним игроком, за которые гильдия получает опыт',
  hint: 'За сутки. Дальше сделки с ним опыта не дают, нужны другие партнёры. Сделки внутри одной гильдии опыта не дают никогда. 0 — сделки опыта не дают вовсе.',
  default: 10,
  min: 0,
  max: 1000,
  step: 1,
});

/** bigplan 77: исключённый возвращался в ту же минуту тем же «Вступить». Проверяет server/guild-rules.js. */
export const GUILD_KICK_BAN = defineNumber({
  key: 'guild.kick_ban_hours',
  group: GROUP,
  section: 'Гильдии',
  label: 'Исключённый не может вернуться',
  hint: 'Срок считается от исключения и действует только на эту гильдию. 0 — может сразу.',
  unit: 'ч',
  default: 24,
  min: 0,
  max: 720,
  step: 1,
});

/** bigplan 80: полчаса игры давали только место в таблице. Начисляет server/daily.js — в основную игру, раз в сутки. */
export const DAILY_REWARD = defineNumber({
  key: 'daily.reward_influence',
  group: GROUP,
  section: 'Карта дня',
  label: 'Награда за первый забег суток',
  hint: 'За место в таблице награды нет. 0 — забег ничего не приносит.',
  unit: 'влияния',
  default: 50,
  min: 0,
  max: 1_000_000,
  step: 10,
});

/*
 * УСИЛЕНИЯ ЗА КАЗНУ ГИЛЬДИИ (docs/GUILD_TREASURY_PLAN.md). Покупку считает server/guild-boosts.js.
 * Имена здесь не нужны никому: числа приходят в игру с сервера уже посчитанными.
 */
const BOOSTS = { group: GROUP, section: 'Усиления за казну' };
const boostNumber = (key: string, label: string, value: number, min: number, max: number, unit?: string, hint?: string) =>
  defineNumber({ key: `guild.boost_${key}`, ...BOOSTS, label, default: value, min, max, unit, hint });

boostNumber('enabled', 'Усиления включены', 1, 0, 1, undefined, '1 — да, 0 — нет: купить нельзя, действующие перестают работать');
boostNumber('price_growth', 'Во сколько раз дорожает каждая покупка', 1.5, 1, 10, '×', 'Сутки без покупок опускают цену на одну ступень');
boostNumber('hours', 'Сколько действует одна покупка', 24, 1, 168, 'ч');
boostNumber('max_hours', 'Запас одного усиления вперёд', 72, 1, 720, 'ч');
boostNumber('active_days', 'Активный участник заходил за последние', 7, 1, 90, 'дн.');
boostNumber('second_level', 'Второе усиление сразу — с уровня гильдии', 4, 1, 11, undefined, '11 — никогда: уровней десять');
boostNumber('third_level', 'Третье усиление сразу — с уровня гильдии', 8, 1, 11, undefined, '11 — никогда: уровней десять');
boostNumber('production_price', '«Общая смена»: цена первой покупки', 100_000, 1, 1e12, '₡');
boostNumber('production_per_member', '«Общая смена»: к выпуску за активного участника', 2, 0, 100, '%');
boostNumber('production_max', '«Общая смена»: предел', 10, 0, 100, '%', 'Больше 20% — и без гильдии играть станет обидно');
boostNumber('research_price', '«Общий архив»: цена первой покупки', 100_000, 1, 1e12, '₡');
boostNumber('research_per_member', '«Общий архив»: к исследованиям за активного участника', 3, 0, 100, '%');
boostNumber('research_max', '«Общий архив»: предел', 15, 0, 100, '%');
boostNumber('fee_price', '«Торговая сеть»: цена первой покупки', 50_000, 1, 1e12, '₡');
boostNumber('fee_discount', '«Торговая сеть»: комиссия биржи меньше на', 0.5, 0, 2, 'п. п.', 'Ниже 0,5% комиссия не опускается');
