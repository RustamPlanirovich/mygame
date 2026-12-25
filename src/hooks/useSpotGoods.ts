/**
 * Что рынок базы продаёт игроку сейчас (core/systems/spotMarket.ts) — для списков «Торговли», ордеров и
 * автодокупки здания.
 */

import type { GameState, TradeResourceType } from '../core/gameTypes';
import { chapterPrestigeOf } from '../core/constants/chapters';
import { buildingGateOf } from '../core/systems/buildingAccess';
import { openSpotGoods } from '../core/systems/spotMarket';
import { useGameStore } from '../features/gameStore';

let last: { inputs: unknown[]; goods: ReadonlySet<TradeResourceType> } | null = null;

/*
 * Ответ меняется раз в несколько минут, а селектор зовут на каждый шаг игры, и обход каталога с проверкой
 * чертежей по всей карте стоил бы полмиллисекунды. Поэтому считаем заново, только когда сменилось то, от чего
 * зависят замки; та же ссылка заодно не перерисовывает панель впустую.
 */
function selectOpenSpotGoods(s: GameState): ReadonlySet<TradeResourceType> {
  const inputs = [
    s.buildings, s.research.technologies, chapterPrestigeOf(s), s.scenario, s.culture.currentLevel,
    s.prestige.blueprints, s.grid.tiles, s.galaxies.platforms, s.galaxies.unlockedGalaxies,
  ];
  if (!last || inputs.some((value, i) => value !== last!.inputs[i])) {
    last = { inputs, goods: new Set(openSpotGoods(s.buildings, buildingGateOf(s))) };
  }
  return last.goods;
}

export const useOpenSpotGoods = (): ReadonlySet<TradeResourceType> => useGameStore(selectOpenSpotGoods);
