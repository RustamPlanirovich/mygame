/** Процедурные галактики (после третьего вознесения): общий итог с пределом, поиск новой и список. */
import { isSandboxMap } from '../../../core/constants/maps';
import { localizeGeneratedName, specialFeatureLabel } from '../../../core/i18n/label';
import { D, formatNumber } from '../../../core/math/format';
import { galaxyBonusReport, specialFeatureText } from '../../../core/systems/galaxyBonuses';
import { useGameStore } from '../../../features/gameStore';
import { getDiscoveryCost, getSpecialFeatureColor } from '../../../utils/galaxyGenerator';
import { ActionButton } from '../../ui';

/** Номер первой процедурной: семь галактик каталога идут перед ней. */
const FIRST_NUMBER = 8;

const nextOf = (count: number, costMultiplier: number) => {
  const number = FIRST_NUMBER + count;
  return { number, cost: getDiscoveryCost(number, costMultiplier) };
};

/** Строка над каталогом: сами процедурные лежат под семью карточками, и до них не доматывали (bigplan 77). */
export function ProceduralJump({ costMultiplier, onJump }: { costMultiplier: number; onJump: () => void }) {
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  return (
    <button type="button" className="place-link block text-left" onClick={onJump}>
      Процедурные: открыто {galaxies.filter((g) => g.discovered).length} · следующая{' '}
      {formatNumber(nextOf(galaxies.length, costMultiplier).cost)} ₡<span aria-hidden="true"> ▸</span>
    </button>
  );
}

export function ProceduralGalaxies({ costMultiplier }: { costMultiplier: number }) {
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);
  const generate = useGameStore((s) => s.generateProceduralGalaxy);
  const explore = useGameStore((s) => s.exploreProceduralGalaxy);
  const credits = useGameStore((s) => s.currency.credits);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps.currentMapId));

  // Те же числа, что берёт шаг: вклад каждой галактики и общий итог с пределом.
  const bonuses = galaxyBonusReport(galaxies);
  const { number, cost } = nextOf(galaxies.length, costMultiplier);
  const lack = D(cost).sub(credits);
  const canSearch = galaxies.length === 0 || galaxies[galaxies.length - 1].discovered;
  // Искали и открывали двумя нажатиями подряд, и второе ничего не стоило и ничего не решало (bigplan 77).
  const openNext = () => {
    generate();
    const found = useGameStore.getState().proceduralGalaxies.galaxies.find((g) => !g.discovered);
    if (found) explore(found.galaxyNumber);
  };
  const sandbox = inSandbox ? 'В песочнице галактики не ищут' : null;

  return (
    <section className="space-y-2.5">
      <h3 className="flex items-baseline justify-between gap-2 text-sm font-bold">
        Процедурные галактики
        <span className="text-[0.75rem] font-normal text-content-muted">
          открыто {galaxies.filter((g) => g.discovered).length}
        </span>
      </h3>

      <div className="space-y-1.5 rounded border border-edge p-3">
        <p className="font-semibold text-content-secondary">Все открытые вместе</p>
        {bonuses.totals.length > 0 ? (
          <ul className="space-y-1">
            {bonuses.totals.map((total) => (
              <li key={total.key} className="flex justify-between gap-2">
                <span className="text-content-secondary">{total.label}</span>
                <span className="whitespace-nowrap font-semibold text-accent">{total.progress}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-content-muted">Пока не открыта ни одна: бонусов нет.</p>
        )}
        <p className="text-content-muted">
          Бонус навсегда: переживает и престиж, и вознесение. Каждая следующая прибавляет меньше, а итог к пределу только приближается.
        </p>
      </div>

      {canSearch && (
        <ActionButton
          block
          tone="primary"
          onClick={openNext}
          reason={sandbox ?? (lack.gt(0) ? `Не хватает ${formatNumber(lack)} ₡` : null)}
        >
          Открыть галактику №{number} · {formatNumber(cost)} ₡
        </ActionButton>
      )}

      {/* Новые сверху. Кнопка у галактики остаётся для старых сейвов, где её нашли, но не открыли. */}
      {[...galaxies].reverse().map((galaxy) => {
        const feature = galaxy.generated.specialFeature;
        const color = getSpecialFeatureColor(feature);
        const gives = bonuses.contributions.get(galaxy.galaxyNumber) ?? [];
        return (
          <article key={galaxy.galaxyNumber} className="space-y-1 rounded border border-edge p-3" style={galaxy.discovered ? { borderColor: color } : undefined}>
            <h4 className="text-sm font-bold">
              №{galaxy.galaxyNumber} {localizeGeneratedName(galaxy.generated.name)}
              {galaxy.completed && <span className="font-normal text-accent"> · завершена</span>}
            </h4>
            {feature && (
              <p className="font-semibold" style={{ color }}>
                {specialFeatureLabel(feature)}
              </p>
            )}
            {/* Вклад в общий итог, а не паспортное число. */}
            {gives.length > 0 && <p className="text-accent">{gives.map(({ text }) => text).join(' · ')}</p>}
            {galaxy.discovered && feature && <p className="text-content-muted">{specialFeatureText(feature)}</p>}
            {!galaxy.discovered && (
              <ActionButton tone="primary" onClick={() => explore(galaxy.galaxyNumber)} reason={sandbox}>
                Исследовать
              </ActionButton>
            )}
          </article>
        );
      })}
    </section>
  );
}
