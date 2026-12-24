/**
 * КВАНТОВЫЕ ЧЕРТЕЖИ (Scens/18, §6) — вкладка «Престижа». Каталог и дерево посылали сюда «в панель „Престиж“»,
 * а чертежи лежали в самом её низу, под сорока улучшениями (bigplan 73).
 *
 * Показываются только чертежи открытых глав: чертёж из будущей главы — вопрос без ответа, как и запертый
 * раздел. Купленное и «уже есть по улике» рисуются одинаково: игроку всё равно, откуда у него чертёж.
 */
import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { selectChapterPrestige } from '../../../core/constants/chapters';
import {
  availableBlueprints,
  blueprintPurchaseBlock,
  isBlueprintOwned,
  type QuantumBlueprint,
} from '../../../core/constants/blueprints';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { ActionButton, EmptyState, Fold } from '../../ui';
import { IconText } from '../../ui/icons';

export function BlueprintsTab() {
  const chapterPrestige = useGameStore(selectChapterPrestige);
  const prestige = useGameStore((s) => s.prestige);
  const tiles = useGameStore((s) => s.grid.tiles);
  const technologies = useGameStore((s) => s.research.technologies);
  const buildings = useGameStore((s) => s.buildings);
  const buyBlueprint = useGameStore((s) => s.buyBlueprint);

  const rows = useMemo(() => {
    const state = useGameStore.getState();
    return availableBlueprints(chapterPrestige)
      .map((bp) => ({ bp, owned: isBlueprintOwned(bp, state), block: blueprintPurchaseBlock(bp, state, chapterPrestige) }))
      .sort((a, b) => a.bp.cost - b.bp.cost);
    // tiles и technologies — улики владения; prestige — покупки и очки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterPrestige, prestige, tiles, technologies]);

  const nameOf = (bp: QuantumBlueprint) =>
    [
      ...(bp.buildings ?? []).map((id) => buildings.find((b) => b.id === id)?.name ?? '—'),
      ...(bp.technologies ?? []).map((id) => TECHNOLOGIES[id]?.name ?? '—'),
    ].join(', ');
  const owned = rows.filter((row) => row.owned);
  const forSale = rows.filter((row) => !row.owned);

  if (rows.length === 0) {
    return <EmptyState title="Чертежей в этой главе нет" hint="Новые придут вместе со следующими главами." />;
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold text-content-primary">У вас {formatPoints(prestige.availableQuantumPoints)} QP</p>
        <p className="mt-0.5 text-[0.75rem] text-content-muted">
          Чертёж покупают один раз, престиж он переживает. Вознесение сжигает чертежи вместе с улучшениями.
        </p>
      </div>
      {forSale.map(({ bp, block }) => (
        <article key={bp.id} className={`rounded border p-2.5 ${block === null ? 'border-accent/40' : 'border-edge'}`}>
          <div className="flex items-start justify-between gap-2">
            <h4 className="min-w-0 text-sm font-semibold text-content-primary">{bp.name}</h4>
            {block === null ? (
              <ActionButton tone="primary" className="shrink-0" onClick={() => buyBlueprint(bp.id)}>
                Купить за {formatPoints(bp.cost)} QP
              </ActionButton>
            ) : (
              <span className="shrink-0 text-[0.75rem] font-semibold text-content-muted">
                {bp.cost > prestige.availableQuantumPoints
                  ? `не хватает ${formatPoints(bp.cost - prestige.availableQuantumPoints)} QP`
                  : block}
              </span>
            )}
          </div>
          <p className="mt-1 text-[0.75rem] leading-snug text-content-secondary">
            <IconText>{bp.description}</IconText>
          </p>
          <p className="mt-1 text-[0.75rem] text-content-muted">
            {/* Хватает — цена уже на кнопке. */}
            {block !== null && `Цена ${formatPoints(bp.cost)} QP · `}Открывает: {nameOf(bp)}
          </p>
        </article>
      ))}
      {forSale.length === 0 && <p className="text-[0.75rem] text-accent">Все чертежи открытых глав уже ваши.</p>}
      {owned.length > 0 && (
        <Fold title="Уже есть" note={`${owned.length} из ${rows.length}`} defaultOpen={forSale.length === 0}>
          <ul className="space-y-1.5 text-[0.75rem]">
            {owned.map(({ bp }) => (
              <li key={bp.id}>
                <span className="text-content-primary">{bp.name}</span>
                <span className="text-content-muted"> — {nameOf(bp)}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
