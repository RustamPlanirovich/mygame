/**
 * Что делает персонаж и чем кончится его выключение — словами (docs/CHARACTERS_PLAN.md).
 *
 * «Включён» и «работает» — не одно и то же: Связист без ключа молчит, торговец с нулевым пределом не торгует.
 */
import { GUILD_BOOST_INFO, guildBoostStrengthText } from '../../core/systems/guildBoosts';
import type { CharacterGuild, CharactersResponse } from '../../utils/adminApi';
import { formatDuration, formatInt } from '../../utils/adminFormat';

export type Character = CharactersResponse['characters'][number];

/** Кто отвечает в «Связи»: SIGNALMAN из server/characters/roster.js. */
const SIGNALMAN = 'signalman';

/** `hasKey` не задан — настройки подключения ещё загружаются. */
export function characterState(
  { enabled, trades, leads }: Pick<Character, 'enabled' | 'trades' | 'leads'>,
  { hasKey, tradeDaily }: { hasKey: boolean | undefined; tradeDaily: number },
): { text: string; works: boolean } {
  if (!enabled) return { text: 'выключен', works: false };
  if (leads) return { text: 'ведёт гильдию', works: true };
  if (trades) return tradeDaily > 0 ? { text: 'торгует', works: true } : { text: 'не торгует: предел оборота — 0', works: false };
  return hasKey === false ? { text: 'включён, но без ключа не отвечает', works: false } : { text: 'отвечает игрокам', works: true };
}

/**
 * Ключ сохранён, а Связист выключен. Владелец дважды считал его включённым — вероятно, после удачной проверки
 * ключа, — хотя запроса на включение не было. Об удалённом не напоминаем: его убрали нарочно.
 */
export const silentSignalman = (characters: Character[] | undefined, hasKey: boolean | undefined): Character | null =>
  (hasKey && characters?.find((c) => c.id === SIGNALMAN && !c.enabled)) || null;

/** Имя меняет администратор, а просклонять можно только своё. */
export const enableLabel = (name: string) => `Включить ${name === 'Связист' ? 'Связиста' : `«${name}»`}`;

/** На что копит казна и чего ждёт: одних денег для покупки мало (server/characters/guild.js). */
function savingLine({ treasury, next, active, boosts }: CharacterGuild, now: number): string {
  if (!next) return `Казна: ${formatInt(treasury)} ₡. Усиления выключены в «Редакторе игры».`;
  const goal = `«${GUILD_BOOST_INFO[next.kind].title}» за ${formatInt(next.price)} ₡`;
  const missing = Math.ceil(next.price - treasury);
  if (missing > 0) return `Казна: ${formatInt(treasury)} ₡. Копит на ${goal}, не хватает ${formatInt(missing)} ₡.`;
  const waits = active === 0 ? 'ждёт, когда зайдёт кто-то из живых'
    : boosts.some((b) => b.endsAt > now) ? 'ждёт, когда кончится действующее'
    : 'включит на ближайшем шаге';
  return `Казна: ${formatInt(treasury)} ₡. На ${goal} хватает, ${waits}.`;
}

/** Гильдия Старшей смены строками. */
export function guildLines({ enabled, station }: Pick<Character, 'enabled' | 'station'>, now: number): string[] {
  const guild = station?.guild;
  if (!guild) return [`Гильдии ещё нет: ${enabled ? 'появится в ближайшие пять минут' : 'появится, когда включите'}.`];
  const live = guild.boosts.filter((b) => b.endsAt > now);
  return [
    `Гильдия «${guild.name}» [${guild.tag}], уровень ${guild.level}.`,
    `Живых: ${guild.players} из ${guild.seats} мест, недавно заходили: ${guild.active}. Персонажей: ${guild.characters}, мест не занимают.`,
    enabled ? savingLine(guild, now) : `Казна: ${formatInt(guild.treasury)} ₡.`,
    ...live.map((b) => {
      const { title, effect } = GUILD_BOOST_INFO[b.kind];
      return `Действует «${title}»: ${effect(guildBoostStrengthText(b.strength))}, ещё ${formatDuration((b.endsAt - now) / 1000)}.`;
    }),
    ...(live.length === 0 ? ['Усиления сейчас не действуют.'] : []),
  ];
}

export const GUILD_PAUSED = 'Гильдия на паузе: новых не принимает, усиления не включает, взносы закрыты. Участники, чат и купленные усиления остаются.';

/** О чём предупредить перед выключением; null — выключать можно сразу: живых игроков оно не заденет. */
export function offWarning({ name, station }: Pick<Character, 'name' | 'station'>): string | null {
  const guild = station?.guild;
  if (!guild) return null;
  return `Выключить персонажа «${name}»? Гильдия «${guild.name}» встанет на паузу: новых не примет, усиления не включит, взносы ` +
    `закроются. Участники, чат и купленные усиления останутся.${guild.players > 0 ? ' Если надолго, лучше удалить: гильдия перейдёт игрокам.' : ''}`;
}

export function removalWarning({ name, leads, station }: Pick<Character, 'name' | 'leads' | 'station'>): string {
  const guild = station?.guild;
  const ask = `Удалить персонажа «${name}»?`;
  if (!leads) {
    return `${ask} Его заявки снимутся, долги игрокам выплатятся, счёт исчезнет вместе с его сообщениями в чате. Вернуть можно, но с новым счётом.`;
  }
  if (!guild) return `${ask} Счёт исчезнет вместе с сообщениями в чате. Вернуть можно, но с новым счётом.`;
  const heir = guild.players > 0
    ? 'перейдёт самому активному живому участнику — с наибольшим вкладом. Казна и уровень останутся ей'
    : 'закроется вместе с казной: живых участников в ней нет';
  return `${ask} Персонажи выйдут из гильдии «${guild.name}», а сама она ${heir}. Счёт исчезнет вместе с сообщениями в чате. ` +
    'Вернуть можно, но с новым счётом и новой гильдией.';
}
