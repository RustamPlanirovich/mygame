import { useGameStore } from '../../features/gameStore';
import { D, formatNumber, formatPercent, formatRate } from '../../core/math/format';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { EcologyAdviceNote } from './EcologyAdviceNote';

/** Мусор: сколько лежит, прибывает ли, во что обходится и чем убрать. */
export const PollutionPanel = () => {
  const { wasteAmount, radioactiveWasteAmount, efficiencyMultiplier, pollutionZones } = useGameStore((s) => s.pollution);
  const rates = baseOutputMeter.waste;
  const cleaned = rates.recycled + rates.burnsWaste;
  const tone = efficiencyMultiplier >= 0.9 ? 'text-accent' : efficiencyMultiplier >= 0.7 ? 'text-warning' : 'text-danger';

  return (
    <section data-block="ecology" className="rounded border border-edge bg-surface-1 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">Экология</h3>
        <span className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>
          {formatPercent(efficiencyMultiplier, 0)}
        </span>
      </div>
      {/* Ниже девяноста то же самое говорит совет внизу. */}
      {efficiencyMultiplier < 1 && efficiencyMultiplier >= 0.9 && (
        <p className="text-xs text-content-secondary">Столько остаётся от выпуска ресурсов: остальное срезает мусор.</p>
      )}
      <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs text-content-secondary">
        <dt>Мусор</dt>
        <dd className="text-right font-mono">{formatNumber(wasteAmount)}</dd>
        {radioactiveWasteAmount.gt(0) && (
          <>
            <dt>Радиоактивные отходы</dt>
            <dd className="text-right font-mono">{formatNumber(radioactiveWasteAmount)}</dd>
          </>
        )}
        {/* Прирост: без него не понять, упадёт ли экология дальше (bigplan 73). */}
        {(rates.waste > 0 || cleaned > 0) && (
          <>
            <dt>Прибывает</dt>
            <dd className="text-right font-mono">{formatRate(D(rates.waste))}</dd>
            <dt>Убирается</dt>
            <dd className="text-right font-mono">{formatRate(D(cleaned))}</dd>
          </>
        )}
        {pollutionZones.length > 0 && (
          <>
            <dt>Зон переработки</dt>
            <dd className="text-right font-mono">{pollutionZones.length}</dd>
          </>
        )}
      </dl>
      <div className="mt-2 empty:hidden">
        <EcologyAdviceNote below={0.9} />
      </div>
    </section>
  );
};
