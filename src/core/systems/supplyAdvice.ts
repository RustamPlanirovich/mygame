/**
 * ГДЕ ВЗЯТЬ РЕСУРС, КОТОРЫЙ БАЗА НЕ ДЕЛАЕТ, НО ТРАТИТ (bigplan 71).
 *
 * Подпись «держит» в шапке и «Цепочки» отвечали одной фразой на всё: «постройте здание или купите
 * на рынке». На планете без титана шахту ставить некуда, а сплав закрыт чертежом, — и игрок искал то,
 * чего нет. Совет называет только то, что можно сделать сейчас; если
 * нельзя ничего — говорит, что именно мешает.
 */

import type { BuildPanelCategory, Building, DepositType, GalaxyId, GameState, ResourceType } from '../gameTypes';
import { buildingCategory } from '../constants/buildCategories';
import { isFeatureUnlocked, isSectionOpen } from '../constants/chapters';
import { GALAXIES } from '../constants/galaxies';
import { getTechnologyForBuilding } from '../constants/technologies';
import { depositLabel } from '../i18n/label';
import { buildingGateOf, buildingKey, type BuildingAccessState, type BuildingGate } from './buildingAccess';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT, absentOnGrid } from './deposits';
import { galaxyPlainName } from './galaxyTexts';
import { freeDepositTypes, isOracleCandidate } from './oracleAdvice';
import { isSpotBuyOpen, isTradeable } from './spotMarket';

export type SupplyState = Pick<GameState, 'grid' | 'buildings' | 'npcTrader' | 'galaxies'> & BuildingAccessState;

/** Куда идти за названным в совете: кнопка обязана вести туда же, куда зовёт текст (bigplan 73). */
export type SupplyPlace =
  | { kind: 'build'; category: BuildPanelCategory }
  | { kind: 'research' | 'prestige' | 'spot' | 'exchange' | 'trader' | 'platforms' };

export interface SupplyAdvice {
  text: string;
  /** Место первого из названных предложений; null — идти некуда. */
  place: SupplyPlace | null;
  /** Что именно названо: по ним ссылка встаёт на само здание или технологию, а не на раздел (bigplan 73). */
  buildingId?: string;
  technologyId?: string;
  /** Причина в пять слов, когда дело в жиле: рядом с кнопкой весь совет не нужен (bigplan 77). */
  short?: string;
}

/** Чего не хватает зданию, чтобы его поставить. Меньше ранг — ближе к делу. */
interface Way extends SupplyAdvice {
  rank: number;
}

function wayTo(b: Building, gate: BuildingGate): Way | null {
  const key = buildingKey(b, gate);
  if (!key) return null;
  if (key.kind === 'blueprint') {
    return {
      rank: key.rank,
      text: `«${b.name}» закрыт квантовым чертежом «${key.name}» — он в разделе «Престиж».`,
      place: isSectionOpen('prestige', gate.prestigeCount, gate.scenario) ? { kind: 'prestige' } : null,
    };
  }
  return {
    rank: key.rank,
    text: `Изучите «${key.name}» — откроется «${b.name}».`,
    place: { kind: 'research' },
    technologyId: getTechnologyForBuilding(b.id)?.id,
  };
}

/** Галактика с такой жилой: открытая — раньше закрытой. */
function galaxyWith(deposit: DepositType, unlocked: readonly GalaxyId[]): string | null {
  const having = Object.values(GALAXIES).filter((galaxy) => galaxy.availableDeposits?.includes(deposit));
  const galaxy = having.find(({ id }) => unlocked.includes(id as GalaxyId)) ?? having[0];
  return galaxy ? galaxyPlainName(galaxy.name) : null;
}

/** Откуда привезти то, что здесь не добыть и не сделать. */
function outsideSources(resource: ResourceType, state: SupplyState, gate: BuildingGate, absent: DepositType | null): SupplyAdvice[] {
  const sources: SupplyAdvice[] = [];
  const isOpen = (section: 'market' | 'platforms') => isSectionOpen(section, gate.prestigeCount, gate.scenario);
  if (isOpen('market')) {
    if (isSpotBuyOpen(resource, state.buildings, gate)) {
      sources.push({ text: 'купите на «Рынке» во вкладке «Торговля»', place: { kind: 'spot' } });
    } else if (isTradeable(resource)) {
      sources.push({ text: 'поищите у других игроков: «Рынок», вкладка «Игроки»', place: { kind: 'exchange' } });
    }
  }
  // Торговец возит только то, чего нет под ногами (generateDeals).
  if (absent && state.npcTrader?.met) sources.push({ text: 'дождитесь его в предложениях Торговца', place: { kind: 'trader' } });
  // Платформа поможет, только если эта жила есть в какой-то галактике, — и в какой, говорим сразу (bigplan 77).
  const galaxy = absent && isOpen('platforms') ? galaxyWith(absent, state.galaxies.unlockedGalaxies) : null;
  if (galaxy) sources.push({ text: `поставьте добычу на платформе в галактике «${galaxy}»`, place: { kind: 'platforms' } });
  // Планету выбирают на экране перезапуска: кнопкой туда не зовут.
  if (absent && isFeatureUnlocked('maps', gate.prestigeCount)) sources.push({ text: 'смените планету при перезапуске', place: null });
  return sources;
}

/**
 * Нужное здание уже стоит, но не работает: «Постройте „Завод Полупроводников“» звучало, пока единственный
 * такой завод улучшался (bigplan 73).
 */
function idleMaker(makers: readonly Building[], grid: SupplyState['grid']): string | null {
  const names = new Map(makers.map((b) => [b.id, b.name]));
  let idle: string | null = null;
  for (const [key, id] of Object.entries(grid.tiles)) {
    const name = names.get(id);
    if (name === undefined) continue;
    const job = grid.tileJobs?.[key];
    if (job) idle = `«${name}» уже есть: идёт ${job.kind === 'build' ? 'постройка' : 'улучшение'}, выпуск пойдёт сразу после.`;
    else if (grid.tileDisabled?.[key]) idle ??= `«${name}» уже есть, но остановлен — включите его на карте.`;
    // Работает — значит, дело не в нём.
    else return null;
  }
  return idle;
}

/** Одно-два предложения: чем закрыть нехватку ресурса, который на базе никто не производит. */
export function supplyAdvice(resource: ResourceType, state: SupplyState): SupplyAdvice {
  const makers = state.buildings.filter((b) => b.production?.[resource]?.gt(0) && canPlaceOnGrid(b.id, 'base'));
  const idle = idleMaker(makers, state.grid);
  if (idle) return { text: idle, place: null };
  const freeDeposits = freeDepositTypes(state.grid);
  const gate = { ...buildingGateOf(state), freeDeposits };
  const ready = makers.find((b) => isOracleCandidate(b, gate));
  if (ready) {
    // Здание открыто — значит, его продукцию уже продаёт и рынок: на одну партию завод ставить незачем.
    const onSale = isTradeable(resource) && isSectionOpen('market', gate.prestigeCount, gate.scenario);
    return {
      text: `Постройте «${ready.name}»${onSale ? ' или купите партию на «Рынке» во вкладке «Торговля»' : ''}.`,
      place: { kind: 'build', category: buildingCategory(ready) },
      buildingId: ready.id,
    };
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
  if (way) return { text: way.text, place: way.place, technologyId: way.technologyId };

  const deposit = makers.map((b) => BUILDING_DEPOSIT_REQUIREMENT[b.id]).find(Boolean) as DepositType | undefined;
  const absent = deposit !== undefined && absentOnGrid(state.grid.deposits ?? {}).includes(deposit);
  const why = absent
    ? `Жилы «${depositLabel(deposit)}» на этой планете нет.`
    : deposit
      ? `Свободных жил «${depositLabel(deposit)}» не осталось.`
      : 'Здание, которое его выпускает, пока не открыто.';
  const short = absent ? 'на этой планете жил нет' : deposit ? 'свободных жил не осталось' : undefined;
  const sources = outsideSources(resource, state, gate, absent ? deposit : null);
  if (sources.length === 0) {
    return { text: `${why} Пока его взять негде — остановите здания, которым он нужен.`, place: null };
  }
  const list = sources.map((source) => source.text).join(', или ');
  return {
    text: `${why} ${list[0].toUpperCase()}${list.slice(1)}.`,
    place: sources.find((source) => source.place)?.place ?? null,
    short,
  };
}

/** Только текст — для подписей, где кнопки нет. */
export const supplyHint = (resource: ResourceType, state: SupplyState): string => supplyAdvice(resource, state).text;
