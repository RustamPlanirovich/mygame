/**
 * Модалка настроек здания — тонкая обёртка над BuildingSettingsContent.
 *
 * Сами настройки теперь живут во вкладке «Настройки» инспектора клетки (Scens/17, §3.8:
 * одно здание — одна панель), и инспектор модалку больше не открывает. Обёртка оставлена
 * для мест, которым нужно показать настройки клетки поверх другого экрана: содержимое у них
 * общее, поэтому второй копии логики настроек не появляется.
 */

import { useGameStore } from '../../../features/gameStore';
import { Modal } from '../../ui';
import { getBuildingIcon } from '../../../core/constants/buildingIcons';
import { BuildingSettingsContent, type SettingsTabId } from './BuildingSettingsContent';

interface BuildingSettingsPanelProps {
  tileKey: string;
  onClose: () => void;
  initialTab?: SettingsTabId;
}

export function BuildingSettingsPanel({ tileKey, onClose, initialTab }: BuildingSettingsPanelProps) {
  const buildingId = useGameStore((s) => s.grid.tiles[tileKey]);
  const buildingName = useGameStore((s) =>
    buildingId ? s.buildings.find((b) => b.id === buildingId)?.name : undefined,
  );

  const BuildingIcon = buildingId ? getBuildingIcon(buildingId) : null;

  return (
    <Modal
      open
      onClose={onClose}
      size={buildingName ? 'lg' : 'sm'}
      title={buildingName ?? 'Настройки здания'}
      subtitle={`Настройки • ${tileKey}`}
      icon={BuildingIcon ? <BuildingIcon size={24} /> : undefined}
    >
      <div className="p-4">
        <BuildingSettingsContent tileKey={tileKey} initialTab={initialTab} />
      </div>
    </Modal>
  );
}
