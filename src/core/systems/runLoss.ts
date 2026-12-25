/**
 * ЧТО СГОРИТ ПРИ ПЕРЕЗАПУСКЕ, КРОМЕ САМОЙ СТАНЦИИ (аудит 12.2026, п. 135, 44).
 *
 * Банк, долги и культура переживали престиж, а экран престижа об этом молчал. Теперь банк и долги
 * сгорают (решение владельца), и узнать об этом игрок обязан до нажатия — с суммами. Список один
 * на панель и на окно подтверждения; окно вознесения берёт его же.
 */

import type Decimal from 'break_eternity.js';
import type { GameState, MegastructureFunds, MegastructureId } from '../gameTypes';
import { INITIAL_GALAXIES } from '../constants/initialState';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { quantumPointBreakdown, type QuantumPointsInput } from '../constants/prestige';
import { formatNumber } from '../math/format';
import { costLabel } from '../i18n/costLabel';
import { plural } from '../i18n/plural';
import { formatPoints } from './confirmTexts';
import { hasFunds, type Funds } from './funding';

/** Банк игрока: то, что лежит вне кредитов базы. */
export interface BankFacts {
  /** Расчётный счёт. */
  account: Decimal;
  /** Вклад. */
  savings: Decimal;
  /** Акции и паи по последним ценам. */
  investments: Decimal;
  /** Непогашенные кредиты банка. */
  debt: Decimal;
}

export function formatFunds(funds: Funds<string>): string {
  return (Object.entries(funds) as Array<[string, Decimal]>)
    .filter(([, amount]) => amount?.gt(0))
    .map(([key, amount]) => `${costLabel(key)} ${formatNumber(amount)}`)
    .join(', ');
}

/** Чем забег владеет кроме базы: по этим секциям и считаются строки. */
export type RunLossState = Pick<
  GameState,
  | 'megastructures' | 'galaxies' | 'fleet' | 'intergalacticLogistics' | 'currency' | 'politics'
  | 'meta' | 'productionMatrix' | 'aegis' | 'starChart' | 'research' | 'grid'
>;

export interface RunLossFacts {
  bank: BankFacts;
  run: RunLossState;
}

const sum = (levels: object): number => (Object.values(levels) as number[]).reduce((total, n) => total + (n ?? 0), 0);
const and = (parts: Array<string | false>): string => parts.filter(Boolean).join(' и ');

/**
 * Космос, влияние, политики и прокачка ядра (bigplan 71). `performPrestige` сбрасывал их всегда, а экран
 * называл только банк и мегаструктуры: об открытых галактиках и флоте игрок узнавал уже после нажатия.
 */
function spaceAndPowerLines(run: RunLossState): string[] {
  const { galaxies, fleet, intergalacticLogistics: logistics, politics } = run;
  const lines: string[] = [];
  const opened = galaxies.unlockedGalaxies.length - INITIAL_GALAXIES.unlockedGalaxies.length;
  if (opened > 0) lines.push(`галактики: ${opened} ${plural(opened, 'открытая', 'открытые', 'открытых')}, кроме стартовой`);
  if (galaxies.platforms.length > 0) lines.push(`платформы: ${galaxies.platforms.length} со всеми постройками`);

  const ships = fleet.ships.length;
  const onDock = fleet.buildQueue.length;
  if (ships + onDock > 0) {
    lines.push(`флот: ${and([ships > 0 && `${ships} ${plural(ships, 'корабль', 'корабля', 'кораблей')}`, onDock > 0 && `ещё ${onDock} на верфи`])}`);
  }
  const caravanLevels = sum(logistics.upgrades);
  const onWay = logistics.caravans.length;
  if (caravanLevels + onWay > 0) {
    lines.push(`караваны: ${and([
      caravanLevels > 0 && `${caravanLevels} ${plural(caravanLevels, 'уровень', 'уровня', 'уровней')} улучшений`,
      onWay > 0 && `${onWay} в пути вместе с грузом`,
    ])}`);
  }

  if (run.currency.influence.gt(0)) lines.push(`влияние: ${formatNumber(run.currency.influence)}`);
  const policies = politics.activePolicies.length;
  if (policies > 0) lines.push(`политики: ${policies} ${plural(policies, 'действующая', 'действующие', 'действующих')}`);

  // «Улучшения ИИ» лежат в `research.levels`: их сброс и забывал назвать, а это уровни за тысячи ОИ (bigplan 77).
  const coreLevels = sum(run.research.levels) + sum(run.productionMatrix.levels) + sum(run.aegis.levels) + sum(run.starChart.levels);
  const blueprints = Math.floor(run.meta.blueprints.toNumber());
  const core = [
    coreLevels > 0 && `${coreLevels} ${plural(coreLevels, 'уровень', 'уровня', 'уровней')} улучшений`,
    blueprints > 0 && `${formatPoints(blueprints)} ${plural(blueprints, 'деталь', 'детали', 'деталей')} матрицы`,
  ].filter(Boolean);
  if (core.length > 0) lines.push(`ядро ИКАРа: ${core.join(', ')}`);
  return lines;
}

/**
 * Сколько Quantum Points добавят деньги, выведенные из банка до перезапуска. Экран советовал «вывести в
 * зачёт» и тогда, когда до следующего очка не хватало: игрок распродавал бумаги зря (bigplan 71).
 */
export function bankPoints(now: QuantumPointsInput, withBank: QuantumPointsInput, multiplier: number): number {
  const gain = (input: QuantumPointsInput) => Math.floor(quantumPointBreakdown(input).total * multiplier);
  return Math.max(0, gain(withBank) - gain(now));
}

/** Строки «сгорит». Пустые пропущены — читать нечего. */
export function runLossLines({ bank, run }: RunLossFacts): string[] {
  const { megastructures } = run;
  const lines: string[] = [];
  const money = [
    bank.account.gt(0) ? `счёт ${formatNumber(bank.account)} ₡` : '',
    bank.savings.gt(0) ? `вклад ${formatNumber(bank.savings)} ₡` : '',
    bank.investments.gt(0) ? `акции и паи ${formatNumber(bank.investments)} ₡` : '',
  ].filter(Boolean);
  if (money.length > 0) lines.push(`банк: ${money.join(', ')}`);
  if (bank.debt.gt(0)) lines.push(`кредиты банка: долг ${formatNumber(bank.debt)} ₡ спишется`);

  const built = Object.keys(megastructures.built) as MegastructureId[];
  const building = megastructures.constructionQueue.map((job) => job.megastructureId);
  const names = [
    ...built.map((id) => MEGASTRUCTURES[id]?.name),
    ...building.map((id) => (MEGASTRUCTURES[id] ? `${MEGASTRUCTURES[id].name} (строится)` : undefined)),
  ].filter(Boolean);
  if (names.length > 0) lines.push(`мегаструктуры: ${names.join(', ')}`);

  for (const [id, funds] of Object.entries(megastructures.funds) as Array<[MegastructureId, MegastructureFunds]>) {
    if (!hasFunds(funds) || building.includes(id)) continue;
    lines.push(`взносы, ${MEGASTRUCTURES[id].name}: ${formatFunds(funds)}`);
  }
  // Эволюция куплена за QP, а QP перезапуск переживают: без строки её считали такой же вечной (bigplan 77).
  const evolved = Object.entries(run.grid.tileEvolutionLevels ?? {}).filter(([key, level]) => level > 0 && run.grid.tiles[key]).length;
  if (evolved > 0) lines.push(`эволюция: ${evolved} ${plural(evolved, 'здание', 'здания', 'зданий')}, оплаченная ступень не вернётся`);
  lines.push(...spaceAndPowerLines(run));
  return lines;
}
