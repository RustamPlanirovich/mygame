/**
 * РАСШИРЕНИЕ СЕКТОРА С КАРТЫ (Scens/17, §4.4).
 *
 * «Сектор: Расширение» лежал строкой среди апгрейдов ядра, и связь «купил — поле выросло»
 * игрок видел только задним числом. Теперь у правого нижнего края поля есть «+» (рисует
 * FactoryGrid), клик по нему открывает это окно: цена, размер до и после, подтверждение.
 * Апгрейд остаётся тем же — под капотом и в «Ядре ИКАРа», здесь только второй вход в него.
 */

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useGameStore, sectorSizeAfterExpansion } from '../../features/gameStore';
import { UPGRADE_DEFS, upgradeCost } from '../../core/constants/progression';
import { formatNumber } from '../../core/math/format';
import { resourceLabel } from '../../core/i18n/label';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';
import { Modal } from '../ui';

export function SectorExpandPrompt() {
  const [open, setOpen] = useState(false);
  const level = useGameStore((s) => s.research.levels.sector_expansion ?? 0);
  const width = useGameStore((s) => s.grid.width);
  const height = useGameStore((s) => s.grid.height);
  const resources = useGameStore((s) => s.resources);
  const buyUpgrade = useGameStore((s) => s.buyUpgrade);

  useEffect(() => gameEvents.on(GAME_EVENTS.SECTOR_EXPAND, () => setOpen(true)), []);

  if (!open) return null;

  const def = UPGRADE_DEFS.sector_expansion;
  const atMax = level >= def.maxLevel;
  const cost = upgradeCost('sector_expansion', level);
  const affordable = Object.entries(cost).every(
    ([res, amount]) => !amount || resources[res as keyof typeof resources]?.amount.gte(amount),
  );
  const next = sectorSizeAfterExpansion({ width, height }, level);
  const grows = next.width > width || next.height > height;

  const close = () => setOpen(false);

  return (
    <Modal
      open
      onClose={close}
      title="Расширить сектор"
      icon={<Plus size={16} />}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={close}>
            Отмена
          </button>
          <button
            type="button"
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
            disabled={atMax || !affordable}
            onClick={() => {
              buyUpgrade('sector_expansion');
              close();
            }}
          >
            Расширить
          </button>
        </div>
      }
    >
      <div className="space-y-2 p-1 text-xs text-content-secondary">
        <p>
          Уровень {level} из {def.maxLevel}. Поле растёт вправо и вниз на {next.width - width} клетки.
        </p>
        <p className="font-mono tabular-nums text-content-primary">
          {width}×{height} → {next.width}×{next.height}
        </p>
        {!grows && (
          <p className="text-warning">
            Поле этой карты уже больше, чем даёт этот уровень: клетки добавятся на следующих уровнях.
          </p>
        )}
        {atMax ? (
          <p className="text-content-faint">Сектор расширен до предела.</p>
        ) : (
          <p>
            Цена:{' '}
            {Object.entries(cost)
              .map(([res, amount]) => `${formatNumber(amount!)} ${res === 'energy' ? '⚡' : resourceLabel(res)}`)
              .join(', ')}
            {!affordable && <span className="text-danger"> — не хватает</span>}
          </p>
        )}
      </div>
    </Modal>
  );
}
