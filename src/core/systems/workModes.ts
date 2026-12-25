/**
 * КАКАЯ ЧАСТЬ БАЗЫ РАБОТАЕТ В ФОРСАЖЕ И В ЭКОНОМИИ (bigplan 76).
 *
 * Счастье берёт отсюда ДОЛЮ, а не «есть ли хоть одно». Прежний расчёт (его никто не подключил) снимал пять очков за первое
 * же разогнанное здание: на большой базе с мусором разгон одной шахты уменьшал общий выпуск, а экономия на одной — увеличивала.
 *
 * Доля — от работающих зданий, у которых режим вообще есть. Генераторы и склады его не имеют: с ними доля никогда не дошла бы
 * до целой. Стоящее здание не считается: иначе выключенная шахта «в экономии» радовала бы людей даром.
 */
import { isBuildingDisableable } from '../constants/buildingCategories';
import type { BuildingMode } from '../gameTypes.buildings';

export interface WorkModeShares {
  /** 0..1 — доля зданий в форсаже. */
  overclock: number;
  /** 0..1 — доля зданий в экономии. */
  economy: number;
}

export function workModeShares(
  tilesByBuildingId: ReadonlyMap<string, readonly string[]>,
  tileSettings: Readonly<Record<string, { mode?: BuildingMode } | undefined>> | undefined,
  stopped: Readonly<Record<string, boolean>>,
): WorkModeShares {
  let working = 0;
  let overclock = 0;
  let economy = 0;
  for (const [id, keys] of tilesByBuildingId) {
    if (!isBuildingDisableable(id)) continue;
    for (const key of keys) {
      if (stopped[key]) continue;
      working++;
      const mode = tileSettings?.[key]?.mode;
      if (mode === 'overclock') overclock++;
      else if (mode === 'economy') economy++;
    }
  }
  return working === 0 ? { overclock: 0, economy: 0 } : { overclock: overclock / working, economy: economy / working };
}
