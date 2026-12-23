/**
 * Вкладка «Ресурсы» инспектора (Scens/17, §3.8): что здание берёт и отдаёт, откуда вход и
 * куда уходит выход, энергия и рабочий буфер клетки. Только чтение — всё, что здесь можно
 * переключить (политика рынка, авто-продажа), живёт во «Настройках».
 */

import { useMemo } from 'react';
import { Zap } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import type { ResourceType } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { supportLevel, supportRole } from '../../../core/systems/supportUpkeep';
import { GameIcon } from '../../ui/icons';
import type { BuildingTileContext, TilePlacement } from './model';

/** Ресурсы, которые показывает буфер клетки. Список прежний: буфер рисовался только по ним. */
const BUFFER_RESOURCES: ResourceType[] = ['ore', 'ice', 'carbon', 'steel', 'dark_matter'];

export function ResourcesTab({ ctx, placement }: { ctx: BuildingTileContext; placement: TilePlacement | null }) {
  const { grid, tileKey, building, level: buildingLevel, platformTileState } = ctx;
  // Склад сети, с которым работает клетка (bigplan 48); на платформе — её собственный склад.
  const storageLabel = placement?.storage.label ?? 'склад платформы';

  // Get resources from active platform or main base
  const resources = useGameStore((s) => {
    const platformId = s.galaxies.activePlatformId;
    if (platformId) {
      const platform = s.galaxies.platforms.find(p => p.id === platformId);
      return platform?.resources || s.resources;
    }
    return s.resources;
  });

  /*
   * Сколько клетка даёт или берёт прямо сейчас — из энергобаланса тика (аудит 12.2026, п. 56).
   * Паспорт стоит рядом: он не знает режима, ускорений базы и простоя. На платформе своя сеть.
   */
  const energyFlow = useGameStore((s) => (s.galaxies.activePlatformId ? undefined : s.energyFlow.tiles[tileKey] ?? 0));

  const tileBuffer = grid.buffers[tileKey] ?? {};

  const ioInfo = useMemo(() => {
    const tileBuf = grid.buffers[tileKey] ?? {};
    const baseBuf = grid.buffers.base ?? {};

    const inputs = Object.entries(building.consumption ?? {}).map(([res, perSecond]) => {
      const r = res as ResourceType;
      const needPerSec = D(perSecond);
      const rawHave = r === 'energy' ? baseBuf[r] : tileBuf[r];
      const have = rawHave ? D(rawHave) : D(0);
      // С автоматической доставкой ресурсы всегда доступны - не показываем "нет ресурса"
      const missing = false;
      return { r, needPerSec, have, missing, source: r === 'energy' ? 'база' : `буфер ← ${storageLabel}` };
    });

    const outputs = Object.entries(building.production ?? {}).map(([res, perSecond]) => {
      const r = res as ResourceType;
      const prodPerSec = D(perSecond);
      // Выпуск копится в буфере клетки и уходит в ближайший склад сети; энергия — в накопитель базы.
      return { r, prodPerSec, target: r === 'energy' ? 'база' : storageLabel };
    });

    const hasInputs = inputs.some((i) => i.needPerSec.gt(0));
    const hasOutputs = outputs.some((o) => o.prodPerSec.gt(0));
    const isBlocked = inputs.some((i) => i.missing);

    const missingList = inputs
      .filter((i) => i.missing)
      .map((i) => i.r);

    return { inputs, outputs, hasInputs, hasOutputs, isBlocked, missingList };
  }, [building, grid.buffers, tileKey, storageLabel]);

  // Лаборатория и культура платят как первый уровень: уровень им пока ничего не даёт (supportUpkeep.ts).
  const paidLevel = supportRole(building) === 'main' ? buildingLevel : supportLevel(building, buildingLevel);
  const passport = D(building.energyConsumption ?? 0).mul(energyFlow === undefined ? buildingLevel : paidLevel);

  const bufferAmount = (r: ResourceType) => (tileBuffer[r] ? D(tileBuffer[r]!) : D(0));
  const bufferShown = BUFFER_RESOURCES.filter((r) => {
    const prod = building.production?.[r] ? D(building.production[r]!) : D(0);
    const cons = building.consumption?.[r] ? D(building.consumption[r]!) : D(0);
    return bufferAmount(r).gt(0) || prod.gt(0) || cons.gt(0);
  });

  return (
    <div className="space-y-2">
      {/* Информация об энергопотреблении здания */}
      {building.energyConsumption && building.energyConsumption.gt(0) && (
        <div className="bg-yellow-900/20 p-2 rounded border border-yellow-500/30">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-yellow-300">
              <Zap size={14} className="text-yellow-400" />
              <span>Потребление энергии{energyFlow === undefined ? '' : ' сейчас'}:</span>
            </div>
            <span className="font-mono text-yellow-400">
              -{formatNumber(energyFlow === undefined ? passport : D(Math.max(0, -energyFlow)))}/с
            </span>
          </div>
          {energyFlow !== undefined && (
            <div className="text-[10px] text-yellow-200/60 mt-1">
              По паспорту{paidLevel > 1 ? ` на уровне ${paidLevel}` : ''}: -{formatNumber(passport)}/с
            </div>
          )}
        </div>
      )}

      {/* Производство энергии (для электростанций) */}
      {building.production?.energy && D(building.production.energy).gt(0) && (
        <div className="bg-green-900/20 p-2 rounded border border-green-500/30">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-green-300">
              <Zap size={14} className="text-green-400" />
              <span>Производство энергии{energyFlow === undefined ? '' : ' сейчас'}:</span>
            </div>
            <span className="font-mono text-green-400">
              +{formatNumber(energyFlow === undefined ? D(building.production.energy).mul(buildingLevel) : D(Math.max(0, energyFlow)))}/с
            </span>
          </div>
          {(energyFlow !== undefined || buildingLevel > 1) && (
            <div className="text-[10px] text-green-200/60 mt-1">
              По паспорту: {formatNumber(D(building.production.energy))}/с × уровень {buildingLevel}
            </div>
          )}
        </div>
      )}

      <div className="text-xs text-cyber-text-dim">
        Энергия: {formatNumber(resources.energy.amount)} / {formatNumber(resources.energy.max)}
      </div>

      {/*
        Автологистика — механика ГЛАВНОЙ БАЗЫ. На платформе клетки берут вход прямо из
        общего склада платформы, и обещать доставку «от ближайшего производителя» там
        нельзя: маршрутов между клетками платформы не существует.
      */}
      <div className="text-xs text-cyber-blue bg-cyber-dark/40 p-2 rounded border border-cyber-blue/30">
        {platformTileState ? (
          <>
            <GameIcon icon="🛰️" /> <span className="font-bold">Склад платформы:</span> вход
            здание берёт со склада самой платформы, а не с базы. Пополнить его можно
            караваном из раздела «Логистика» или добычей на месте.
          </>
        ) : (
          <>
            <GameIcon icon="🔄" /> <span className="font-bold">Автоматическая логистика:</span> Ресурсы доставляются автоматически от ближайших производителей к потребителям. Вращающийся индикатор на здании показывает, что оно работает.
          </>
        )}
      </div>

      {ioInfo.hasInputs ? (
        <div className="text-xs">
          <span className="text-cyber-text-dim">Статус:</span>{' '}
          {ioInfo.isBlocked ? (
            <span className="text-cyber-red font-bold">
              ЗАБЛОКИРОВАНО
              {ioInfo.missingList.length > 0 ? ` (нет: ${ioInfo.missingList.map((r) => RESOURCE_LABEL[r]).join(', ')})` : ''}
            </span>
          ) : (
            <span className="text-cyber-text font-bold">ОК</span>
          )}
        </div>
      ) : null}

      <div className="text-[10px] text-cyber-gray-light italic">
        <GameIcon icon="📦" /> Все ресурсы производятся в локальном буфере здания<br/>
        <GameIcon icon="🔄" /> Автоматическая доставка от ближайшего источника (здание или склад)<br/>
        <GameIcon icon="💡" /> Излишки сверх 10 секунд выпуска уходят в ближайший склад: базу или складской модуль, в зоне которого стоит здание
      </div>

      {ioInfo.hasInputs ? (
        <div className="pt-2 border-t border-cyber-gray/50">
          <div className="text-xs text-cyber-text-dim mb-2">Входы</div>
          <div className="space-y-1">
            {ioInfo.inputs
              .filter((i) => i.needPerSec.gt(0))
              .map((i) => (
                <div key={i.r} className="flex items-center justify-between text-xs">
                  <div className={i.missing ? 'text-cyber-red' : 'text-cyber-text'}>
                    {RESOURCE_LABEL[i.r]}
                    <span className="text-cyber-text-dim"> · {i.source}</span>
                    {i.missing ? <span className="text-cyber-red"> · нет ресурса</span> : null}
                  </div>
                  <div className={`font-mono ${i.missing ? 'text-cyber-red' : 'text-cyber-text-dim'}`}>
                    {formatNumber(i.needPerSec)}/с
                    <span className="text-cyber-gray-light"> · есть {formatNumber(i.have)}</span>
                  </div>
                </div>
              ))}
          </div>
          {ioInfo.isBlocked ? (
            <div className="text-xs text-cyber-red mt-2">
              Недостаточно входов: проверьте линии и буфер клетки.
            </div>
          ) : null}
        </div>
      ) : null}

      {ioInfo.hasOutputs ? (
        <div className="pt-2 border-t border-cyber-gray/50">
          <div className="text-xs text-cyber-text-dim mb-2">Выходы</div>
          <div className="space-y-1">
            {ioInfo.outputs
              .filter((o) => o.prodPerSec.gt(0))
              .map((o) => {
                // Производители всегда работают в локальный буфер - нет переполнения
                return (
                  <div key={o.r} className="flex items-center justify-between text-xs">
                    <div className="text-cyber-text">
                      {RESOURCE_LABEL[o.r]}
                      <span className="text-cyber-text-dim"> · {o.target}</span>
                    </div>
                    <div className="font-mono text-cyber-text-dim">
                      {formatNumber(o.prodPerSec)}/с
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ) : null}

      {!ioInfo.hasInputs && !ioInfo.hasOutputs ? (
        <div className="text-xs text-cyber-gray-light">
          Здание не берёт и не отдаёт ресурсов через клетку.
        </div>
      ) : null}

      <div className="pt-2 border-t border-cyber-gray/50">
        <div className="text-xs text-cyber-text-dim mb-2">Локальный буфер клетки</div>
        <div className="text-[10px] text-cyber-gray-light mb-2 italic">
          <GameIcon icon="ℹ️" /> Всё сверх рабочего буфера уходит в склад: {storageLabel}<br/>
          <GameIcon icon="🔄" /> Здесь показан рабочий буфер (10 секунд производства)
        </div>
        <div className="space-y-1.5">
          {bufferShown.map((r) => {
            const buf = bufferAmount(r);
            // Примерный "cap" для визуализации - используем 100 единиц как базу
            const estimatedCap = D(100);
            const fillPct = Math.min(100, Number(buf.div(estimatedCap).mul(100).toString()));
            const isNearFull = fillPct > 80;

            return (
              <div key={r} className="space-y-0.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-cyber-text-dim">{RESOURCE_LABEL[r]}</span>
                  <span className={`font-mono ${isNearFull ? 'text-cyber-red' : 'text-cyber-text'}`}>
                    {formatNumber(buf)}
                  </span>
                </div>
                <div className="h-1.5 bg-cyber-gray/20 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${isNearFull ? 'bg-cyber-red' : 'bg-cyber-blue'}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              </div>
            );
          })}
          {bufferShown.length === 0 ? (
            <div className="text-[10px] text-cyber-gray-light italic">Буфер пуст</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
