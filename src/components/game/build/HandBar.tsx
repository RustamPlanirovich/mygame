/**
 * ПОЛОСА «ЗДАНИЕ В РУКЕ» (bigplan 73): что ставим, почём и как бросить.
 *
 * После «Взять» каталог на телефоне уходит, а на компьютере нажатие по карте строит, — и единственным
 * напоминанием была строка в подвале каталога. Здание остаётся в руке и после постройки, поэтому цена и
 * нехватка — здесь же: вторая плавильня дороже первой, и отказ не должен быть неожиданностью.
 */
import { useMemo } from 'react';
import { X } from 'lucide-react';
import { useGameStore, calculateCost, calculateCreditCost, movePriceAt } from '../../../features/gameStore';
import { dropBuilding, movingFrom } from '../../../features/placement';
import { useUiStore } from '../../../features/uiStore';
import { getBuildingEmoji } from '../../../core/constants/buildingEmoji';
import type { Building } from '../../../core/gameTypes';
import { depositLabel } from '../../../core/i18n/label';
import { plural } from '../../../core/i18n/plural';
import { D } from '../../../core/math/format';
import { activeGridOf } from '../../../core/systems/activeGrid';
import { requiredDepositForBuilding } from '../../../core/systems/deposits';
import { freeVeins, noVeinText, veinPlaceOf } from '../../../core/systems/freeVeins';
import { shortageOf } from '../../../core/systems/placement';
import { shortageNote } from '../../../core/systems/priceWait';
import { GameIcon } from '../../ui/icons';
import { PriceLine } from './BuildRow';

export function HandBar({ building }: { building: Building }) {
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  // Переставляют стоящее здание — цена своя, и копия от неё не дорожает (bigplan 80).
  const moving = useUiStore((s) => s.moving) !== null && movingFrom();
  const quote = moving ? movePriceAt(useGameStore.getState(), moving) : null;
  const { credits: moveCredits = D(0), ...moveCost } = quote?.price ?? {};
  const cost = quote ? moveCost : calculateCost(building);
  const creditCost = quote ? moveCredits : calculateCreditCost(building);
  const shortage = shortageOf(
    cost,
    creditCost,
    (r) => ({ held: resources[r]?.amount ?? D(0), cap: resources[r]?.max ?? D(0) }),
    credits,
  );
  const waiting = useUiStore((s) => s.handReturn?.buildingId);
  const waitingName = useGameStore((s) => (waiting ? s.buildings.find((b) => b.id === waiting)?.name : undefined));
  const lack = shortageNote(shortage, (r) => resources[r]?.production ?? D(0));
  const deposit = requiredDepositForBuilding(building.id);
  // Последнюю жилу заняли, а полоса всё звала её нажать (bigplan 77).
  const tiles = useGameStore((s) => activeGridOf(s).grid.tiles);
  const noVein = useMemo(() => {
    const { kind, grid } = activeGridOf(useGameStore.getState());
    return noVeinText(veinPlaceOf(building.id, freeVeins({ ...grid, tiles }), grid.deposits), kind);
  }, [building.id, tiles]);
  // Пришли по «вне энергосети: поставить генератор» — ставить надо не где угодно, а у этого здания (bigplan 77).
  const beside = useUiStore((s) => (building.powerGridRadius ? s.mapHint?.beside : undefined));
  const near = `рядом с «${beside}» — не дальше ${building.powerGridRadius} кл.`;
  const [touch, click] = beside
    ? [`Коснитесь клетки ${near}`, `Нажмите клетку ${near}`]
    : deposit
    ? [`Коснитесь жилы «${depositLabel(deposit)}»`, `Нажмите жилу «${depositLabel(deposit)}» на карте`]
    : ['Коснитесь клетки', 'Нажмите клетку на карте'];

  return (
    <div
      role="status"
      data-map-dock=""
      className="pointer-events-auto flex w-full min-w-0 items-center gap-2 rounded-md border border-accent/50 bg-surface-2/95 py-1.5 pl-3 pr-1.5 text-[12px] leading-snug shadow-elev-3 md:w-auto md:max-w-[520px]"
    >
      <GameIcon icon={getBuildingEmoji(building.id)} size={18} className="shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        {/* Без точки между ними: цена на узком экране уходит на вторую строку, и точка повисала в конце первой (bigplan 77). */}
        <p className="flex flex-wrap items-baseline gap-x-2 text-content-secondary">
          <span className="text-sm font-semibold text-content-primary">{quote ? `Переставить: ${building.name}` : building.name}</span>
          <PriceLine cost={cost} credits={creditCost} shortage={shortage} />
        </p>
        {noVein ? (
          <p className="text-warning">{noVein}</p>
        ) : lack ? (
          <p className="text-warning">не хватает: {lack}</p>
        ) : waitingName && building.powerGridRadius ? (
          // Генератор берут не сам по себе, а ради здания, которому не хватило тока (bigplan 77).
          <p className="text-content-muted">
            Для «{waitingName}»: поставьте не дальше {building.powerGridRadius}{' '}
            {plural(building.powerGridRadius, 'клетки', 'клеток', 'клеток')} от отмеченной, оно вернётся в руку
          </p>
        ) : (
          <p className="text-content-muted">
            <span className="hidden [@media(hover:none)]:inline">{touch}</span>
            <span className="[@media(hover:none)]:hidden">{click}, Esc — убрать</span>
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label={quote ? 'Не переставлять' : 'Убрать здание из руки'}
        title={quote ? 'Не переставлять: здание останется где стоит' : 'Убрать из руки'}
        onClick={() => dropBuilding()}
        className="icon-btn hud-touch h-9 w-9 shrink-0 md:h-8 md:w-8"
      >
        <X size={18} />
      </button>
    </div>
  );
}
