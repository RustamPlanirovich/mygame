import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useUiStore } from '../../features/uiStore';
import { formatNumber } from '../../core/math/format.ts';
import { TechTreePanel } from './TechTreePanel';
import { RepeatableResearchList } from './RepeatableResearchList';
import { GameIcon } from '../ui/icons';

/*
 * Своего заголовка «Исследования» у панели нет: его уже показывает шапка боковой панели
 * (SidePanel), и второй, крупнее первого, сдвигал дерево на полэкрана вниз.
 */
export function ResearchPanel() {
  const [activeTab, setActiveTab] = useState<'upgrades' | 'repeatable'>('upgrades');
  const blueprints = useGameStore((s) => s.meta.blueprints);
  // Ссылка в закрытое ядро открывала общее меню (bigplan 71).
  const coreOpen = useSectionOpen('demons');
  const researchPoints = useGameStore((s) => s.currency.researchPoints);
  const openIcarus = useUiStore((s) => s.openIcarus);
  const showRepeatable = useGameStore((s) => s.ascension?.unlocks?.infiniteResearch || false);

  const tab = (id: 'upgrades' | 'repeatable', icon: string, label: string, disabled = false) => {
    const active = activeTab === id;
    return (
      <button
        type="button"
        aria-pressed={active}
        disabled={disabled}
        title={disabled ? 'Разблокируется после первого Вознесения' : undefined}
        onClick={() => !disabled && setActiveTab(id)}
        className={`hud-tab flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border text-xs font-bold uppercase tracking-wide transition-colors ${
          active
            ? 'border-azure-400/70 bg-azure-400/15 text-info'
            : disabled
              ? 'border-edge text-content-faint'
              : 'border-edge text-content-muted hover:border-azure-400/40 hover:text-content-secondary'
        }`}
      >
        <GameIcon icon={disabled ? 'lock' : icon} size={14} />
        {label}
      </button>
    );
  };

  return (
    <div className="hud-research space-y-3 p-3">
      <div className="flex gap-2">
        {tab('upgrades', 'research', 'Базовые')}
        {tab('repeatable', 'all_inclusive', 'Повторяемые', !showRepeatable)}
      </div>

      <div className="flex items-center justify-between text-2xs text-content-faint">
        <span>
          Очки: <span className="font-mono tabular-nums text-info">{formatNumber(researchPoints)} RP</span>
        </span>
        <span>
          Чертежи: <span className="font-mono tabular-nums text-content-secondary">{formatNumber(blueprints)}</span>
        </span>
      </div>

      {activeTab === 'upgrades' ? (
        <>
          <TechTreePanel />

          {/*
            Апгрейды ядра и производственная матрица переехали в «Ядро ИКАРа» → «Производство»
            (Scens/17, §4.5): здесь остаётся дерево технологий, за которым сюда и приходят.
          */}
          {coreOpen && (
            <button
              type="button"
              className="flex w-full items-center gap-1.5 rounded-md border border-edge px-2.5 py-2 text-left text-2xs text-content-muted transition-colors hover:border-azure-400/40 hover:text-content-secondary"
              onClick={() => openIcarus('production')}
            >
              <GameIcon icon="⚙️" /> Апгрейды ядра и матрица: ИКАР → Производство ▸
            </button>
          )}

          <div className="space-y-0.5 text-2xs text-content-faint">
            <div>Технологии разблокируют новые здания и ресурсы. Изучайте их за очки исследований (RP).</div>
            <div>
              <GameIcon icon="💡" /> Тратятся только очки: ресурсы и кредиты остаются на базе.
            </div>
          </div>
        </>
      ) : showRepeatable ? (
        <RepeatableResearchList />
      ) : (
        <div className="space-y-3 p-8 text-center">
          <div className="text-4xl">
            <GameIcon icon="🔒" />
          </div>
          <p className="font-semibold text-content-secondary">Повторяемые исследования</p>
          <p className="text-sm text-content-muted">Разблокируются после первого Вознесения</p>
        </div>
      )}
    </div>
  );
}
