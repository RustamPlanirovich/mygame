/**
 * РАЗДЕЛ «ГАЛАКТИКИ» (раскладка — bigplan 73).
 *
 * На карточке — то, ради чего галактику открывают: жилы для платформ и QP за первое открытие. О жилах не
 * говорилось нигде, и титан искали перебором. Карточка целиком была кнопкой, и одно касание то переходило, то
 * тратило 50 000 ₡: теперь у каждого действия своя кнопка со словами.
 */
import { useRef } from 'react';
import { isFeatureUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { GALAXIES, galaxyUnlockBlock, galaxyUnlockCost } from '../../core/constants/galaxies';
import { getMapDefinition, isSandboxMap } from '../../core/constants/maps';
import type { Galaxy, GalaxyId } from '../../core/gameTypes';
import { dangerLabel, technologyLabel } from '../../core/i18n/label';
import { formatNumber } from '../../core/math/format';
import { galaxyRewardNote } from '../../core/systems/galaxyReward';
import { bonusLines, galaxyPlainName, unlockGalaxyMessage } from '../../core/systems/galaxyTexts';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../core/tuning/colorParams';
import type { ColorParam } from '../../core/tuning/tuning';
import { askConfirm } from '../../features/confirmStore';
import { useGameStore } from '../../features/gameStore';
import { calculateArtifactBonuses } from '../../utils/artifactHelpers';
import { askAndBuildPlatform } from '../../features/platformBuild';
import { notify } from '../../utils/notifications';
import { ActionButton } from '../ui';
import { IconText } from '../ui/icons';
import { ProceduralGalaxies, ProceduralJump } from './galaxies/ProceduralGalaxies';
import { Veins } from './galaxies/Veins';
import { PlaceLink } from './PlaceLink';
import { usePlatformOffer } from './platforms/BuildPlatform';
import { InfluenceSource, influenceWait } from './platforms/InfluenceSource';
import { useInfluenceFlow } from './useInfluenceFlow';

/** Цвет опасности — ступень палитры, а не hex: цвета правит администратор (core/tuning/colorParams.ts). */
const DANGER_COLOR: Record<string, ColorParam> = {
  very_low: UI_COLOR.mint[300],
  low: UI_EXTRA.lime,
  medium: UI_EXTRA.yellow,
  high: UI_COLOR.amber[400],
  very_high: UI_EXTRA.danger_light,
  extreme: UI_COLOR.rose[500],
};

const ALL = Object.values(GALAXIES);

export function GalaxyMap() {
  const opened = useGameStore((s) => s.galaxies.unlockedGalaxies.length);
  const planet = useGameStore((s) => getMapDefinition(s.maps.currentMapId ?? '')?.name);
  const canChangePlanet = useGameStore((s) => isFeatureUnlocked('maps', selectChapterPrestige(s)));
  const influence = useInfluenceFlow();
  const procedural = useGameStore((s) => s.ascension.unlocks.proceduralGalaxies);
  // «Карта Звёзд»: цена на карточке и в списании одна.
  const costMultiplier = useGameStore(
    (s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).galaxyUnlockCost,
  );

  const proceduralRef = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      <p className="text-content-secondary">
        Планета базы: <b>{planet ? <IconText>{planet}</IconText> : 'неизвестна'}</b>
        {canChangePlanet && (
          <>
            {' · '}
            <PlaceLink target={{ to: 'prestige', tab: 'prestige' }}>сменить при перезапуске</PlaceLink>
          </>
        )}
      </p>
      <p className="text-content-muted">
        Открыто галактик: {opened} из {ALL.length}. В открытых ставят платформы ради жил, а бонусы одной из них действуют и на базе.
      </p>
      {procedural && <ProceduralJump costMultiplier={costMultiplier} onJump={() => proceduralRef.current?.scrollIntoView({ behavior: 'smooth' })} />}
      {/* Источники влияния — один раз на все карточки, а срок у каждой свой. */}
      <InfluenceSource />
      {ALL.map((galaxy) => (
        <GalaxyCard key={galaxy.id} galaxy={galaxy} costMultiplier={costMultiplier} influenceFlow={influence.income - influence.upkeep} />
      ))}
      {procedural && (
        <div ref={proceduralRef}>
          <ProceduralGalaxies costMultiplier={costMultiplier} />
        </div>
      )}
    </div>
  );
}

function GalaxyCard({ galaxy, costMultiplier, influenceFlow }: { galaxy: Galaxy; costMultiplier: number; influenceFlow: number }) {
  const id = galaxy.id as GalaxyId;
  const isCurrent = useGameStore((s) => s.galaxies.currentGalaxyId === id);
  const isOpen = useGameStore((s) => s.galaxies.unlockedGalaxies.includes(id));
  const platforms = useGameStore((s) => s.galaxies.platforms.filter((p) => p.galaxyId === id).length);
  const reward = useGameStore((s) => (isSandboxMap(s.maps.currentMapId) ? null : (galaxyRewardNote(id, s)?.text ?? null)));
  const due = useGameStore((s) => galaxyRewardNote(id, s)?.due ?? false);
  const select = useGameStore((s) => s.switchGalaxy);
  const bonuses = bonusLines(galaxy.resourceBonuses);

  return (
    <article className={`space-y-1.5 rounded border p-3 ${isCurrent ? 'border-accent/60' : 'border-edge'}`}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 truncate text-sm font-bold">
          <IconText>{galaxy.name}</IconText>
        </h3>
        <span className="shrink-0 font-semibold" style={{ color: cssColor(DANGER_COLOR[galaxy.dangerLevel] ?? UI_COLOR.ink[400]) }}>
          <span className="font-normal text-content-muted">Опасность:</span> {dangerLabel(galaxy.dangerLevel).toLowerCase()}
        </span>
      </header>
      <div>
        <Veins galaxy={galaxy} />
      </div>
      <p>
        <span className="text-content-muted">Бонусы:</span>{' '}
        {bonuses.length === 0
          ? 'нет'
          : bonuses.map(({ resource, text, good }, i) => (
              <span key={resource} className={good ? 'text-accent' : 'text-danger'}>
                {i > 0 && <span className="text-content-muted"> · </span>}
                {text}
              </span>
            ))}
      </p>
      {reward && <p className={due ? 'font-semibold text-info' : 'text-content-muted'}>{reward}</p>}
      <p className="text-content-muted">{galaxy.description}</p>

      {isOpen ? (
        <Opened id={id} platforms={platforms} isCurrent={isCurrent} influenceFlow={influenceFlow} onBonuses={() => select(id)} />
      ) : (
        <Unlock galaxy={galaxy} costMultiplier={costMultiplier} influenceFlow={influenceFlow} reward={reward} />
      )}
    </article>
  );
}

/**
 * Два разных дела — две кнопки (bigplan 77). «Сделать активной» и переносила бонусы на базу, и выбирала, где встанет
 * платформа: ради второй платформы база теряла свои +50%, и вернуть их было легко забыть.
 */
function Opened({
  id,
  platforms,
  isCurrent,
  influenceFlow,
  onBonuses,
}: {
  id: GalaxyId;
  platforms: number;
  isCurrent: boolean;
  influenceFlow: number;
  onBonuses: () => void;
}) {
  const { priceText, reason, lackCredits, lackInfluence, lockTech } = usePlatformOffer();
  // Срок — только когда дело в одном влиянии: кредиты копятся по-своему.
  const wait = !lockTech && lackCredits.lte(0) ? influenceWait(lackInfluence, influenceFlow) : null;
  return (
    <div className="space-y-1.5">
      {isCurrent && <p className="text-accent">Бонусы включены: действуют и на базе.</p>}
      {platforms > 0 && (
        <p className="text-content-secondary">
          Платформ здесь: {platforms} · <PlaceLink target={{ to: 'section', section: 'platforms' }}>Платформы</PlaceLink>
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <ActionButton onClick={() => void askAndBuildPlatform(id)} reason={reason && wait ? `${reason}, ${wait}` : reason}>
          Построить платформу · {priceText}
        </ActionButton>
        {!isCurrent && <ActionButton onClick={onBonuses}>Включить бонусы на базе</ActionButton>}
      </div>
    </div>
  );
}

function Unlock({
  galaxy,
  costMultiplier,
  influenceFlow,
  reward,
}: {
  galaxy: Galaxy;
  costMultiplier: number;
  influenceFlow: number;
  reward: string | null;
}) {
  const id = galaxy.id as GalaxyId;
  const unlockedGalaxies = useGameStore((s) => s.galaxies.unlockedGalaxies);
  const technologies = useGameStore((s) => s.research.technologies);
  const credits = useGameStore((s) => s.currency.credits);
  const influence = useGameStore((s) => s.currency.influence);
  const cost = galaxyUnlockCost(id, costMultiplier);
  // Та же проверка, что в сторе: здесь она только объясняет, почему нельзя.
  const block = galaxyUnlockBlock(id, { unlockedGalaxies, technologies, credits, influence, costMultiplier });

  const open = async () => {
    const name = galaxyPlainName(galaxy.name);
    const agreed = await askConfirm({
      title: `Открыть галактику «${name}»?`,
      message: unlockGalaxyMessage(galaxy, cost, reward),
      confirmText: 'Открыть',
    });
    if (!agreed) return;
    const store = useGameStore.getState();
    store.unlockGalaxy(id);
    // Пока окно было открыто, деньги могли уйти: стор проверяет сам, и об отказе не молчим.
    if (useGameStore.getState().galaxies.unlockedGalaxies.includes(id)) notify.success(`Галактика «${name}» открыта`);
    else notify.warning('Не получилось: средств уже не хватает');
  };

  const price = [cost.credits > 0 && `${formatNumber(cost.credits)} ₡`, cost.influence > 0 && `${formatNumber(cost.influence)} влияния`]
    .filter(Boolean)
    .join(' и ');
  const technology = block?.kind === 'technology' ? block.technology : null;
  const wait = block?.kind === 'funds' && !block.missingCredits ? influenceWait(block.missingInfluence, influenceFlow) : null;
  const reason =
    block?.kind === 'funds'
      ? `Не хватает: ${[
          block.missingCredits > 0 && `${formatNumber(block.missingCredits)} ₡`,
          block.missingInfluence > 0 && `${formatNumber(block.missingInfluence)} влияния`,
        ]
          .filter(Boolean)
          .join(' и ')}${wait ? `, ${wait}` : ''}`
      : block?.kind === 'technology'
        ? `Нужна технология${technology ? ` «${technologyLabel(technology)}»` : ''}`
        : null;

  return (
    <div className="space-y-1">
      <ActionButton tone={reason ? 'default' : 'primary'} onClick={() => void open()} reason={reason}>
        Открыть{price ? ` за ${price}` : ''}
      </ActionButton>
      {technology && (
        <p>
          <PlaceLink target={{ to: 'technology', technologyId: technology }}>Исследовать «{technologyLabel(technology)}»</PlaceLink>
        </p>
      )}
    </div>
  );
}
