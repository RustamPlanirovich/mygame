/**
 * КВАНТОВЫЕ ЧЕРТЕЖИ в панели престижа (Scens/18, §6).
 *
 * Показываются только чертежи открытых глав: чертёж из будущей главы — вопрос без ответа,
 * как и запертый раздел. Купленное и «уже есть по улике» рисуются одинаково — игроку всё
 * равно, откуда у него чертёж.
 */
import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { selectChapterPrestige } from '../../core/constants/chapters';
import {
  availableBlueprints,
  blueprintPurchaseBlock,
  isBlueprintOwned,
  type QuantumBlueprint,
} from '../../core/constants/blueprints';
import { TECHNOLOGIES } from '../../core/constants/technologies';
import { GameIcon, IconText } from '../ui/icons';

export function QuantumBlueprintsSection() {
  const chapterPrestige = useGameStore(selectChapterPrestige);
  const prestige = useGameStore((s) => s.prestige);
  const tiles = useGameStore((s) => s.grid.tiles);
  const technologies = useGameStore((s) => s.research.technologies);
  const buildings = useGameStore((s) => s.buildings);
  const buyBlueprint = useGameStore((s) => s.buyBlueprint);

  const rows = useMemo(() => {
    const state = useGameStore.getState();
    return availableBlueprints(chapterPrestige).map((bp) => ({
      bp,
      owned: isBlueprintOwned(bp, state),
      block: blueprintPurchaseBlock(bp, state, chapterPrestige),
    }));
    // tiles и technologies — улики владения; prestige — покупки и очки.
  }, [chapterPrestige, prestige, tiles, technologies]);

  const nameOf = (bp: QuantumBlueprint) => [
    ...(bp.buildings ?? []).map((id) => buildings.find((b) => b.id === id)?.name ?? '—'),
    ...(bp.technologies ?? []).map((id) => TECHNOLOGIES[id]?.name ?? '—'),
  ];

  if (rows.length === 0) return null;

  return (
    <div>
      <h3 className="text-sm font-bold text-white mb-1">Квантовые чертежи</h3>
      <p className="text-[10px] text-gray-400 mb-1.5">
        Здания и технологии внутри открытых глав. Чертёж покупается один раз и переживает престиж. При вознесении
        чертежи сгорают вместе с улучшениями престижа.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {rows.map(({ bp, owned, block }) => (
          <div
            key={bp.id}
            className={`cyber-panel p-2 flex flex-col gap-1 ${owned ? 'border-cyber-green/40' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-bold ${owned ? 'text-cyber-green' : 'text-white'}`}>
                <IconText>{owned ? '✓ ' : ''}</IconText>{bp.name}
              </span>
              <span className="text-[10px] font-mono text-cyan-400 shrink-0">{bp.cost} QP</span>
            </div>
            <div className="text-[10px] text-gray-300"><IconText>{bp.description}</IconText></div>
            <div className="text-[10px] text-gray-500">
              <GameIcon icon="🏗️" /> {nameOf(bp).join(', ')}
            </div>
            {!owned && (
              <button
                type="button"
                className="cyber-button w-full py-1 text-[10px] disabled:opacity-50"
                disabled={block !== null}
                title={block ?? 'Купить чертёж'}
                onClick={() => buyBlueprint(bp.id)}
              >
                {block ?? 'Купить чертёж'}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
