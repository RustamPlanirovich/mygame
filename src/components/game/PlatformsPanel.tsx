/**
 * РАЗДЕЛ «ПЛАТФОРМЫ» (раскладка — bigplan 73).
 *
 * Карточки всех платформ, а не одной текущей галактики: погибающая в соседней не была видна ниоткуда. Дальше —
 * постройка новой, а вывоз и топливо, которые меняют раз за забег, свёрнуты внизу.
 */
import { useMemo } from 'react';
import { GALAXIES } from '../../core/constants/galaxies';
import type { LostPlatform } from '../../core/gameTypes';
import { resourceLabel } from '../../core/i18n/label';
import { plural } from '../../core/i18n/plural';
import { D, formatNumber, formatPercent, formatPrice } from '../../core/math/format';
import { AUTO_TRANSPORT_FUEL_PER_SECOND, AUTO_TRANSPORT_KEEP_SHARE } from '../../core/systems/platformExport';
import { platformBattleContext, platformViews } from '../../core/systems/platformSafety';
import { autoTransportRule, platformLossReason } from '../../core/systems/platformTexts';
import { totalTransportFuel } from '../../core/systems/transportFuel';
import { useGameStore } from '../../features/gameStore';
import { ActionButton, Alert, EmptyState, Fold, Switch } from '../ui';
import { GameIcon, IconText } from '../ui/icons';
import { BuildPlatform } from './platforms/BuildPlatform';
import { PlatformCard } from './platforms/PlatformCard';

/** Ниже этого караван не отправить: предупреждаем, не дожидаясь отказа. */
const LOW_FUEL = 10;
/** 10 кредитов за единицу — см. buyFuel в сторе. */
const FUEL_PRICE = 10;
const FUEL_PACKS = [100, 1000];
const ZERO = D(0);

export function PlatformsPanel() {
  const platforms = useGameStore((s) => s.galaxies.platforms);
  const currentGalaxyId = useGameStore((s) => s.galaxies.currentGalaxyId);
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  const lost = useGameStore((s) => s.galaxies.lostPlatforms);
  const dismissLost = useGameStore((s) => s.dismissLostPlatforms);
  const buildings = useGameStore((s) => s.buildings);
  const fleet = useGameStore((s) => s.fleet);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const galaxies = useGameStore((s) => s.proceduralGalaxies.galaxies);

  const battle = useMemo(
    () => platformBattleContext(buildings, fleet, activePolicies, galaxies),
    [buildings, fleet, activePolicies, galaxies],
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
          hint="Платформа — вторая маленькая база в другой галактике: своя сетка, свои жилы, а добытое едет к вам."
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
            <li>Газовой и бензиновой станции нужно топливо со склада платформы: кончилось — встают и станция, и турели. Возить его может автовывоз.</li>
            <li>Врагов сбивают «Защитные Турели» на самой платформе и приписанные корабли. Турель базы здесь не работает.</li>
            <li>Бонусы галактики действуют на всё, что платформа добывает.</li>
          </ul>
        </Fold>
      </div>
    </div>
  );
}

/** Топливо перевозок и автовывоз: резерв и кнопка покупки видны и при выключенном вывозе (bigplan 45). */
function Transport() {
  const enabled = useGameStore((s) => s.galaxies.autoTransportEnabled);
  const toggle = useGameStore((s) => s.toggleAutoTransport);
  const bringsFuel = useGameStore((s) => s.galaxies.autoFuelEnabled);
  const toggleFuel = useGameStore((s) => s.toggleAutoFuel);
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
          <Switch checked={enabled} onChange={toggle}>
            Возить добытое на базу
          </Switch>
          <Switch
            checked={enabled && bringsFuel}
            disabled={!enabled}
            onChange={toggleFuel}
            hint={
              enabled
                ? `Тем же рейсом, со склада базы: пока бак не наполнится на ${formatPercent(AUTO_TRANSPORT_KEEP_SHARE.get(), 0)}`
                : 'Сначала включите сам автовывоз'
            }
          >
            Обратным рейсом привозить топливо станциям
          </Switch>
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
                <ActionButton key={amount} onClick={() => buyFuel(amount)} reason={lack.gt(0) ? `Не хватает ${formatPrice(lack)} ₡` : null}>
                  +{formatPrice(amount)} за {formatPrice(amount * FUEL_PRICE)} ₡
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
