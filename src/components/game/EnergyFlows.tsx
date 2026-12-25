/**
 * Кто сейчас даёт и кто ест энергию — раздел «Энергия и экология» (bigplan 73). Раньше эти списки жили вкладкой
 * «Аналитики», а здесь стоял один баланс: «энергии не хватает» — и искать, кто её съел, надо было в другом месте.
 */

import { memo, useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { D, formatNumber, formatPercent } from '../../core/math/format';
import { energySides, type EnergyShare } from '../../core/systems/energySides';
import { Fold } from '../ui';
import { PlaceLink } from './PlaceLink';

/** Сколько строк видно сразу: первые пять — это обычно девять десятых расхода. */
const SHOWN = 5;

function ShareRow({ row, sign }: { row: EnergyShare; sign: '+' | '−' }) {
  return (
    <li className="py-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate text-content-primary">
          {/* «Кто съел энергию» — и к этому зданию на карте; у подпрограмм и экспорта места нет (bigplan 77). */}
          {row.tiles > 0 ? <PlaceLink target={{ to: 'placed', buildingId: row.id }}>{row.name}</PlaceLink> : row.name}
          {row.tiles > 0 && <span className="text-content-muted"> ×{row.tiles}</span>}
        </span>
        <span className="shrink-0 font-mono tabular-nums">
          <span className={sign === '+' ? 'text-accent' : 'text-content-secondary'}>
            {sign}
            {formatNumber(D(row.total))}/с
          </span>
          <span className="ml-2 inline-block w-9 text-right text-content-muted">{formatPercent(row.share, 0)}</span>
        </span>
      </div>
    </li>
  );
}

function ShareList({ title, rows, sign, empty }: { title: string; rows: EnergyShare[]; sign: '+' | '−'; empty: string }) {
  const rest = rows.slice(SHOWN);
  return (
    <section className="rounded border border-edge bg-surface-1 p-3">
      <h3 className="text-sm font-semibold text-content-primary">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-content-muted">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-edge">
          {rows.slice(0, SHOWN).map((row) => <ShareRow key={row.id} row={row} sign={sign} />)}
        </ul>
      )}
      {rest.length > 0 && (
        <Fold title={`Ещё ${rest.length}`} note={formatPercent(rest.reduce((sum, row) => sum + row.share, 0), 0)} className="mt-2">
          <ul className="divide-y divide-edge">
            {rest.map((row) => <ShareRow key={row.id} row={row} sign={sign} />)}
          </ul>
        </Fold>
      )}
    </section>
  );
}

export const EnergyFlows = memo(function EnergyFlows() {
  const buildings = useGameStore((s) => s.buildings);
  const tiles = useGameStore((s) => s.grid.tiles);
  const flows = useGameStore((s) => s.energyFlow.tiles);
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyDemonRent = useGameStore((s) => s.energyDemonRent);
  const energyOther = useGameStore((s) => s.energyOther);

  const { makers, eaters } = useMemo(
    () => energySides({ buildings, tiles, flows, energyProduction, energyConsumption, energyDemonRent, energyOther }),
    [buildings, tiles, flows, energyProduction, energyConsumption, energyDemonRent, energyOther],
  );

  return (
    <>
      <ShareList title="Кто вырабатывает" rows={makers} sign="+" empty="Электростанций нет." />
      <ShareList title="Кто ест" rows={eaters} sign="−" empty="Энергию пока никто не тратит." />
    </>
  );
});
