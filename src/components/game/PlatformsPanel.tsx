/**
 * РАЗДЕЛ «ПЛАТФОРМЫ» (раскладка — bigplan 73).
 *
 * Карточки всех платформ, а не одной текущей галактики: погибающая в соседней не была видна ниоткуда. Дальше —
 * постройка новой, а вывоз и топливо, которые меняют раз за забег, свёрнуты внизу.
 */
import { useMemo } from 'react';
import { GALAXIES } from '../../core/constants/galaxies';
import type { LostPlatform, ResourceType } from '../../core/gameTypes';
import { resourceLabel, technologyLabel } from '../../core/i18n/label';
import { plural } from '../../core/i18n/plural';
import { D, formatNumber } from '../../core/math/format';
import { buildDurationSeconds } from '../../core/systems/construction';
import { fleetRoster } from '../../core/systems/fleetBattle';
import { galaxyPlainName } from '../../core/systems/galaxyTexts';
import { PLATFORM_CREDIT_COST, PLATFORM_INFLUENCE_COST } from '../../core/systems/platformCost';
import { PLATFORM_TURRET_IDS, platformBuildLock } from '../../core/systems/platformDefense';
import { AUTO_TRANSPORT_FUEL_PER_SECOND, AUTO_TRANSPORT_KEEP_SHARE } from '../../core/systems/platformExport';
import { platformBattleContext, platformViews } from '../../core/systems/platformSafety';
import {
  autoTransportRule,
  canAffordTurret,
  newPlatformMessage,
  nextPlatformName,
  platformLossReason,
  type NewPlatformFacts,
} from '../../core/systems/platformTexts';
import { PLATFORM_FIRST_WAVE_SECONDS, PLATFORM_WAVE_INTERVAL_SECONDS } from '../../core/systems/platformWaves';
import { supplyHint } from '../../core/systems/supplyAdvice';
import { totalTransportFuel } from '../../core/systems/transportFuel';
import { askConfirm } from '../../features/confirmStore';
import { calculateCost, calculateCreditCost, useGameStore } from '../../features/gameStore';
import { goToPlatform } from '../../features/platformNavigation';
import { ActionButton, Alert, EmptyState, Fold } from '../ui';
import { GameIcon, IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';
import { PlatformCard } from './platforms/PlatformCard';

/** Ниже этого караван не отправить: предупреждаем, не дожидаясь отказа. */
const LOW_FUEL = 10;
/** 10 кредитов за единицу — см. buyFuel в сторе. */
const FUEL_PRICE = 10;
const FUEL_PACKS = [100, 1000];
const ZERO = D(0);

/** Что нужно знать до оплаты: первая волна придёт раньше, чем игрок накопит на турель (bigplan 71, А8). */
function newPlatformFacts(): NewPlatformFacts | null {
  const state = useGameStore.getState();
  const turret = state.buildings.find((b) => b.id === PLATFORM_TURRET_IDS[0]);
  if (!turret) return null;
  const credits = PLATFORM_CREDIT_COST.get();
  const cost = calculateCost(turret);
  const turretCredits = calculateCreditCost(turret);
  const missing = Object.entries(cost)
    .map(([res, need]) => [res as ResourceType, D(need).sub(state.resources[res as ResourceType]?.amount ?? 0)] as const)
    .filter(([, lack]) => lack.gt(0));
  return {
    credits,
    influence: PLATFORM_INFLUENCE_COST.get(),
    firstWaveSeconds: PLATFORM_FIRST_WAVE_SECONDS.get(),
    waveIntervalSeconds: PLATFORM_WAVE_INTERVAL_SECONDS.get(),
    turret: {
      cost,
      credits: turretCredits,
      missing: Object.fromEntries(missing),
      // Кредиты на турель — из того, что останется после платформы.
      missingCredits: turretCredits.sub(state.currency.credits.sub(credits)).max(0),
      buildSeconds: buildDurationSeconds(turret, turret.count),
      sources: missing.map(([res]) => `${resourceLabel(res)}: ${supplyHint(res, state)}`),
    },
    reserve: { ships: fleetRoster(state.fleet.ships).reserve.length, autoDefend: state.fleet.autoDefend },
  };
}

export function PlatformsPanel() {
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const currentGalaxyId = useGameStore((s) => s.galaxies.currentGalaxyId);
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  const lost = useGameStore((s) => s.galaxies.lostPlatforms);
  const dismissLost = useGameStore((s) => s.dismissLostPlatforms);
  const buildings = useGameStore((s) => s.buildings);
  const ships = useGameStore((s) => s.fleet.ships);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);

  const battle = useMemo(
    () => platformBattleContext(buildings, ships, activePolicies, galaxies),
    [buildings, ships, activePolicies, galaxies],
  );
  // Платформы пересобирает каждый шаг — вместе с ним идёт и отсчёт до волны.
  const views = useMemo(() => platformViews(platforms, battle, Date.now()), [platforms, battle]);
  const here = platforms.filter((p) => p.galaxyId === currentGalaxyId).length;

  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      <LostPlatforms lost={lost} onDismiss={dismissLost} />

      {platforms.length === 0 ? (
        <EmptyState
          icon={<GameIcon icon="🛰️" className="text-2xl" />}
          title="Платформ пока нет"
          hint="Платформа — вторая маленькая база в другой галактике: добывает то, чего нет на вашей планете."
        />
      ) : (
        <p className="text-content-muted">
          Платформ: <b className="text-content-secondary">{platforms.length}</b>, в галактике{' '}
          <IconText>{GALAXIES[currentGalaxyId].name}</IconText> — {here}
        </p>
      )}

      {views.map((view) => (
        <PlatformCard key={view.platform.id} view={view} isActive={view.platform.id === activePlatformId} />
      ))}

      <BuildPlatform first={platforms.length === 0} />

      <div>
        <Transport />
        <Fold title="Как устроены платформы">
          <ul className="list-disc space-y-1 pl-4 text-content-secondary">
            <li>У платформы своя сетка, свой склад и своя энергия: без электростанции на ней самой здания стоят.</li>
            <li>Стройматериалы берутся со склада базы, а сырьё для работы зданий — со склада платформы.</li>
            <li>Газовой и бензиновой станции нужно топливо со склада платформы: кончилось — встают и станция, и турели.</li>
            <li>Врагов сбивают «Защитные Турели» на самой платформе и приписанные корабли. Турель базы здесь не работает.</li>
            <li>Бонусы галактики действуют на всё, что платформа добывает.</li>
          </ul>
        </Fold>
      </div>
    </div>
  );
}

function BuildPlatform({ first }: { first: boolean }) {
  const galaxy = useGameStore((s) => GALAXIES[s.galaxies.currentGalaxyId]);
  const credits = useGameStore((s) => s.currency.credits);
  const influence = useGameStore((s) => s.currency.influence);
  // Платформа — только когда открыта турель платформы (bigplan 58): иначе первая волна забирает её целиком.
  const lockTech = useGameStore((s) => platformBuildLock(s.research.technologies));

  const price = { credits: PLATFORM_CREDIT_COST.get(), influence: PLATFORM_INFLUENCE_COST.get() };
  const lacks = [
    ...(credits.lt(price.credits) ? [`${formatNumber(D(price.credits).sub(credits))} ₡`] : []),
    ...(influence.lt(price.influence) ? [`влияния ${formatNumber(D(price.influence).sub(influence))}`] : []),
  ];

  const build = async () => {
    const facts = newPlatformFacts();
    if (!facts) return;
    const agreed = await askConfirm({
      title: `Платформа в «${galaxyPlainName(galaxy.name)}»?`,
      message: newPlatformMessage(facts),
      confirmText: 'Построить',
      type: canAffordTurret(facts) ? 'confirm' : 'warning',
    });
    if (!agreed) return;
    const { galaxies, createPlatform } = useGameStore.getState();
    const known = new Set(galaxies.platforms.map((p) => p.id));
    createPlatform(galaxy.id, nextPlatformName(galaxies.platforms, galaxies.lostPlatforms));
    // До первой волны две минуты: сразу показываем пустую платформу, а не список, где её ещё надо найти.
    const built = useGameStore.getState().galaxies.platforms.find((p) => !known.has(p.id));
    if (built) goToPlatform(built.id);
  };

  return (
    <section className="space-y-1.5 rounded border border-edge p-3">
      <h3 className="font-semibold text-content-secondary">{first ? 'Построить платформу' : 'Построить ещё'}</h3>
      <ActionButton
        block
        tone={first ? 'primary' : 'default'}
        onClick={() => void build()}
        reason={
          lockTech
            ? `Нужна технология «${technologyLabel(lockTech)}»`
            : lacks.length > 0
              ? `Не хватает: ${lacks.join(', ')}`
              : null
        }
      >
        Построить в «{galaxyPlainName(galaxy.name)}»
      </ActionButton>
      <p className="text-content-secondary">
        Цена: {formatNumber(price.credits)} ₡ и {formatNumber(price.influence)} влияния. Дальше — турель и электростанция на ней.
      </p>
      {lockTech && (
        <p className="text-content-muted">
          Враги приходят через пару минут после постройки, и без «Защитной Турели» сбивать их нечем.{' '}
          <PlaceLink target={{ to: 'technology', technologyId: lockTech }}>Исследовать «{technologyLabel(lockTech)}»</PlaceLink>
        </p>
      )}
      <p className="text-content-muted">
        Нужна другая галактика — выберите её: <PlaceLink target={{ to: 'section', section: 'galaxies' }}>Галактики</PlaceLink>
      </p>
    </section>
  );
}

/** Топливо перевозок и автовывоз: резерв и кнопка покупки видны и при выключенном вывозе (bigplan 45). */
function Transport() {
  const enabled = useGameStore((s) => s.galaxies.autoTransportEnabled);
  const toggle = useGameStore((s) => s.toggleAutoTransport);
  const reserve = useGameStore((s) => s.galaxies.fuelReserve);
  const liquidFuel = useGameStore((s) => s.resources.liquid_fuel?.amount ?? ZERO);
  const gasoline = useGameStore((s) => s.resources.gasoline?.amount ?? ZERO);
  const credits = useGameStore((s) => s.currency.credits);
  const buyFuel = useGameStore((s) => s.buyFuel);
  const hasPlatforms = useGameStore((s) => s.galaxies.platforms.length > 0);

  const total = totalTransportFuel({ reserve, liquidFuel, gasoline });
  const low = total.lt(LOW_FUEL);

  return (
    <>
      {low && hasPlatforms && (
        <Alert tone="warning">
          Топлива для перевозок почти нет: караван не отправить, автовывоз стоит. Купите резерв ниже — он есть на любой планете.
        </Alert>
      )}
      <Fold title="Автовывоз на базу" note={enabled ? 'включён' : 'выключен'} className="mt-2">
        <div className="space-y-2">
          <p className="text-content-secondary">{autoTransportRule(AUTO_TRANSPORT_FUEL_PER_SECOND.get(), AUTO_TRANSPORT_KEEP_SHARE.get())}</p>
          <ActionButton tone={enabled ? 'default' : 'primary'} onClick={toggle}>
            {enabled ? 'Выключить автовывоз' : 'Включить автовывоз'}
          </ActionButton>
        </div>
      </Fold>
      <Fold title="Топливо караванов и автовывоза" note={<span className={low ? 'text-warning' : ''}>{formatNumber(total)}</span>}>
        <div className="space-y-2">
          <p className="text-content-secondary">
            Тратится по порядку: резерв {formatNumber(reserve)} → {resourceLabel('liquid_fuel').toLowerCase()} {formatNumber(liquidFuel)} →{' '}
            {resourceLabel('gasoline').toLowerCase()} {formatNumber(gasoline)}. Станции на платформах это топливо не берут.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {FUEL_PACKS.map((amount) => {
              const lack = D(amount * FUEL_PRICE).sub(credits);
              return (
                <ActionButton key={amount} onClick={() => buyFuel(amount)} reason={lack.gt(0) ? `Не хватает ${formatNumber(lack)} ₡` : null}>
                  +{formatNumber(amount)} за {formatNumber(amount * FUEL_PRICE)} ₡
                </ActionButton>
              );
            })}
          </div>
        </div>
      </Fold>
    </>
  );
}

/** Погибшие платформы: сообщение живёт пять секунд, а понять, куда делись вложения, нужно и через час. */
function LostPlatforms({ lost, onDismiss }: { lost: readonly LostPlatform[]; onDismiss: () => void }) {
  if (lost.length === 0) return null;
  return (
    <section className="rounded border border-danger/40 bg-danger/10 p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="font-semibold text-danger">
          {lost.length === 1 ? 'Погибла платформа' : `Погибли ${lost.length} ${plural(lost.length, 'платформа', 'платформы', 'платформ')}`}
        </h3>
        <button type="button" onClick={onDismiss} className="btn hud-touch px-2.5 py-1 text-[0.75rem]">
          Понятно
        </button>
      </div>
      <ul className="space-y-1 text-content-secondary">
        {lost.map((loss) => (
          <li key={loss.id}>
            {new Date(loss.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} — {loss.name},{' '}
            <IconText>{GALAXIES[loss.galaxyId]?.name}</IconText>. {platformLossReason(loss)}
          </li>
        ))}
      </ul>
    </section>
  );
}
