/**
 * Инспектор пустой клетки: какое под ней месторождение, надолго ли его хватит и можно ли
 * поставить сюда выбранное в режиме строительства здание. Вкладок нет — здания нет, и
 * «Ресурсы / Соседство / Настройки» были бы пустыми.
 *
 * Перенесено из TileInspector без изменений.
 */

import { useMemo } from 'react';
import { useGameStore, calculateCost } from '../../../features/gameStore';
import { D, formatNumber } from '../../../core/math/format';
import type { Building, DepositType, GridCoord, ResourceType } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { requiredDepositForBuilding } from '../../../core/systems/deposits';
import { GameIcon, IconText } from '../../ui/icons';
import type { DepositInfo } from './model';

interface EmptyTileViewProps {
  coord: GridCoord;
  deposit: DepositType | undefined;
  depositInfo: DepositInfo | null;
  /** Здание, выбранное в режиме строительства (null — режим выключен). */
  selectedBuild: Building | null;
}

export function EmptyTileView({ coord, deposit, depositInfo, selectedBuild }: EmptyTileViewProps) {
  // Get resources from active platform or main base
  const resources = useGameStore((s) => {
    const platformId = s.galaxies.activePlatformId;
    if (platformId) {
      const platform = s.galaxies.platforms.find(p => p.id === platformId);
      return platform?.resources || s.resources;
    }
    return s.resources;
  });
  const placeSelectedBuildAt = useGameStore((s) => s.placeSelectedBuildAt);

  const selectedBuildCost = useMemo(() => {
    if (!selectedBuild) return null;
    return calculateCost(selectedBuild);
  }, [selectedBuild]);

  const affordability = useMemo(() => {
    if (!selectedBuildCost) return { canAfford: false, missing: [] as Array<{ res: ResourceType; amount: string }> };
    const missing: Array<{ res: ResourceType; amount: string }> = [];

    for (const [res, amt] of Object.entries(selectedBuildCost)) {
      const r = res as ResourceType;
      const have = resources[r]?.amount;
      if (!have) continue;
      if (have.lt(amt)) {
        missing.push({ res: r, amount: formatNumber(amt.sub(have)) });
      }
    }

    return { canAfford: missing.length === 0, missing };
  }, [resources, selectedBuildCost]);

  return (
    <div className="space-y-2">
      <div className="text-sm text-cyber-text-dim">Пустая клетка</div>

      {deposit ? (
        <div className="text-xs text-cyber-text-dim space-y-1">
          <div>
            Месторождение: <span className="text-cyber-text">{RESOURCE_LABEL[deposit]}</span>
          </div>
          {/* Запас жилы виден ДО постройки: иначе выбор места был бы вслепую. */}
          {depositInfo?.exhausted ? (
            <div className="text-cyber-red flex items-center gap-1">
              <GameIcon icon="broken_image" size={12} />
              Выработано — добывать здесь больше нечего.
            </div>
          ) : depositInfo ? (
            <div className="text-cyber-gray-light">
              Запас: {formatNumber(D(depositInfo.left))}
              {` (${Math.round(depositInfo.ratio * 100)}%)`}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="text-xs text-cyber-gray-light">Месторождений нет.</div>
      )}

      {selectedBuild ? (
        <>
          <div className="text-xs text-cyber-text-dim">
            Готово к установке: <span className="text-cyber-text">{selectedBuild.name}</span>
          </div>

          {selectedBuildCost ? (
            <div className="text-xs text-cyber-text-dim">
              Стоимость:{' '}
              <span className="text-cyber-text-dim">
                <IconText>{Object.entries(selectedBuildCost)
                  .map(([res, amt]) => {
                    const r = res as ResourceType;
                    return `${formatNumber(amt)} ${r === 'energy' ? '⚡' : RESOURCE_LABEL[r]}`;
                  })
                  .join(', ')}</IconText>
              </span>
            </div>
          ) : null}

          {!affordability.canAfford ? (
            <div className="text-xs text-cyber-red">
              Недостаточно ресурсов: {affordability.missing.map((m) => `${m.amount} ${RESOURCE_LABEL[m.res]}`).join(', ')}
            </div>
          ) : null}

          {(() => {
            const need = requiredDepositForBuilding(selectedBuild.id);
            if (!need) return null;
            if (deposit !== need) {
              return (
                <div className="text-xs text-cyber-red">
                  Нельзя поставить здесь: нужна клетка с месторождением {RESOURCE_LABEL[need]}.
                </div>
              );
            }
            // Жила есть, но пустая: причина отказа своя, и назвать её надо своими словами.
            if (depositInfo?.exhausted) {
              return (
                <div className="text-xs text-cyber-red">
                  Нельзя поставить здесь: месторождение {RESOURCE_LABEL[need]} выработано.
                </div>
              );
            }
            return null;
          })()}

          <button
            className="cyber-button text-xs py-2 px-3 w-full"
            disabled={
              !affordability.canAfford ||
              Boolean(
                requiredDepositForBuilding(selectedBuild.id) &&
                  (deposit !== requiredDepositForBuilding(selectedBuild.id) ||
                    depositInfo?.exhausted),
              )
            }
            onClick={() => placeSelectedBuildAt(coord)}
          >
            ПОСТАВИТЬ ЗДЕСЬ
          </button>

          <div className="text-xs text-cyber-gray-light">
            Подсказка: можно ставить несколько раз — просто кликай по другим клеткам.
          </div>
        </>
      ) : (
        <div className="text-xs text-cyber-text-dim">
          Выбери здание справа (кнопка «ВЫБРАТЬ»), затем поставь его на клетку.
        </div>
      )}
    </div>
  );
}
