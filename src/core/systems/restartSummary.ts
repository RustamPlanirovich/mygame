/**
 * ПЕРЕЗАПУСК В ТРЁХ БЛОКАХ: «останется / уйдёт / получите» (bigplan 73).
 *
 * Престиж и вознесение описывали три места — вкладка, колонки на ней и окно вопроса, — и каждое своими
 * словами. Поэтому вознесение молча сжигало чертежи и концовки: карточка чертежей обещала «переживает
 * перезапуск», окно их не называло, а справка называла. Здесь один список на всех; числа — из тех же
 * функций, что считают сам сброс.
 *
 * Отдельно от списков — то, что меняет само решение и потому стоит первым: снос мегаструктур, нужных
 * вознесению, и планета следующего забега. Планету вопрос «Начать новый забег?» не называл вовсе, и
 * «Творческий режим», выбранный вчера, начинался по нажатию «Престиж».
 */

import type Decimal from 'break_eternity.js';
import type { GameState } from '../gameTypes';
import type { MapId } from '../gameTypes.maps';
import {
  ASCENSION_UNLOCKS,
  ascensionMultipliersFor,
  ascensionRunMultipliers,
  ascensionStatus,
} from '../constants/ascension';
import { CHAPTERS, sectionsClosedByAscension } from '../constants/chapters';
import { SANDBOX_RULES, getMapDefinition, isSandboxMap } from '../constants/maps';
import { GAME_ENDINGS, MEGASTRUCTURES, achievedEndingIds } from '../constants/megastructures';
import {
  getTotalPrestigeBonuses,
  formatRound,
  qpPerEnding,
  quantumPointBreakdown,
  quantumPointSources,
  type QuantumPointsInput,
} from '../constants/prestige';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { INITIAL_GALAXIES } from '../constants/initialState';
import { plural } from '../i18n/plural';
import { formatMultiplier } from '../math/format';
import { calculateMaxSlots } from '../../utils/artifactHelpers';
import { formatPoints } from './confirmTexts';
import { prestigeEffectLines } from './prestigeShop';
import { shopPromise } from './quantumOutlook';
import { runStartNow } from './runStart';
import { chapterPrize } from './scenarioGoal';
import { hasFunds } from './funding';
import { resolveRunMap } from './mapRun';

/** Строка «Получите»: что, сколько его и по какому тарифу, сколько это очков. */
export interface RestartRow {
  label: string;
  note: string;
  value: string;
  /** Источник пока не платит — строка серая, но на месте. */
  idle?: boolean;
}

/** Блок для вопроса и вкладки: рисует components/game/OutcomeBlocks.tsx. */
export interface OutcomeBlock {
  tone: 'gain' | 'lose' | 'keep';
  title: string;
  items: string[];
}

export interface RestartSummary {
  /** Почему сейчас, может быть, не стоит; `null` — предупреждать не о чем. */
  warning: string | null;
  /** Где начнётся следующий забег. */
  planet: string;
  /** Правила песочницы, если следующий забег — в ней. */
  sandbox: string | null;
  keep: string[];
  lose: string[];
  /** Что откроет и чем заплатит глава — ради этого и перезапускают (bigplan 77). */
  chapter: string[];
  /** «Получите» престижа таблицей: из чего сложились очки. У остальных перезапусков — пусто, говорит `prize`. */
  rows: RestartRow[];
  /** «Получите» коротко: в вопросе разложение на слагаемые читать некогда. */
  prize: string[];
}

const count = (n: number, one: string, few: string, many: string): string => `${formatPoints(n)} ${plural(n, one, few, many)}`;
/** Три знака: штраф ×0.606 на экране был «×0.61», и сумма при пересчёте не сходилась (bigplan 77). */
const factor = (value: number): string => `×${Number(value.toFixed(3))}`;
const times = (value: number): string => formatMultiplier(value);
const plus = (qp: number): string => (qp > 0 ? `+${formatPoints(qp)}` : '0');
const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Престиж сносит мегаструктуры, а вознесению нужны все в одном забеге. `null` — предупреждать не о чем.
 * Готовому к вознесению — ещё и куда нажать: рядом две кнопки, и первая отнимала вторую.
 */
export function megastructureWarning(
  state: Pick<GameState, 'prestige' | 'megastructures' | 'calculatePrestigeGain'>,
): string | null {
  // Сначала дешёвая проверка: вкладка спрашивает на каждой перерисовке, а готовность считает всю формулу QP.
  if (Object.keys(state.megastructures.built).length === 0) return null;
  const { megastructures, met } = ascensionStatus(state);
  const total = Object.keys(MEGASTRUCTURES).length;
  if (met) {
    return 'Вознестись можно уже сейчас — на вкладке «Вознесение». Престиж снесёт мегаструктуры, и для вознесения их придётся строить заново.';
  }
  return `Престиж снесёт мегаструктуры: построено ${megastructures.have} из ${total}. Вознесению нужны все ${total} в одном забеге.`;
}

/** Где начнётся следующий забег — по тому же правилу, что и сам сброс (resolveRunMap). */
function nextRun(state: GameState, target: MapId | undefined): Pick<RestartSummary, 'planet' | 'sandbox'> {
  const mapId = resolveRunMap(state, target);
  const sandbox = isSandboxMap(mapId);
  const name = getMapDefinition(mapId)?.name ?? '';
  return {
    planet: `Новый забег: ${sandbox ? 'песочница' : 'планета'} «${name}».`,
    sandbox: sandbox ? SANDBOX_RULES : null,
  };
}

/** Переживает и престиж, и вознесение. */
function keptByAnyRestart(state: GameState, hasAdvisor: boolean): string[] {
  const achievements = Object.keys(state.achievements.unlocked ?? {}).length;
  const archive = state.icarus.archive.length;
  const galaxies = state.proceduralGalaxies.galaxies.length;
  return [
    achievements > 0 ? `достижения: ${achievements}` : 'достижения',
    archive > 0 ? `архив ИКАРа: ${count(archive, 'фрагмент', 'фрагмента', 'фрагментов')}` : 'память ИКАРа и торговец',
    `культура: уровень ${state.culture.currentLevel}`,
    `артефакты: ${state.artifacts.discovered.length}`,
    ...(galaxies > 0 ? [`процедурные галактики: ${galaxies}, с бонусами`] : []),
    ...(hasAdvisor ? ['финансовый советник'] : []),
    // Это записи на сервере: забег их не касается ни в чью пользу.
    'сейф биржи и займы между игроками',
  ];
}

/** Что из забега берегут улучшения престижа: «Квантовая Память» — долю склада, «Квантовая База Знаний» — технологии. */
interface Retained {
  stockPercent: number;
  firstEras: boolean;
  /** Партия из файла другой игры: склад не переносится, и купившему «Квантовую Память» об этом говорят. */
  fromFile?: boolean;
}
/** Вознесение сжигает и сами улучшения. */
const NOTHING_RETAINED: Retained = { stockPercent: 0, firstEras: false };
const retainedByUpgrades = ({ prestige }: GameState): Retained => ({
  stockPercent: getTotalPrestigeBonuses(prestige).resourceRetention,
  firstEras: (prestige.upgrades.quantum_tech_unlock ?? 0) > 0,
});

/** Уходит при любом перезапуске. `losses` — строки runLossLines: банк, космос, влияние, ядро. */
function lostByAnyRestart(state: GameState, losses: readonly string[], retained: Retained): string[] {
  const buildings = Object.keys(state.grid.tiles).length;
  const technologies = Object.values(state.research.technologies).filter(Boolean).length;
  const keptStock = retained.stockPercent;
  return [
    `станция: ${count(buildings, 'здание', 'здания', 'зданий')} и всё поле`,
    `технологии: ${count(technologies, 'исследованная', 'исследованные', 'исследованных')}${retained.firstEras ? ', кроме первых трёх эр' : ''}`,
    keptStock <= 0
      ? 'склад: весь запас ресурсов'
      : retained.fromFile
        ? 'склад: весь запас — из партии чужого файла «Квантовая Память» его не переносит'
        : `склад: останется ${keptStock.toFixed(0)} % («Квантовая Память»)`,
    'кредиты и очки исследований сверх стартового бонуса',
    ...losses,
  ];
}

export interface PrestigeFacts {
  state: GameState;
  /** Выбранная планета; `undefined` — выбор ещё не открыт главой. */
  target: MapId | undefined;
  losses: readonly string[];
  /** Вход формулы и множитель — те же, что у начисления (quantumPointsInputOf, prestigeGainMultiplier). */
  points: QuantumPointsInput;
  multiplier: number;
  hasAdvisor: boolean;
  /** Партия из файла другой игры: её склад престиж не переносит (performPrestige, bigplan 77). */
  fromFile?: boolean;
}

export function prestigeSummary({ state, target, losses, points, multiplier, hasAdvisor, fromFile }: PrestigeFacts): RestartSummary {
  const breakdown = quantumPointBreakdown(points);
  const sources = quantumPointSources(points);
  const sourceIds = new Set<string>(sources.map((source) => source.id));
  const gain = Math.floor(breakdown.total * multiplier);
  // Стартовый подарок в очки не идёт: в шапке 1.67K влияния, а здесь 1.17K — и почему, не говорил никто (bigplan 77).
  const gift = runStartNow(state);
  const gifts: Partial<Record<string, { gift: Decimal; own: Decimal }>> = {
    credits: { gift: gift.credits, own: points.runCredits },
    research: { gift: gift.researchPoints, own: points.researchPoints },
    influence: { gift: gift.influence, own: points.influence },
  };
  // Тысяча ₡ рядом с миллионом ничего не объясняет: говорим о подарке, только когда он заметен.
  const giftNote = (id: string) => {
    const row = gifts[id];
    return row && row.own.gt(0) && row.gift.gte(row.own.mul(0.1)) ? `без стартовых ${formatRound(row.gift)}` : '';
  };
  const promise = shopPromise(state.prestige, state.prestige.availableQuantumPoints + gain, achievedEndingIds(state));
  const upgrades = Object.values(state.prestige.upgrades).filter((level) => (level ?? 0) > 0).length;
  const blueprints = state.prestige.blueprints?.length ?? 0;
  const endings = achievedEndingIds(state).length;
  const repeatable = Object.values(state.repeatableResearch.researches).reduce((sum, level) => sum + level, 0);
  // Открытые заново, но уже оплаченные: без строки игрок ждал бы за них очков, как в прошлый раз (bigplan 72).
  const paidGalaxies =
    state.galaxies.unlockedGalaxies.length - INITIAL_GALAXIES.unlockedGalaxies.length - (points.newGalaxies ?? 0);

  return {
    warning: megastructureWarning(state),
    ...nextRun(state, target),
    keep: [
      `${formatPoints(state.prestige.availableQuantumPoints + gain)} QP и ${count(upgrades, 'купленное улучшение', 'купленных улучшения', 'купленных улучшений')}`,
      blueprints > 0 ? `квантовые чертежи: ${blueprints}` : 'квантовые чертежи',
      ...(endings > 0 ? [`концовки: ${endings}, вместе с их улучшениями`] : []),
      ...(state.ascension.ascensionCount > 0 ? ['вознесение и его множители'] : []),
      ...(repeatable > 0 ? [`повторяемые исследования: ${count(repeatable, 'уровень', 'уровня', 'уровней')}`] : []),
      ...keptByAnyRestart(state, hasAdvisor),
    ],
    lose: lostByAnyRestart(state, losses, { ...retainedByUpgrades(state), fromFile }),
    rows: [
      // Пять источников, которые растит сам игрок, — всегда: ноль тоже ответ, чем поднять число (bigplan 73).
      ...sources.map(({ id, label, amount, tariff, qp, next }) => ({
        label: `${label} ${amount}`,
        note: [giftNote(id), tariff, next].filter(Boolean).join(' · '),
        value: plus(qp),
        idle: qp === 0,
      })),
      ...breakdown.terms
        .filter((term) => !sourceIds.has(term.id))
        .map((term) => ({ label: upperFirst(term.label), note: '', value: plus(term.qp) })),
      ...(paidGalaxies > 0
        ? [{ label: `Галактики, оплаченные раньше: ${paidGalaxies}`, note: 'платят один раз до вознесения', value: '0', idle: true }]
        : []),
      ...(state.prestige.prestigeCount > 0
        ? [{ label: 'Штраф за повторы', note: count(state.prestige.prestigeCount, 'престиж', 'престижа', 'престижей'), value: factor(breakdown.penalty) }]
        : []),
      ...(breakdown.chapterBonus > 0 ? [{ label: 'Глава пройдена', note: 'вне штрафа', value: plus(breakdown.chapterBonus) }] : []),
      ...(multiplier !== 1
        ? [{ label: 'Множители', note: 'артефакты, вознесение, повторяемые исследования, галактики', value: factor(multiplier) }]
        : []),
      { label: 'Итого', note: '', value: `${formatPoints(gain)} QP` },
    ],
    chapter: chapterPrize(state),
    prize: [`${formatPoints(gain)} QP — очки перезапуска${promise && `, ${promise}`}`, ...chapterPrize(state)],
  };
}

/** Глава, с которой раздел снова виден после вознесения. */
const chapterOfSection = (section: string): number | undefined =>
  CHAPTERS.find((chapter) => (chapter.sections as readonly string[]).includes(section))?.number;

const unlockText = ({ id, label, where }: (typeof ASCENSION_UNLOCKS)[number]): string =>
  // Раздел «Галактики» новый круг закрывает до своей главы: без этой оговорки награду искали бы сразу.
  id === 'proceduralGalaxies' ? `${label} — ${where}, с главы ${chapterOfSection('galaxies')}` : `${label} — ${where}`;

/**
 * Что дало вознесение № `n`: было → стало. Одни и те же строки до нажатия (в окне и на вкладке) и после
 * него, в окне нового круга. Улучшения за AP учтены в обоих числах: они не сгорают.
 */
export function ascensionRewardLines(
  n: number,
  upgrades: GameState['ascension']['upgrades'],
  opens: 'откроется' | 'открылось' = 'откроется',
): string[] {
  const at = (ascensions: number) => ascensionRunMultipliers({ multipliers: ascensionMultipliersFor(ascensions), upgrades });
  const before = at(n - 1);
  const after = at(n);
  const slots = calculateMaxSlots(n);
  const slotsBefore = calculateMaxSlots(n - 1);
  return [
    ...ASCENSION_UNLOCKS.filter((unlock) => unlock.count === n).map((unlock) => `${opens}: ${unlockText(unlock)}`),
    `получение QP: ${times(before.qpGain)} → ${times(after.qpGain)}`,
    `производство: ${times(before.globalProduction)} → ${times(after.globalProduction)}`,
    `скорость исследований: ${times(before.researchSpeed)} → ${times(after.researchSpeed)}`,
    `стартовые кредиты каждого забега: ${formatPoints(before.startingCredits)} → ${formatPoints(after.startingCredits)} ₡`,
    ...(slots > slotsBefore ? [`слоты артефактов: ${slotsBefore} → ${slots}`] : []),
  ];
}

/** «глава 5 — Галактики, Платформы; глава 6 — Флот»: игрок обнаруживал их пропажу уже на пустом поле (bigplan 71). */
export const closedSectionsText = (closing: ReturnType<typeof sectionsClosedByAscension>): string =>
  closing
    .map(({ chapter, sections }) => `глава ${chapter} — ${sections.map((id) => CHAPTER_SECTION_LABEL[id] ?? '').filter(Boolean).join(', ')}`)
    .join('; ');

export interface AscensionFacts {
  state: GameState;
  losses: readonly string[];
  /** Ascension Points за это вознесение (calculateAscensionGain). */
  gain: number;
  hasAdvisor: boolean;
}

export function ascensionSummary({ state, losses, gain, hasAdvisor }: AscensionFacts): RestartSummary {
  const { prestige, ascension, repeatableResearch } = state;
  const upgrades = Object.values(prestige.upgrades).filter((level) => (level ?? 0) > 0).length;
  const blueprints = prestige.blueprints?.length ?? 0;
  const endings = achievedEndingIds(state);
  const levels = Object.values(repeatableResearch.researches).reduce((sum, level) => sum + level, 0);
  const fundedRepeatable = Object.values(repeatableResearch.funds).some((funds) => funds && hasFunds(funds));
  const closing = sectionsClosedByAscension(state);
  const effects = prestigeEffectLines(getTotalPrestigeBonuses(prestige)).map((line) => line.text);
  const reward = [
    `+${formatPoints(gain)} AP (Ascension Points), станет ${formatPoints(ascension.ascensionPoints + gain)}`,
    ...ascensionRewardLines(ascension.ascensionCount + 1, ascension.upgrades),
    'история — с первой главы: её цели и награды придут снова',
  ];

  return {
    warning: null,
    // Планету вознесение не спрашивает: круг начинается там, где упал корабль.
    ...nextRun(state, undefined),
    keep: [
      ...(ascension.ascensionCount > 0 ? ['улучшения за Ascension Points и прибавки прошлых вознесений'] : []),
      ...keptByAnyRestart(state, hasAdvisor),
    ],
    lose: [
      `${formatPoints(prestige.availableQuantumPoints)} QP со счёта, очки этого забега тоже не придут`,
      // «3 купленных» не говорило, что пропадёт: называем сами прибавки (bigplan 77).
      ...(upgrades > 0
        ? [`улучшения престижа: ${count(upgrades, 'купленное', 'купленных', 'купленных')}${effects.length > 0 ? ` (${effects.join('; ')})` : ''}`]
        : []),
      ...(blueprints > 0 ? [`квантовые чертежи: ${blueprints} — их покупают заново`] : []),
      ...(endings.length > 0
        ? [
            `концовки: ${endings.map((id) => `«${GAME_ENDINGS[id].name}»`).join(', ')} — вместе с их улучшениями и +${formatPoints(qpPerEnding())} QP за каждую`,
          ]
        : []),
      ...(levels > 0 || fundedRepeatable
        ? [
            `повторяемые исследования: ${[
              levels > 0 && count(levels, 'уровень', 'уровня', 'уровней'),
              fundedRepeatable && 'взносы на них',
            ].filter(Boolean).join(' и ')}`,
          ]
        : []),
      ...(closing.length > 0 ? [`разделы закроются до своих глав: ${closedSectionsText(closing)}`] : []),
      ...lostByAnyRestart(state, losses, NOTHING_RETAINED),
    ],
    chapter: [],
    rows: [],
    prize: reward,
  };
}

export interface SandboxExitFacts {
  state: GameState;
  target: MapId | undefined;
  losses: readonly string[];
  hasAdvisor: boolean;
}

/** Выход из «Творческого режима»: тот же сброс, но без QP и без «Квантовой Памяти» (аудит 12.2026, п. 68). */
export function sandboxExitSummary({ state, target, losses, hasAdvisor }: SandboxExitFacts): RestartSummary {
  const nothing = ['новый забег. Quantum Points за песочницу не начисляются, счётчик престижей не вырастет'];
  return {
    warning: null,
    ...nextRun(state, target),
    keep: [
      `${formatPoints(state.prestige.availableQuantumPoints)} QP, улучшения престижа, чертежи и концовки`,
      ...(state.ascension.ascensionCount > 0 ? ['вознесение и его множители'] : []),
      ...keptByAnyRestart(state, hasAdvisor),
    ],
    lose: lostByAnyRestart(state, losses, { ...retainedByUpgrades(state), stockPercent: 0 }),
    chapter: [],
    rows: [],
    prize: nothing,
  };
}

/**
 * Стоит ли ждать. «От ожидания больше не станет» решалось по одному часу: рядом с «сейчас 7 · через 2 ч 8»
 * экран утверждал обратное. Плоский прогноз — тот, где не прибавляют и два часа.
 */
export function waitAdvice({ now, inHour, inTwoHours }: { now: number; inHour: number; inTwoHours: number }): string {
  if (inTwoHours <= now) {
    return 'от ожидания больше не станет. QP прибавят новый пик производства, технологии, кредиты, влияние и остаток очков исследований.';
  }
  if (inHour <= now) return `за два часа прибавится ${formatPoints(inTwoHours - now)} QP при нынешних ставках валют, за час — ничего.`;
  return `примерно ${formatPoints(inHour - now)} QP за ближайший час при нынешних ставках валют.`;
}

/** Прежнюю станцию сервер откладывает сам, в ту же секунду (save-history.js: restartReason, bigplan 77). */
export const RESTART_UNDO_NOTE = 'Передумаете — прежняя станция останется в «Сохранениях» → «Вернуться назад».';

/**
 * Окно вопроса: сверху то, что меняет решение (снос мегаструктур, планета), ниже — те же три блока, что на
 * вкладке. Сплошным текстом на двадцать строк их никто не дочитывал (bigplan 73).
 */
export function restartQuestion(
  { warning, planet, sandbox, prize, lose, keep }: RestartSummary,
  note = RESTART_UNDO_NOTE,
): { warning?: string; message: string; blocks: OutcomeBlock[]; note: string } {
  return {
    warning: warning ?? undefined,
    message: [planet, sandbox].filter((line) => line !== null).join('\n\n'),
    blocks: [
      { tone: 'gain', title: 'Получите', items: prize },
      { tone: 'lose', title: 'Уйдёт', items: lose },
      { tone: 'keep', title: 'Останется', items: keep },
    ],
    note,
  };
}
