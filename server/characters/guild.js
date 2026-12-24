/**
 * ГИЛЬДИЯ ПЕРСОНАЖЕЙ (docs/CHARACTERS_PLAN.md, этап 4): её ведёт Старшая смены.
 *
 * Гильдия обычная, таблицы и усиления — те же, что у игроков; отличается только лидер. Поэтому и накрутить её
 * нельзя ничем, чего нельзя у обычной: персонажи не считаются активными участниками, не занимают мест, а их
 * взносы не дают ни опыта, ни уровня.
 */

import { serverNumber } from '../game-params.js';

export const GUILD_DAILY = serverNumber('character.guild_daily', { default: 25_000, min: 0, max: 1_000_000_000 });
export const ABSENT_DAYS = serverNumber('character.guild_absent_days', { default: 30, min: 0, max: 365 });
