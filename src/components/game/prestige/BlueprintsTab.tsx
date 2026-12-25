/**
 * КВАНТОВЫЕ ЧЕРТЕЖИ (Scens/18, §6) — вкладка «Престижа». Каталог и дерево посылали сюда «в панель „Престиж“»,
 * а чертежи лежали в самом её низу, под сорока улучшениями (bigplan 73).
 *
 * Показываются только чертежи открытых глав: чертёж из будущей главы — вопрос без ответа, как и запертый
 * раздел. Купленное и «уже есть по улике» рисуются одинаково: игроку всё равно, откуда у него чертёж.
 */
import { useMemo, useState } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { selectChapterPrestige } from '../../../core/constants/chapters';
import {
  availableBlueprints,
  blueprintPurchaseBlock,
  isBlueprintOwned,
  type QuantumBlueprint,
} from '../../../core/constants/blueprints';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { formatNumber } from '../../../core/math/format';
import { blueprintNeeds } from '../../../core/systems/blueprintNeeds';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { ActionButton, EmptyState, Fold } from '../../ui';
import { IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';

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
      .map((bp) => ({
        bp,
        owned: isBlueprintOwned(bp, state),
        block: blueprintPurchaseBlock(bp, state, chapterPrestige),
        needs: blueprintNeeds(bp, technologies),
      }))
      // Сначала те, что заработают сразу: очки за остальные вернутся только после исследований (bigplan 77).
      .sort((a, b) => Number(a.needs.length > 0) - Number(b.needs.length > 0) || a.bp.cost - b.bp.cost);
    // tiles и technologies — улики владения; prestige — покупки и очки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterPrestige, prestige, tiles, technologies]);

  const nameOf = (bp: QuantumBlueprint) =>
    [
      ...(bp.buildings ?? []).map((id) => buildings.find((b) => b.id === id)?.name ?? '—'),
      ...(bp.technologies ?? []).map((id) => TECHNOLOGIES[id]?.name ?? '—'),
    ].join(', ');
  // Купленный остаётся на своём месте, пока вкладка открыта: иначе под палец вставал бы следующий (bigplan 77).
  const [ownedBefore] = useState(() => new Set(rows.filter((row) => row.owned).map((row) => row.bp.id)));
  const [order] = useState(() => rows.map((row) => row.bp.id));
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const owned = rows.filter((row) => ownedBefore.has(row.bp.id));
  const forSale = rows.filter((row) => !ownedBefore.has(row.bp.id)).sort((a, b) => place(a.bp.id) - place(b.bp.id));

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
      {forSale.map(({ bp, block, owned: bought, needs }) => (
        <article key={bp.id} className={`rounded border p-2.5 ${block === null ? 'border-accent/40' : 'border-edge'}`}>
          <div className="flex min-h-7 items-start justify-between gap-2 max-md:min-h-11">
            <h4 className="min-w-0 text-sm font-semibold text-content-primary">{bp.name}</h4>
            {bought ? (
              <span className="shrink-0 text-[0.75rem] font-semibold text-accent">Куплен</span>
            ) : block === null ? (
              // Зелёная — только у того, что заработает сразу.
              <ActionButton tone={needs.length > 0 ? 'default' : 'primary'} className="shrink-0" onClick={() => buyBlueprint(bp.id)}>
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
            Цена {formatPoints(bp.cost)} QP · Открывает: {nameOf(bp)}
          </p>
          {needs.length > 0 && (
            <p className="mt-1 text-[0.75rem] leading-snug text-warning">
              {bp.technologies ? 'После покупки останется изучить: ' : 'Понадобится и технология: '}
              {needs.map(({ technology, left }, i) => (
                <span key={technology.id}>
                  {i > 0 && ', '}
                  <PlaceLink target={{ to: 'technology', technologyId: technology.id }}>{technology.name}</PlaceLink> —{' '}
                  {formatNumber(left)} ОИ{left > technology.cost && ' с предыдущими'}
                </span>
              ))}
            </p>
          )}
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
