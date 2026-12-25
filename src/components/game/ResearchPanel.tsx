/**
 * «ИССЛЕДОВАНИЯ» (bigplan 73): очки и их приход, дерево технологий, а после вознесения — вкладка повторяемых.
 *
 * Своего заголовка у панели нет: его уже показывает шапка боковой панели (SidePanel), и второй, крупнее первого,
 * сдвигал дерево на полэкрана вниз.
 */
import { useGameStore } from '../../features/gameStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useUiStore, type ResearchTabId } from '../../features/uiStore';
import { formatNumber, D } from '../../core/math/format';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { Tabs } from '../ui';
import { GuildBoostLine } from './GuildBoostLine';
import { PlaceLink } from './PlaceLink';
import { TechTreePanel } from './TechTreePanel';
import { RepeatableResearchList } from './RepeatableResearchList';

const TABS: { id: ResearchTabId; label: string }[] = [
  { id: 'tree', label: 'Технологии' },
  { id: 'repeatable', label: 'Повторяемые' },
];

/** Здание, которое даёт очки: его называем, когда они не прибывают. */
const RESEARCH_SOURCE = 'research_center_mk1';

export function ResearchPanel() {
  const tab = useUiStore((s) => s.researchTab);
  const setTab = useUiStore((s) => s.setResearchTab);
  const repeatable = useGameStore((s) => s.ascension?.unlocks?.infiniteResearch || false);
  // После вознесения вкладка может закрыться, а запомнена она с прошлого раза.
  const shown = repeatable ? tab : 'tree';

  return (
    <div className="hud-research space-y-3 p-2.5">
      {repeatable && <Tabs items={TABS} value={shown} onChange={setTab} />}
      {shown === 'tree' ? (
        <>
          <Points />
          <TechTreePanel />
          <Footer repeatable={repeatable} />
        </>
      ) : (
        <RepeatableResearchList />
      )}
    </div>
  );
}

function Points() {
  useNowTicker(1000);
  const { currency, buildings } = useGameStore.getState();
  const perSecond = baseOutputMeter.research;
  const source = buildings.find((b) => b.id === RESEARCH_SOURCE);
  return (
    <p className="text-[0.75rem] leading-snug text-content-secondary">
      <span className="text-sm font-semibold tabular-nums text-content-primary">Очки {formatNumber(currency.researchPoints)}</span>{' '}
      {perSecond > 0 ? (
        <span className="font-mono tabular-nums text-accent">+{formatNumber(D(perSecond))}/с</span>
      ) : (
        <span className="text-warning">
          не прибывают
          {source && (
            <>
              {' '}
              · их даёт <PlaceLink target={{ to: 'building', buildingId: source.id }}>«{source.name}»</PlaceLink>
            </>
          )}
        </span>
      )}
      {perSecond > 0 && <GuildBoostLine kind="research" />}
      <span className="block">Технологии берут только очки исследований (ОИ): ресурсы и кредиты остаются на базе.</span>
    </p>
  );
}

function Footer({ repeatable }: { repeatable: boolean }) {
  // Это чертежи производственной матрицы ядра, а не «Чертежи» из «Престижа»; считаются штуками, не «0.00».
  const blueprints = useGameStore((s) => Math.floor(s.meta.blueprints.toNumber()));
  // Закрытый раздел новичку не называем: искать его негде.
  const coreOpen = useSectionOpen('demons');
  const prestigeOpen = useSectionOpen('prestige');
  return (
    <div className="space-y-1 text-[0.75rem] leading-snug text-content-secondary">
      {coreOpen && (
        <p>
          Деталей матрицы ядра: {blueprints}. Тратятся в{' '}
          <PlaceLink target={{ to: 'icarus', tab: 'production' }}>«Ядро ИКАРа» → «Производство»</PlaceLink>.
        </p>
      )}
      {prestigeOpen && !repeatable && (
        <p>
          Повторяемые исследования откроет <PlaceLink target={{ to: 'prestige', tab: 'ascension' }}>первое вознесение</PlaceLink>.
        </p>
      )}
    </div>
  );
}
