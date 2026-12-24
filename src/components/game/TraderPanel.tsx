/**
 * ВОЛЬНЫЙ ТОРГОВЕЦ (Scens/15-Новый-сценарий.md, §4).
 *
 * Раздела не существует, пока сцена знакомства не сыграна: SidePanel и QuickRail
 * фильтруют его по `npcTrader.met`. Это то же правило, что и с главами — запертое не
 * показывается серым, оно отсутствует.
 *
 * ПОЧЕМУ ЭТО НЕ ДУБЛЬ БИРЖИ
 * Биржа — общая и серверная, там сделка зависит от чужой ликвидности. Торговец мгновенен
 * и всегда на месте, но берёт наценку: если бы он был ещё и дешевле, биржа не понадобилась
 * бы никогда.
 */

import { useGameStore } from '../../features/gameStore';
import { formatNumber, D } from '../../core/math/format';
import { resourceLabel } from '../../core/i18n/label';
import {
  TRADER_BUYS,
  TRADER_BUY_DEMAND,
  TRADER_NAME,
  quoteTraderSale,
  traderBuyPrice,
} from '../../core/constants/npcTrader';
import { traderRefreshLine } from '../../core/systems/traderRefresh';
import { useNowTicker } from '../../hooks/useNowTicker';
import { GameIcon } from '../ui/icons';

export function TraderPanel() {
  const trader = useGameStore((s) => s.npcTrader);
  const buffers = useGameStore((s) => s.grid.buffers);
  const resources = useGameStore((s) => s.resources);
  const accept = useGameStore((s) => s.acceptTraderDeal);
  const sell = useGameStore((s) => s.sellToTrader);
  const now = useNowTicker(1000);

  const stockOf = (resource: string) => {
    const raw = buffers.base?.[resource as keyof typeof buffers.base];
    return raw == null ? D(0) : D(raw as string);
  };

  if (!trader.met) return null;

  const refresh = traderRefreshLine(trader, now);

  return (
    <div className="p-2">
      <div className="mb-2 rounded border border-cyber-border bg-cyber-darker p-2">
        <div className="flex items-center gap-2">
          <GameIcon icon="market" size={14} className="text-cyber-yellow" />
          <span className="text-xs text-cyber-text">{TRADER_NAME}</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-cyber-text-dim">
          {trader.firstDealDone
            ? 'Меняю то, чего под ногами не бывает, на то, чего у вас в избытке. Сталь, стекло и пластик беру и за кредиты — дешевле биржи, зато сразу. Курс мой, обид не держим.'
            : 'У меня встал добывающий модуль, а контракт горит. Меняюсь один к одному, не торгуясь.'}
        </p>
      </div>

      {trader.deals.length === 0 ? (
        <p className="px-1 text-[11px] text-cyber-text-dim">
          Предложений сейчас нет — торговец ушёл за грузом.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {trader.deals.map((deal) => {
            const stock = stockOf(deal.wants);
            const affordable = stock.gte(D(deal.wantsAmount));
            /*
             * Вторая причина отказа — склад. Сделка, которая не влезает, не принимается
             * (иначе игрок заплатил бы за груз, который тут же срежется по ёмкости), и
             * причину надо назвать: «кнопка не нажимается» без объяснения — худший вид
             * отказа.
             */
            const cap = resources[deal.gives]?.max ?? D(0);
            const fits = stockOf(deal.gives).add(D(deal.givesAmount)).lte(cap);
            return (
              <div
                key={deal.id}
                className={`rounded border p-2 ${
                  deal.tutorial ? 'border-cyber-yellow/50 bg-cyber-yellow/5' : 'border-cyber-border'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-cyber-text">
                    {formatNumber(D(deal.givesAmount))} {resourceLabel(deal.gives)}
                  </span>
                  <span className="text-[10px] text-cyber-text-dim">за</span>
                  <span className="text-[11px] text-cyber-text">
                    {formatNumber(D(deal.wantsAmount))} {resourceLabel(deal.wants)}
                  </span>
                </div>

                {deal.tutorial && (
                  <p className="mt-1 text-[10px] text-cyber-yellow">Один к одному — срочная нужда</p>
                )}

                {affordable && !fits && (
                  <p className="mt-1 text-[10px] text-cyber-red">
                    Склад {resourceLabel(deal.gives)} не вместит груз — нужен ещё один
                  </p>
                )}

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  {/* Показываем запас всегда: «почему кнопка не нажимается» не должно быть вопросом. */}
                  <span className="font-mono text-[10px] tabular-nums text-cyber-text-dim">
                    у вас: {formatNumber(stock)}
                  </span>
                  <button
                    type="button"
                    className="btn-primary btn-xs disabled:opacity-40"
                    disabled={!affordable || !fits}
                    title={
                      !affordable
                        ? `Не хватает ${resourceLabel(deal.wants)}`
                        : !fits
                          ? `Склад ${resourceLabel(deal.gives)} не вместит груз`
                          : undefined
                    }
                    onClick={() => accept(deal.id)}
                  >
                    Обменять
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {refresh && <p className="mt-1.5 px-1 text-[11px] text-cyber-text-dim">{refresh}</p>}

      {/*
        Сбыт за кредиты (Scens/17, §4.2): локальный рынок до биржи. Спрос ограничен окном
        обновления предложений — это сбыт, а не бесконечный кран кредитов.
      */}
      {trader.firstDealDone && (
        <div className="mt-3">
          <div className="mb-1 px-1 text-[10px] uppercase tracking-wider text-cyber-text-dim">
            Покупаю за кредиты
          </div>
          <div className="flex flex-col gap-1">
            {TRADER_BUYS.map((resource) => {
              const stock = stockOf(resource);
              const left = trader.demand?.[resource] ?? 0;
              const quote = quoteTraderSale(resource, stock.toNumber(), left);
              return (
                <div key={resource} className="flex items-center gap-2 rounded border border-cyber-border px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-cyber-text">
                      {resourceLabel(resource)} · {formatNumber(D(traderBuyPrice(resource)))} ₡/ед.
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-cyber-text-dim">
                      возьмёт ещё {formatNumber(D(left))} из {formatNumber(D(TRADER_BUY_DEMAND))} · у вас: {formatNumber(stock)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs shrink-0 disabled:opacity-40"
                    disabled={quote.amount <= 0}
                    title={
                      left <= 0
                        ? 'Спрос выкуплен — обновится вместе с предложениями'
                        : quote.amount <= 0
                          ? `Нет ${resourceLabel(resource)} на складе`
                          : `Продать ${formatNumber(D(quote.amount))} за ${formatNumber(D(quote.credits))} ₡`
                    }
                    onClick={() => sell(resource)}
                  >
                    {quote.amount > 0 ? `+${formatNumber(D(quote.credits))} ₡` : 'Продать'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
