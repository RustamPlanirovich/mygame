/**
 * ПРАВИЛА ГИЛЬДИИ СЛОВАМИ (bigplan 77): что даёт вступление, каждый уровень и каждый активный участник.
 *
 * Панель называла уровень и опыт числами и не говорила, что они открывают; «Найти» не говорила, зачем вступать вообще.
 * Сами числа приходят с сервера (`describeGuildRules`): их правит администратор, и вписанное здесь врало бы.
 */
import type { GuildLevelPerk, GuildRulesDTO } from '../gameTypes.market';
import { plural } from '../i18n/plural';
import { guildBoostStrengthText as num } from './guildBoosts';

type BoostRules = GuildRulesDTO['boosts'];

const whole = (n: number) => n.toLocaleString('ru-RU');

/** Опыт за взнос. Формула — depositExperience (server/guild-bonuses.js), совпадение сторожит guild-bonuses.test.js. */
export function guildDepositXp(before: string, amount: string, factor: number): number {
  const worth = (total: number) => Math.floor(Math.log10(1 + Math.max(0, total)) * factor);
  return Math.max(0, worth(Number(before) + Number(amount)) - worth(Number(before)));
}

const PERK_TEXT: Record<GuildLevelPerk, (rules: GuildRulesDTO) => string> = {
  trade_fee_reduction: ({ fee }) => `комиссия биржи ${num(fee.member)}% вместо ${num(fee.base)}%`,
  priority_orders: () => 'ваши заявки исполняются первыми',
  bulk_discount: ({ fee }) => `комиссия на ${num(fee.bulkOff)} п. п. ниже для заявок от ${whole(fee.bulkFrom)} ₡`,
  extended_order_time: () => 'заявки живут 48 ч вместо 24',
  second_boost: () => 'второе усиление сразу',
  third_boost: () => 'третье усиление сразу',
};

/** Незнакомый бонус (сервер новее вкладки) молча пропускаем: сырой код на экран не выходит. */
export const perkTexts = (perks: readonly GuildLevelPerk[], rules: GuildRulesDTO): string[] =>
  perks.flatMap((perk) => (Object.hasOwn(PERK_TEXT, perk) ? [PERK_TEXT[perk](rules)] : []));

/** Что прибавит уровень против предыдущего: «+5 мест», «второе усиление сразу». Пусто — такого уровня нет. */
export function levelGains(rules: GuildRulesDTO, level: number): string[] {
  const row = rules.levels.find((l) => l.level === level);
  if (!row) return [];
  const seats = row.seats - (rules.levels.find((l) => l.level === level - 1)?.seats ?? 0);
  return [...(seats > 0 ? [`+${seats} ${plural(seats, 'место', 'места', 'мест')}`] : []), ...perkTexts(row.opens, rules)];
}

/** Сколько усилений сразу и когда станет больше: «Нет свободного места» не говорило, места чего и что с этим делать. */
export function boostSlotsText({ secondLevel, thirdLevel }: BoostRules, level: number): string {
  const later = [
    ...(level < secondLevel ? [`Второе — с ${secondLevel} уровня`] : []),
    ...(level < thirdLevel ? [`${level < secondLevel ? 'третье' : 'Третье'} — с ${thirdLevel}${level < secondLevel ? '' : ' уровня'}`] : []),
  ].join(', ');
  const slots = 1 + Number(level >= secondLevel) + Number(level >= thirdLevel);
  return `Сейчас можно ${['одно усиление', 'два усиления', 'три усиления'][slots - 1]} сразу.${later && ` ${later}.`}`;
}

/** От чего зависит сила: без этого не понять, почему позвать ещё одного выгоднее, чем внести ещё. */
export function boostPowerText({ kinds, activeDays }: BoostRules, active: number): string {
  const each = ([['production', 'выпуск'], ['research', 'исследования']] as const).flatMap(([kind, what]) => {
    const { perMember, limit } = kinds[kind] ?? {};
    return perMember ? [`${what} +${num(perMember)}%${limit ? ` (предел ${num(limit)}%)` : ''}`] : [];
  });
  return (
    `Сила — от числа активных за ${activeDays === 7 ? 'неделю' : `${activeDays} дн.`}: сейчас ${active}.` +
    (each.length > 0 ? ` Каждый даёт: ${each.join(', ')}.` : '')
  );
}

/** Зачем вступать — тем, кто ещё без гильдии. */
export function guildOffers(rules: GuildRulesDTO): string[] {
  const hours = rules.boosts.hours;
  return [
    `Сразу: ${PERK_TEXT.trade_fee_reduction(rules)}.`,
    ...(rules.boosts.enabled
      ? [
          `За общую казну — усиления ${hours === 24 ? 'на сутки' : `на ${hours} ч`} для всех: выпуск, исследования, комиссия. ` +
            'Чем больше активных участников, тем сильнее.',
        ]
      : []),
  ];
}
