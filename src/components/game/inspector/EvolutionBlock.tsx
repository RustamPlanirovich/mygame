/**
 * ЭВОЛЮЦИЯ ЗДАНИЯ: ступень, что даст следующая, чего она требует. Свёрнута, пока эволюционировать рано:
 * до двадцатого уровня это справка, а не дело (bigplan 73).
 */
import { useGameStore } from '../../../features/gameStore';
import {
  BUILDING_EVOLUTIONS,
  getCurrentEvolution,
  getEvolutionMultiplier,
  getNextEvolution,
} from '../../../core/constants/buildingEvolutions';
import { formatNumber } from '../../../core/math/format';
import { Fold, Meter } from '../../ui';
import { IconText } from '../../ui/icons';
import type { BuildingTileContext } from './model';

export function EvolutionBlock({ ctx }: { ctx: BuildingTileContext }) {
  const { buildingId, coord, level, evolutionLevel, platformId, isRuined } = ctx;
  const unlocked = useGameStore((s) => s.ascension.unlocks.buildingEvolution);
  const credits = useGameStore((s) => s.currency.credits);
  // QP лежат в prestige.availableQuantumPoints и это число: `s.quantumPoints` на GameState нет.
  const quantumPoints = useGameStore((s) => s.prestige.availableQuantumPoints);
  const evolve = useGameStore((s) => s.evolveBuildingAt);

  // На платформе её нет: эволюция меняет здание базы на клетке с теми же координатами.
  if (!unlocked || platformId || isRuined || !BUILDING_EVOLUTIONS[buildingId]?.tiers?.length) return null;

  const current = getCurrentEvolution(buildingId, evolutionLevel);
  const next = getNextEvolution(buildingId, evolutionLevel);
  const multiplier = getEvolutionMultiplier(buildingId, evolutionLevel);
  if (!next) {
    return (
      <p className="border-t border-edge pt-2 text-[12px] text-content-secondary">
        Эволюция предельная: <IconText>{current?.nameRu ?? 'высшая форма'}</IconText>, выпуск ×{multiplier}
      </p>
    );
  }

  const cost = next.cost;
  const enoughCredits = !cost?.credits || credits.gte(cost.credits);
  // Цена эволюции — Decimal, а очков — число; сравниваем так же, как evolveBuildingAt в сторе.
  const enoughQP = !cost?.quantum_points || quantumPoints >= Number(cost.quantum_points);
  const ready = level >= next.level;
  const reason = !ready
    ? `нужен уровень ${next.level}`
    : !enoughCredits && !enoughQP
      ? 'не хватает кредитов и QP'
      : !enoughCredits
        ? 'не хватает кредитов'
        : !enoughQP
          ? 'не хватает QP'
          : null;

  return (
    <Fold title="Эволюция" note={ready ? `доступна ×${next.multiplier}` : `×${multiplier}, дальше с ур. ${next.level}`} defaultOpen={ready}>
      <div className="space-y-2 text-[12px] leading-snug text-content-secondary">
        {current && (
          <p>
            Сейчас: <IconText>{current.nameRu}</IconText>, выпуск ×{multiplier}
          </p>
        )}
        <p>
          <span className="font-semibold text-content-primary">
            <IconText>{next.nameRu}</IconText>
          </span>
          : выпуск ×{next.multiplier}
          {next.description && (
            <>
              . <IconText>{next.description}</IconText>
            </>
          )}
        </p>
        {!ready && (
          <div>
            <p className="mb-1 tabular-nums text-content-muted">
              уровень {level} из {next.level}
            </p>
            <Meter value={level} max={next.level} tone="info" />
          </div>
        )}
        {cost && (
          <p className="text-content-muted">
            Цена:{' '}
            {[
              cost.credits ? `${formatNumber(cost.credits)} ₡` : null,
              cost.quantum_points ? `${formatNumber(cost.quantum_points)} QP` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {/* Платят тем, что переживает перезапуск, а сама она — нет (bigplan 77). */}
        <p className="text-content-muted">Действует до перезапуска: здание уйдёт вместе с базой.</p>
        <button type="button" disabled={reason !== null} onClick={() => evolve(coord)} className="btn btn-info btn-block hud-touch">
          Эволюционировать
        </button>
        {reason && <p className="text-warning">{reason}</p>}
      </div>
    </Fold>
  );
}
