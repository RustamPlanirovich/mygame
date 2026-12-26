/**
 * Окно «здесь здание работать не будет» (bigplan 73).
 *
 * Самой яркой в нём была кнопка «Построить все равно» — окно звало сделать ровно то, от чего
 * предостерегало. Теперь главная — выбрать другую клетку, а согласие стоит последним.
 */

import type { FC } from 'react';
import { GameIcon, IconText } from '../ui/icons';
import { Modal } from '../ui';
import { HEX_ALPHA_15, HEX_ALPHA_20, UI_SET, cssColor } from '../../core/tuning/colorParams';

/*
 * Цвета окна вне палитры карты — параметры редактора (раздел «Окно размещения здания»,
 * core/tuning/colorParams.ts): правка администратора перекрашивает открытое окно через CSS-переменную.
 */
const PLACEMENT = UI_SET.placement;

export interface ProximityWarning {
  level: 'info' | 'warning' | 'critical';
  message: string;
  icon: string;
}

interface ProximityWarningModalProps {
  warnings: ProximityWarning[];
  multiplier: number;
  quality: string;
  buildingName: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Взять в руку генератор — когда беда в сети и его можно поставить; нет — кнопки нет. */
  onTakeGenerator?: () => void;
  /** Здание не новое, а переезжает: согласие называется иначе. */
  moving?: boolean;
}

const TITLE: Record<string, string> = {
  optimal: 'Лучшее место',
  good: 'Хорошее место',
  neutral: 'Обычное место',
  warning: 'Место не из лучших',
  unpowered: 'Здесь работать не будет',
  vein: 'Здесь жила',
  cutoff: 'Погаснут соседние здания',
  critical: 'Здесь строить нельзя',
};

const ROW_TINT: Record<ProximityWarning['level'], string> = {
  critical: cssColor(PLACEMENT.penalty, HEX_ALPHA_15),
  warning: cssColor(PLACEMENT.caution, HEX_ALPHA_15),
  info: cssColor(PLACEMENT.note, HEX_ALPHA_15),
};

export const ProximityWarningModal: FC<ProximityWarningModalProps> = ({
  warnings,
  multiplier,
  quality,
  buildingName,
  onConfirm,
  onCancel,
  onTakeGenerator,
  moving = false,
}) => {
  const forbidden = warnings.some((w) => w.level === 'critical');
  const percent = Math.round((multiplier - 1) * 100);

  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      title={TITLE[quality] ?? TITLE.neutral}
      subtitle={buildingName}
      footer={
        <div className="flex flex-col gap-2">
          <button type="button" className="btn btn-primary btn-block hud-touch" onClick={onCancel}>
            Выбрать другую клетку
          </button>
          {onTakeGenerator && (
            <button type="button" className="btn btn-block hud-touch" onClick={onTakeGenerator}>
              Сначала поставить генератор
            </button>
          )}
          <button
            type="button"
            disabled={forbidden}
            onClick={onConfirm}
            className="btn btn-ghost btn-block hud-touch"
            style={
              forbidden
                ? { background: cssColor(PLACEMENT.disabled_bg), color: cssColor(PLACEMENT.disabled_text) }
                : undefined
            }
          >
            {moving ? (forbidden ? 'Переставить нельзя' : 'Переставить всё равно') : forbidden ? 'Построить нельзя' : 'Построить всё равно'}
          </button>
        </div>
      }
    >
      <div className="space-y-2 text-sm leading-snug text-content-secondary">
        {warnings.map((warning, idx) => (
          <p key={idx} className="flex items-start gap-2 rounded px-2.5 py-2" style={{ background: ROW_TINT[warning.level] }}>
            <GameIcon icon={warning.icon} size={16} className="mt-0.5 shrink-0" />
            <span>
              <IconText>{warning.message}</IconText>
            </span>
          </p>
        ))}
        {percent !== 0 && (
          <p
            className="rounded px-2.5 py-2"
            style={{ background: cssColor(percent > 0 ? PLACEMENT.bonus : PLACEMENT.penalty, HEX_ALPHA_20) }}
          >
            Соседи {percent > 0 ? 'прибавят' : 'отнимут'}{' '}
            <span className="font-semibold" style={percent > 0 ? { color: cssColor(PLACEMENT.good) } : undefined}>
              {Math.abs(percent)}%
            </span>{' '}
            выпуска
          </p>
        )}
      </div>
    </Modal>
  );
};
