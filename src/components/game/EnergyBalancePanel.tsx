import { useGameStore } from '../../features/gameStore';
import { D, formatNumber, formatPercent, formatTime } from '../../core/math/format';
import { energyNet } from '../../core/systems/energyBalance';
import { offGridText, shortageText, stationsFor, SUPPORT_GROWTH_PER_HOUR, SUPPORT_MAX_SHARE, supportLimitText, supportShortage } from '../../core/systems/supportUpkeep';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { Meter } from '../ui';
import { PlaceLink } from './PlaceLink';
import { GameIcon } from '../ui/icons';

/** `+1,05K/с` или `−12/с`: знак виден всегда. */
const rate = (value: number) => `${value < 0 ? '−' : '+'}${formatNumber(D(Math.abs(value)))}/с`;

/** Дальше этого срока говорить «опустеет» незачем: база сто раз изменится. */
const RUNWAY_SHOWN_SECONDS = 24 * 3600;

export function EnergyBalancePanel() {
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  // Аренда подпрограмм — отдельной строкой: см. пояснение в TopBar.
  const demonRent = useGameStore((s) => s.energyDemonRent);
  const other = useGameStore((s) => s.energyOther);
  // Культуру и фермы гасят раньше остальных (supportUpkeep.ts).
  const shed = useGameStore((s) => s.energyFlow.shed);
  const stock = useGameStore((s) => s.resources.energy);
  const balance = energyNet({ energyProduction, energyConsumption, energyDemonRent: demonRent, energyOther: other });

  const short = balance.lt(0);
  const starved = energyEfficiency < 1;
  const runway = short && stock.amount.gt(0) ? stock.amount.div(balance.neg()).toNumber() : null;

  return (
    <section className="rounded border border-edge bg-surface-1 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">Баланс</h3>
        <span className={`font-mono text-lg font-semibold tabular-nums ${short ? 'text-danger' : 'text-accent'}`}>
          {rate(balance.toNumber())}
        </span>
      </div>
      <Meter value={stock.amount.toNumber()} max={Math.max(1, stock.max.toNumber())} tone={starved ? 'danger' : 'accent'} className="mt-1" />
      <div className="mt-1 text-xs text-content-muted">
        В накопителе {formatNumber(stock.amount)} из {formatNumber(stock.max)} <GameIcon icon="⚡" />
        {runway !== null && runway < RUNWAY_SHOWN_SECONDS && !starved && (
          <span className="text-warning"> — опустеет через {formatTime(runway)}</span>
        )}
      </div>

      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs text-content-secondary">
        <dt>Выработка</dt>
        <dd className="text-right font-mono">+{formatNumber(energyProduction)}/с</dd>
        <dt>Здания</dt>
        <dd className="text-right font-mono">−{formatNumber(energyConsumption)}/с</dd>
        {demonRent.gt(0) && (
          <>
            <dt>Аренда подпрограмм</dt>
            <dd className="text-right font-mono">−{formatNumber(demonRent)}/с</dd>
          </>
        )}
        {!other.eq(0) && (
          <>
            <dt>Закупки и работа подпрограмм</dt>
            <dd className="text-right font-mono">{rate(-other.toNumber())}</dd>
          </>
        )}
      </dl>

      {starved && (
        <p className="mt-2 rounded border border-danger/40 bg-danger/10 p-2 text-xs text-content-primary">
          Энергии не хватает: все здания работают на {formatPercent(energyEfficiency, 0)}. Поставьте станцию или остановите
          того, кто ест больше всех, — список ниже.
        </p>
      )}
      {shed < 1 && (
        <p className="mt-2 text-xs text-warning">
          Культура и фермы отключаются первыми: им достаётся {formatPercent(shed, 0)} нужного.
        </p>
      )}
      {short && (
        <div className="mt-2">
          <PlaceLink target={{ to: 'catalog', category: 'energy' }}>Поставить станцию</PlaceLink>
        </div>
      )}
      <SupportShare net={balance.toNumber()} />
    </section>
  );
}

/**
 * Подключение складов, лабораторий, ферм и культуры к энергосети (аудит 12.2026, п. 55). Блок виден,
 * пока доля растёт; потом остаётся только подсказка при нехватке: сколько станций её закроют.
 */
function SupportShare({ net }: { net: number }) {
  const share = useGameStore((s) => s.energySupportShare);
  const supportFull = useGameStore((s) => s.energyFlow.supportFull);
  const offGrid = useGameStore((s) => s.energyFlow.supportOffGrid);
  const outputBoost = useGameStore((s) => s.energyFlow.outputBoost);
  const buildings = useGameStore((s) => s.buildings);
  const technologies = useGameStore((s) => s.research.technologies);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);

  const growing = supportFull + offGrid > 0 && share < SUPPORT_MAX_SHARE.get();
  const shortage = supportShortage(D(net), supportFull, share);
  if (!growing && shortage < 0.01 && offGrid === 0) return null;

  const stations = stationsFor(
    shortage, buildings, technologies, outputBoost, aggregatePolicyEffects(activePolicies).buildingTypeMultipliers,
    // Снимок, а не подписка: склад меняется каждый шаг, а блок и так перерисовывает баланс.
    useGameStore.getState().resources,
  );
  const lack = shortage < 0.01 ? null : shortageText(shortage, stations);

  return (
    <div className="mt-2 rounded border border-warning/40 bg-warning/10 p-2 text-xs text-content-secondary">
      {growing && (
        <div>
          Склады, лаборатории, фермы и культура подключаются к энергосети: платят{' '}
          <span className="font-mono text-content-primary">{formatPercent(share, 1)}</span> своего расхода
          {SUPPORT_GROWTH_PER_HOUR.get() > 0 ? `, каждый час игры +${Math.round(SUPPORT_GROWTH_PER_HOUR.get() * 100)}%, предел ${supportLimitText()}` : ''}.
        </div>
      )}
      {lack && <div className="mt-1 text-warning">{growing ? 'В конце не хватит' : 'Не хватает'} {lack}.</div>}
      {growing && !lack && <div className="mt-1 text-accent">Энергии хватит и на пределе.</div>}
      {offGrid > 0 && <div className="mt-1 text-warning">{offGridText(offGrid)}</div>}
    </div>
  );
}
