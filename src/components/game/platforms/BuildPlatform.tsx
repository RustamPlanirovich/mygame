/**
 * ПОСТРОИТЬ ПЛАТФОРМУ: где, что для этого есть и чего не хватает (bigplan 77).
 *
 * О том, что на турель не хватает трёх товаров, говорило только окно подтверждения — двенадцатью строками и без
 * единой ссылки. Готовность теперь видна до нажатия, и недостающее покупают отсюда же.
 */
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { GALAXIES } from '../../../core/constants/galaxies';
import type { GalaxyId } from '../../../core/gameTypes';
import { technologyLabel } from '../../../core/i18n/label';
import { D, formatHave, formatPrice } from '../../../core/math/format';
import { galaxyPlainName } from '../../../core/systems/galaxyTexts';
import { PLATFORM_CREDIT_COST, PLATFORM_INFLUENCE_COST } from '../../../core/systems/platformCost';
import { platformBuildLock } from '../../../core/systems/platformDefense';
import { shortageRows } from '../../../core/systems/shortage';
import { useGameStore } from '../../../features/gameStore';
import { askAndBuildPlatform, firstTurretLines } from '../../../features/platformBuild';
import { useNowTicker } from '../../../hooks/useNowTicker';
import { ActionButton } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { Shortage } from '../fleet/Cost';
import { Veins } from '../galaxies/Veins';
import { PlaceLink } from '../PlaceLink';
import { InfluenceSource } from './InfluenceSource';

/** Цена платформы и почему её сейчас не построить — одно на раздел «Платформы» и карточку галактики. */
export function usePlatformOffer() {
  const credits = useGameStore((s) => s.currency.credits);
  const influence = useGameStore((s) => s.currency.influence);
  // Платформа — только когда открыта турель платформы (bigplan 58): иначе первая волна забирает её целиком.
  const lockTech = useGameStore((s) => platformBuildLock(s.research.technologies));
  const price = { credits: PLATFORM_CREDIT_COST.get(), influence: PLATFORM_INFLUENCE_COST.get() };
  const lackCredits = D(price.credits).sub(credits).max(0);
  const lackInfluence = D(price.influence).sub(influence).max(0);
  const lacks = [
    ...(lackCredits.gt(0) ? [`${formatPrice(lackCredits)} ₡`] : []),
    ...(lackInfluence.gt(0) ? [`${formatPrice(lackInfluence)} влияния`] : []),
  ];
  return {
    price,
    priceText: `${formatPrice(price.credits)} ₡ и ${formatPrice(price.influence)} влияния`,
    influence,
    lackCredits,
    lackInfluence,
    lockTech,
    reason: lockTech ? `Нужна технология «${technologyLabel(lockTech)}»` : lacks.length > 0 ? `Не хватает: ${lacks.join(' и ')}` : null,
  };
}

function Ready({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-1.5">
      <GameIcon icon={ok ? 'check' : 'close'} size={14} className={`mt-0.5 shrink-0 ${ok ? 'text-accent' : 'text-warning'}`} title={ok ? 'Есть' : 'Не хватает'} />
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

export function BuildPlatform({ first }: { first: boolean }) {
  const current = useGameStore((s) => s.galaxies.currentGalaxyId);
  const unlocked = useGameStore((s) => s.galaxies.unlockedGalaxies);
  const [chosen, setChosen] = useState<GalaxyId>(current);
  const galaxy = GALAXIES[unlocked.includes(chosen) ? chosen : current];
  const { price, influence, lackCredits, lackInfluence, lockTech, reason } = usePlatformOffer();

  // Раз в секунду, а не по подписке: цена зависит от политик, склада и рынка сразу.
  const now = useNowTicker(1000);
  const missing = useMemo(() => {
    void now;
    return shortageRows(firstTurretLines(), useGameStore.getState());
  }, [now]);

  return (
    <section className="space-y-2 rounded border border-edge p-3">
      <h3 className="font-semibold text-content-secondary">{first ? 'Построить платформу' : 'Построить ещё'}</h3>
      {unlocked.length > 1 && (
        <label className="flex items-center gap-2">
          <span className="text-content-muted">Где</span>
          <select
            value={galaxy.id}
            onChange={(e) => setChosen(e.target.value as GalaxyId)}
            className="input hud-touch w-full min-w-0 py-1 pl-2 text-[0.75rem]"
          >
            {unlocked.map((id) => (
              <option key={id} value={id}>
                {galaxyPlainName(GALAXIES[id].name)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        <Veins galaxy={galaxy} />
      </div>
      <ul className="space-y-1">
        <Ready ok={lackCredits.lte(0)}>
          {formatPrice(price.credits)} ₡{lackCredits.gt(0) && <span className="text-warning"> — не хватает {formatPrice(lackCredits)}</span>}
        </Ready>
        <Ready ok={lackInfluence.lte(0)}>
          {formatPrice(price.influence)} влияния <span className="text-content-muted">— есть {formatHave(influence)}</span>
          {lackInfluence.gt(0) && <InfluenceSource lack={lackInfluence} />}
        </Ready>
        {!lockTech && (
          <Ready ok={missing.length === 0}>
            {missing.length === 0 ? (
              'На «Защитную Турель» для неё хватает'
            ) : (
              <Shortage rows={missing} brief title="На «Защитную Турель» для неё не хватает:" />
            )}
          </Ready>
        )}
      </ul>
      <ActionButton block tone={first ? 'primary' : 'default'} onClick={() => void askAndBuildPlatform(galaxy.id as GalaxyId)} reason={reason}>
        Построить в «{galaxyPlainName(galaxy.name)}»
      </ActionButton>
      {lockTech && (
        <p className="text-content-muted">
          Враги приходят через пару минут после постройки, и без «Защитной Турели» сбивать их нечем.{' '}
          <PlaceLink target={{ to: 'technology', technologyId: lockTech }}>Исследовать «{technologyLabel(lockTech)}»</PlaceLink>
        </p>
      )}
      <p className="text-content-muted">
        Жилы и бонусы остальных — в разделе <PlaceLink target={{ to: 'section', section: 'galaxies' }}>Галактики</PlaceLink>
      </p>
    </section>
  );
}
