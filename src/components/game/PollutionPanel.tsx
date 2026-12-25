import { useEffect, useMemo, useRef } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { D, formatNumber, formatPercent, formatRate } from '../../core/math/format';
import { paceText } from '../../core/systems/buildingOutput';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { polluters } from '../../core/systems/pollution';
import { EcologyAdviceNote } from './EcologyAdviceNote';
import { PlaceLink } from './PlaceLink';

/** Сколько виновников назвать: дальше идут сотые доли. */
const NAMED = 3;

/** Мусор: сколько лежит, прибывает ли, во что обходится и чем убрать. */
export const PollutionPanel = () => {
  const { wasteAmount, radioactiveWasteAmount, efficiencyMultiplier, pollutionZones } = useGameStore((s) => s.pollution);
  const rates = baseOutputMeter.waste;
  const cleaned = rates.recycled + rates.burnsWaste;
  const tone = efficiencyMultiplier >= 0.9 ? 'text-accent' : efficiencyMultiplier >= 0.7 ? 'text-warning' : 'text-danger';

  const buildings = useGameStore((s) => s.buildings);
  const tiles = useGameStore((s) => s.grid.tiles);
  // Кто мусорит, не говорила ни одна строка, а совет звал «снести то, что мусорит» (bigplan 77).
  const worst = useMemo(
    () => polluters(buildings, tiles, { waste: rates.waste, radioactive: rates.radioactive }).slice(0, NAMED),
    [buildings, tiles, rates.waste, rates.radioactive],
  );

  // Пришли по «держит: экология»: блок — последний в разделе, на телефоне он ниже края экрана.
  const block = useRef<HTMLElement>(null);
  const focus = useUiStore((s) => s.ecologyFocus);
  useEffect(() => {
    if (focus === null) return;
    block.current?.scrollIntoView({ block: 'start' });
    useUiStore.setState({ ecologyFocus: null });
  }, [focus]);

  return (
    <section ref={block} className="scroll-mt-3 rounded border border-edge bg-surface-1 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">Экология</h3>
        <span className={`font-mono text-lg font-semibold tabular-nums ${tone}`} title="До этой доли мусор срезает выпуск ресурсов">
          {formatPercent(efficiencyMultiplier, 0)}
        </span>
      </div>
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
      {worst.length > 0 && (
        <div className="mt-2 text-xs text-content-secondary">
          <p className="text-content-muted">Больше всех мусорят:</p>
          {worst.map((row) => (
            <p key={row.buildingId} className="flex justify-between gap-3 py-0.5">
              <span className="min-w-0">
                <PlaceLink target={{ to: 'placed', buildingId: row.buildingId }}>{row.name}</PlaceLink>
                {row.tiles > 1 && <span className="tabular-nums text-content-muted"> ×{row.tiles}</span>}
              </span>
              <span className="shrink-0 text-right font-mono">
                {row.waste > 0 && paceText(D(row.waste))}
                {row.radioactive > 0 && (
                  <span className="block text-warning">радиоактивных {paceText(D(row.radioactive))}</span>
                )}
              </span>
            </p>
          ))}
        </div>
      )}
      <div className="mt-2 empty:hidden">
        <EcologyAdviceNote below={0.9} />
      </div>
    </section>
  );
};
