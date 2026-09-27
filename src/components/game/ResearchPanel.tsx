import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { formatNumber } from '../../core/math/format.ts';
import { Microscope } from 'lucide-react';
import { TechTreePanel } from './TechTreePanel';
import { RepeatableResearchList } from './RepeatableResearchList';
import { GameIcon } from '../ui/icons';

export function ResearchPanel() {
  const [activeTab, setActiveTab] = useState<'upgrades' | 'repeatable'>('upgrades');
  const meta = useGameStore((s) => s.meta);
  const openIcarus = useUiStore((s) => s.openIcarus);
  const ascension = useGameStore((s) => s.ascension);
  
  const showRepeatable = ascension?.unlocks?.infiniteResearch || false;

  return (
    <div className="p-3 border-b border-cyber-gray">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg text-cyber-green uppercase tracking-wide flex items-center gap-1.5">
          <Microscope size={16} className="text-cyber-green" />
          <span>Исследования</span>
        </h2>
        <div className="text-[10px] text-cyber-text-dim">Чертежи: <span className="text-cyber-text">{formatNumber(meta.blueprints)}</span></div>
      </div>

      {/* Вкладки */}
      <div className="flex gap-1.5 mb-3">
        <button
          className={`px-3 py-1.5 rounded text-[11px] font-semibold transition-colors ${
            activeTab === 'upgrades'
              ? 'bg-cyber-blue/20 text-cyber-blue border border-cyber-blue'
              : 'bg-gray-800/50 text-gray-400 hover:text-gray-300'
          }`}
          onClick={() => setActiveTab('upgrades')}
        >
          <GameIcon icon="🔬" /> Базовые
        </button>
        
        <button
          className={`px-3 py-1.5 rounded text-[11px] font-semibold transition-colors ${
            activeTab === 'repeatable'
              ? 'bg-cyan-600/20 text-cyan-400 border border-cyan-400'
              : showRepeatable
              ? 'bg-gray-800/50 text-gray-400 hover:text-gray-300'
              : 'bg-gray-900/50 text-gray-600 cursor-not-allowed'
          }`}
          onClick={() => showRepeatable && setActiveTab('repeatable')}
          disabled={!showRepeatable}
          title={!showRepeatable ? 'Разблокируется после первого Вознесения' : ''}
        >
          <GameIcon icon="♾️" /> Повторяемые {!showRepeatable && '🔒'}
        </button>
      </div>

      {/* Содержимое вкладок */}
      {activeTab === 'upgrades' ? (
        <div>
          {/* Tech Tree */}
          <div className="mb-3">
            <TechTreePanel />
          </div>

      {/*
        Апгрейды ядра и производственная матрица переехали в «Ядро ИКАРа» → «Производство»
        (Scens/17, §4.5): здесь остаётся дерево технологий, за которым сюда и приходят.
      */}
      <button
        type="button"
        className="w-full rounded border border-cyber-gray/40 px-2 py-1.5 text-left text-[10px] text-cyber-text-dim hover:text-cyber-text"
        onClick={() => openIcarus('production')}
      >
        <GameIcon icon="⚙️" /> Апгрейды ядра и матрица: ИКАР → Производство ▸
      </button>

      <div className="text-[10px] text-cyber-text-dim mt-2">
        <GameIcon icon="💡" /> Исследования списывают ресурсы с базы.
      </div>
        </div>
      ) : (
        // Вкладка повторяемых исследований
        showRepeatable ? (
          <RepeatableResearchList />
        ) : (
          <div className="p-8 text-center space-y-3">
            <div className="text-4xl"><GameIcon icon="🔒" /></div>
            <p className="text-gray-300 font-semibold">Повторяемые Исследования</p>
            <p className="text-gray-400 text-sm">
              Разблокируются после первого Вознесения
            </p>
          </div>
        )
      )}
    </div>
  );
}
