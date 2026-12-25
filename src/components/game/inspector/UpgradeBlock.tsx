/**
 * УЛУЧШЕНИЕ ЗДАНИЯ: +1, +5 и «МАКС» (bigplan 73).
 *
 * Цена стояла под кнопками одна на все, а срок «МАКС» — во всплывающей подсказке, которой на телефоне нет.
 * Теперь у каждой кнопки своя строка: до какого уровня, что станет, почём и сколько ждать; серая говорит,
 * чего не хватает и через сколько накопится. Строк всегда три: пропадающая кнопка сдвигала бы те, что ниже.
 */
import type Decimal from 'break_eternity.js';
import type { ReactNode } from 'react';
import { useGameStore } from '../../../features/gameStore';
import type { ResourceType } from '../../../core/gameTypes';
import { D, formatNumber, formatTime } from '../../../core/math/format';
import { shortageOf } from '../../../core/systems/placement';
import { shortageNote } from '../../../core/systems/priceWait';
import { MAX_BUILDING_LEVEL, planUpgrade, quoteUpgrade, type UpgradePlan } from '../../../core/systems/upgradePlan';
import { upgradePause } from '../../../core/systems/upgradePause';
import { isUpgradeUseful, USELESS_UPGRADE } from '../../../core/systems/upgradeUse';
import { PriceLine } from '../build/BuildRow';
import { PlaceLink } from '../PlaceLink';
import type { BuildingTileContext } from './model';

function UpgradeRow({
  label,
  plan,
  gives,
  primary = false,
  onClick,
}: {
  label: string;
  plan: UpgradePlan;
  /** Что здание будет давать на новом уровне. */
  gives: string | null;
  primary?: boolean;
  onClick: () => void;
}) {
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const { credits: creditCost = D(0), ...cost } = plan.price;
  const shortage = shortageOf(
    cost,
    creditCost,
    (r) => ({ held: resources[r]?.amount ?? D(0), cap: resources[r]?.max ?? D(0) }),
    credits,
  );
  const lack = shortageNote(shortage, (r) => resources[r]?.production ?? D(0));
  return (
    <div className="flex items-start gap-3 py-1">
      <button
        type="button"
        disabled={lack !== ''}
        onClick={onClick}
        aria-label={`Улучшить до уровня ${plan.level}`}
        className={`btn hud-touch w-[76px] shrink-0 px-2 py-1.5 text-sm ${primary ? 'btn-primary' : ''}`}
      >
        {label}
      </button>
      <div className="min-w-0 flex-1 text-[12px] leading-snug text-content-secondary">
        <p>
          ур. <span className="tabular-nums text-content-primary">{plan.level}</span>
          {gives && <span> → {gives}</span>}
          <span className="whitespace-nowrap text-content-muted"> · {formatTime(Math.ceil(plan.seconds))}</span>
        </p>
        <p className="text-content-muted">
          <PriceLine cost={cost} credits={creditCost} shortage={shortage} />
        </p>
        {lack && <p className="text-warning">не хватает: {lack}</p>}
      </div>
    </div>
  );
}

export function UpgradeBlock({ ctx, givesAt }: { ctx: BuildingTileContext; givesAt: (level: number) => string | null }) {
  const { building, coord, level, tileKey, platformId } = ctx;
  // Улучшение и на платформе оплачивается складом базы (аудит 12.2026, п. 49).
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const upgradeOne = useGameStore((s) => s.upgradeBuildingAt);
  const upgradeMany = useGameStore((s) => s.upgradeBuildingsAt);
  const upgradeMax = useGameStore((s) => s.maxUpgradeBuildingAt);

  const flows = useGameStore((s) => s.energyFlow.tiles);

  // Обороне, броне и подстанциям уровень ничего не даёт — цену за него не предлагаем (п. 151).
  if (!isUpgradeUseful(building)) {
    return (
      <Note>
        {USELESS_UPGRADE}
        {platformId === null && (building.combat || building.defense) && (
          <>
            {' '}
            Силу обороны поднимает <PlaceLink target={{ to: 'icarus', tab: 'defense' }}>Ядро ИКАРа</PlaceLink>
          </>
        )}
      </Note>
    );
  }
  const one = quoteUpgrade(building, level, 1);
  const five = quoteUpgrade(building, level, 5);
  if (!one || !five) return <Note>Уровень {MAX_BUILDING_LEVEL} — предельный.</Note>;

  const held = (r: ResourceType): Decimal => resources[r]?.amount ?? D(0);
  const max = planUpgrade(building, level, held, credits, MAX_BUILDING_LEVEL);
  // Простой — до нажатия: «+5» у единственного генератора оставлял станцию без тока на полминуты (bigplan 77).
  const pause = upgradePause(platformId ? {} : flows, [tileKey]);
  return (
    <div className="border-t border-edge-subtle pt-2">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 pb-0.5">
        <span className="text-sm font-semibold text-content-primary">Улучшить</span>
        <span className={`text-[12px] ${pause.blackout ? 'text-warning' : 'text-content-muted'}`}>
          {pause.blackout
            ? 'на это время станция останется без выработки'
            : `на это время здание стоит${pause.energy > 0 ? ` (−${formatNumber(pause.energy)} ⚡/с)` : ''}`}
        </span>
      </p>
      <UpgradeRow label="+1" primary plan={one} gives={givesAt(one.level)} onClick={() => upgradeOne(coord)} />
      {five.level > one.level && (
        <UpgradeRow
          label={`+${five.level - level}`}
          plan={five}
          gives={givesAt(five.level)}
          onClick={() => upgradeMany([coord], 5)}
        />
      )}
      {max ? (
        <UpgradeRow label="МАКС" plan={max} gives={givesAt(max.level)} onClick={() => upgradeMax(coord)} />
      ) : (
        <div className="flex items-start gap-3 py-1">
          <button type="button" disabled className="btn hud-touch w-[76px] shrink-0 px-2 py-1.5 text-sm">
            МАКС
          </button>
          <p className="min-w-0 flex-1 text-[12px] leading-snug text-content-muted">
            на всё, что есть: пока не хватает и на один уровень
          </p>
        </div>
      )}
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-edge-subtle pt-2 text-[12px] leading-snug text-content-muted">{children}</p>
);

