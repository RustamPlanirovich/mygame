/**
 * ДЕЙСТВИЯ С ГИЛЬДИЕЙ (аудит 12.2026, пп. 30, 53, 104): состав, роли, роспуск, взнос.
 *
 * Отдельно от marketApi: там ответы доходили до игрока кодами («LEADER_CANNOT_LEAVE»), а здесь
 * любой отказ превращается в готовую фразу — экран её просто показывает.
 */

import { getAuthHeaders } from './settingsApi';
import type { GuildBoostKind, GuildMemberDTO, TradeGuildDTO } from '../core/gameTypes.market';

const API_URL = import.meta.env.VITE_API_URL || '';

export type GuildRole = GuildMemberDTO['role'];

export interface GuildActionResult {
  ok: boolean;
  /** Текст для игрока; только при отказе. */
  error?: string;
}

const ERROR_TEXT: Record<string, string> = {
  GUILD_NOT_FOUND: 'Гильдия не найдена — возможно, её уже распустили.',
  GUILD_FULL: 'В гильдии нет свободных мест.',
  GUILD_PAUSED: 'Гильдия сейчас не принимает новых участников и взносы.',
  GUILD_CLOSED: 'Это закрытая торговая гильдия, вступить в неё нельзя.',
  ALREADY_IN_GUILD: 'Вы уже состоите в гильдии.',
  NOT_IN_GUILD: 'Вы не состоите в этой гильдии.',
  GUILD_NAME_OR_TAG_EXISTS: 'Гильдия с таким названием или тегом уже есть.',
  INVALID_GUILD_NAME: 'Название — от 3 до 24 символов, не из одних пробелов.',
  INVALID_GUILD_TAG: 'Тег — от 2 до 4 латинских букв или цифр.',
  INVALID_GUILD_TAG_CHARS: 'В теге только латинские буквы и цифры.',
  LEADER_CANNOT_LEAVE: 'Лидер не может просто выйти: передайте лидерство офицеру или распустите гильдию.',
  INSUFFICIENT_PERMISSIONS: 'Недостаточно прав: это может делать лидер (а исключать — и офицер).',
  MEMBER_NOT_FOUND: 'Этого игрока уже нет в гильдии.',
  CANNOT_PROMOTE: 'Повысить этого участника нельзя.',
  CANNOT_DEMOTE: 'Понизить можно только офицера.',
  CANNOT_KICK_OFFICER: 'Офицер может исключать только рядовых участников.',
  CANNOT_KICK_LEADER: 'Лидера исключить нельзя.',
  HTTP_429: 'Слишком много запросов подряд. Подождите немного.',
};

export function guildErrorText(body: { error?: string; message?: string } | null, status: number): string {
  const code = body?.error ?? `HTTP_${status}`;
  return ERROR_TEXT[code] ?? body?.message ?? `Не получилось (код ${status}). Попробуйте ещё раз.`;
}

async function call(path: string, init: RequestInit): Promise<GuildActionResult> {
  try {
    const response = await fetch(`${API_URL}/api/guilds${path}`, { ...init, headers: getAuthHeaders() });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.ok) return { ok: true };
    return { ok: false, error: guildErrorText(body, response.status) };
  } catch {
    return { ok: false, error: 'Нет связи с сервером.' };
  }
}

const post = (path: string, body: object = {}) => call(path, { method: 'POST', body: JSON.stringify(body) });

export const createGuild = (name: string, tag: string) => post('', { name, tag });
export const joinGuild = (guildId: string) => post(`/${guildId}/join`);
export const leaveGuild = (guildId: string) => post(`/${guildId}/leave`);
export const disbandGuild = (guildId: string) => call(`/${guildId}`, { method: 'DELETE' });
/** Сумма — строкой: parseFloat терял копейки на больших взносах. */
export const depositToTreasury = (guildId: string, amount: string) => post(`/${guildId}/treasury/deposit`, { amount });

/**
 * Рядовой становится офицером, офицер — лидером (лидерство при этом передаётся). Роль, которую
 * видел игрок, уходит вместе с запросом: двойной клик по «Сделать офицером» иначе отдал бы гильдию.
 */
export const promoteMember = (guildId: string, targetPlayerId: string, expectedRole: GuildRole) =>
  post(`/${guildId}/promote`, { targetPlayerId, expectedRole });
export const demoteMember = (guildId: string, targetPlayerId: string) => post(`/${guildId}/demote`, { targetPlayerId });
/** Набор открывает и закрывает только лидер. */
export const setRecruiting = (guildId: string, open: boolean) => post(`/${guildId}/recruiting`, { open });
export const kickMember = (guildId: string, targetPlayerId: string) => post(`/${guildId}/kick`, { targetPlayerId });

/**
 * Купить усиление за казну. Цена, которую видел игрок, уходит вместе с запросом: второй офицер мог
 * купить секундой раньше, и молча списать в полтора раза больше нельзя — сервер вернёт отказ.
 */
export const buyBoost = (guildId: string, kind: GuildBoostKind, expectedPrice: string) =>
  post(`/${guildId}/boosts`, { kind, expectedPrice });

export async function fetchGuildMembers(guildId: string): Promise<{ members: GuildMemberDTO[]; error?: string }> {
  try {
    const response = await fetch(`${API_URL}/api/guilds/${guildId}`, { headers: getAuthHeaders() });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.ok) return { members: body.guild.members ?? [] };
    return { members: [], error: guildErrorText(body, response.status) };
  } catch {
    return { members: [], error: 'Нет связи с сервером.' };
  }
}

/** Сколько человек в гильдии и есть ли место: оба числа — из одного ответа сервера, он же и откажет вступить. */
export function guildRoom({ memberCount = 0, maxMembers }: Pick<TradeGuildDTO, 'memberCount' | 'maxMembers'>) {
  return { text: `${memberCount} из ${maxMembers}`, full: memberCount >= maxMembers };
}

/** Что игрок с ролью `mine` может сделать с участником. Те же правила, что в server/guilds.js. */
export function memberActions(mine: GuildRole | undefined, target: GuildRole, isSelf: boolean) {
  const none = { promote: false, transfer: false, demote: false, kick: false };
  if (isSelf || target === 'leader') return none;
  if (mine === 'leader') {
    return { promote: target === 'member', transfer: target === 'officer', demote: target === 'officer', kick: true };
  }
  // Офицер на сервере может и повышать рядовых, и исключать их.
  if (mine === 'officer') return { ...none, promote: target === 'member', kick: target === 'member' };
  return none;
}
