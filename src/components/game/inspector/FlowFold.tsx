/**
 * «СЫРЬЁ И ВЫПУСК»: что здание берёт и отдаёт, куда и сколько лежит в нём самом (bigplan 73).
 *
 * Была вкладкой «Ресурсы»: за двумя числами шли в отдельный экран, где они тонули в трёх повторах правила
 * про доставку. Главное — выпуск и расход — теперь первой строкой «Обзора», здесь — подробности.
 */
import { useGameStore } from '../../../features/gameStore';
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { D, formatNumber } from '../../../core/math/format';
import { paceText } from '../../../core/systems/buildingOutput';
import { supportLevel, supportRole } from '../../../core/systems/supportUpkeep';
import type { TileRates } from '../../../core/systems/tileRates';
import { Fold } from '../../ui';
import type { BuildingTileContext, TilePlacement } from './model';
import { GameIcon } from '../../ui/icons';

export function FlowFold({
  ctx,
  placement,
  rates,
  idle,
  modeEnergy,
}: {
  ctx: BuildingTileContext;
  placement: TilePlacement | null;
  rates: TileRates;
  /** Здание не работает: ставки — то, что было бы. Таблица писала «+12.3/с» и на выработанной жиле (bigplan 77). */
  idle: boolean;
  /** Расход энергии в нынешнем режиме: 1.3 у «Форсажа». */
  modeEnergy: number;
}) {
  const { grid, tileKey, building, level, platformId, isRuined } = ctx;
  // Склад сети, с которым работает клетка (bigplan 48); на платформе — её собственный склад.
  const storage = placement?.storage.label ?? 'склад платформы';
  /*
   * Сколько клетка даёт или берёт прямо сейчас — из энергобаланса шага (аудит 12.2026, п. 56). Паспорт
   * рядом: он не знает режима, ускорений базы и простоя. На платформе своя сеть.
   */
  const flow = useGameStore((s) => (platformId ? undefined : (s.energyFlow.tiles[tileKey] ?? 0)));
  const buffer = grid.buffers[tileKey] ?? {};
  const inside = (r: ResourceType) => D(buffer[r] ?? 0);

  // Культура платит как первый уровень: уровень ей ничего не даёт (supportUpkeep.ts).
  const paidLevel = supportRole(building) === 'main' || platformId ? level : supportLevel(building, level);
  const needs = D(building.energyConsumption ?? 0).add(building.consumption?.energy ?? 0).mul(paidLevel * modeEnergy);
  const makes = D(building.production?.energy ?? 0).mul(level);
  // Станция сначала питает себя: в энергобалансе её строка — уже за вычетом собственных нужд.
  const energy = makes.gt(0)
    ? { sign: '+', now: Math.max(0, flow ?? 0), passport: makes.sub(needs) }
    : needs.gt(0)
      ? { sign: '−', now: Math.max(0, -(flow ?? 0)), passport: needs }
      : null;
  const shown = new Set([...rates.input, ...rates.output].map((r) => r.resource));
  const leftover = (Object.keys(buffer) as ResourceType[]).filter((r) => r !== 'energy' && !shown.has(r) && inside(r).gt(0));
  if (!energy && shown.size + leftover.length === 0) return null;

  const row = (r: ResourceType, sign: string, rate: string, where: string) => (
    <tr key={`${sign}${r}`} className="border-t border-edge-subtle align-top">
      <td className="py-1 pr-2">
        <span className="text-content-primary">{resourceLabel(r)}</span>
        <span className="block text-content-muted">{where}</span>
      </td>
      <td className="py-1 pr-2 text-right tabular-nums">
        {idle && sign ? (
          <>
            0/с
            {!isRuined && (
              <span className="block text-content-muted">
                должно {sign}
                {rate}
              </span>
            )}
          </>
        ) : (
          <>
            {sign}
            {rate}
          </>
        )}
      </td>
      <td className="py-1 text-right tabular-nums text-content-muted">{formatNumber(inside(r))}</td>
    </tr>
  );

  return (
    <Fold title="Сырьё и выпуск">
      <div className="space-y-2 text-[12px] leading-snug text-content-secondary">
        {energy && (
          <p>
            Энергия{' '}
            <span className="tabular-nums text-content-primary">
              {/* У стоящего здания «−0.00» выглядело расходом. */}
              {flow !== undefined && energy.now < 0.005 ? '0' : `${energy.sign}${formatNumber(flow === undefined ? energy.passport : D(energy.now))}`} <GameIcon icon="⚡" />/с
            </span>
            {flow !== undefined && (
              <span className="text-content-muted">
                {' '}
                сейчас, по паспорту на этом уровне{modeEnergy !== 1 && ' и в этом режиме'} {energy.sign}
                {formatNumber(energy.passport)}
              </span>
            )}
          </p>
        )}
        {shown.size + leftover.length > 0 && (
          <>
            <table className="w-full">
              <thead>
                <tr className="text-left text-content-muted">
                  <th className="pb-1 font-normal">Ресурс</th>
                  <th className="pb-1 pr-2 text-right font-normal">В секунду</th>
                  <th className="pb-1 text-right font-normal">В здании</th>
                </tr>
              </thead>
              <tbody>
                {rates.input.map(({ resource, rate }) => row(resource, '−', paceText(rate), `берёт: ${storage}`))}
                {rates.output.map(({ resource, rate }) => row(resource, '+', paceText(rate), `сдаёт: ${storage}`))}
                {leftover.map((r) => row(r, '', '—', 'осталось от прежнего здания'))}
              </tbody>
            </table>
            <p className="text-content-muted">
              {platformId
                ? 'Сырьё здание берёт со склада самой платформы, а не с базы. Привезти его можно в разделе «Караваны» или добыть на месте.'
                : 'Возить ничего не нужно: сырьё приходит само, а готовое сверх 10 секунд выпуска уходит на склад.'}
            </p>
          </>
        )}
      </div>
    </Fold>
  );
}
