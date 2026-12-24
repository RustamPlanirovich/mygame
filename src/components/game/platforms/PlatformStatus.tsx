/**
 * ЭНЕРГИЯ ПЛАТФОРМЫ, ТОПЛИВО И РАЗБОР ПРОСТОЯ (bigplan 45, 73).
 *
 * Платформа была чёрным ящиком: ресурсы либо росли, либо нет, и почему — не говорилось нигде. Причина каждой
 * вставшей клетки названа и остаётся на виду, а не в свёрнутом блоке: пустой бак гасит и турели.
 */
import type { SpacePlatform } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import { fuelAdvice, platformFuelLine, type FuelTone } from '../../../core/systems/platformFuel';
import { useGameStore } from '../../../features/gameStore';
import { Alert } from '../../ui';
import { PlaceLink } from '../PlaceLink';

const FUEL_CLASS: Record<FuelTone, string> = {
  ok: 'text-content-muted',
  warning: 'text-warning',
  danger: 'text-danger font-semibold',
};

const Caravans = () => <PlaceLink target={{ to: 'section', section: 'logistics' }}>Караваны</PlaceLink>;

/** Сколько ресурсов назвать в одной строке. */
const INPUTS_SHOWN = 4;

export function PlatformStatus({ platform, buildings }: { platform: SpacePlatform; buildings: number }) {
  const { status } = platform;
  const here = useGameStore((s) => s.galaxies.activePlatformId === platform.id);

  if (buildings === 0) {
    return (
      <p className="text-content-muted">
        Платформа пуста. {here ? 'Поставьте' : 'Перейдите на неё и поставьте'} электростанцию, турель и добытчики: энергия у платформы своя,
        с базы она не передаётся.{' '}
        {here && <PlaceLink target={{ to: 'catalog', category: 'energy' }}>Электростанции</PlaceLink>}
      </p>
    );
  }
  if (!status) return null;

  const deficit = status.energyConsumption > status.energyProduction;
  // О топливе говорит своя строка: «сырьё» — это про заводы.
  const inputs = status.missingInputs.filter((r) => !status.fuel.some((f) => f.resource === r));
  const shortFuel = status.fuel.filter((f) => platformFuelLine(f).tone !== 'ok');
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
      <p className="text-content-secondary">
        Работают {status.working} из {buildings} ·{' '}
        <span className={deficit ? 'font-semibold text-warning' : ''}>
          энергия {formatNumber(D(status.energyProduction))} из {formatNumber(D(status.energyConsumption))} ⚡/с
          {deficit && ` (${formatPercent(status.energyEfficiency, 0)})`}
        </span>
      </p>
      {idle.length > 0 && <p className="text-content-muted">Стоят: {idle.join(', ')}</p>}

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
          {fuelAdvice(shortFuel)} <Caravans />
        </Alert>
      )}

      {/* Есть станция без топлива — вторая такая же не поможет: совет выше, у топлива. */}
      {status.noPower > 0 && status.noFuel === 0 && (
        <Alert tone="warning">Зданиям не хватает энергии: поставьте электростанцию на самой платформе — с базы энергия не передаётся.</Alert>
      )}
      {inputs.length > 0 && (
        <Alert tone="warning">
          Не хватает сырья: {inputs.slice(0, INPUTS_SHOWN).map(resourceLabel).join(', ')}
          {inputs.length > INPUTS_SHOWN ? ' и др.' : ''}. Добывайте его здесь же или привезите: <Caravans />
        </Alert>
      )}
      {status.storageFull > 0 && (
        <p className="text-content-muted">Склад полон: включите автовывоз внизу раздела, отправьте караван или улучшите «Хранилище».</p>
      )}
    </div>
  );
}
