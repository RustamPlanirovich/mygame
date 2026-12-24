/**
 * СТРОКА УЛУЧШЕНИЯ — одна на все вкладки «Ядра ИКАРа» (bigplan 73).
 *
 * У «Эгиды» покупали кнопкой «↑» без цены, у матрицы — «КУПИТЬ 12 черт.», у ядра цена стояла, но серая
 * кнопка не говорила, чего не хватает. Здесь у всех одно и то же: что даёт сейчас → что даст уровень,
 * цена на кнопке и недостача словами.
 */

import type { ReactNode } from 'react';
import Decimal from 'break_eternity.js';
import { formatNumber } from '../../../core/math/format';
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { useGameStore } from '../../../features/gameStore';
import { IconText } from '../../ui/icons';

export type UpgradePrice = Partial<Record<ResourceType, Decimal>>;

export const percentUp = (multiplier: number) => `+${Math.round((multiplier - 1) * 1000) / 10}%`;

// Название — впереди: «1.55K сталь» просит падежа, которого у подписей ресурсов нет.
const withName = (res: string, amount: Decimal) =>
  res === 'energy' ? `${formatNumber(amount)} ⚡` : `${resourceLabel(res).toLocaleLowerCase('ru')} ${formatNumber(amount)}`;

/** Цена и недостача словами. Списывает покупка с того же склада, поэтому и сверяемся с ним. */
export function useUpgradePrice(cost: UpgradePrice): { price: string; missing: string } {
  const resources = useGameStore((s) => s.resources);
  const parts = (Object.entries(cost) as [ResourceType, Decimal][]).filter(([, amount]) => amount.gt(0));
  return {
    price: parts.map(([res, amount]) => withName(res, amount)).join(', '),
    missing: parts
      .filter(([res, amount]) => resources[res].amount.lt(amount))
      .map(([res, amount]) => withName(res, amount.sub(resources[res].amount)))
      .join(', '),
  };
}

export function UpgradeRow({
  name,
  level,
  maxLevel,
  children,
  price,
  missing,
  locked,
  onBuy,
}: {
  name: string;
  level: number;
  maxLevel: number;
  /** Что даёт: обычно <Change/> и пара слов. */
  children: ReactNode;
  price: string;
  /** Чего не хватает, без слова «не хватает». Пусто — хватает всего. */
  missing: string;
  /** Нельзя по другой причине («корабль в полёте»). */
  locked?: string;
  onBuy: () => void;
}) {
  const atMax = level >= maxLevel;
  const reason = locked ?? (missing ? `Не хватает: ${missing}` : '');
  return (
    <div className="flex items-center gap-3 rounded-md border border-edge bg-surface-2 p-2">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs font-semibold text-content-primary">{name}</span>
          <span className="text-2xs text-content-faint">
            {maxLevel === 1 ? (level > 0 ? 'включено' : 'не куплено') : `ур. ${level} из ${maxLevel}`}
          </span>
        </div>
        <div className="mt-0.5 text-2xs text-content-secondary">{children}</div>
        {!atMax && reason && (
          <div className="mt-0.5 text-2xs text-warning">
            <IconText>{reason}</IconText>
          </div>
        )}
      </div>
      {atMax ? (
        maxLevel > 1 && <span className="shrink-0 text-2xs text-content-faint">предел</span>
      ) : (
        <button
          type="button"
          className="cyber-button min-w-[104px] max-w-[45%] shrink-0 flex-col gap-0 px-3 py-1.5 text-xs"
          disabled={reason !== ''}
          onClick={onBuy}
        >
          <span>{maxLevel === 1 ? 'Купить' : 'Улучшить'}</span>
          <span className="text-2xs opacity-80">
            <IconText>{price}</IconText>
          </span>
        </button>
      )}
    </div>
  );
}

/** «+10% → +15%»: на пределе и у уровня, который ничего не меняет, второго числа нет. */
export function Change({ from, to }: { from: string; to: string | null }) {
  return (
    <span className="font-mono tabular-nums">
      {from}
      {to !== null && to !== from && (
        <>
          {' → '}
          <span className="text-accent">{to}</span>
        </>
      )}
    </span>
  );
}
