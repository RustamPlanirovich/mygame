/**
 * Вкладка «Цепочки»: кто что производит на поле, кто потребляет и хватает ли.
 *
 * Числа — из core/systems/productionGraph.ts: по клеткам поля и итогам тика. Раньше вкладка
 * считала «потребление» как 1% цены постройки зданий каталога и показывала «Энергия 40%,
 * дефицит» при полном накопителе (пункт 5 от Rustam).
 */

import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import type { GameState } from '../../core/gameTypes';
import { energyByBuilding } from '../../core/systems/energyBalance';
import { applyLiveData, buildFieldGraph, type LiveInput } from '../../core/systems/productionGraph';
import { isDepositExhausted, requiredDepositForBuilding } from '../../core/systems/deposits';
import {
  analyzeProductionChains,
  formatBalance,
  formatPerSecond,
  getChainStatus,
  getEfficiencyColor,
  getRelatedResources,
  isOverflowing,
  nodeVerdict,
  type ChainPath,
  type FlowSource,
  type GraphNode,
  type ProductionGraph,
  type StockInfo,
  type SuggestionTone,
  type VerdictTone,
} from '../../utils/productionChainHelpers';
import { ArrowRight, AlertTriangle, CheckCircle, TrendingUp, Activity } from 'lucide-react';
import { resourceLabel } from '../../core/i18n/label';
import { D, formatNumber } from '../../core/math/format';
import { GameIcon, IconText } from '../ui/icons';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../core/tuning/colorParams';

// ============================================================================
// ДАННЫЕ ИЗ СТОРА
// ============================================================================

/*
 * Как часто сверять расчёт со складом. Тик идёт 20 раз в секунду, и прежняя подписка на
 * `state.resources` перестраивала весь граф и перерисовывала вкладку на каждом тике.
 * Цифрам склада на этой вкладке хватает раза в секунду.
 */
const LIVE_REFRESH_MS = 1000;

interface LiveSnapshot {
  live: LiveInput;
  /** Эффективность энергосети 0..1: на неё тик умножает выпуск всех зданий. */
  energyEfficiency: number;
  /**
   * Клетки с выработанной жилой одной строкой. Строка, а не набор: useMemo сравнивает по
   * значению, и граф поля пересчитывается, только когда жила действительно кончилась.
   */
  exhaustedKey: string;
}

function readLive(s: GameState): LiveSnapshot {
  const exhausted: string[] = [];
  const reserves = s.grid.depositReserves;
  if (reserves) {
    for (const key in s.grid.tiles) {
      if (requiredDepositForBuilding(s.grid.tiles[key]) && isDepositExhausted(reserves, key)) {
        exhausted.push(key);
      }
    }
  }
  exhausted.sort();
  return {
    live: {
      resources: s.resources,
      energyProduction: s.energyProduction,
      energyConsumption: s.energyConsumption,
      // Поле новое: состояние, собранное в обход начального (старые тесты, частичный set), его
      // не несёт, а падение вкладки из-за витринного числа хуже, чем ноль аренды на секунду.
      energyDemonRent: s.energyDemonRent ?? D(0),
      energyOther: s.energyOther ?? D(0),
      energyRows: energyByBuilding(s.grid.tiles, s.energyFlow?.tiles ?? {}, s.buildings),
    },
    energyEfficiency: s.energyEfficiency,
    exhaustedKey: exhausted.join(';'),
  };
}

/** Снимок быстро меняющейся части стора раз в LIVE_REFRESH_MS — без подписки на каждый тик. */
function useLiveSnapshot(): LiveSnapshot {
  const [snapshot, setSnapshot] = useState(() => readLive(useGameStore.getState()));
  useEffect(() => {
    const id = setInterval(() => setSnapshot(readLive(useGameStore.getState())), LIVE_REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  return snapshot;
}

/** Граф поля + сверка со складом. Поле — по ссылкам структуры, сверка — раз в секунду. */
function useProductionGraph(): { graph: ProductionGraph; energyEfficiency: number } {
  // Эти ссылки меняются при постройке, сносе, улучшении, смене режима — не на каждом тике.
  const tiles = useGameStore((s) => s.grid.tiles);
  const tileLevels = useGameStore((s) => s.grid.tileLevels);
  const tileEvolutionLevels = useGameStore((s) => s.grid.tileEvolutionLevels);
  const tileSettings = useGameStore((s) => s.grid.tileSettings);
  const tileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const tileJobs = useGameStore((s) => s.grid.tileJobs);
  const deposits = useGameStore((s) => s.grid.deposits);
  // Размер поля — для зоны энергосети: здание за её краем в тике не работает вовсе.
  const width = useGameStore((s) => s.grid.width);
  const height = useGameStore((s) => s.grid.height);
  // Каталог после тика несёт proximityMultiplier; его ссылка стабильна, пока не менялось поле.
  const buildings = useGameStore((s) => s.buildings);

  const snapshot = useLiveSnapshot();
  const { exhaustedKey } = snapshot;

  const field = useMemo(
    () =>
      buildFieldGraph({
        tiles,
        buildings,
        tileLevels,
        tileEvolutionLevels,
        tileSettings,
        tileDisabled,
        tileJobs,
        deposits,
        exhaustedTiles: new Set(exhaustedKey ? exhaustedKey.split(';') : []),
        width,
        height,
      }),
    [
      tiles,
      buildings,
      tileLevels,
      tileEvolutionLevels,
      tileSettings,
      tileDisabled,
      tileJobs,
      deposits,
      exhaustedKey,
      width,
      height,
    ],
  );

  const graph = useMemo(() => applyLiveData(field, snapshot.live), [field, snapshot.live]);
  return { graph, energyEfficiency: snapshot.energyEfficiency };
}

// ============================================================================
// ОФОРМЛЕНИЕ
// ============================================================================

/*
 * Эффективность узла = min(1, производство / потребление) — то есть какую долю потребности
 * закрывает производство. Само число «60%» ни о чём не говорит, поэтому рядом с ним везде
 * идёт словесная расшифровка: без неё вкладка читалась как набор процентов без единицы.
 */
function efficiencyHint(efficiency: number, hasConsumption: boolean): string {
  if (!hasConsumption) return 'Никто не потребляет — весь объём идёт на склад';
  if (efficiency >= 0.99) return 'Производства хватает всем потребителям';
  return `Потребителям достаётся только ${(efficiency * 100).toFixed(0)}% от нужного объёма`;
}

/*
 * Тона — ссылки на палитру интерфейса (CSS-переменные), а не hex: цвета правит администратор
 * (core/tuning/colorParams.ts), и правка перекрашивает открытую вкладку без перерисовки.
 * Каждый прежний литерал совпадал со ступенью шкалы, поэтому своих параметров у тонов нет.
 */
const TONE_BAD = cssColor(UI_EXTRA.danger_light);
const TONE_CRITICAL = cssColor(UI_COLOR.rose[400]);
const TONE_WARN = cssColor(UI_COLOR.amber[300]);
const TONE_GOOD = cssColor(UI_COLOR.mint[300]);
const TONE_INFO = cssColor(UI_COLOR.azure[300]);
const TONE_MUTED = cssColor(UI_COLOR.ink[400]);

const VERDICT_COLOR: Record<VerdictTone, string> = {
  bad: TONE_BAD,
  warn: TONE_WARN,
  good: TONE_GOOD,
  info: TONE_INFO,
  muted: TONE_MUTED,
};

const SUGGESTION_STYLE: Record<SuggestionTone, { icon: string; color: string }> = {
  critical: { icon: 'warning', color: TONE_CRITICAL },
  warning: { icon: 'warning', color: TONE_WARN },
  info: { icon: 'bulb', color: TONE_INFO },
  ok: { icon: 'check', color: TONE_GOOD },
};

/** «Авто-Майнер v1 ×4»: у служебных строк (аренда, бонусы) клеток нет — и счётчика тоже. */
function flowTitle(row: Pick<FlowSource, 'label' | 'tiles'>): string {
  return row.tiles > 0 ? `${row.label} ×${row.tiles}` : row.label;
}

/**
 * Порядок узлов: энергия первой — от неё зависит выпуск всех зданий; дальше худшее покрытие
 * первым, чтобы дефициты не терялись внизу длинного списка.
 */
function sortNodes(nodes: GraphNode[]): GraphNode[] {
  return nodes.sort((a, b) => {
    if (a.resource === 'energy') return -1;
    if (b.resource === 'energy') return 1;
    return a.efficiency - b.efficiency || resourceLabel(a.resource).localeCompare(resourceLabel(b.resource), 'ru');
  });
}

// ============================================================================
// ВКЛАДКА
// ============================================================================

export const ProductionChainVisualizer = () => {
  const { graph, energyEfficiency } = useProductionGraph();
  const analysis = useMemo(() => analyzeProductionChains(graph), [graph]);
  const { chains, bottlenecks, suggestions, efficiency } = analysis;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-cyber-text flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyber-accent" />
          Цепочки Производства
        </h3>
        <div
          className="flex items-center gap-2"
          title="Средняя доля закрытой потребности по всем потребляемым ресурсам: 100% — ни один потребитель не голодает"
        >
          <span className="text-xs text-cyber-text-dim">Потребность закрыта на:</span>
          <span className="text-sm font-bold" style={{ color: getEfficiencyColor(efficiency) }}>
            {(efficiency * 100).toFixed(0)}%
          </span>
        </div>
      </div>

      {/* Как читать эту вкладку: без пояснения проценты и «+1.2/с» ни о чём не говорят */}
      <div className="p-3 rounded bg-cyber-bg-dark border border-cyber-border text-[11px] text-cyber-text-dim space-y-1">
        <div className="text-cyber-blue font-medium">Как читать</div>
        <div>
          <span className="text-cyber-text">Расчёт</span> — по зданиям на поле: паспортная ставка ×
          уровень клетки × режим работы. Выключенные и строящиеся клетки не считаются. Энергия —
          ровно как в верхней строке, вместе с арендой подпрограмм.
        </div>
        <div>
          <span className="text-cyber-text">Процент</span> — какая доля потребности закрыта
          производством. 100% — хватает всем, 50% — потребители работают вполсилы.
        </div>
        <div>
          <span className="text-cyber-text">Факт</span> — как реально менялся склад за последнюю
          секунду. Он расходится с расчётом, когда потребители простаивают или вмешиваются рынок,
          контракты и бонусы.
        </div>
        <div>
          <span className="text-cyber-text">Узкое место</span> — ресурс, которого потребителям
          достаётся меньше 80% нужного: он тормозит всё, что из него делается.
        </div>
      </div>

      {/* Suggestions */}
      {suggestions.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-bold text-cyber-blue"><GameIcon icon="💡" /> Рекомендации</h4>
          <div className="space-y-2">
            {suggestions.map((suggestion, i) => {
              const style = SUGGESTION_STYLE[suggestion.tone];
              return (
                <div
                  key={i}
                  className="p-3 rounded bg-cyber-bg-dark border border-cyber-border text-xs text-cyber-text flex gap-2"
                >
                  <span className="shrink-0" style={{ color: style.color }}>
                    <GameIcon icon={style.icon} size={14} />
                  </span>
                  <span>{suggestion.text}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottlenecks */}
      {bottlenecks.length > 0 && (
        <div className="p-3 rounded bg-red-900/20 border border-red-500/30">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <h4 className="text-sm font-bold text-red-400">Узкие места</h4>
          </div>
          <div className="flex flex-wrap gap-2">
            {bottlenecks.map((resource) => {
              const node = graph.get(resource);
              return (
                <div
                  key={resource}
                  className="px-2 py-1 rounded bg-red-800/30 border border-red-500/50 text-xs"
                  title={node ? efficiencyHint(node.efficiency, node.consumption.gt(0)) : undefined}
                >
                  <span className="text-red-300 font-medium">{resourceLabel(resource)}</span>
                  {node && <span className="ml-2 text-red-400">{(node.efficiency * 100).toFixed(0)}%</span>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Production Chains */}
      {chains.length > 0 ? (
        <div className="space-y-3">
          <h4 className="text-sm font-bold text-cyber-blue"><GameIcon icon="🔗" /> Активные цепочки</h4>
          {chains.map((chain, i) => (
            <ProductionChainCard key={i} chain={chain} status={getChainStatus(chain)} />
          ))}
        </div>
      ) : (
        <div className="p-4 rounded bg-cyber-bg-dark border border-cyber-border text-center">
          <p className="text-sm text-cyber-text-dim">Пока нет активных цепочек производства</p>
          <p className="text-xs text-cyber-text-dim mt-1">
            Цепочка появится, когда на поле будет здание, перерабатывающее добытое сырьё
          </p>
        </div>
      )}

      {/* Баланс по ресурсам. Раньше называлось «График ресурсов», хотя графика здесь нет —
          это список ресурсов с производством, потреблением и остатком. */}
      <div className="space-y-2">
        <h4 className="text-sm font-bold text-cyber-blue"><GameIcon icon="📊" /> Баланс по ресурсам</h4>
        <ResourceGraph graph={graph} energyEfficiency={energyEfficiency} />
      </div>
    </div>
  );
};

// Карточка цепочки производства
const ProductionChainCard = ({ chain, status }: { chain: ChainPath; status: { label: string; color: string } }) => {
  return (
    <div className="p-3 rounded bg-cyber-bg-dark border border-cyber-border">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-cyber-text">{resourceLabel(chain.startResource)}</span>
          <ArrowRight className="w-4 h-4 text-cyber-text-dim" />
          <span className="text-sm font-medium text-cyber-text">{resourceLabel(chain.endResource)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="text-xs px-2 py-0.5 rounded font-medium"
            style={{
              backgroundColor: `${status.color}20`,
              color: status.color,
              border: `1px solid ${status.color}50`,
            }}
          >
            <IconText>{status.label}</IconText>
          </span>
        </div>
      </div>

      {/* Chain nodes */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2">
        {chain.nodes.map((node, i) => (
          <div key={i} className="flex items-center gap-2 shrink-0">
            <div
              className="px-2 py-1 rounded text-xs border"
              style={{
                backgroundColor: `${getEfficiencyColor(node.efficiency)}20`,
                borderColor: `${getEfficiencyColor(node.efficiency)}50`,
              }}
              title={`${resourceLabel(node.resource)}: ${efficiencyHint(node.efficiency, node.consumption.gt(0))}`}
            >
              <div className="font-medium" style={{ color: getEfficiencyColor(node.efficiency) }}>
                {resourceLabel(node.resource)}
              </div>
              <div className="text-[10px] text-cyber-text-dim mt-0.5">
                {/* Раньше здесь было просто «+1.2/с» без указания, что это остаток. */}
                остаток {formatBalance(node.balance)}
              </div>
            </div>
            {i < chain.nodes.length - 1 && <ArrowRight className="w-3 h-3 text-cyber-text-dim" />}
          </div>
        ))}
      </div>

      {/* Bottleneck warning */}
      {chain.bottleneck && (
        <div className="mt-2 p-2 rounded bg-red-900/20 border border-red-500/30 flex items-center gap-2">
          <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
          <span className="text-xs text-red-300">
            Узкое место: <span className="font-medium">{resourceLabel(chain.bottleneck)}</span>
            {' '}— он ограничивает всю цепочку
          </span>
        </div>
      )}
    </div>
  );
};

// Список ресурсов с балансом
const ResourceGraph = ({ graph, energyEfficiency }: { graph: ProductionGraph; energyEfficiency: number }) => {
  const sortedNodes = useMemo(
    () => sortNodes(Array.from(graph.values()).filter((node) => node.production.gt(0) || node.consumption.gt(0))),
    [graph],
  );

  if (sortedNodes.length === 0) {
    return (
      <div className="p-3 rounded bg-cyber-bg-dark border border-cyber-border text-center text-xs text-cyber-text-dim">
        На поле пока нет работающих зданий
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {sortedNodes.map((node) => (
        <ResourceNode key={node.resource} node={node} graph={graph} energyEfficiency={energyEfficiency} />
      ))}
    </div>
  );
};

/** Строка «кто производит / кто потребляет»: здания с числом клеток и их вкладом. */
const FlowList = ({ title, rows, sign, icon }: { title: string; rows: FlowSource[]; sign: '+' | '−'; icon: 'up' | 'down' }) => {
  if (rows.length === 0) return null;
  return (
    <div className="text-[10px] text-cyber-text-dim">
      {icon === 'up' ? <TrendingUp className="w-3 h-3 inline mr-1" /> : <Activity className="w-3 h-3 inline mr-1" />}
      <span>{title}: </span>
      {rows.map((row, i) => (
        <span key={row.key}>
          {i > 0 && ', '}
          <span className="text-cyber-text">{flowTitle(row)}</span>{' '}
          <span className={sign === '+' ? 'text-green-400' : 'text-red-400'}>
            {sign}
            {formatPerSecond(row.rate)}
          </span>
        </span>
      ))}
    </div>
  );
};

/** Склад и фактическая динамика — рядом с расчётом, чтобы расхождение было видно глазами. */
const StockLine = ({ stock, overflow }: { stock: StockInfo; overflow: boolean }) => {
  const actualColor = stock.actual.gt(0) ? TONE_GOOD : stock.actual.lt(0) ? TONE_CRITICAL : TONE_MUTED;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
      <span className="text-cyber-text-dim">
        Склад:{' '}
        <span className="text-cyber-text font-mono">
          {formatNumber(stock.amount)}
          {stock.max.gt(0) && ` / ${formatNumber(stock.max)}`}
        </span>
      </span>
      <span
        className="text-cyber-text-dim"
        title="Как реально менялся склад базы за последнюю секунду. Учитывает простои, рынок, контракты и бонусы, которых нет в расчёте."
      >
        факт: <span className="font-mono" style={{ color: actualColor }}>{formatBalance(stock.actual)}</span>
      </span>
      {overflow && (
        <span className="px-1.5 py-0.5 rounded bg-amber-900/30 border border-amber-500/40 text-amber-300">
          склад полон — излишек теряется
        </span>
      )}
    </div>
  );
};

// Узел ресурса
const ResourceNode = ({
  node,
  graph,
  energyEfficiency,
}: {
  node: GraphNode;
  graph: ProductionGraph;
  energyEfficiency: number;
}) => {
  const related = useMemo(() => getRelatedResources(node.resource, graph), [node.resource, graph]);
  const isEnergy = node.resource === 'energy';
  const efficiencyColor = getEfficiencyColor(node.efficiency);
  const hasConsumption = node.consumption.gt(0);
  const verdict = nodeVerdict(node);
  const balanced = verdict.tone === 'good';

  return (
    <div className="p-3 rounded bg-cyber-bg-darker border border-cyber-border">
      {/* Resource Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-cyber-text">{resourceLabel(node.resource)}</span>
          {balanced && (
            <span title="Производство совпадает с потреблением">
              <CheckCircle className="w-4 h-4 text-green-400" />
            </span>
          )}
        </div>
        <div
          className="text-xs font-bold px-2 py-0.5 rounded"
          style={{ backgroundColor: `${efficiencyColor}20`, color: efficiencyColor }}
          title={efficiencyHint(node.efficiency, hasConsumption)}
        >
          {(node.efficiency * 100).toFixed(0)}%
        </div>
      </div>

      {/* Словесный вывод: главное, чего не хватало — что именно делать с этими числами */}
      <div className="mb-2 text-[11px]" style={{ color: VERDICT_COLOR[verdict.tone] }}>
        {verdict.text}
      </div>

      {/*
        * Эффективность сети — не то же, что покрытие узла: дефицит покрывается накопителем,
        * пока в нём что-то есть, и сеть режет выпуск только когда запас кончился. Когда режет —
        * это главное, что игрок должен узнать на этой вкладке.
        */}
      {isEnergy && energyEfficiency < 0.995 && (
        <div className="mb-2 text-[11px] text-red-400">
          Сеть работает на {(energyEfficiency * 100).toFixed(0)}%: выпуск всех зданий урезан.
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-cyber-text-dim">Производство</div>
          <div className="text-green-400 font-medium">+{formatPerSecond(node.production)}</div>
        </div>
        <div>
          <div className="text-cyber-text-dim">Потребление</div>
          <div className="text-red-400 font-medium">−{formatPerSecond(node.consumption)}</div>
        </div>
        <div>
          <div className="text-cyber-text-dim">Остаток</div>
          <div className="font-medium" style={{ color: node.balance.gte(0) ? TONE_GOOD : TONE_CRITICAL }}>
            {formatBalance(node.balance)}
          </div>
        </div>
      </div>

      {node.stock && <StockLine stock={node.stock} overflow={isOverflowing(node)} />}

      {/* Здания: «Авто-Майнер v1 ×4 +2.40/с» вместо «производят: 1» без названий. */}
      <div className="mt-2 pt-2 border-t border-cyber-border/50 space-y-1">
        <FlowList title={isEnergy ? 'Источники' : 'Производят'} rows={node.producers} sign="+" icon="up" />
        {/* У энергии «куда идёт» — это здания, а не ресурсы: она не материал. */}
        <FlowList title={isEnergy ? 'Куда идёт' : 'Потребляют'} rows={node.consumers} sign="−" icon="down" />
        {node.unpowered.length > 0 && (
          <div
            className="text-[10px] text-amber-300"
            title="Здание за пределами зоны энергосети не работает вовсе: поставьте рядом генератор или подстанцию"
          >
            <AlertTriangle className="w-3 h-3 inline mr-1" />
            Вне энергосети, стоят: {node.unpowered.map(flowTitle).join(', ')}
          </div>
        )}
        {/* У энергии outputs пуст по построению (getRelatedResources), inputs — топливо станций. */}
        {(related.inputs.length > 0 || related.outputs.length > 0) && (
          <div className="flex gap-4 text-[10px]">
            {related.inputs.length > 0 && (
              <div>
                <span className="text-cyber-text-dim">Из чего делается: </span>
                <span className="text-cyber-accent">{related.inputs.map(resourceLabel).join(', ')}</span>
              </div>
            )}
            {related.outputs.length > 0 && (
              <div>
                <span className="text-cyber-text-dim">Куда идёт: </span>
                <span className="text-cyber-green">{related.outputs.map(resourceLabel).join(', ')}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
