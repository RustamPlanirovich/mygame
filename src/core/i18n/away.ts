/** Слова рассказа об отлучке (bigplan 77): время, перечисления, названия внутри предложения. */
import type { ResourceType } from '../gameTypes';
import { resourceLabel } from './label';

/** «8 ч 20 мин», «19 мин», «40 с». Секунды — только пока нет минут: точнее никому не нужно. */
export function awaySpan(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const [days, hours, minutes] = [Math.floor(s / 86_400), Math.floor((s % 86_400) / 3600), Math.floor((s % 3600) / 60)];
  if (days > 0) return hours > 0 ? `${days} д ${hours} ч` : `${days} д`;
  if (hours > 0) return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  return minutes > 0 ? `${minutes} мин` : `${s} с`;
}

/** «газ, сталь, песок и ещё 7». «…и ещё 1» длиннее самого названия, поэтому последнее пишем целиком. */
export function listNames(names: readonly string[], show = 3): string {
  if (names.length <= show + 1) return names.join(', ');
  return `${names.slice(0, show).join(', ')} и ещё ${names.length - show}`;
}

/** Название внутри предложения — со строчной; сокращения вроде «ИИ-ядер» остаются как есть. */
export const inlineName = (name: string): string => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
export const goodsName = (id: ResourceType): string => inlineName(resourceLabel(id));
