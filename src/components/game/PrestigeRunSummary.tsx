/**
 * ЭКРАН ПЕРЕЗАПУСКА: «останется / уйдёт / получишь» (Scens/19, этап 4.2).
 *
 * Сброс отталкивает не сам по себе, а когда о потере узнают после нажатия. Три колонки
 * говорят заранее, что переживёт перезапуск, что уйдёт и за что платят QP. Сами списки собирает
 * ядро (`core/systems/restartSummary.ts`): их же показывает окно вопроса, и разойтись они не могут.
 *
 * Прогноз «через 30 мин / 2 ч» — расчёт для гика: пик производства сам не растёт, растут
 * только валюты со ставкой, и в первой главе прогноз честно плоский. Тогда экран говорит,
 * чем QP поднять: пиком, технологиями и накопленными валютами.
 */
import { useEffect, useMemo, useState } from 'react';
import { prestigeGainMultiplier, quantumPointsInputOf, useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import { forecastQuantumPointsInput, quantumPointBreakdown } from '../../core/constants/prestige';
import {
  baseCreditsPerSecond,
  baseInfluencePerSecond,
  currencyProximityMultipliers,
  poweredMultipliers,
} from '../../core/production/currencyRates';
import { megastructureEffects } from '../../core/constants/megastructures';
import { bankPoints } from '../../core/systems/runLoss';
import { waitAdvice, type RestartSummary } from '../../core/systems/restartSummary';
import { formatPoints } from '../../core/systems/confirmTexts';
import type { MapId } from '../../core/gameTypes.maps';
import { bankFacts } from '../../features/financeStore';
import { ascensionSummaryNow, prestigeSummaryNow } from '../../features/restartFacts';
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

function Blocks({ summary }: { summary: RestartSummary }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
      <Column title="Останется" tone="text-green-400" items={summary.keep} />
      <Column title="Уйдёт" tone="text-red-400" items={summary.lose} />
      <Column title="Получите" tone="text-cyan-400" items={summary.gain} />
    </div>
  );
}

/*
 * Расчёт раз в секунду, а не на каждый тик (ревью этапа 4): ключ `state` менялся 20 раз в
 * секунду, и четыре обхода поля с тремя разложениями формулы шли впустую — число всё равно
 * меняется медленнее, чем тик. Тот же приём, что у чипа в шапке.
 */
function useSecond(): number {
  const [second, setSecond] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSecond((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  return second;
}

/** Те же три блока для вознесения: чертежи и концовки сгорали, а вкладка о них молчала (bigplan 73). */
export function AscensionRunSummary() {
  const second = useSecond();
  const upgrades = useGameStore((s) => s.ascension.upgrades);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- раз в секунду и сразу после покупки за AP
  const blocks = useMemo(() => ascensionSummaryNow(), [second, upgrades]);
  return (
    <div className="mb-2 p-2 rounded-lg border border-gray-700 bg-black/20">
      <Blocks summary={blocks} />
    </div>
  );
}

/** `target` — выбранная планета: в песочнице следующего забега другие правила. */
export function PrestigeRunSummary({ target }: { target: MapId | undefined }) {
  const state = useGameStore();
  const second = useSecond();

  const summary = useMemo(() => {
    const input = quantumPointsInputOf(state);
    const mult = prestigeGainMultiplier(state);
    const gainNow = Math.floor(quantumPointBreakdown(input).total * mult);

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
    const bank = bankFacts();
    const outsideWallet = bank.account.add(bank.savings).add(bank.investments);
    // Совет вывести деньги — только когда он принесёт хотя бы одно очко (bigplan 71).
    const withBank = { ...state, currency: { ...state.currency, credits: state.currency.credits.add(outsideWallet) } };
    const outsidePoints = outsideWallet.gt(0) ? bankPoints(input, quantumPointsInputOf(withBank), mult) : 0;
    const at30 = at(HALF_HOUR);
    const at120 = at(TWO_HOURS);

    return {
      outsideWallet,
      outsidePoints,
      debt: bank.debt,
      gainNow,
      at30,
      at120,
      wait: waitAdvice({ now: gainNow, inHour: at(HOUR), inTwoHours: at120 }),
      blocks: prestigeSummaryNow(target),
    };
    // Покупка улучшения — сразу, иначе «Останется» ещё секунду показывает прежние QP (bigplan 71).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [second, target, state.prestige.upgrades]);

  return (
    <div className="mt-2 p-2 rounded-lg border border-gray-700 bg-black/20">
      <Blocks summary={summary.blocks} />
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
        <span className="text-gray-400"> — {summary.wait}</span>
      </div>
    </div>
  );
}
