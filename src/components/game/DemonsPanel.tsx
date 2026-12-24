import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { formatNumber } from '../../core/math/format.ts';
import { formatDuration } from '../../core/gameTypes.analytics';
import type { DemonId } from '../../core/gameTypes';
import { MARKET_RESOURCES } from '../../core/constants/market';
import { DEMON_DEFS } from '../../core/constants/progression';
import { isDemonUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { demonMasteryProgress } from '../../core/systems/demonMastery';
import { TRADE_LABEL } from '../../core/constants/labels';
import { GameIcon, IconText } from '../ui/icons';

/*
 * Порядок ручной, а не по Object.keys: сверху три демона с одной только арендой (их можно
 * держать включёнными постоянно), ниже — со сдельной оплатой, где счёт растёт вместе с
 * пользой. Так список читается как «дешёвые → дорогие», а не как история коммитов.
 */
const ORDER: DemonId[] = [
  'smart_broker',
  'overclocker',
  'oracle',
  'supplier',
  'scrubber',
  'geologist',
  'archivist',
  'night_shift',
];

export function DemonsPanel() {
  const demons = useGameStore((s) => s.demons);
  const prestigeCount = useGameStore(selectChapterPrestige);
  const buildings = useGameStore((s) => s.buildings);
  const toggleDemon = useGameStore((s) => s.toggleDemon);
  const rentNow = useGameStore((s) => s.energyDemonRent);
  // Подпрограммы открываются мастерством (Scens/19, этап 5): счётчики ручных действий в stats.
  const stats = useGameStore((s) => s.stats);
  const anyActive = ORDER.some((id) => demons.active[id]);

  // Здания нет в каталоге (правка админа убрала его) — совета нет, а не сырой id в подписи.
  const oracleHint = useMemo(() => {
    if (!demons.oracleRecommendationId || demons.oracleRecommendationRoiSeconds == null) return null;
    const b = buildings.find((x) => x.id === demons.oracleRecommendationId);
    if (!b) return null;
    return { name: b.name, roi: Math.max(1, Math.ceil(demons.oracleRecommendationRoiSeconds)) };
  }, [demons.oracleRecommendationId, demons.oracleRecommendationRoiSeconds, buildings]);

  return (
    <div className="p-3 border-b border-cyber-gray">
      {/* Без своего заголовка: «Ядро ИКАРа» и вкладка «Автоматика» уже сказали, что здесь (bigplan 73). */}
      <div className="mb-2 text-[11px] text-content-secondary">
        Работают за вас, пока хватает энергии.{' '}
        {rentNow.gt(0) ? (
          <>
            Сейчас уходит <span className="font-mono text-content-primary">{formatNumber(rentNow)}</span>
            <GameIcon icon="⚡" />/с.
          </>
        ) : anyActive ? (
          <span className="text-danger">Сейчас энергии на аренду нет — включённые стоят.</span>
        ) : (
          'Пока все выключены.'
        )}
      </div>

      <div className="space-y-1.5">
        {/* Smart-Broker и Снабженец торгуют на бирже — до её главы их нет (Scens/16, §1.3). */}
        {ORDER.filter((id) => isDemonUnlocked(id, prestigeCount)).map((id) => {
          const def = DEMON_DEFS[id];
          const active = Boolean(demons.active[id]);
          const paid = Boolean(demons.rentPaid?.[id]);
          const effective = active && paid;
          const mastery = demonMasteryProgress(id, stats);

          /*
           * Не освоена — карточка «откроется после…» с прогрессом, а не серая кнопка без
           * объяснения: игрок видит, что именно сделать руками, и это же — обучение системе.
           */
          if (!mastery.done && !active) {
            return (
              <div key={id} className="cyber-panel p-2 opacity-70">
                <div className="flex items-center gap-1.5">
                  <div className="text-sm text-cyber-gray-light font-semibold truncate">{def.name}</div>
                  <span className="text-[9px] px-1 py-0.5 rounded bg-cyber-dark border border-cyber-gray text-cyber-text-dim shrink-0">
                    <GameIcon icon="🔒" /> {mastery.have}/{mastery.need}
                  </span>
                </div>
                <div className="text-[10px] text-cyber-text-dim mt-0.5">
                  <IconText>{def.description}</IconText>
                </div>
                <div className="text-[10px] text-cyber-yellow/80 mt-0.5">
                  Откроется после: {mastery.label}
                </div>
              </div>
            );
          }

          return (
            <div key={id} className={`cyber-panel p-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:border-cyber-blue transition-colors ${active ? (paid ? 'border-cyber-green' : 'border-cyber-red') : ''}`}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-sm text-cyber-blue font-semibold truncate">{def.name}</div>
                  {active && (
                    <span className={`shrink-0 text-[10px] ${effective ? 'text-accent' : 'text-danger'}`}>
                      {effective ? 'работает' : 'стоит: не хватает энергии'}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-cyber-text-dim mt-0.5">
                  <IconText>{def.description}</IconText>
                </div>
                {/*
                  Совет Аналитика — в его же карточке (bigplan 56). Раньше он печатался мелкой
                  строкой под всем списком, и игрок, включивший подпрограмму, не находил, где она
                  что-то показывает.
                */}
                {id === 'oracle' && effective && (
                  <div className="text-[11px] mt-1 px-1.5 py-1 rounded border border-cyber-green/40 bg-cyber-green/10">
                    {oracleHint ? (
                      <>
                        <GameIcon icon="🔮" /> Строить: <span className="text-cyber-text font-semibold">{oracleHint.name}</span>
                        {/* Не «окупится»: в первой главе продукцию некому продать, и кредитов за неё не придёт (bigplan 71). */}
                        <span className="text-cyber-text-dim"> · вернёт свою цену продукцией за {formatDuration(oracleHint.roi)}</span>
                      </>
                    ) : (
                      <span className="text-cyber-text-dim">
                        <GameIcon icon="🔮" /> Советовать нечего: у доступных зданий выпуск дешевле сырья или им уже полон склад
                      </span>
                    )}
                  </div>
                )}
                {def.variableCost && (
                  <div className="text-[10px] text-cyber-yellow/80 mt-0.5">
                    <GameIcon icon="🧾" /> сдельно: <IconText>{def.variableCost}</IconText>
                  </div>
                )}
                <div className="text-[10px] text-cyber-text-dim mt-0.5">
                  аренда {formatNumber(def.energyPerSecond)}<GameIcon icon="⚡" />/с
                </div>
                {id === 'smart_broker' && active && <BrokerSettings />}
              </div>

              <button
                className="cyber-button text-[11px] py-1.5 px-3 w-full sm:w-auto sm:min-w-[100px] shrink-0"
                onClick={() => toggleDemon(id)}
              >
                {active ? 'Выключить' : 'Включить'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="text-[10px] text-cyber-text-dim mt-2">
        <GameIcon icon="💡" /> Аренда списывается с накопителя каждую секунду, пока подпрограмма включена. При
        полном накопителе генераторы сразу доливают списанное, поэтому запас на складе может не
        меняться — сама аренда видна в энергобалансе вверху. Не хватило <GameIcon icon="⚡" /> — подпрограмма в эту
        секунду не работает.
      </div>
    </div>
  );
}

/** Что Брокеру не продавать. В его карточке: под восемью подпрограммами эту настройку не находили (bigplan 73). */
function BrokerSettings() {
  const excluded = useGameStore((s) => s.demons.brokerExcludeFromAutoSell);
  const toggle = useGameStore((s) => s.toggleBrokerAutoSell);
  const kept = MARKET_RESOURCES.filter((res) => excluded[res]);
  return (
    <details className="mt-1.5">
      <summary className="cursor-pointer text-[11px] text-info">
        {kept.length > 0
          ? `Не продаёт: ${kept.map((res) => TRADE_LABEL[res]).join(', ')}`
          : 'Выбрать, что не продавать'}
      </summary>
      <div className="cyber-scrollbar mt-1.5 grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
        {MARKET_RESOURCES.map((res) => (
          <button
            key={res}
            type="button"
            aria-pressed={!excluded[res]}
            onClick={() => toggle(res)}
            className={`rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${
              excluded[res] ? 'border-edge text-content-faint' : 'border-accent/50 bg-accent/10 text-accent'
            }`}
          >
            {TRADE_LABEL[res]}
            <span className="block text-[10px] opacity-80">{excluded[res] ? 'не продавать' : 'продаёт'}</span>
          </button>
        ))}
      </div>
    </details>
  );
}
