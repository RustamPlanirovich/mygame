/**
 * «Не продавать»: что Брокер оставляет на складе (bigplan 73). Один блок на «Рынке» и в «Ядре ИКАРа».
 *
 * Раньше это была сетка из 52 кнопок, где зелёная значила «продаётся», а серая — «нет». Копят обычно два-три
 * товара, поэтому видны только они, а добавляют из того, что лежит на складе.
 */
import { useState } from 'react';
import type { TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { MARKET_RESOURCES } from '../../../core/constants/market';
import { useGameStore } from '../../../features/gameStore';

export function BrokerExclusions() {
  const excluded = useGameStore((s) => s.demons.brokerExcludeFromAutoSell);
  const toggle = useGameStore((s) => s.toggleBrokerAutoSell);
  const [adding, setAdding] = useState<TradeResourceType[] | null>(null);
  const [everything, setEverything] = useState(false);

  const kept = MARKET_RESOURCES.filter((r) => excluded[r]);
  // Список на добавление собираем при открытии: запас меняется каждый шаг, и кнопки прыгали бы под пальцем.
  const open = () => {
    const { resources } = useGameStore.getState();
    setEverything(false);
    setAdding(MARKET_RESOURCES.filter((r) => resources[r].amount.gte(1)));
  };
  const offered = (everything ? MARKET_RESOURCES : adding ?? []).filter((r) => !excluded[r]);

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-content-muted">Не продавать:</span>
        {kept.length === 0 && <span className="text-content-secondary">продаётся всё</span>}
        {kept.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => toggle(r)}
            aria-label={`Снова продавать: ${TRADE_LABEL[r]}`}
            className="hud-touch rounded-md border border-edge-strong px-2 py-1 text-content-primary hover:border-danger"
          >
            {TRADE_LABEL[r]} ✕
          </button>
        ))}
        <button
          type="button"
          aria-expanded={adding !== null}
          onClick={() => (adding ? setAdding(null) : open())}
          className="btn hud-touch px-2 text-xs"
        >
          {adding ? 'Готово' : 'Добавить'}
        </button>
      </div>
      {adding && (
        <div className="flex flex-wrap gap-1.5 rounded-md border border-edge p-1.5">
          {offered.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => toggle(r)}
              className="hud-touch rounded-md border border-edge px-2 py-1 text-content-secondary hover:border-edge-strong"
            >
              {TRADE_LABEL[r]}
            </button>
          ))}
          {!everything && (
            <button type="button" onClick={() => setEverything(true)} className="btn btn-ghost hud-touch px-2 text-xs">
              {offered.length > 0 ? 'Которых нет на складе' : 'Склад пуст — показать все товары'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
