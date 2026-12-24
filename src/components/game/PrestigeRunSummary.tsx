/**
 * ЭКРАН ПЕРЕЗАПУСКА: «останется / уйдёт / получишь» (Scens/19, этап 4.2).
 *
 * Сброс отталкивает не сам по себе, а когда о потере узнают после нажатия. Три колонки
 * говорят заранее, что переживёт перезапуск, что уйдёт и за что платят QP — теми же
 * функциями, что и кнопка (quantumPointsInputOf, quantumPointBreakdown, prestigeGainMultiplier),
 * поэтому разойтись с ней они не могут.
 *
 * Прогноз «через 30 мин / 2 ч» — расчёт для гика: пик производства сам не растёт, растут
 * только валюты со ставкой, и в первой главе прогноз честно плоский. Тогда экран говорит,
 * чем QP поднять: пиком, технологиями и накопленными валютами.
 */
import { useEffect, useMemo, useState } from 'react';
import { prestigeGainMultiplier, quantumPointsInputOf, useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import {
  forecastQuantumPointsInput,
  getTotalPrestigeBonuses,
  quantumPointBreakdown,
} from '../../core/constants/prestige';
import {
  baseCreditsPerSecond,
  baseInfluencePerSecond,
  currencyProximityMultipliers,
  poweredMultipliers,
} from '../../core/production/currencyRates';
import { megastructureEffects } from '../../core/constants/megastructures';
import { INITIAL_GALAXIES } from '../../core/constants/initialState';
import { bankPoints, runLossLines } from '../../core/systems/runLoss';
import { formatPoints } from '../../core/systems/confirmTexts';
import { plural } from '../../core/i18n/plural';
import { bankFacts } from '../../features/financeStore';
import { useAdvisorStore } from '../../features/advisorStore';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { effectiveDisabledTiles } from '../../core/systems/construction';
import { baseOutputMeter } from '../../core/systems/outputMeter';

const HALF_HOUR = 1800;
const HOUR = 3600;
const TWO_HOURS = 7200;

function Column({ title, tone, items }: { title: string; tone: string; items: string[] }) {
  return (
    <div className="min-w-0">
      <div className={`text-[10px] font-bold uppercase tracking-wide mb-1 ${tone}`}>{title}</div>
      <ul className="space-y-0.5 text-[10px] text-gray-300">
        {items.map((item) => (
          <li key={item} className="leading-snug">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PrestigeRunSummary() {
  const state = useGameStore();
  /*
   * Расчёт раз в секунду, а не на каждый тик (ревью этапа 4): ключ `state` менялся 20 раз в
   * секунду, и четыре обхода поля с тремя разложениями формулы шли впустую — число всё равно
   * меняется медленнее, чем тик. Тот же приём, что у чипа в шапке.
   */
  const [second, setSecond] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSecond((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const summary = useMemo(() => {
    const input = quantumPointsInputOf(state);
    const breakdown = quantumPointBreakdown(input);
    const mult = prestigeGainMultiplier(state);
    const gainNow = Math.floor(breakdown.total * mult);

    // Ставки валют — как их считает тик и показывает шапка: клетки × соседство × политики × энергия.
    const work = state.energyFlow.work;
    const multipliers = poweredMultipliers(
      currencyProximityMultipliers(
        state.buildings,
        aggregatePolicyEffects(state.politics.activePolicies).buildingTypeMultipliers,
      ),
      work,
      state.energyEfficiency,
    );
    const placed = {
      levels: state.grid.tileLevels,
      stopped: effectiveDisabledTiles(state.grid.tileDisabled, state.grid.tileJobs),
    };
    const rates = {
      credits: baseCreditsPerSecond(state.grid.tiles, multipliers, placed),
      // Со всеми множителями — из шага игры, как в шапке.
      researchPoints: D(baseOutputMeter.research),
      // Влияние мегаструктур — главный источник QP в седьмой главе, без него прогноз врал бы вниз.
      influence: baseInfluencePerSecond(state.grid.tiles, multipliers, placed).add(
        megastructureEffects(state.megastructures.built).influencePerSecond,
      ),
    };
    const at = (seconds: number) =>
      Math.floor(quantumPointBreakdown(forecastQuantumPointsInput(input, rates, seconds)).total * mult);
    const perHour = at(HOUR) - gainNow;

    const bonuses = getTotalPrestigeBonuses(state.prestige);
    const buildingsPlaced = Object.keys(state.grid.tiles).length;
    const upgradesBought = Object.values(state.prestige.upgrades).filter((lvl) => (lvl ?? 0) > 0).length;
    const blueprints = state.prestige.blueprints?.length ?? 0;
    const achievements = Object.keys(state.achievements.unlocked ?? {}).length;
    const archive = state.icarus.archive.length;
    const bank = bankFacts();
    const outsideWallet = bank.account.add(bank.savings).add(bank.investments);
    // Совет вывести деньги — только когда он принесёт хотя бы одно очко (bigplan 71).
    const withBank = { ...state, currency: { ...state.currency, credits: state.currency.credits.add(outsideWallet) } };
    const outsidePoints = outsideWallet.gt(0) ? bankPoints(input, quantumPointsInputOf(withBank), mult) : 0;
    const technologies = input.technologiesResearched ?? 0;
    // Открытые заново, но уже оплаченные: без строки игрок ждал бы за них очков, как в прошлый раз (bigplan 72).
    const paidGalaxies =
      state.galaxies.unlockedGalaxies.length - INITIAL_GALAXIES.unlockedGalaxies.length - (input.newGalaxies ?? 0);

    const keep = [
      `${formatPoints(state.prestige.availableQuantumPoints + gainNow)} QP и ${upgradesBought} ${plural(upgradesBought, 'купленное улучшение', 'купленных улучшения', 'купленных улучшений')}`,
      blueprints > 0 ? `квантовые чертежи: ${blueprints}` : 'квантовые чертежи',
      achievements > 0 ? `достижения: ${achievements}` : 'достижения',
      archive > 0
        ? `архив ИКАРа: ${archive} ${plural(archive, 'фрагмент', 'фрагмента', 'фрагментов')}`
        : 'память ИКАРа и торговец',
      'вознесение и его множители',
      `культура: уровень ${state.culture.currentLevel}`,
      `артефакты: ${state.artifacts.discovered.length}`,
      ...(useAdvisorStore.getState().advisor.tier !== 'none' ? ['финансовый советник'] : []),
      // Это записи на сервере: забег их не касается ни в чью пользу.
      'сейф биржи и займы между игроками',
    ];
    const lose = [
      `станция: ${buildingsPlaced} ${plural(buildingsPlaced, 'здание', 'здания', 'зданий')} и всё поле`,
      `технологии: ${technologies} ${plural(technologies, 'исследованная', 'исследованные', 'исследованных')}`,
      bonuses.resourceRetention > 0
        ? `склад: останется ${bonuses.resourceRetention.toFixed(0)} % («Квантовая память»)`
        : 'склад: весь запас ресурсов',
      'кредиты и очки исследований сверх стартового бонуса',
      ...runLossLines({ bank, run: state }),
    ];
    const gain = [
      ...breakdown.terms.map((t) => `${t.label}: +${formatPoints(t.qp)}`),
      ...(paidGalaxies > 0 ? [`галактики, оплаченные раньше: ${paidGalaxies} — платят один раз до вознесения`] : []),
      ...(state.prestige.prestigeCount > 0 ? [`штраф за повторы: ×${breakdown.penalty.toFixed(2)}`] : []),
      ...(breakdown.chapterBonus > 0 ? [`глава пройдена: +${formatPoints(breakdown.chapterBonus)}`] : []),
      ...(mult !== 1 ? [`множители артефактов и вознесения: ×${mult.toFixed(2)}`] : []),
      `итого: ${formatPoints(gainNow)} QP`,
    ];

    return { outsideWallet, outsidePoints, debt: bank.debt, gainNow, perHour, at30: at(HALF_HOUR), at120: at(TWO_HOURS), keep, lose, gain, flat: perHour === 0 };
    // Покупка улучшения — сразу, иначе «Останется» ещё секунду показывает прежние QP (bigplan 71).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [second, state.prestige.upgrades]);

  return (
    <div className="mt-2 p-2 rounded-lg border border-gray-700 bg-black/20">
      <div className="grid grid-cols-3 gap-2">
        <Column title="Останется" tone="text-green-400" items={summary.keep} />
        <Column title="Уйдёт" tone="text-red-400" items={summary.lose} />
        <Column title="Получите" tone="text-cyan-400" items={summary.gain} />
      </div>
      {summary.outsidePoints > 0 && (
        <p className="mt-2 text-[10px] text-yellow-300">
          Деньги в банке и бумагах сгорят и в QP не считаются. Выведите {formatNumber(summary.outsideWallet)} ₡ в кредиты
          колонии до перезапуска — это ещё +{formatPoints(summary.outsidePoints)} QP.
        </p>
      )}
      {summary.debt.gt(0) && (
        <p className="mt-1 text-[10px] text-gray-400">
          Долг банку {formatNumber(summary.debt)} ₡ вычтен из кредитов забега: взятое взаймы QP не приносит.
        </p>
      )}
      {/* Прогноз: когда сбрасывать выгоднее. Плоский прогноз — тоже ответ: ждать нечего, нужно развиваться. */}
      <div className="mt-2 pt-2 border-t border-gray-700 text-[10px] text-gray-300">
        Сейчас <span className="font-bold text-cyan-400">{formatPoints(summary.gainNow)}</span> · через 30 мин{' '}
        <span className="font-bold">{formatPoints(summary.at30)}</span> · через 2 ч <span className="font-bold">{formatPoints(summary.at120)}</span>
        {summary.flat ? (
          <span className="text-gray-400">
            {' '}— от ожидания больше не станет. QP прибавят новый пик производства, технологии, кредиты, влияние и
            остаток очков исследований.
          </span>
        ) : (
          <span className="text-gray-400"> — примерно {formatPoints(summary.perHour)} QP за ближайший час при нынешних ставках валют.</span>
        )}
      </div>
    </div>
  );
}
