/**
 * «КУЛЬТУРА»: сколько до уровня и что он даст → чем поднять → счастье с причинами → что культура даёт сейчас
 * (bigplan 73). Раньше раздел показывал одни показания, и чем их менять, игрок не узнавал нигде.
 *
 * Панель читает ИГРОВОЙ стор (bigplan 52): культуру считает фаза тика «КУЛЬТУРА И СЧАСТЬЕ», значит, и показывать
 * надо её, а не отдельный стор, который никто не обновлял.
 */
import { useMemo } from 'react';
import { calculateCost, calculateCreditCost, useGameStore } from '../../../features/gameStore';
import { followGoalLink } from '../../../features/goalNavigation';
import { formatNumber } from '../../../core/math/format';
import type { ResourceType } from '../../../core/gameTypes';
import type { CultureEffects, HappinessState } from '../../../core/gameTypes.culture';
import { getCultureLevelByNumber, getCultureProgress, getHappinessTier } from '../../../core/constants/cultureLevels';
import {
  aggregateCultureEffects,
  countCultureBuildings,
  cultureResearchPerSecond,
} from '../../../core/constants/cultureBuildings';
import {
  cultureSteps,
  happinessChances,
  happinessReason,
  happinessTarget,
  nextCultureLevel,
  type CultureStep,
} from '../../../core/systems/cultureAdvice';
import { canPay, costLines } from '../../../core/systems/shipCost';
import { shortageRows } from '../../../core/systems/shortage';
import { scaleCounts } from '../../../core/systems/supportUpkeep';
import { happinessProductionLimits, happinessProductionMultiplier } from '../../../core/systems/happinessProduction';
import { BASE_HAPPINESS } from '../../../utils/happinessCalculator';
import { formatTimeRemaining } from '../../../utils/contractHelpers';
import { Fold, Meter } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { CostText, Shortage } from '../fleet/Cost';
import { PlaceLink } from '../PlaceLink';

/** «+15 %», «−2.5 %», «без изменений»: до десятых, потому что пределы счастья — единицы процентов. */
const bonusText = (multiplier: number): string => {
  const percent = Math.round((multiplier - 1) * 1000) / 10;
  if (percent === 0) return 'без изменений';
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent)} %`;
};
const bonusTone = (multiplier: number): string => {
  const percent = Math.round((multiplier - 1) * 1000);
  return percent === 0 ? 'text-content-primary' : percent > 0 ? 'text-accent' : 'text-danger';
};
const signed = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;

function Level() {
  const culture = useGameStore((s) => s.culture.culture);
  const perSecond = useGameStore((s) => s.culture.culturePerSecond);
  const level = useGameStore((s) => s.culture.currentLevel);
  const info = getCultureLevelByNumber(level);
  const next = nextCultureLevel(culture, level, perSecond);
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">
          Уровень {level} · {info.name}
        </h3>
        <span className={`shrink-0 font-mono text-[0.75rem] tabular-nums ${perSecond.gt(0) ? 'text-accent' : 'text-content-muted'}`}>
          +{formatNumber(perSecond)}/с
        </span>
      </div>
      {next ? (
        <>
          <Meter value={getCultureProgress(culture, level)} tone="info" />
          <p className="text-[0.75rem] text-content-secondary">
            Культуры {formatNumber(culture)} из {formatNumber(next.required)}
            {next.seconds !== null ? (
              ` · уровень ${next.level} через ${formatTimeRemaining(next.seconds)}`
            ) : (
              <span className="text-warning"> · не растёт: её дают только здания</span>
            )}
          </p>
          <p className="text-[0.75rem] leading-snug text-info">
            Уровень {next.level} даст: +{next.happiness} к счастью
            {next.opens.length > 0 && ` и откроет — ${next.opens.join(', ')}`}.
          </p>
        </>
      ) : (
        <p className="text-[0.75rem] text-accent">Это последний уровень. Культуры накоплено {formatNumber(culture)}.</p>
      )}
      <p className="text-[0.75rem] italic leading-snug text-content-muted">
        <IconText>{info.description}</IconText>
      </p>
    </section>
  );
}

/** Цена и нехватка здания: кнопка «Построить» горела зелёным, а каталог отвечал «не хватает: Пластик 40» (bigplan 77). */
function priceOf({ buildingId }: CultureStep) {
  const state = useGameStore.getState();
  const building = state.buildings.find((b) => b.id === buildingId)!;
  const credits = calculateCreditCost(building);
  const price = { ...calculateCost(building), ...(credits.gt(0) ? { credits } : {}) };
  const lines = costLines(price, (id) => (id === 'credits' ? state.currency.credits : state.resources[id as ResourceType]?.amount));
  return { lines, short: shortageRows(lines, state) };
}

/** Чем поднять: здание, что оно даст и чего на него не хватает, с кнопкой к нему в каталоге. */
function Steps() {
  // Культура — раз в две секунды, вместе с фазой тика; каталог меняется, когда здание поставили.
  const culture = useGameStore((s) => s.culture);
  const buildings = useGameStore((s) => s.buildings);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- пересчёт по этим двум, остальное — на тот же момент
  const steps = useMemo(() => cultureSteps(useGameStore.getState()).map((step) => ({ ...step, ...priceOf(step) })), [culture, buildings]);
  if (steps.length === 0) return null;
  return (
    <section>
      <h3 className="mb-1.5 text-sm font-semibold text-content-primary">Чем поднять</h3>
      <ul className="space-y-2">
        {steps.map(({ buildingId, name, gives, culturePerSecond, happiness, count, lines, short }, i) => {
          const forCulture = culturePerSecond.gt(0) && `+${formatNumber(culturePerSecond)} культуры в секунду`;
          const forHappiness = happiness > 0 && `+${happiness} к счастью`;
          const gain = (gives === 'culture' ? [forCulture, forHappiness] : [forHappiness, forCulture]).filter(Boolean).join(', ');
          return (
            <li key={buildingId} className="flex items-center justify-between gap-2 rounded border border-edge p-2.5">
              <div className="min-w-0 text-[0.75rem] leading-snug">
                <p className="text-sm font-semibold text-content-primary">{name}</p>
                <p className="text-content-secondary">
                  {gain}
                  {count > 0 && ` · уже стоит ${count}`}
                </p>
                <p className="tabular-nums text-content-muted">
                  <CostText lines={lines} />
                </p>
                <Shortage rows={short} />
              </div>
              <button
                type="button"
                className={`${i === 0 && canPay(lines) ? 'btn-primary' : 'btn'} hud-touch shrink-0`}
                onClick={() => followGoalLink({ target: { to: 'building', buildingId } })}
              >
                {canPay(lines) ? 'Построить' : 'В каталог'}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Happiness({ happiness }: { happiness: HappinessState }) {
  const tier = getHappinessTier(happiness.current);
  // Тот же множитель, что берёт тик для заводов и карточка здания (аудит 12.2026, п. 163).
  const factories = happinessProductionMultiplier(happiness.current);
  const limits = happinessProductionLimits();
  const now = Math.round(happiness.current);
  const target = Math.round(happinessTarget(happiness.factors));
  // Счастье пересчитывает фаза тика, раз в две секунды: вместе с ним обновляются и слова.
  const { reasons, chances } = useMemo(() => {
    const state = useGameStore.getState();
    const sun = { output: state.energyProduction.toNumber(), share: state.energyFlow.cleanShare };
    return {
      reasons: happiness.factors.map((factor) => happinessReason(factor, sun)).sort((a, b) => a.value - b.value),
      chances: happinessChances(state, happiness.factors, sun),
    };
  }, [happiness]);
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">
          <span style={{ color: tier.color }}>
            <GameIcon icon={tier.icon} size={16} />
          </span>{' '}
          Счастье {now} % · {tier.name.toLowerCase()}
        </h3>
        {target !== now && (
          <span className={`shrink-0 text-[0.75rem] ${target > now ? 'text-accent' : 'text-warning'}`}>
            {target > now ? 'растёт' : 'падает'} до {target} %
          </span>
        )}
      </div>
      {/* Цвет ступени правит администратор, поэтому полоса своя, а не Meter с его тонами. */}
      <div className="meter">
        <div className="meter-fill" style={{ width: `${happiness.current}%`, backgroundColor: tier.color }} />
      </div>
      <ul className="divide-y divide-edge text-[0.75rem] leading-snug">
        <li className="flex justify-between gap-3 py-1">
          <span className="text-content-secondary">Основа</span>
          <span className="font-mono tabular-nums text-content-primary">{BASE_HAPPINESS}</span>
        </li>
        {reasons.map(({ id, name, value, why, target: place }) => (
          <li key={id} className="flex justify-between gap-3 py-1">
            <span className="min-w-0 text-content-primary">
              {place ? <PlaceLink target={place}>{name}</PlaceLink> : name}
              <span className="text-content-muted"> · {why}</span>
            </span>
            <span className={`shrink-0 font-mono tabular-nums ${value >= 0 ? 'text-accent' : 'text-danger'}`}>{signed(value)}</span>
          </li>
        ))}
      </ul>
      {chances.length > 0 && (
        <Fold title="Что ещё поднимет">
          <ul className="space-y-1 text-[0.75rem] leading-snug">
            {chances.map(({ id, name, text, target: place }) => (
              <li key={id} className="text-content-muted">
                {place ? <PlaceLink target={place}>{name}</PlaceLink> : <span className="text-content-primary">{name}</span>} · {text}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {/*
        Две строки, потому что действие разное: культурные здания счастье меняет ступенями до
        трети, а остальной выпуск базы — плавно и слабо, чтобы обычная база не потеряла ничего.
      */}
      <div className="space-y-0.5 text-[0.75rem] leading-snug text-content-secondary">
        <p>
          Выпуск шахт и заводов: <b className={bonusTone(factories)}>{bonusText(factories)}</b>. С {limits.to} % растёт, до{' '}
          {bonusText(1 + limits.bonus)}; ниже {limits.from} % падает, до {bonusText(1 - limits.penalty)}. Энергию счастье не меняет.
        </p>
        <p>
          Культура и очки от культурных зданий:{' '}
          <b className={bonusTone(happiness.productivityMultiplier)}>{bonusText(happiness.productivityMultiplier)}</b>
        </p>
      </div>
    </section>
  );
}

function Effects() {
  const buildings = useGameStore((s) => s.buildings);
  const happiness = useGameStore((s) => s.culture.happiness.productivityMultiplier);
  // Недоплаченная энергия режет и эффекты, и очки — показываем то, что действует (supportUpkeep.ts).
  const work = useGameStore((s) => s.energyFlow.work);
  const cultureWork = useGameStore((s) => s.energyFlow.cultureWork);
  const counts = useMemo(() => countCultureBuildings(buildings), [buildings]);
  const effects = useMemo(() => aggregateCultureEffects(scaleCounts(counts, cultureWork)), [counts, cultureWork]);
  const research = useMemo(() => cultureResearchPerSecond(scaleCounts(counts, work), happiness), [counts, work, happiness]);
  const lines = effectLines(effects);
  if (research.gt(0)) lines.push({ label: 'Очки исследований от культурных зданий', value: `+${formatNumber(research)}/с` });
  if (lines.length === 0) return null;
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-content-primary">Что культура даёт сейчас</h3>
      <ul className="space-y-0.5 text-[0.75rem]">
        {lines.map(({ label, value }) => (
          <li key={label} className="flex justify-between gap-3">
            <span className="text-content-secondary">{label}</span>
            <span className="shrink-0 font-mono tabular-nums text-accent">{value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Ровно те эффекты, которые применяет тик (bigplan 52): выпуск базы, исследования, отходы. */
function effectLines(effects: CultureEffects): { label: string; value: string }[] {
  const line = (label: string, share: number, sign: '+' | '−') => {
    const percent = Math.round(share * 100);
    return percent === 0 ? [] : [{ label, value: `${sign}${percent} %` }];
  };
  return [
    ...line('Выпуск зданий базы, кроме энергии', effects.globalProductivity - 1, '+'),
    ...line('Скорость исследований', effects.researchSpeed - 1, '+'),
    ...line('Отходы', 1 - effects.pollutionReduction, '−'),
  ];
}

export function CulturePanel() {
  const happiness = useGameStore((s) => s.culture.happiness);
  return (
    <div className="space-y-4 p-2.5">
      <Level />
      <Steps />
      <Happiness happiness={happiness} />
      <Effects />
    </div>
  );
}
