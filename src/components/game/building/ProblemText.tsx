/**
 * ПОЧЕМУ ЗДАНИЕ СТОИТ — одни слова на список «Здания» и на само здание (bigplan 73).
 *
 * Причину решает core/systems/buildingRoster.ts, здесь — подпись. Названное в ней нажимается и ведёт туда,
 * где причину устраняют.
 */
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import type { RosterProblem } from '../../../core/systems/buildingRoster';
import { supplyAdvice } from '../../../core/systems/supplyAdvice';
import { useGameStore } from '../../../features/gameStore';
import { followIcarusLink } from '../../../features/icarusLinks';
import { bringPowerTo } from '../../../features/powerCure';
import { supplyLink } from '../../../features/supplyLinks';
import { PlaceLink } from '../PlaceLink';

/** Чего нет — и куда за этим идти. Идти некуда — остаётся совет словами: ссылка в никуда хуже текста. */
function MissingInput({ resource, withAdvice }: { resource: ResourceType; withAdvice: boolean }) {
  const advice = supplyAdvice(resource, useGameStore.getState());
  const link = supplyLink(advice.place);
  return (
    <>
      нет сырья:{' '}
      {link ? (
        <button type="button" className="place-link" title={advice.text} onClick={() => followIcarusLink(link.target)}>
          {resourceLabel(resource)}
          <span aria-hidden="true"> ▸</span>
        </button>
      ) : (
        resourceLabel(resource)
      )}
      {(withAdvice || !link) && <span className="font-normal text-content-muted">. {advice.text}</span>}
    </>
  );
}

export function ProblemText({
  problem,
  onPlatform,
  withAdvice = false,
  spot,
}: {
  problem: RosterProblem;
  onPlatform: boolean;
  /** Сказать и что делать: в списке на это нет места, у самого здания — есть. */
  withAdvice?: boolean;
  /** Само здание: к нему ведёт «поставить генератор». */
  spot: { key: string; name: string };
}) {
  switch (problem.kind) {
    case 'ruined':
      return <>жила выработана, остаётся разобрать</>;
    case 'unpowered':
      // У платформы сеть общая: дело не в расстоянии до генератора, а в нехватке.
      if (onPlatform) {
        return (
          <>
            нет энергии:{' '}
            <PlaceLink target={{ to: 'catalog', category: 'energy' }} stayOnGrid>
              Электростанции
            </PlaceLink>
          </>
        );
      }
      return (
        <>
          вне энергосети:{' '}
          <button
            type="button"
            className="place-link"
            title="Карта подойдёт к зданию, генератор будет в руке"
            onClick={() => bringPowerTo(spot.key, spot.name)}
          >
            поставить генератор<span aria-hidden="true"> ▸</span>
          </button>
        </>
      );
    case 'no_fuel':
      return (
        <>
          нет топлива: <PlaceLink target={{ to: 'section', section: 'logistics' }}>Караваны</PlaceLink>
        </>
      );
    case 'no_deposit':
      return <>стоит не на своей жиле</>;
    case 'policy':
      return (
        <>
          остановлено политикой: <PlaceLink target={{ to: 'section', section: 'politics' }}>Политика</PlaceLink>
        </>
      );
    case 'off':
      return <>выключено</>;
    case 'input':
      return problem.resource ? <MissingInput resource={problem.resource} withAdvice={withAdvice} /> : <>нет сырья</>;
    case 'full':
      if (!problem.resource) return <>склад полон</>;
      return (
        <>
          склад полон: <PlaceLink target={{ to: 'warehouse' }}>{resourceLabel(problem.resource)}</PlaceLink>
        </>
      );
  }
}
