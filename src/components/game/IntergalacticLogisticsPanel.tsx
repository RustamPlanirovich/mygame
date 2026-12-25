/**
 * РАЗДЕЛ «КАРАВАНЫ» (раскладка — bigplan 73): форма → рейсы → улучшения.
 *
 * Улучшения стояли первыми, и форма, ради которой сюда идут, начиналась со второго экрана телефона.
 */
import { megastructureEffects } from '../../core/constants/megastructures';
import type { Caravan, CaravanUpgrades } from '../../core/gameTypes';
import { resourceLabel } from '../../core/i18n/label';
import { D, formatNumber, formatPercent, formatPrice } from '../../core/math/format';
import { caravanCapacity, caravanHull, caravanRoute, caravanSeconds, caravanUpgradeCost } from '../../core/systems/caravanBattle';
import { fleetRoster } from '../../core/systems/fleetBattle';
import { formatRemaining } from '../../core/systems/jobs';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { ActionButton, EmptyState, Fold, Meter } from '../ui';
import { GameIcon } from '../ui/icons';
import { CaravanForm } from './caravans/CaravanForm';

const STATUS: Record<Caravan['status'], { text: string; className: string }> = {
  idle: { text: 'Готовится', className: 'text-content-muted' },
  traveling: { text: 'В пути', className: 'text-info' },
  under_attack: { text: 'Засада', className: 'text-danger font-semibold' },
  delivered: { text: 'Доставлен', className: 'text-accent' },
  destroyed: { text: 'Уничтожен', className: 'text-danger font-semibold' },
};

export function IntergalacticLogisticsPanel() {
  const hasPlatforms = useGameStore((s) => s.galaxies.platforms.length > 0);
  const open = useUiStore((s) => s.open);
  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      {hasPlatforms ? (
        <CaravanForm />
      ) : (
        // Без платформ в «Куда» пусто: говорим, чего не хватает и где это взять (bigplan 71, Б36).
        <EmptyState
          icon={<GameIcon icon="🚛" className="text-2xl" />}
          title="Отправлять пока некуда"
          hint="Караваны возят груз между базой и платформами, а платформ у вас нет."
          action={
            <ActionButton tone="primary" onClick={() => open('platforms')}>
              Открыть «Платформы»
            </ActionButton>
          }
        />
      )}
      <Trips />
      <div>
        <Upgrades />
        <Fold title="Как это работает">
          <ul className="list-disc space-y-1 pl-4 text-content-secondary">
            <li>С платформы уезжает то, что лежит на ней, с базы — то, что лежит на базе.</li>
            <li>«Влезет» — свободное место на складе получателя. Груз сверх него пропадает при разгрузке, а топливо за него списывается.</li>
            <li>Топливо одно на караваны и автовывоз и берётся с базы: резерв за кредиты, потом жидкое топливо, потом бензин.</li>
            <li>В пути нападают пираты: чем опаснее галактика, тем чаще и сильнее. Засада снимает прочность, пока караван не оторвётся или охрана её не добьёт.</li>
            <li>«Защита» поднимает прочность, «Скорость» сокращает время под засадами, корабль охраны добивает пиратов и принимает часть огня.</li>
            <li>Прочность в пути не восстанавливается: погибший караван теряет весь груз.</li>
          </ul>
        </Fold>
      </div>
    </div>
  );
}

function Trips() {
  const caravans = useGameStore((s) => s.intergalacticLogistics.caravans);
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const ships = useGameStore((s) => s.fleet.ships);
  const now = useNowTicker(1000);
  if (caravans.length === 0) return null;
  const roster = fleetRoster(ships);
  return (
    <section className="space-y-2.5 rounded border border-edge p-3">
      <h3 className="font-semibold text-content-secondary">Рейсы: {caravans.length}</h3>
      {caravans.map((caravan) => {
        const status = STATUS[caravan.status];
        const guards = roster.posts.get(caravan.id);
        const left = caravan.arrivalTime - now;
        return (
          <div key={caravan.id} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <b className="min-w-0 truncate">{caravanRoute(caravan, platforms)}</b>
              <span className={`shrink-0 ${status.className}`}>
                {status.text}
                {caravan.status === 'traveling' && left > 0 && ` · ещё ${formatRemaining(left)}`}
              </span>
            </div>
            <Meter value={caravan.progress} tone={caravan.status === 'under_attack' ? 'danger' : 'info'} />
            <p className="text-content-secondary">
              Прочность {formatNumber(caravan.defense)} / {formatNumber(caravan.maxDefense ?? caravan.defense)} ·{' '}
              {guards ? `охрана ${guards.count}, урон ${formatNumber(guards.dps)}/с` : 'без охраны'} · пройдено{' '}
              {formatPercent(caravan.progress, 0)}
            </p>
            <p className="text-content-muted">
              {Object.entries(caravan.cargo)
                .map(([id, amount]) => `${resourceLabel(id)} ${formatNumber(amount)}`)
                .join(', ')}
            </p>
          </div>
        );
      })}
    </section>
  );
}

function Upgrades() {
  const upgrades = useGameStore((s) => s.intergalacticLogistics.upgrades);
  const credits = useGameStore((s) => s.currency.credits);
  const viaGate = useGameStore((s) => megastructureEffects(s.megastructures.built).instantCaravans);
  const upgrade = useGameStore((s) => s.upgradeCaravanSystem);

  const trip = (level: number) => formatRemaining(caravanSeconds('galaxy_1_nebula_beginning', 'galaxy_2_gas_giants', level, viaGate) * 1000);
  const { speed, capacity, defense } = upgrades;
  const rows: { type: keyof CaravanUpgrades; label: string; gain: string }[] = [
    { type: 'speed', label: 'Скорость', gain: `между галактиками ${trip(speed)} → ${trip(speed + 1)}` },
    { type: 'capacity', label: 'Вместимость', gain: `груз ${formatNumber(caravanCapacity(capacity))} → ${formatNumber(caravanCapacity(capacity + 1))} ед.` },
    { type: 'defense', label: 'Защита', gain: `прочность ${formatNumber(caravanHull(defense))} → ${formatNumber(caravanHull(defense + 1))}` },
  ];

  return (
    <Fold title="Улучшения караванов" note={`скорость ${speed} · груз ${capacity} · защита ${defense}`}>
      <ul className="space-y-2">
        {rows.map(({ type, label, gain }) => {
          const cost = caravanUpgradeCost(type, upgrades[type]);
          const lack = D(cost).sub(credits);
          return (
            <li key={type} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p>
                  <b>{label}</b> · уровень {upgrades[type]}
                </p>
                <p className="text-content-muted">{gain}</p>
                {lack.gt(0) && <p className="text-warning">Не хватает {formatPrice(lack)} ₡</p>}
              </div>
              <button
                type="button"
                className="btn hud-touch shrink-0 px-2.5 py-1 text-[0.75rem]"
                disabled={lack.gt(0)}
                onClick={() => upgrade(type)}
              >
                {formatPrice(cost)} ₡
              </button>
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}
