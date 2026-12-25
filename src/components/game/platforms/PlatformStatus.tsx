/**
 * ЧТО ДАЁТ ПЛАТФОРМА, ЕЁ ЭНЕРГИЯ, ТОПЛИВО И РАЗБОР ПРОСТОЯ (bigplan 45, 73, 77).
 *
 * Платформа была чёрным ящиком: ресурсы либо росли, либо нет, и почему — не говорилось нигде. Причина каждой
 * вставшей клетки названа и остаётся на виду, а не в свёрнутом блоке: пустой бак гасит и турели. Числа и слова
 * складывает core/systems/platformCard.ts.
 */
import type { BuildPanelCategory, ResourceType } from '../../../core/gameTypes';
import { useMemo } from 'react';
import { resourceLabel } from '../../../core/i18n/label';
import { D } from '../../../core/math/format';
import { platformEnergyLines, platformYield, type CardLine } from '../../../core/systems/platformCard';
import { fuelAdvice, platformFuelLine, type FuelTone } from '../../../core/systems/platformFuel';
import type { PlatformView } from '../../../core/systems/platformSafety';
import { totalTransportFuel } from '../../../core/systems/transportFuel';
import { useGameStore } from '../../../features/gameStore';
import { goToPlatform } from '../../../features/platformNavigation';
import { Alert } from '../../ui';
import { PlaceLink } from '../PlaceLink';

const FUEL_CLASS: Record<FuelTone, string> = {
  ok: 'text-content-muted',
  warning: 'text-warning',
  danger: 'text-danger font-semibold',
};

const LINE_CLASS: Record<CardLine['tone'], string> = {
  ok: 'text-content-secondary',
  muted: 'text-content-muted',
  warning: 'text-warning',
};

/** Каталог самой платформы: ссылка из её карточки не имеет права увести на базу (bigplan 77). */
function Catalog({ platformId, category, children }: { platformId: string; category: BuildPanelCategory; children: string }) {
  const here = useGameStore((s) => s.galaxies.activePlatformId === platformId);
  return (
    <PlaceLink target={{ to: 'catalog', category }} stayOnGrid onGo={here ? undefined : () => goToPlatform(platformId)}>
      {children}
    </PlaceLink>
  );
}

/** Форма каравана с этим грузом для этой платформы. */
const Bring = ({ platformId, cargo }: { platformId: string; cargo: readonly ResourceType[] }) => (
  <PlaceLink target={{ to: 'caravan', platformId, cargo: cargo.join(',') }}>Караваны</PlaceLink>
);

/** Сколько ресурсов назвать в одной строке. */
const INPUTS_SHOWN = 4;
const ZERO = D(0);

export function PlatformStatus({ view: { platform, battle }, buildings }: { view: PlatformView; buildings: number }) {
  const { status } = platform;
  const catalog = useGameStore((s) => s.buildings);
  const base = useGameStore((s) => s.resources);
  const autoTransport = useGameStore((s) => s.galaxies.autoTransportEnabled);
  const autoFuel = useGameStore((s) => s.galaxies.autoFuelEnabled);
  const reserve = useGameStore((s) => s.galaxies.fuelReserve);
  const buildingsById = useMemo(() => new Map(catalog.map((b) => [b.id, b])), [catalog]);

  if (buildings === 0) {
    return (
      <p className="text-content-muted">
        Платформа пуста. Поставьте электростанцию, турель и добытчики: энергия у платформы своя, с базы она не передаётся.{' '}
        <Catalog platformId={platform.id} category="energy">Электростанции</Catalog>
      </p>
    );
  }
  if (!status) return null;

  const transportFuel = totalTransportFuel({
    reserve,
    liquidFuel: base.liquid_fuel?.amount ?? ZERO,
    gasoline: base.gasoline?.amount ?? ZERO,
  });
  const gives = platformYield(platform, { buildingsById, base, autoTransport, transportFuel });
  const energy = platformEnergyLines(status, platform.resources.energy?.amount ?? ZERO, battle);
  // О топливе говорит своя строка: «сырьё» — это про заводы.
  const inputs = status.missingInputs.filter((r) => !status.fuel.some((f) => f.resource === r));
  const shortFuel = status.fuel.filter((f) => platformFuelLine(f).tone !== 'ok');
  // Турели, щиты и склады ничего не выпускают, но без энергии стоят и они.
  const working = status.working + (status.energyEfficiency > 0 ? status.support : 0);
  const idle = [
    status.noPower > 0 && `без энергии — ${status.noPower}`,
    status.noFuel > 0 && `станций без топлива — ${status.noFuel}`,
    status.noInput > 0 && `без сырья — ${status.noInput}`,
    status.noDeposit > 0 && `не на своей жиле — ${status.noDeposit}`,
    status.storageFull > 0 && `склад полон — ${status.storageFull}`,
    status.building > 0 && `строится — ${status.building}`,
  ].filter(Boolean);

  return (
    <div className="space-y-1.5">
      {gives.lines.map((line) => (
        <p key={line.text} className={LINE_CLASS[line.tone]}>
          {line.text}
          {gives.idle && (
            <>
              {' '}
              <Catalog platformId={platform.id} category="mining">Добытчики</Catalog>
            </>
          )}
        </p>
      ))}

      <p className="text-content-secondary">
        Работают {working} из {buildings}
        {idle.length > 0 && <span className="text-content-muted">, стоят: {idle.join(', ')}</span>}
      </p>
      {energy.lines.map((line, i) => (
        <p key={line.text} className={LINE_CLASS[line.tone]}>
          {line.text}
          {/* Есть станция без топлива — вторая такая же не поможет: совет ниже, у топлива. */}
          {energy.short && status.noFuel === 0 && i === energy.lines.length - 1 && (
            <>
              .{' '}
              <Catalog platformId={platform.id} category="energy">Электростанции</Catalog>
            </>
          )}
        </p>
      ))}

      {status.fuel.map((fuel) => {
        const line = platformFuelLine(fuel);
        return (
          <p key={fuel.resource} className={FUEL_CLASS[line.tone]}>
            {line.text}
          </p>
        );
      })}
      {shortFuel.length > 0 && (
        <Alert tone="warning">
          {fuelAdvice(shortFuel)} <Bring platformId={platform.id} cargo={shortFuel.map((f) => f.resource)} />
          {/* Бака хватает минут на десять: о том, что возить можно не самому, говорим здесь же. */}
          {!(autoTransport && autoFuel) && ' Чтобы не возить самому, включите подвоз в «Автовывозе» внизу раздела.'}
        </Alert>
      )}

      {inputs.length > 0 && (
        <Alert tone="warning">
          Не хватает сырья: {inputs.slice(0, INPUTS_SHOWN).map(resourceLabel).join(', ')}
          {inputs.length > INPUTS_SHOWN ? ' и др.' : ''}. Добывайте его здесь же или привезите: <Bring platformId={platform.id} cargo={inputs} />
        </Alert>
      )}
      {status.storageFull > 0 && (
        <p className="text-content-muted">Склад полон: включите автовывоз внизу раздела, отправьте караван или улучшите «Хранилище».</p>
      )}
    </div>
  );
}
