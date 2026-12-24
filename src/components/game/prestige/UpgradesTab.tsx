/**
 * ВКЛАДКА «УЛУЧШЕНИЯ» (bigplan 73): сначала то, на что хватает очков. Порядок и группы — core/systems/prestigeShop.ts.
 *
 * Подробности карточка раскрывает на месте: окно поверх панели закрывало остальной список, и сравнить два
 * улучшения можно было только по памяти.
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../../features/gameStore';
import { ENDING_COUNT, GAME_ENDINGS, achievedEndingIds } from '../../../core/constants/megastructures';
import { PRESTIGE_UPGRADES, getTotalPrestigeBonuses, getUpgradeEffect } from '../../../core/constants/prestige';
import type { PrestigeUpgradeId } from '../../../core/gameTypes';
import { formatPoints } from '../../../core/systems/confirmTexts';
import {
  prestigeEffectLines,
  prestigeShop,
  shopHeadline,
  type EffectLine,
  type ShopGroup,
  type ShopItem,
} from '../../../core/systems/prestigeShop';
import { givesStartBonus, isRunEmpty } from '../../../core/systems/runStart';
import { ActionButton, Fold } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';

function Effects({ lines }: { lines: EffectLine[] }) {
  return (
    <ul className="space-y-0.5">
      {lines.map(({ icon, text }) => (
        <li key={text} className="flex items-center gap-1.5">
          <GameIcon icon={icon} size={13} className="shrink-0 text-content-muted" />
          {text}
        </li>
      ))}
    </ul>
  );
}

function BuyButton({ item, onBuy }: { item: ShopItem; onBuy: () => void }) {
  if (item.group === 'maxed') return <span className="shrink-0 text-[0.75rem] font-semibold text-accent">Куплено</span>;
  if (item.group === 'affordable') {
    return (
      <ActionButton tone="primary" className="shrink-0" onClick={onBuy}>
        {item.cost === 0 ? 'Забрать' : `Купить за ${formatPoints(item.cost)} QP`}
      </ActionButton>
    );
  }
  // Не серая кнопка, а строка: полупрозрачное «не хватает 6» на ней читалось хуже всего остального.
  return (
    <span className="shrink-0 text-[0.75rem] font-semibold text-content-muted">
      {item.group === 'saving' ? `не хватает ${formatPoints(item.missing)} QP` : 'закрыто'}
    </span>
  );
}

function UpgradeCard({ item, startNote, onBuy }: { item: ShopItem; startNote: string | null; onBuy: () => void }) {
  const upgrade = PRESTIGE_UPGRADES[item.id];
  const now = prestigeEffectLines(getUpgradeEffect(item.id, item.level));
  const next = item.group === 'maxed' ? [] : prestigeEffectLines(getUpgradeEffect(item.id, item.level + 1));
  const ending = upgrade.endingId ? GAME_ENDINGS[upgrade.endingId]?.name : undefined;
  const detailed = now.length > 0 || next.length > 0 || Boolean(upgrade.effects.special);
  // Цена стоит в кнопке; строкой — только когда кнопки нет.
  const status = [
    item.level > 0 && `уровень ${item.level}${upgrade.maxLevel ? ` из ${upgrade.maxLevel}` : ''}`,
    (item.group === 'saving' || item.group === 'locked') && `${item.level > 0 ? 'следующий ' : ''}${formatPoints(item.cost)} QP`,
  ].filter(Boolean).join(' · ');

  return (
    <article className={`rounded border p-2.5 ${item.group === 'affordable' ? 'border-accent/40' : 'border-edge'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-content-primary">
            <GameIcon icon={upgrade.icon} size={16} className="shrink-0" />
            <span className="min-w-0">{upgrade.name}</span>
          </h4>
          {status && <p className="text-[0.75rem] text-content-muted">{status}</p>}
        </div>
        <BuyButton item={item} onBuy={onBuy} />
      </div>
      {/* Удваивающим всё остальное показать нечего — там только описание. */}
      {!detailed && (
        <p className="mt-1 text-[0.75rem] leading-snug text-content-secondary">
          <IconText>{upgrade.description}</IconText>
        </p>
      )}
      {/* Раскрывается само описание: отдельная строка «Точные числа» под каждым добавляла карточке треть высоты. */}
      {detailed && <details className="group mt-1 text-[0.75rem] leading-snug text-content-secondary">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <IconText>{upgrade.description}</IconText>{' '}
          <span className="whitespace-nowrap text-info group-open:hidden">числа ▾</span>
          <span className="hidden whitespace-nowrap text-info group-open:inline">скрыть ▴</span>
        </summary>
        <div className="mt-1.5 space-y-2 border-t border-edge pt-1.5">
          {now.length > 0 && (
            <div>
              <p className="text-content-muted">Сейчас</p>
              <Effects lines={now} />
            </div>
          )}
          {next.length > 0 && (
            <div>
              <p className="text-content-muted">{item.level > 0 ? 'После следующего уровня' : 'После покупки'}</p>
              <Effects lines={next} />
            </div>
          )}
          {upgrade.effects.special && <p>{upgrade.effects.special}</p>}
          {upgrade.maxLevel > 1 && <p className="text-content-muted">Уровней всего: {upgrade.maxLevel}.</p>}
        </div>
      </details>}
      {item.needs.length > 0 && item.group !== 'maxed' && (
        <p className="mt-1 text-[0.75rem] text-warning">Сначала: {item.needs.map((name) => `«${name}»`).join(', ')}</p>
      )}
      {item.group === 'ending' && ending && (
        <p className="mt-1 text-[0.75rem] text-warning">
          Награда за концовку <PlaceLink target={{ to: 'megastructures', tab: 'endings' }}>«{ending}»</PlaceLink>
        </p>
      )}
      {startNote && <p className="mt-1 text-[0.75rem] text-warning">{startNote}</p>}
    </article>
  );
}

export function UpgradesTab() {
  const prestige = useGameStore((s) => s.prestige);
  const endings = useGameStore(useShallow(achievedEndingIds));
  const buy = useGameStore((s) => s.buyPrestigeUpgrade);
  const toggleFastMode = useGameStore((s) => s.toggleFastMode);
  // Стартовый бонус на пустом забеге приходит сразу, на начатом ждёт следующего — и карточка говорит об этом
  // до покупки (bigplan 71).
  const runEmpty = useGameStore(isRunEmpty);
  const shop = useMemo(() => prestigeShop(prestige, endings), [prestige, endings]);
  const bonuses = useMemo(() => prestigeEffectLines(getTotalPrestigeBonuses(prestige)), [prestige]);

  const startNote = (id: PrestigeUpgradeId) =>
    !givesStartBonus(id)
      ? null
      : runEmpty
        ? 'Забег ещё пуст: стартовый бонус придёт сразу.'
        : 'Стартовый бонус придёт в следующем забеге: этот уже начат.';
  const cards = (group: ShopGroup) =>
    shop
      .filter((item) => item.group === group)
      .map((item) => (
        <UpgradeCard
          key={item.id}
          item={item}
          startNote={group === 'maxed' ? null : startNote(item.id)}
          onBuy={() => buy(item.id)}
        />
      ));
  // Колонки — по ширине панели, а не окна (аудит 12.2026, п. 185).
  const list = (items: JSX.Element[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">{items}</div>
  );
  const folded = (group: ShopGroup, title: string) => {
    const items = cards(group);
    return items.length > 0 ? (
      <Fold title={title} note={String(items.length)}>
        {list(items)}
      </Fold>
    ) : null;
  };

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-content-primary">{shopHeadline(prestige.availableQuantumPoints, shop)}</p>
      {(prestige.upgrades.quantum_fast_mode ?? 0) > 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={prestige.fastModeEnabled}
          className="btn btn-block hud-touch"
          onClick={toggleFastMode}
        >
          Производство ×2: {prestige.fastModeEnabled ? 'включено' : 'выключено'}
        </button>
      )}
      {list([...cards('affordable'), ...cards('saving')])}
      {folded('locked', 'Откроются после других улучшений')}
      {folded('ending', 'Награды за концовки')}
      {folded('maxed', 'Куплены до предела')}
      <Fold title="Что улучшения уже дают" note={bonuses.length === 0 ? 'пока ничего' : undefined}>
        <div className="space-y-2 text-[0.75rem] text-content-secondary">
          {bonuses.length > 0 ? <Effects lines={bonuses} /> : <p>Купите первое — и прибавка появится здесь.</p>}
          <p className="text-content-muted">
            Заработано за всё время: {formatPoints(prestige.lifetimeQuantumPoints)} QP. Престижей: {prestige.prestigeCount}.
            {endings.length > 0 && ` Концовок: ${endings.length} из ${ENDING_COUNT}.`}
          </p>
        </div>
      </Fold>
    </div>
  );
}
