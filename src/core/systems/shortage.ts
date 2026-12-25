/**
 * ЧЕГО НЕ ХВАТАЕТ НА ПОКУПКУ И КУДА ЗА ЭТИМ ИДТИ (bigplan 73).
 *
 * «Не хватает: Оружие» оставляло игрока искать завод по каталогу. Завод уже стоит — ведём к нему на карту:
 * копить или ускорять нужно там. Не стоит — отвечает общий советник (supplyAdvice.ts), тот же, что у шапки.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';
import { costLabel } from '../i18n/costLabel';
import { formatNumber } from '../math/format';
import { rankProducers } from '../plans/planChain';
import type { CostLine } from './shipCost';
import { pieces } from './spotDeal';
import { missingOffer, type MissingOffer, type MissingState } from './missingGoods';
import { supplyAdvice, type SupplyAdvice } from './supplyAdvice';

export interface ShortageRow {
  id: string;
  /** «Оружие 5». */
  label: string;
  /** Где взять — предложением. `null` у кредитов: их дают почти все здания, и одного места нет. */
  hint: string | null;
  /** Завод уже стоит на базе. */
  placedId?: string;
  advice?: SupplyAdvice;
  /** Можно купить на «Рынке» прямо сейчас (bigplan 77). */
  offer?: MissingOffer;
}

/** Товары — целыми: «Компьютер 4.00» читался дробью (bigplan 77). */
const rowLabel = (id: string, lack: Decimal): string => `${costLabel(id)} ${id === 'credits' ? formatNumber(lack) : pieces(lack.ceil())}`;

export function shortageRows(lines: readonly CostLine[], state: MissingState): ShortageRow[] {
  const standing = new Set(Object.values(state.grid.tiles));
  return lines
    .filter((line) => line.short)
    .map(({ id, need, have }) => {
      const label = rowLabel(id, need.sub(have));
      if (id === 'credits') return { id, label, hint: null };
      const offer = missingOffer(id, need, have, state) ?? undefined;
      const maker = rankProducers(id, state.buildings, state.research.technologies).find((b) => standing.has(b.id));
      if (maker) return { id, label, hint: `делает «${maker.name}»`, placedId: maker.id, offer };
      const advice = supplyAdvice(id as ResourceType, state);
      return { id, label, hint: advice.text, advice, offer };
    });
}
