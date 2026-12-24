import { useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import { energyNet } from '../../core/systems/energyBalance';
import { offGridText, shortageText, stationsFor, SUPPORT_GROWTH_PER_HOUR, SUPPORT_MAX_SHARE, supportLimitText, supportShortage } from '../../core/systems/supportUpkeep';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { GameIcon } from '../ui/icons';

/** `+1,05K/с` или `−12/с`: знак виден всегда. */
const rate = (value: number) => `${value < 0 ? '−' : '+'}${formatNumber(D(Math.abs(value)))}/с`;

export function EnergyBalancePanel() {
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  // Аренда подпрограмм — отдельной строкой: см. пояснение в TopBar.
  const demonRent = useGameStore((s) => s.energyDemonRent);
  const other = useGameStore((s) => s.energyOther);
  const balance = energyNet({ energyProduction, energyConsumption, energyDemonRent: demonRent, energyOther: other });

  // Calculate percentage for progress bar
  const percentage = energyConsumption.gt(0)
    ? Math.min(100, energyProduction.div(energyConsumption).mul(100).toNumber())
    : 100;

  // Determine color based on efficiency
  const getStatusColor = () => {
    if (energyEfficiency >= 1.0) return 'bg-green-500';
    if (energyEfficiency >= 0.75) return 'bg-yellow-500';
    if (energyEfficiency >= 0.5) return 'bg-orange-500';
    return 'bg-red-500';
  };

  const getTextColor = () => {
    if (energyEfficiency >= 1.0) return 'text-green-400';
    if (energyEfficiency >= 0.75) return 'text-yellow-400';
    if (energyEfficiency >= 0.5) return 'text-orange-400';
    return 'text-red-400';
  };

  const isDeficit = energyEfficiency < 1.0;
  // Культуру и фермы гасят раньше остальных (supportUpkeep.ts).
  const shed = useGameStore((s) => s.energyFlow.shed);

  return (
    <div className="bg-cyber-darker/50 rounded border border-cyber-gray p-2">
      <div className="flex items-center justify-between mb-1.5">
        <h3 className="text-xs font-semibold text-cyber-text flex items-center gap-1.5">
          <GameIcon icon="⚡" /> Энергобаланс
        </h3>
        <span className={`text-xs font-mono ${getTextColor()}`}>
          {(energyEfficiency * 100).toFixed(0)}%
        </span>
      </div>

      {/* Energy Bar */}
      <div className="relative w-full h-4 bg-cyber-black/50 rounded overflow-hidden mb-2">
        <div
          className={`h-full ${getStatusColor()} transition-all duration-300`}
          style={{ width: `${percentage}%` }}
        />
        <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-white drop-shadow-elev-3">
          {formatNumber(energyProduction)} / {formatNumber(energyConsumption)}
        </div>
      </div>

      {/* Details */}
      <div className="space-y-0.5 text-xs">
        <div className="flex justify-between text-cyber-text-dim">
          <span>Производство:</span>
          <span className="font-mono text-cyber-green">+{formatNumber(energyProduction)}/с</span>
        </div>
        <div className="flex justify-between text-cyber-text-dim">
          <span>Потребление:</span>
          <span className="font-mono text-cyber-blue">-{formatNumber(energyConsumption)}/с</span>
        </div>
        {demonRent.gt(0) && (
          <div className="flex justify-between text-cyber-text-dim">
            <span>Аренда подпрограмм:</span>
            <span className="font-mono text-cyber-blue">-{formatNumber(demonRent)}/с</span>
          </div>
        )}
        {!other.eq(0) && (
          <div className="flex justify-between text-cyber-text-dim">
            <span>Закупки и работа подпрограмм:</span>
            <span className="font-mono text-cyber-blue">{rate(-other.toNumber())}</span>
          </div>
        )}
        <div className="flex justify-between text-cyber-text-dim">
          <span>Баланс:</span>
          <span className={`font-mono ${balance.gte(0) ? getTextColor() : 'text-red-400'}`}>
            {balance.gte(0) ? '+' : ''}
            {formatNumber(balance)}/с
          </span>
        </div>
      </div>

      {/* Warning - более компактное */}
      {isDeficit && (
        <div className="mt-2 p-1.5 bg-red-900/20 border border-red-700/30 rounded text-[10px] text-red-300">
          <span className="font-semibold"><GameIcon icon="⚠️" /> Дефицит энергии!</span>{' '}
          Производство снижено до {(energyEfficiency * 100).toFixed(0)}%.
          {energyEfficiency < 0.5 && (
            <span className="text-red-400 font-semibold"> Критический!</span>
          )}
        </div>
      )}
      {shed < 1 && (
        <div className="mt-2 text-[10px] text-yellow-300">
          Культура и фермы отключаются первыми: сейчас им достаётся {(shed * 100).toFixed(0)}% нужного.
        </div>
      )}
      <SupportShare net={balance.toNumber()} />
    </div>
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
    <div className="mt-2 rounded border border-yellow-700/40 bg-yellow-900/10 p-1.5 text-[10px] text-cyber-text-dim">
      {growing && (
        <div>
          Склады, лаборатории, фермы и культура подключаются к энергосети: платят{' '}
          <span className="font-mono text-cyber-text">{(share * 100).toFixed(1)} %</span> своего расхода
          {SUPPORT_GROWTH_PER_HOUR.get() > 0 ? `, каждый час игры +${Math.round(SUPPORT_GROWTH_PER_HOUR.get() * 100)} %, предел ${supportLimitText()}` : ''}.
        </div>
      )}
      {lack && <div className="mt-1 text-yellow-300">{growing ? 'В конце не хватит' : 'Не хватает'} {lack}.</div>}
      {growing && !lack && <div className="mt-1 text-green-400">Энергии хватит и на пределе.</div>}
      {offGrid > 0 && <div className="mt-1 text-yellow-300">{offGridText(offGrid)}</div>}
    </div>
  );
}
