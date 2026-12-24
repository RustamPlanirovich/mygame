/**
 * ПАРАМЕТРЫ ИГРОКА («Редактор игры», группа «Игроки») — bigplan 73.
 *
 * Читает их СЕРВЕР (server/player-names.js); здесь они объявлены, чтобы появиться в редакторе. Границы и значения по
 * умолчанию с сервером сверяет server/game-params.test.js.
 */
import { defineNumber } from '../tuning/tuning';

defineNumber({
  group: 'Игроки',
  section: 'Имя в игре',
  key: 'player.rename_days',
  label: 'Дней между сменами имени',
  hint: 'Первый выбор имени свободный. 0 — менять можно сколько угодно: тогда в чате и на бирже человека легко потерять из виду.',
  unit: 'дн',
  min: 0,
  max: 365,
  step: 1,
  default: 7,
});
