/**
 * УСИЛЕНИЯ ГИЛЬДИИ НА СТОРОНЕ ИГРЫ (docs/GUILD_TREASURY_PLAN.md; сервер — server/guild-boosts.js).
 *
 * Покупает усиление гильдия, хранит сервер. Сюда приходит готовый список «что, насколько сильно, с
 * какого и до какого времени», и шаг игры сам проверяет срок: связь пропала — усиление всё равно
 * кончится вовремя.
 *
 * СИЛА — В ПРОЦЕНТАХ, у комиссии — в процентных пунктах.
 */

import type { GuildBoostKind, GuildBoostsDTO } from '../gameTypes.market';

export interface GuildBoost {
  kind: GuildBoostKind;
  strength: number;
  /** Часы ИГРОКА, мс. */
  from: number;
  until: number;
}

/** Подаются как совместная работа ИКАРов, нашедших друг друга через сеть (Scens/15, §7). */
export const GUILD_BOOST_INFO: Record<
  GuildBoostKind,
  { title: string; icon: string; about: string; effect: (strength: string) => string; unit: (strength: string) => string }
> = {
  production: {
    title: 'Общая смена',
    icon: '🏭',
    about: 'ИКАРы гильдии делят между собой расчёты цехов',
    effect: (s) => `+${s}% к выпуску зданий`,
    unit: (s) => `+${s}%`,
  },
  research: {
    title: 'Общий архив',
    icon: '🔬',
    about: 'Архивы всех баз открыты друг другу',
    effect: (s) => `+${s}% к скорости исследований`,
    unit: (s) => `+${s}%`,
  },
  fee: {
    title: 'Торговая сеть',
    icon: '💱',
    about: 'Сделки идут по каналам гильдии',
    effect: (s) => `комиссия биржи ниже на ${s} п. п.`,
    unit: (s) => `−${s} п. п.`,
  },
};

export const GUILD_BOOST_KINDS = Object.keys(GUILD_BOOST_INFO) as GuildBoostKind[];

const NONE: readonly GuildBoost[] = [];

/** «7,5», а не «7.5»: сила бывает дробной, если её поправили в редакторе. */
export const guildBoostStrengthText = (strength: number) => String(Math.round(strength * 100) / 100).replace('.', ',');

/**
 * Что действует на этого игрока. Сроки сервера переводятся в часы игрока: при врущих часах усиление
 * иначе кончалось бы на час раньше или не начиналось вовсе.
 */
export function guildBoostsForMe(dto: GuildBoostsDTO | null | undefined, receivedAt: number): readonly GuildBoost[] {
  if (!dto) return NONE;
  const shift = receivedAt - dto.serverNow;
  const mine = dto.active.filter((b) => b.forMe && Object.hasOwn(GUILD_BOOST_INFO, b.kind));
  if (mine.length === 0) return NONE;
  return mine.map((b) => ({ kind: b.kind, strength: b.strength, from: b.startsAt + shift, until: b.endsAt + shift }));
}

/** Сила усиления в этот момент; 0 — не действует. Два одинаковых не складываются. */
export function guildBoostStrength(boosts: readonly GuildBoost[], kind: GuildBoostKind, now: number): number {
  let strength = 0;
  for (const b of boosts) {
    if (b.kind === kind && now >= b.from && now < b.until && b.strength > strength) strength = b.strength;
  }
  return strength;
}

/** До каких пор действует усиление этого вида; null — сейчас не действует. */
export function guildBoostUntil(boosts: readonly GuildBoost[], kind: GuildBoostKind, now: number): number | null {
  if (guildBoostStrength(boosts, kind, now) === 0) return null;
  return Math.max(...boosts.filter((b) => b.kind === kind).map((b) => b.until));
}

export const guildMultiplier = (boosts: readonly GuildBoost[], kind: GuildBoostKind, now: number): number =>
  1 + guildBoostStrength(boosts, kind, now) / 100;

/** Средний множитель за отрезок времени: усиление на 24 ч не должно работать все 12 ч отсутствия, если кончилось в первый час. */
export function averageGuildMultiplier(boosts: readonly GuildBoost[], kind: GuildBoostKind, from: number, to: number): number {
  if (!(to > from)) return guildMultiplier(boosts, kind, from);
  const edges = new Set([from, to]);
  for (const b of boosts) {
    for (const t of [b.from, b.until]) if (b.kind === kind && t > from && t < to) edges.add(t);
  }
  const points = [...edges].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += guildMultiplier(boosts, kind, points[i - 1]) * (points[i] - points[i - 1]);
  }
  return sum / (to - from);
}

/** Когда список усилений изменится сам: ближайшее начало или конец. null — уже ничего не ждём. */
export function nextGuildBoostChange(boosts: readonly GuildBoost[], now: number): number | null {
  let next = Infinity;
  for (const b of boosts) for (const t of [b.from, b.until]) if (t > now && t < next) next = t;
  return Number.isFinite(next) ? next : null;
}

/** Усиления из сейва: по ним считается отсутствие, пока сервер ещё не ответил. Мусор отбрасываем. */
export function readSavedGuildBoosts(raw: unknown): readonly GuildBoost[] {
  if (!Array.isArray(raw)) return NONE;
  return raw.filter(
    (b): b is GuildBoost =>
      b !== null && typeof b === 'object' && Object.hasOwn(GUILD_BOOST_INFO, b.kind) &&
      [b.strength, b.from, b.until].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      b.strength > 0 && b.strength <= 100 && b.until > b.from,
  );
}

let current: readonly GuildBoost[] = NONE;

/** Единственная запись — подписка на гильдию в marketStore. */
export const setGuildBoosts = (boosts: readonly GuildBoost[]): void => void (current = boosts);
export const currentGuildBoosts = (): readonly GuildBoost[] => current;
export const NO_GUILD_BOOSTS = NONE;
