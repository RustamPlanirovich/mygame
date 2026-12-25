/**
 * ВКЛАДКА «УЛУЧШЕНИЯ» (bigplan 73): сначала то, на что хватает очков. Порядок и группы — core/systems/prestigeShop.ts.
 *
 * Пока вкладка открыта, карточки не переезжают (bigplan 77): вернуть потраченные QP нельзя, а после пересортировки
 * второе нажатие по тому же месту покупало другое улучшение. По той же причине у карточки всегда одна высота
 * строки под названием, а «×2» не появляется над списком посреди покупок.
 *
 * Подробности карточка раскрывает на месте: окно поверх панели закрывало остальной список, и сравнить два
 * улучшения можно было только по памяти.
 */
import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../../features/gameStore';
import { ENDING_COUNT, GAME_ENDINGS, achievedEndingIds } from '../../../core/constants/megastructures';
import { PRESTIGE_UPGRADES, getTotalPrestigeBonuses, getUpgradeEffect, prestigeLevelsFor } from '../../../core/constants/prestige';
import type { PrestigeUpgradeId } from '../../../core/gameTypes';
import { plural } from '../../../core/i18n/plural';
import { formatPoints } from '../../../core/systems/confirmTexts';
import {
  BUY_STEPS,
  keepShopLayout,
  prestigeEffectLines,
  prestigeShop,
  shopAdvice,
  shopHeadline,
  shopLayout,
  stepLevels,
  type BuyStep,
  type EffectLine,
  type ShopItem,
} from '../../../core/systems/prestigeShop';
import { givesStartBonus, isRunEmpty } from '../../../core/systems/runStart';
import { Fold, Segmented, Switch } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { useClickGuard } from '../../../hooks/useClickGuard';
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

const levelsText = (n: number): string => `${formatPoints(n)} ${plural(n, 'уровень', 'уровня', 'уровней')}`;

function BuyButton({ item, levels, cost, onBuy }: { item: ShopItem; levels: number; cost: number; onBuy: () => void }) {
  const [guarded, guard] = useClickGuard();
  if (item.group === 'maxed') return <span className="shrink-0 text-[0.75rem] font-semibold text-accent">Куплено</span>;
  if (item.group === 'affordable') {
    return (
      <button type="button" className="btn hud-touch shrink-0" disabled={guarded} onClick={guard(onBuy)}>
        {cost === 0 ? 'Забрать' : levels > 1 ? `+${levelsText(levels)} за ${formatPoints(cost)} QP` : `Купить за ${formatPoints(cost)} QP`}
      </button>
    );
  }
  // Не серая кнопка, а строка: полупрозрачное «не хватает 6» на ней читалось хуже всего остального.
  return (
    <span className="shrink-0 text-[0.75rem] font-semibold text-content-muted">
      {item.group === 'saving' ? `не хватает ${formatPoints(item.missing)} QP` : 'закрыто'}
    </span>
  );
}

function UpgradeCard({
  item,
  advised,
  levels,
  cost,
  startNote,
  fastMode,
  onBuy,
}: {
  item: ShopItem;
  /** С него советуют начать. */
  advised: boolean;
  /** Сколько уровней купит кнопка и за сколько. */
  levels: number;
  cost: number;
  startNote: string | null;
  /** Переключатель «×2» — в карточке, пока его нет над списком. */
  fastMode: React.ReactNode;
  onBuy: () => void;
}) {
  const upgrade = PRESTIGE_UPGRADES[item.id];
  const maxed = item.group === 'maxed';
  const now = prestigeEffectLines(getUpgradeEffect(item.id, item.level));
  const step = Math.max(1, levels);
  const next = maxed ? [] : prestigeEffectLines(getUpgradeEffect(item.id, item.level + step));
  const ending = upgrade.endingId ? GAME_ENDINGS[upgrade.endingId]?.name : undefined;
  const detailed = now.length > 0 || next.length > 0 || Boolean(upgrade.effects.special);
  // Строка стоит всегда: появись она вместе с «не хватает», карточки ниже съехали бы под рукой.
  const status = [
    item.level > 0
      ? `уровень ${formatPoints(item.level)}${upgrade.maxLevel ? ` из ${upgrade.maxLevel}` : ''}`
      : upgrade.maxLevel === 1
        ? 'один уровень'
        : upgrade.maxLevel > 0
          ? `уровней: ${upgrade.maxLevel}`
          : 'без предела',
    (item.group === 'saving' || item.group === 'locked') && `цена ${formatPoints(item.cost)} QP`,
  ].filter(Boolean).join(' · ');

  return (
    <article className={`rounded border p-2.5 ${item.group === 'affordable' ? 'border-accent/40' : 'border-edge'}`}>
      <div className="flex min-h-10 items-start justify-between gap-2 max-md:min-h-11">
        <div className="min-w-0">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-content-primary">
            <GameIcon icon={upgrade.icon} size={16} className="shrink-0" />
            <span className="min-w-0">{upgrade.name}</span>
          </h4>
          <p className="text-[0.75rem] text-content-muted">{status}</p>
        </div>
        <BuyButton item={item} levels={levels} cost={cost} onBuy={onBuy} />
      </div>
      {/* Удваивающим всё остальное показать нечего — там только описание. */}
      {!detailed && (
        <p className="mt-1 text-[0.75rem] leading-snug text-content-secondary">
          <IconText>{upgrade.description}</IconText>
        </p>
      )}
      {/* Раскрывается само описание: отдельная строка «Точные числа» под каждым добавляла карточке треть высоты. */}
      {detailed && <details className="group mt-1 text-[0.75rem] leading-snug text-content-secondary">
        <summary className="text-summary cursor-pointer list-none [&::-webkit-details-marker]:hidden">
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
              <p className="text-content-muted">
                {step > 1 ? `После ${levelsText(step)}` : item.level > 0 ? 'После следующего уровня' : 'После покупки'}
              </p>
              <Effects lines={next} />
            </div>
          )}
          {upgrade.effects.special && <p>{upgrade.effects.special}</p>}
        </div>
      </details>}
      {item.opens.length > 0 && (
        <p className="mt-1 text-[0.75rem] leading-snug text-content-muted">
          {advised && <b className="text-info">Советуем первым. </b>}
          Откроет: {item.opens.map((name) => `«${name}»`).join(', ')}
        </p>
      )}
      {item.needs.length > 0 && !maxed && (
        <p className="mt-1 text-[0.75rem] text-warning">Сначала: {item.needs.map((name) => `«${name}»`).join(', ')}</p>
      )}
      {item.group === 'ending' && ending && (
        <p className="mt-1 text-[0.75rem] text-warning">
          Награда за концовку <PlaceLink target={{ to: 'megastructures', tab: 'endings' }}>«{ending}»</PlaceLink>
        </p>
      )}
      {startNote && <p className="mt-1 text-[0.75rem] text-warning">{startNote}</p>}
      {fastMode}
    </article>
  );
}

function FastMode() {
  const on = useGameStore((s) => s.prestige.fastModeEnabled);
  const toggle = useGameStore((s) => s.toggleFastMode);
  return (
    <Switch checked={on} onChange={toggle} hint={on ? undefined : 'Сейчас база работает с обычной скоростью'}>
      Производство ×2
    </Switch>
  );
}

export function UpgradesTab() {
  const prestige = useGameStore((s) => s.prestige);
  const endings = useGameStore(useShallow(achievedEndingIds));
  const buy = useGameStore((s) => s.buyPrestigeUpgrade);
  // Стартовый бонус на пустом забеге приходит сразу, на начатом ждёт следующего — и карточка говорит об этом
  // до покупки (bigplan 71).
  const runEmpty = useGameStore(isRunEmpty);
  const shop = useMemo(() => prestigeShop(prestige, endings), [prestige, endings]);
  const bonuses = useMemo(() => prestigeEffectLines(getTotalPrestigeBonuses(prestige)), [prestige]);
  const [step, setStep] = useState<BuyStep>(1);
  const [held, setHeld] = useState(() => shopLayout(shop));
  // Раскладка меняется только дополнением в конец: см. keepShopLayout.
  const layout = keepShopLayout(held, shop);
  if (layout !== held) setHeld(layout);
  const hasFast = (prestige.upgrades.quantum_fast_mode ?? 0) > 0;
  const [fastOnTop] = useState(hasFast);
  // Выбор «сколько за раз» — если очков хватает хоть где-то на два уровня. Решено при открытии: исчезни он после
  // покупки, весь список прыгнул бы вверх.
  const [bulk] = useState(() => shop.some((item) => item.group === 'affordable' && prestigeLevelsFor(item.id, prestige, 2).levels > 1));
  const advice = shopAdvice(shop);

  const startNote = (id: PrestigeUpgradeId) =>
    !givesStartBonus(id)
      ? null
      : runEmpty
        ? 'Забег ещё пуст: стартовый бонус придёт сразу.'
        : 'Стартовый бонус придёт в следующем забеге: этот уже начат.';
  const cards = (ids: readonly PrestigeUpgradeId[]) =>
    ids.map((id) => {
      const item = shop.find((other) => other.id === id)!;
      const { levels, cost } = prestigeLevelsFor(id, prestige, stepLevels(step));
      return (
        <UpgradeCard
          key={id}
          item={item}
          advised={id === advice}
          levels={levels}
          cost={cost}
          startNote={item.group === 'maxed' ? null : startNote(id)}
          fastMode={id === 'quantum_fast_mode' && hasFast && !fastOnTop && <FastMode />}
          onBuy={() => buy(id, stepLevels(step))}
        />
      );
    });
  // Колонки — по ширине панели, а не окна (аудит 12.2026, п. 185).
  const list = (items: JSX.Element[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">{items}</div>
  );
  const folded = (ids: readonly PrestigeUpgradeId[], title: string) =>
    ids.length > 0 && (
      <Fold title={title} note={String(ids.length)}>
        {list(cards(ids))}
      </Fold>
    );
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-content-primary max-md:min-h-10">
          {shopHeadline(prestige.availableQuantumPoints, shop)}
        </p>
        {bulk && (
          <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-content-secondary">
            Уровней за раз
            <Segmented items={BUY_STEPS} value={step} onChange={setStep} label="Сколько уровней покупать за раз" />
          </div>
        )}
      </div>
      {fastOnTop && hasFast && <FastMode />}
      {list(cards(layout.front))}
      {folded(layout.locked, 'Откроются после других улучшений')}
      {folded(layout.ending, 'Награды за концовки')}
      {folded(layout.maxed, 'Куплены до предела')}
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
