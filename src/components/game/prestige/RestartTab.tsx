/**
 * ВКЛАДКА «ПЕРЕЗАПУСК»: «получите / уйдёт / останется» (Scens/19, этап 4.2; bigplan 73).
 *
 * Сброс отталкивает не сам по себе, а когда о потере узнают после нажатия. Три блока говорят заранее, что
 * переживёт перезапуск, что уйдёт и за что платят QP. Сами списки собирает ядро (core/systems/restartSummary.ts):
 * их же показывает окно вопроса, и разойтись они не могут.
 *
 * Прогноз «через 30 мин / 2 ч» — расчёт для гика: пик производства сам не растёт, растут только валюты со
 * ставкой, и в первой главе прогноз честно плоский. Тогда экран говорит, чем QP поднять.
 */
import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { prestigeGainMultiplier, quantumPointsInputOf, useGameStore } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import { CHAPTER_CLEAR_QP, forecastQuantumPointsInput, quantumPointBreakdown } from '../../../core/constants/prestige';
import { baseCreditsPerSecond, currencyProximityMultipliers, poweredMultipliers } from '../../../core/production/currencyRates';
import { influenceIncome } from '../../../core/systems/influenceIncome';
import { bankPoints } from '../../../core/systems/runLoss';
import { megastructureWarning, restartQuestion, waitAdvice, type RestartRow } from '../../../core/systems/restartSummary';
import { goalLinks } from '../../../core/systems/goalLinks';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { restartOpens, stepTask } from '../../../core/systems/scenarioGoal';
import { chapterReward, chapterStepsRemaining, isFeatureUnlocked, selectChapterPrestige, storyPrestigeOf } from '../../../core/constants/chapters';
import { OWN_PRODUCTION_MIN } from '../../../core/constants/scenario';
import { SANDBOX_RULES, isSandboxMap } from '../../../core/constants/maps';
import { bankFacts } from '../../../features/financeStore';
import { askConfirm } from '../../../features/confirmStore';
import { prestigeSummaryNow } from '../../../features/restartFacts';
import { restartRun } from '../../../features/saveActions';
import { aggregatePolicyEffects } from '../../../core/production/policyEffects';
import { effectiveDisabledTiles } from '../../../core/systems/construction';
import { baseOutputMeter } from '../../../core/systems/outputMeter';
import type { GameState } from '../../../core/gameTypes';
import type { MapId } from '../../../core/gameTypes.maps';
import { useNowTicker } from '../../../hooks/useNowTicker';
import { OutcomeBlocks } from '../OutcomeBlocks';
import { PlaceLink } from '../PlaceLink';
import { PrestigeMapPicker } from '../PrestigeMapPicker';
import { SandboxExit } from '../SandboxExit';
import { BottomBar } from './BottomBar';

const HALF_HOUR = 1800;
const HOUR = 3600;
const TWO_HOURS = 7200;

/** Из чего сложились очки: источник со своим количеством и тарифом слева, QP справа. */
function GainTable({ rows }: { rows: readonly RestartRow[] }) {
  return (
    <dl className="text-[0.75rem] leading-snug">
      {rows.map(({ label, note, value, idle }, i) => (
        <div
          key={label}
          className={`flex items-baseline justify-between gap-3 py-0.5 ${i === rows.length - 1 ? 'mt-1 border-t border-edge pt-1 font-bold' : ''}`}
        >
          <dt className={`min-w-0 ${idle ? 'text-content-muted' : 'text-content-primary'}`}>
            {label}
            {note && <span className="font-normal text-content-muted"> · {note}</span>}
          </dt>
          <dd className={`shrink-0 font-mono tabular-nums ${idle ? 'text-content-muted' : 'text-info'}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Сколько даст престиж сейчас и потом и стоит ли сперва забрать деньги из банка. */
function forecast(state: GameState) {
  const input = quantumPointsInputOf(state);
  const mult = prestigeGainMultiplier(state);

  // Ставки валют — как их считает тик и показывает шапка: клетки × соседство × политики × энергия.
  const multipliers = poweredMultipliers(
    currencyProximityMultipliers(
      state.buildings,
      aggregatePolicyEffects(state.politics.activePolicies).buildingTypeMultipliers,
    ),
    state.energyFlow.work,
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
    // Вместе с мегаструктурами: в седьмой главе они главный источник QP, без них прогноз врал бы вниз.
    influence: D(influenceIncome(state)),
  };
  const at = (seconds: number) =>
    Math.floor(quantumPointBreakdown(forecastQuantumPointsInput(input, rates, seconds)).total * mult);
  const bank = bankFacts();
  const outsideWallet = bank.account.add(bank.savings).add(bank.investments);
  // Совет вывести деньги — только когда он принесёт хотя бы одно очко (bigplan 71).
  const withBank = { ...state, currency: { ...state.currency, credits: state.currency.credits.add(outsideWallet) } };
  const now = at(0);
  const inTwoHours = at(TWO_HOURS);
  return {
    now,
    inHalfHour: at(HALF_HOUR),
    inTwoHours,
    wait: waitAdvice({ now, inHour: at(HOUR), inTwoHours }),
    outsideWallet,
    outsidePoints: outsideWallet.gt(0) ? bankPoints(input, quantumPointsInputOf(withBank), mult) : 0,
    debt: bank.debt,
  };
}

/** Чего не хватает главе и куда за этим идти: престиж — её финал, до него кнопка закрыта (Scens/19, этап 0.3). */
function ChapterLeft({ state, steps }: { state: GameState; steps: ReturnType<typeof chapterStepsRemaining> }) {
  const step = steps[0];
  const links = goalLinks(state, { kind: 'step', stepId: step.id, section: step.section });
  return (
    <p className="rounded border border-warning/40 px-2.5 py-2 text-[0.75rem] leading-snug text-warning">
      Глава не пройдена, осталось целей: {steps.length}. {stepTask(step, state)}{' '}
      {links.map((link) => (
        <PlaceLink key={link.label} target={link.target} className="mr-2">
          {link.label}
        </PlaceLink>
      ))}
    </p>
  );
}

function RestartBody({ runMapId, setRunMapId }: { runMapId: MapId; setRunMapId: (mapId: MapId) => void }) {
  /*
   * Расчёт раз в секунду, а не на каждый шаг игры: четыре обхода поля с тремя разложениями формулы шли впустую —
   * число всё равно меняется медленнее. Покупка улучшения — сразу, иначе «Останется» ещё секунду показывает
   * прежние QP (bigplan 71).
   */
  const second = useNowTicker(1000);
  const upgrades = useGameStore((s) => s.prestige.upgrades);
  const canChoosePlanet = isFeatureUnlocked('maps', useGameStore(selectChapterPrestige));
  const stepsLeft = useGameStore(useShallow((s) => chapterStepsRemaining(storyPrestigeOf(s), s.scenario.completedIds)));
  const performPrestige = useGameStore((s) => s.performPrestige);
  const targetMap = canChoosePlanet ? runMapId : undefined;

  const view = useMemo(() => {
    const state = useGameStore.getState();
    return {
      state,
      forecast: forecast(state),
      summary: prestigeSummaryNow(targetMap),
      gain: state.calculatePrestigeGain(),
      demolishes: megastructureWarning(state),
      // Ради чего перезапускать: прогноз называл QP и молчал о новой главе (bigplan 71).
      opens: restartOpens(state),
      // Главу уже проходили в прошлом цикле: за пустой перезапуск она не платит (аудит 12.2026, п. 45).
      chapterIdle: chapterReward(state) === 'idle',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [second, upgrades, targetMap]);

  const { now, inHalfHour, inTwoHours, wait, outsideWallet, outsidePoints, debt } = view.forecast;
  const cleared = stepsLeft.length === 0;

  /*
   * Престиж стирал базу одним кликом (аудит 12.2026, п. 127). Спрашиваем всегда: настройка «Подтверждение
   * сноса» — про здания, а здесь на кону весь забег. Списки — с суммами на момент нажатия.
   */
  const confirmPrestige = async () => {
    const agreed = await askConfirm({
      title: 'Начать новый забег?',
      ...restartQuestion(prestigeSummaryNow(targetMap)),
      confirmText: 'Престиж',
      type: 'alert',
    });
    if (agreed) await restartRun(() => performPrestige(targetMap));
  };

  return (
    <>
      {!cleared && <ChapterLeft state={view.state} steps={stepsLeft} />}
      <div className="text-[0.75rem] leading-snug text-content-secondary">
        <p>
          Престиж сейчас даст <b className="text-info">{formatPoints(now)} QP</b>, через 30 минут — {formatPoints(inHalfHour)},
          через 2 часа — {formatPoints(inTwoHours)}: {wait}
        </p>
        {view.opens && <p className="mt-1 text-info">{view.opens}</p>}
        {view.chapterIdle && (
          <p className="mt-1 text-content-muted">
            За эту главу ещё +{CHAPTER_CLEAR_QP} QP — когда база забега заработает: пик от {formatNumber(D(OWN_PRODUCTION_MIN.get()))} ₡/с.
          </p>
        )}
        {outsidePoints > 0 && (
          <p className="mt-1 text-warning">
            Деньги в банке и бумагах сгорят и в QP не считаются. Верните {formatNumber(outsideWallet)} ₡ в кассу базы до
            перезапуска — это ещё +{formatPoints(outsidePoints)} QP.
          </p>
        )}
        {debt.gt(0) && (
          <p className="mt-1 text-content-muted">
            Долг банку {formatNumber(debt)} ₡ вычтен из кредитов забега: взятое взаймы QP не приносит.
          </p>
        )}
      </div>
      {canChoosePlanet && <PrestigeMapPicker value={runMapId} onChange={setRunMapId} />}
      {isSandboxMap(targetMap) && <p className="text-[0.75rem] text-warning">{SANDBOX_RULES}</p>}
      <OutcomeBlocks
        blocks={restartQuestion(view.summary).blocks}
        gain={<GainTable rows={view.summary.rows} />}
        className="rounded border border-edge p-2.5"
      />
      {/* Кнопка — всегда на виду: до неё было четыре экрана, и сколько даст престиж, узнавали прокруткой. */}
      <BottomBar>
        {/* Над самой кнопкой: мегаструктуры нужны вознесению все сразу, а сносит их именно она. */}
        {view.demolishes && <p className="mb-1.5 text-[0.75rem] font-semibold leading-snug text-warning">{view.demolishes}</p>}
        <button
          type="button"
          className="btn-primary btn-lg w-full"
          disabled={view.gain <= 0 || !cleared}
          onClick={() => void confirmPrestige()}
        >
          ПРЕСТИЖ: +{formatPoints(view.gain)} QP
        </button>
        {!cleared ? (
          <p className="mt-1 text-[0.75rem] text-warning">Сначала цели главы — осталось {stepsLeft.length}.</p>
        ) : (
          view.gain <= 0 && (
            <p className="mt-1 text-[0.75rem] text-warning">
              В этом забеге очков пока нет. Быстрее всего их дают пик производства и технологии.
            </p>
          )
        )}
      </BottomBar>
    </>
  );
}

export function RestartTab() {
  const currentMapId = useGameStore((s) => (s.maps?.currentMapId ?? 'map_crash_site') as MapId);
  // Планета следующего забега (Scens/17, §4.7): по умолчанию та же, что сейчас.
  return <RestartOn key={currentMapId} currentMapId={currentMapId} />;
}

function RestartOn({ currentMapId }: { currentMapId: MapId }) {
  const [runMapId, setRunMapId] = useState<MapId>(currentMapId);
  return (
    <div className="space-y-3">
      {isSandboxMap(currentMapId) ? (
        <SandboxExit onExit={setRunMapId} />
      ) : (
        <RestartBody runMapId={runMapId} setRunMapId={setRunMapId} />
      )}
    </div>
  );
}
