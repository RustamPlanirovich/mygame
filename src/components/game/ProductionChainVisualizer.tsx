/**
 * Вкладка «Цепочки»: кто что производит на поле, кто потребляет и хватает ли.
 *
 * Числа — из core/systems/productionGraph.ts: по клеткам поля и итогам тика. Раньше вкладка
 * считала «потребление» как 1% цены постройки зданий каталога и показывала «Энергия 40%,
 * дефицит» при полном накопителе (пункт 5 от Rustam).
 *
 * Порядок — от дела к справке (bigplan 73): что мешает, строкой на причину с кнопкой; баланс ресурсов, где
 * подробности открываются нажатием; пути «сырьё → продукт» и «Как читать» свёрнуты. Раньше одно и то же
 * стояло советом, «Узким местом» и карточкой цепочки, и вкладка была высотой в восемь тысяч точек.
 */

import { useMemo } from 'react';
import { useLiveProduction } from '../../hooks/useLiveProduction';
import {
  analyzeProductionChains,
  formatBalance,
  formatPerSecond,
  getChainStatus,
  getEfficiencyColor,
  getRelatedResources,
  idleText,
  isOverflowing,
  isStuffed,
  nodeVerdict,
  type ChainPath,
  type FlowSource,
  type GraphNode,
  type ProductionGraph,
  type StockInfo,
  type VerdictTone,
} from '../../utils/productionChainHelpers';
import { ArrowRight, AlertTriangle, TrendingUp, Activity } from 'lucide-react';
import { resourceLabel } from '../../core/i18n/label';
import { formatNumber, formatPercent } from '../../core/math/format';
import { followIcarusLink } from '../../features/icarusLinks';
import { supplyLink } from '../../features/supplyLinks';
import { productionObstacles, type Obstacle } from '../../utils/productionObstacles';
import { Fold } from '../ui';
import { IconText } from '../ui/icons';
import { BaseOnlyNote } from './BaseOnlyNote';
import { GuildBoostLine } from './GuildBoostLine';
import { PlaceLink } from './PlaceLink';
import { ProductionHoldNote } from './ProductionHoldNote';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../core/tuning/colorParams';

// ============================================================================
// ОФОРМЛЕНИЕ
// ============================================================================

/*
 * Эффективность узла = min(1, производство / потребление) — то есть какую долю потребности
 * закрывает производство. Само число «60%» ни о чём не говорит, поэтому рядом с ним везде
 * идёт словесная расшифровка: без неё вкладка читалась как набор процентов без единицы.
 */
function efficiencyHint(efficiency: number, hasConsumption: boolean): string {
  if (!hasConsumption) {
    return efficiency >= 0.99
      ? 'Никто не потребляет — весь объём идёт на склад'
      : `Здания выдают ${(efficiency * 100).toFixed(0)}% своей мощности`;
  }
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

/** «Авто-Майнер v1 ×4»: у служебных строк (аренда, бонусы) клеток нет — и счётчика тоже. */
function flowTitle(row: Pick<FlowSource, 'label' | 'tiles'>): string {
  return row.tiles > 0 ? `${row.label} ×${row.tiles}` : row.label;
}

/** Полный склад — избыток, а не нехватка: в хвост списка, к тем, у кого всё в порядке. */
const coverage = (node: GraphNode): number => (isStuffed(node) ? 1 : node.efficiency);

/**
 * Порядок узлов: энергия первой — от неё зависит выпуск всех зданий; дальше худшее покрытие
 * первым, чтобы дефициты не терялись внизу длинного списка.
 */
function sortNodes(nodes: GraphNode[]): GraphNode[] {
  return nodes.sort((a, b) => {
    if (a.resource === 'energy') return -1;
    if (b.resource === 'energy') return 1;
    return coverage(a) - coverage(b) || resourceLabel(a.resource).localeCompare(resourceLabel(b.resource), 'ru');
  });
}

// ============================================================================
// ВКЛАДКА
// ============================================================================

export const ProductionChainVisualizer = () => {
  const { graph, hold, state } = useLiveProduction();
  // Доля выпуска при нехватке энергии 0..1: на неё шаг игры умножает выпуск всех зданий.
  const { energyEfficiency } = state;
  const { chains, efficiency } = useMemo(() => analyzeProductionChains(graph), [graph]);
  const obstacles = useMemo(() => productionObstacles(graph, hold), [graph, hold]);

  return (
    <div className="space-y-4 p-3">
      <BaseOnlyNote what="Производство" />
      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-cyber-text">Что мешает</h3>
          <span
            className="text-xs text-cyber-text-dim"
            title="Средняя доля закрытой потребности по всем потребляемым ресурсам: 100 % — ни один потребитель не голодает"
          >
            потребность в сырье закрыта на{' '}
            <span className="font-bold" style={{ color: getEfficiencyColor(efficiency) }}>
              {formatPercent(efficiency, 0)}
            </span>
          </span>
        </div>
        <ProductionHoldNote hold={hold} />
        {obstacles.map((obstacle) => (
          <ObstacleRow key={obstacle.key} obstacle={obstacle} />
        ))}
        {!hold && obstacles.length === 0 && (
          <p className="rounded border border-cyber-border bg-cyber-bg-dark p-3 text-xs text-cyber-text">
            Ничего: сырья, энергии и места на складах хватает.
          </p>
        )}
        <GuildBoostLine kind="production" alone className="text-xs text-cyber-text-dim" />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-cyber-text">Баланс ресурсов</h3>
        <ResourceGraph graph={graph} energyEfficiency={energyEfficiency} />
      </section>

      {chains.length > 0 && (
        <Fold title="Из чего что делается" note={chains.length}>
          <div className="space-y-2">
            {chains.map((chain) => (
              <ProductionChainCard key={`${chain.startResource}_${chain.endResource}`} chain={chain} status={getChainStatus(chain)} />
            ))}
          </div>
        </Fold>
      )}

      <Fold title="Как читать">
        <div className="space-y-1 text-xs leading-relaxed text-cyber-text-dim">
          <p>
            <span className="text-cyber-text">Расчёт</span> — по зданиям на поле: уровень, режим, бонусы и дальность от базы.
            Стоящие здания не считаются, завод без сырья — за ту долю времени, что он работает.
          </p>
          <p>
            <span className="text-cyber-text">Процент</span> — какую долю потребности закрывает производство. 50 % —
            потребители работают вполсилы.
          </p>
          <p>
            <span className="text-cyber-text">На деле</span> — как склад менялся за последнюю секунду. С расчётом расходится,
            когда здания стоят или вмешались рынок и контракты.
          </p>
        </div>
      </Fold>
    </div>
  );
};

/** Одна причина и кнопка туда, где её убирают. */
const ObstacleRow = ({ obstacle }: { obstacle: Obstacle }) => {
  const { go } = obstacle;
  const supply = go && 'supply' in go ? supplyLink(go.supply) : null;
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded border border-l-2 border-cyber-border bg-cyber-bg-dark p-2 text-xs text-cyber-text"
      style={{ borderLeftColor: obstacle.tone === 'bad' ? TONE_CRITICAL : TONE_WARN }}
    >
      <span className="min-w-[12rem] flex-1 leading-relaxed">{obstacle.text}</span>
      {go && 'target' in go && <PlaceLink target={go.target}>{go.label}</PlaceLink>}
      {supply && (
        <button type="button" className="place-link" onClick={() => followIcarusLink(supply.target)}>
          {supply.label}
          <span aria-hidden="true"> ▸</span>
        </button>
      )}
    </div>
  );
};

// Карточка цепочки производства
const ProductionChainCard = ({ chain, status }: { chain: ChainPath; status: { label: string; color: string } }) => {
  const idle = chain.nodes.map(idleText).find(Boolean);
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
              <div className="text-2xs text-cyber-text-dim mt-0.5">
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
            {idle ?? (
              <>
                Узкое место: <span className="font-medium">{resourceLabel(chain.bottleneck)}</span>
                {' '}— он ограничивает всю цепочку
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
};

// Список ресурсов с балансом
const ResourceGraph = ({ graph, energyEfficiency }: { graph: ProductionGraph; energyEfficiency: number }) => {
  const sortedNodes = useMemo(
    () => sortNodes(Array.from(graph.values()).filter((node) => node.production.gt(0) || node.consumption.gt(0) || node.held || node.starved)),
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
    <div className="rounded border border-cyber-border bg-cyber-bg-darker">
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
    <div className="text-2xs text-cyber-text-dim">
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
const StockLine = ({ stock, overflow }: { stock: StockInfo; overflow: string | null }) => {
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
        на деле: <span className="font-mono" style={{ color: actualColor }}>{formatBalance(stock.actual)}</span>
      </span>
      {overflow && (
        <span className="px-1.5 py-0.5 rounded bg-amber-900/30 border border-amber-500/40 text-amber-300">
          {overflow}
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

  const stuffed = !isEnergy && isStuffed(node);

  return (
    <details className="border-b border-cyber-border last:border-b-0">
      <summary className="cursor-pointer list-none px-3 py-2 hover:bg-cyber-bg-dark">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate font-bold text-cyber-text">{resourceLabel(node.resource)}</span>
          {stuffed ? (
            <span className="shrink-0 text-xs text-amber-300">склад полон</span>
          ) : (
            <span className="flex shrink-0 items-center gap-2 text-xs">
              <span className="font-mono" style={{ color: node.balance.gte(0) ? TONE_GOOD : TONE_CRITICAL }}>
                {formatBalance(node.balance)}
              </span>
              {hasConsumption && (
                <span className="w-11 text-right font-bold" style={{ color: efficiencyColor }} title={efficiencyHint(node.efficiency, hasConsumption)}>
                  {formatPercent(node.efficiency, 0)}
                </span>
              )}
            </span>
          )}
        </div>
      </summary>
      <div className="border-t border-cyber-border/50 px-3 py-2">
      {/* Что с этим делать, уже сказано в «Что мешает»: здесь — разбор, и только по нажатию. */}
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

      {node.stock && (
        <StockLine
          stock={node.stock}
          overflow={!isOverflowing(node) ? null : isEnergy ? 'накопитель полон — излишек теряется' : 'склад полон — производители простаивают'}
        />
      )}

      {/* Здания: «Авто-Майнер v1 ×4 +2.40/с» вместо «производят: 1» без названий. */}
      <div className="mt-2 pt-2 border-t border-cyber-border/50 space-y-1">
        <FlowList title={isEnergy ? 'Источники' : 'Производят'} rows={node.producers} sign="+" icon="up" />
        {/* У энергии «куда идёт» — это здания, а не ресурсы: она не материал. */}
        <FlowList title={isEnergy ? 'Куда идёт' : 'Потребляют'} rows={node.consumers} sign="−" icon="down" />
        {node.unpowered.length > 0 && (
          <div
            className="text-2xs text-amber-300"
            title="Здание за пределами зоны энергосети не работает вовсе: поставьте рядом генератор или подстанцию"
          >
            <AlertTriangle className="w-3 h-3 inline mr-1" />
            Вне энергосети, стоят: {node.unpowered.map(flowTitle).join(', ')}
          </div>
        )}
        {/* У энергии outputs пуст по построению (getRelatedResources), inputs — топливо станций. */}
        {(related.inputs.length > 0 || related.outputs.length > 0) && (
          <div className="flex gap-4 text-2xs">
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
    </details>
  );
};
