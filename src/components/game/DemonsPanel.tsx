import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { formatNumber } from '../../core/math/format.ts';
import { formatDuration } from '../../core/gameTypes.analytics';
import type { DemonId } from '../../core/gameTypes';
import { DEMON_DEFS } from '../../core/constants/progression';
import { isDemonUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { demonMasteryProgress } from '../../core/systems/demonMastery';
import { PlaceLink } from './PlaceLink';
import { GameIcon, IconText } from '../ui/icons';
import { NightShiftPreview } from './icarus/NightShiftPreview';
import { BrokerIncome } from './market/BrokerCard';
import { BrokerExclusions } from './market/BrokerExclusions';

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
    return { id: b.id, name: b.name, roi: Math.max(1, Math.ceil(demons.oracleRecommendationRoiSeconds)) };
  }, [demons.oracleRecommendationId, demons.oracleRecommendationRoiSeconds, buildings]);

  return (
    <div className="p-3 border-b border-edge">
      {/* Без своего заголовка: «Ядро ИКАРа» и вкладка «Автоматика» уже сказали, что здесь (bigplan 73). */}
      <div className="mb-2 text-xs text-content-secondary">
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
              <div key={id} className="cyber-panel p-2 opacity-80">
                <div className="flex items-center gap-1.5">
                  <div className="text-sm text-content-secondary font-semibold truncate">{def.name}</div>
                  <span className="text-2xs px-1 py-0.5 rounded bg-surface-1 border border-edge text-content-secondary shrink-0">
                    <GameIcon icon="🔒" /> {mastery.have}/{mastery.need}
                  </span>
                </div>
                <div className="text-xs text-content-secondary mt-0.5">
                  <IconText>{def.description}</IconText>
                </div>
                <div className="text-xs text-warning mt-0.5">
                  Откроется после: {mastery.label}
                  {mastery.have > 0 && mastery.need > 1 && ` — осталось ${mastery.need - mastery.have}`}
                </div>
              </div>
            );
          }

          return (
            <div key={id} className={`cyber-panel p-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:border-edge-strong transition-colors ${active ? (paid ? 'border-accent/60' : 'border-danger/60') : ''}`}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-sm text-content-primary font-semibold truncate">{def.name}</div>
                  {active && (
                    <span className={`shrink-0 text-2xs ${effective ? 'text-accent' : 'text-danger'}`}>
                      {!effective ? 'стоит: не хватает энергии' : id === 'night_shift' ? 'ждёт вашего ухода' : 'работает'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-content-secondary mt-0.5">
                  <IconText>{def.description}</IconText>
                </div>
                {/*
                  Совет Аналитика — в его же карточке (bigplan 56). Раньше он печатался мелкой
                  строкой под всем списком, и игрок, включивший подпрограмму, не находил, где она
                  что-то показывает.
                */}
                {id === 'oracle' && effective && (
                  <div className="text-xs mt-1 px-1.5 py-1 rounded border border-accent/40 bg-accent/10">
                    {oracleHint ? (
                      <>
                        <GameIcon icon="🔮" /> Строить:{' '}
                        <PlaceLink target={{ to: 'building', buildingId: oracleHint.id }}>{oracleHint.name}</PlaceLink>
                        {/* Не «окупится»: в первой главе продукцию некому продать, и кредитов за неё не придёт (bigplan 71). */}
                        <span className="text-content-secondary"> · вернёт свою цену продукцией за {formatDuration(oracleHint.roi)}</span>
                      </>
                    ) : (
                      <span className="text-content-secondary">
                        <GameIcon icon="🔮" /> Советовать нечего: у доступных зданий выпуск дешевле сырья или им уже полон склад
                      </span>
                    )}
                  </div>
                )}
                {/* Настройка Брокера — в его карточке, а не под всем списком; та же, что на «Рынке» (bigplan 73). */}
                {id === 'smart_broker' && active && (
                  <div className="mt-1.5 space-y-1.5">
                    <BrokerIncome />
                    <BrokerExclusions />
                  </div>
                )}
                {id === 'night_shift' && <NightShiftPreview />}
                {def.variableCost && (
                  <div className="text-xs text-warning mt-0.5">
                    <GameIcon icon="🧾" /> сдельно: <IconText>{def.variableCost}</IconText>
                  </div>
                )}
                <div className="text-xs text-content-secondary mt-0.5">
                  аренда {formatNumber(def.energyPerSecond)}<GameIcon icon="⚡" />/с
                </div>
              </div>

              <button
                className="cyber-button text-xs py-1.5 px-3 w-full sm:w-auto sm:min-w-[100px] shrink-0"
                onClick={() => toggleDemon(id)}
              >
                {active ? 'Выключить' : 'Включить'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="text-xs text-content-secondary mt-2">
        <GameIcon icon="💡" /> Аренда списывается с накопителя каждую секунду, пока подпрограмма включена. При
        полном накопителе генераторы сразу доливают списанное, поэтому запас на складе может не
        меняться — сама аренда видна в энергобалансе вверху. Не хватило <GameIcon icon="⚡" /> — подпрограмма в эту
        секунду не работает.
      </div>
    </div>
  );
}
