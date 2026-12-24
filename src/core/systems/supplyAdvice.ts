/**
 * ГДЕ ВЗЯТЬ РЕСУРС, КОТОРЫЙ БАЗА НЕ ДЕЛАЕТ, НО ТРАТИТ (bigplan 71).
 *
 * Подпись «держит» в шапке и «Цепочки» отвечали одной фразой на всё: «постройте здание или купите
 * на рынке». На планете без титана шахту ставить некуда, а сплав закрыт чертежом, — и игрок искал то,
 * чего нет. Совет называет только то, что можно сделать сейчас; если
 * нельзя ничего — говорит, что именно мешает.
 */

import type { Building, DepositType, GameState, ResourceType } from '../gameTypes';
import { isFeatureUnlocked, isSectionOpen } from '../constants/chapters';
import { depositLabel } from '../i18n/label';
import { buildingGateOf, buildingKey, type BuildingAccessState, type BuildingGate } from './buildingAccess';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT, absentOnGrid } from './deposits';
import { freeDepositTypes, isOracleCandidate } from './oracleAdvice';
import { isSpotBuyOpen, isTradeable } from './spotMarket';

export type SupplyState = Pick<GameState, 'grid' | 'buildings' | 'npcTrader' | 'galaxies'> & BuildingAccessState;

/** Чего не хватает зданию, чтобы его поставить. Меньше ранг — ближе к делу. */
interface Way {
  rank: number;
  text: string;
}

function wayTo(b: Building, gate: BuildingGate): Way | null {
  const key = buildingKey(b, gate);
  if (!key) return null;
  const text =
    key.kind === 'blueprint'
      ? `«${b.name}» закрыт квантовым чертежом «${key.name}» — он в разделе «Престиж».`
      : `Изучите «${key.name}» — откроется «${b.name}».`;
  return { rank: key.rank, text };
}

/** Откуда привезти то, что здесь не добыть и не сделать. */
function outsideSources(resource: ResourceType, state: SupplyState, gate: BuildingGate, absent: boolean): string[] {
  const sources: string[] = [];
  const isOpen = (section: 'market' | 'platforms') => isSectionOpen(section, gate.prestigeCount, gate.scenario);
  if (isOpen('market')) {
    if (isSpotBuyOpen(resource, state.buildings, gate)) sources.push('купите на «Рынке» во вкладке «Спот»');
    else if (isTradeable(resource)) sources.push('поищите у других игроков: «Рынок», вкладка «Глобальная»');
  }
  // Торговец возит только то, чего нет под ногами (generateDeals).
  if (absent && state.npcTrader?.met) sources.push('дождитесь его в предложениях Торговца');
  if (absent && isOpen('platforms')) sources.push('поставьте добычу на платформе');
  if (absent && isFeatureUnlocked('maps', gate.prestigeCount)) sources.push('смените планету при перезапуске');
  return sources;
}

/** Одно-два предложения: чем закрыть нехватку ресурса, который на базе никто не производит. */
export function supplyHint(resource: ResourceType, state: SupplyState): string {
  const makers = state.buildings.filter((b) => b.production?.[resource]?.gt(0) && canPlaceOnGrid(b.id, 'base'));
  const freeDeposits = freeDepositTypes(state.grid);
  const gate = { ...buildingGateOf(state), freeDeposits };
  const ready = makers.find((b) => isOracleCandidate(b, gate));
  if (ready) {
    // Здание открыто — значит, его продукцию уже продаёт и рынок: на одну партию завод ставить незачем.
    const onSale = isTradeable(resource) && isSectionOpen('market', gate.prestigeCount, gate.scenario);
    return `Постройте «${ready.name}»${onSale ? ' или купите партию на «Рынке» во вкладке «Спот»' : ''}.`;
  }

  // Добытчик без жилы не поможет ни технологией, ни чертежом: сначала — есть ли куда его ставить.
  const placeable = makers.filter((b) => {
    const deposit = BUILDING_DEPOSIT_REQUIREMENT[b.id];
    return !deposit || freeDeposits.has(deposit);
  });
  const way = placeable
    .map((b) => wayTo(b, gate))
    .filter((w): w is Way => w !== null)
    .sort((a, b) => a.rank - b.rank)[0];
  if (way) return way.text;

  const deposit = makers.map((b) => BUILDING_DEPOSIT_REQUIREMENT[b.id]).find(Boolean) as DepositType | undefined;
  const absent = deposit !== undefined && absentOnGrid(state.grid.deposits ?? {}).includes(deposit);
  const why = absent
    ? `Жилы «${depositLabel(deposit)}» на этой планете нет.`
    : deposit
      ? `Свободных жил «${depositLabel(deposit)}» не осталось.`
      : 'Здание, которое его выпускает, пока не открыто.';
  const sources = outsideSources(resource, state, gate, absent);
  if (sources.length === 0) return `${why} Пока его взять негде — остановите здания, которым он нужен.`;
  const list = sources.join(', или ');
  return `${why} ${list[0].toUpperCase()}${list.slice(1)}.`;
}
