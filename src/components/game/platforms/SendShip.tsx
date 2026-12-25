/**
 * «Прислать корабль» — на карточке платформы, в «Бою» и на плашке над полем (bigplan 77).
 *
 * Кнопка брала корабль только из резерва. Платформа гибла, все пять кораблей стояли у базы, и перебросить один значило
 * пройти «Флот», четвёртую карточку, список и выбор — четверть отпущенного срока.
 */
import { useMemo } from 'react';
import { SHIP_DEFINITIONS } from '../../../core/constants/ships';
import { formatMultiplier } from '../../../core/math/format';
import { shipForPlatform } from '../../../core/systems/defenseHelp';
import { fleetRoster } from '../../../core/systems/fleetBattle';
import { nextWave } from '../../../core/systems/waveForecast';
import { useGameStore } from '../../../features/gameStore';
import { useSectionOpen } from '../../../hooks/useSectionOpen';
import { ActionButton } from '../../ui';
import { PlaceLink } from '../PlaceLink';

export function SendShip({ platformId, needed }: { platformId: string; needed: boolean }) {
  const open = useSectionOpen('fleet');
  const ships = useGameStore((s) => s.fleet.ships);
  const assignShip = useGameStore((s) => s.assignShip);
  const reserve = fleetRoster(ships).reserve.length;
  const help = useMemo(() => {
    // Снимать с базы предлагаем, только когда платформе плохо: иначе хватает и резерва.
    if (!open || (reserve === 0 && !needed)) return null;
    const state = useGameStore.getState();
    const found = shipForPlatform(state);
    if (!found || found.baseHeld === null) return found && { ...found, weak: false };
    const wave = nextWave(state);
    return { ...found, weak: wave !== null && found.baseHeld < wave.power };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- флот — главный повод; остальное для подписи «база будет держать» не к спеху
  }, [open, needed, reserve, ships]);

  if (!open) return null;
  if (!help) {
    return needed ? (
      <p className="self-center text-content-muted">
        Свободных кораблей нет: <PlaceLink target={{ to: 'section', section: 'fleet' }}>Флот</PlaceLink>
      </p>
    ) : null;
  }
  const { ship, baseHeld, weak } = help;
  const name = SHIP_DEFINITIONS[ship.type].name;
  return (
    <div>
      <ActionButton
        onClick={() => assignShip(ship.id, platformId)}
        title={`${baseHeld === null ? 'Сильнейший из резерва' : 'Сильнейший у базы'}: ${name} «${ship.name}»`}
      >
        {baseHeld === null ? `Прислать корабль · в резерве ${reserve}` : `Снять с базы: ${name}`}
      </ActionButton>
      {baseHeld !== null && (
        <p className={`mt-0.5 text-xs ${weak ? 'text-warning' : 'text-content-muted'}`}>
          База будет держать до {formatMultiplier(baseHeld)}
          {weak && ' — следующую волну не отобьёт'}
        </p>
      )}
    </div>
  );
}
