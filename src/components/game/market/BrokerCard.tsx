/**
 * Автопродажа на «Рынке» — Брокер ИКАРа (bigplan 73).
 *
 * На «Рынке» о ней не было ни слова: игрок продавал руду руками, а подпрограмма, которая делает это сама, ждала в
 * «Ядре ИКАРа» под замком с условием. Здесь — включить, что не продавать и сколько это принесло. В «Ядре» Брокер
 * остаётся среди остальных подпрограмм.
 *
 * Без игрока Брокер не продаёт — товар ложится на склад (bigplan 77). Об этом говорит карточка: на автопродажу
 * рассчитывали, уходя на ночь.
 */
import { useEffect, useState } from 'react';
import { DEMON_DEFS } from '../../../core/constants/progression';
import { isDemonUnlocked, selectChapterPrestige } from '../../../core/constants/chapters';
import { plural } from '../../../core/i18n/plural';
import { formatNumber } from '../../../core/math/format';
import { BROKER_KEEP_SHARE, baseBrokerMeter, brokerSales } from '../../../core/systems/broker';
import { demonMasteryProgress } from '../../../core/systems/demonMastery';
import { pieces } from '../../../core/systems/spotDeal';
import { useGameStore } from '../../../features/gameStore';
import { GameIcon } from '../../ui/icons';
import { BrokerExclusions } from './BrokerExclusions';

const KEEP = `${Math.round(BROKER_KEEP_SHARE.toNumber() * 100)} %`;

/** Счётчик живёт вне стора, поэтому читаем его по часам. */
function useBrokerSales() {
  const [sales, setSales] = useState(() => brokerSales(baseBrokerMeter));
  useEffect(() => {
    const timer = setInterval(() => setSales(brokerSales(baseBrokerMeter)), 1000);
    return () => clearInterval(timer);
  }, []);
  return sales;
}

export function BrokerIncome() {
  const { credits, energy, minutes } = useBrokerSales();
  const period = minutes >= 60 ? 'За час' : `За ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}`;
  if (credits.lte(0) && energy.lte(0)) {
    // Выручка появляется со следующим шагом игры, а «продавать нечего» при десяти полных складах — неправда.
    if (minutes === 1) return <p className="text-xs text-content-muted">Только что включён — выручка появится здесь.</p>;
    return <p className="text-xs text-content-muted">Пока продавать нечего: выше {KEEP} склада ничего не лежит.</p>;
  }
  return (
    <p className="text-xs text-content-muted">
      {period}: {credits.gt(0) && <span className="font-mono text-accent">+{formatNumber(credits)} ₡</span>}
      {energy.gt(0) && (
        <>
          {credits.gt(0) && ' и '}
          <span className="font-mono text-accent">+{formatNumber(energy)}</span> <GameIcon icon="⚡" />
        </>
      )}
    </p>
  );
}

export function BrokerCard() {
  const unlocked = useGameStore((s) => isDemonUnlocked('smart_broker', selectChapterPrestige(s)));
  const active = useGameStore((s) => Boolean(s.demons.active.smart_broker));
  const paid = useGameStore((s) => Boolean(s.demons.rentPaid?.smart_broker));
  const sold = useGameStore((s) => demonMasteryProgress('smart_broker', s.stats).have);
  const toggleDemon = useGameStore((s) => s.toggleDemon);
  if (!unlocked) return null;

  const { need, done } = demonMasteryProgress('smart_broker', useGameStore.getState().stats);
  const rent = pieces(DEMON_DEFS.smart_broker.energyPerSecond);
  const locked = !done && !active;

  return (
    <section className="space-y-1.5 rounded-md border border-edge p-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 text-sm font-semibold text-content-primary">
          Автопродажа: Брокер{' '}
          <span className={active ? (paid ? 'text-accent' : 'text-danger') : 'text-content-muted'}>
            {active ? (paid ? 'работает' : 'стоит') : 'выключен'}
          </span>
        </div>
        {!locked && (
          <button type="button" className={`btn hud-touch text-xs ${active ? '' : 'btn-primary'}`} onClick={() => toggleDemon('smart_broker')}>
            {active ? 'Выключить' : 'Включить'}
          </button>
        )}
      </div>
      {locked ? (
        <p className="text-xs text-content-muted">
          Откроется после трёх ручных продаж: {Math.min(sold, need)} из {need}. Будет сам продавать всё, что выше {KEEP} склада.
        </p>
      ) : (
        <>
          <p className="text-xs text-content-muted">
            Продаёт всё, что выше {KEEP} склада: сначала за <GameIcon icon="⚡" />, при полном накопителе — за ₡. Аренда — {rent}{' '}
            <GameIcon icon="⚡" />/с. Работает, только пока игра открыта: без вас товар ложится на склад.
          </p>
          {active && !paid && (
            <p className="text-xs text-warning">
              На аренду не хватает <GameIcon icon="⚡" /> — сейчас ничего не продаётся.
            </p>
          )}
          {active && <BrokerIncome />}
          <BrokerExclusions />
        </>
      )}
    </section>
  );
}
