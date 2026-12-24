/**
 * КАРТОЧКА ПЛАТФОРМЫ (раскладка — bigplan 73).
 *
 * Сверху — держится ли она и три дела: перейти, починить, прислать корабль. «Перейти» пряталась за шестерёнкой
 * без подписи, а красная корзина стояла к ней вплотную: теперь у перехода есть слова, а удаление — в «Ещё».
 */
import type { SpacePlatform } from '../../../core/gameTypes';
import { GALAXIES } from '../../../core/constants/galaxies';
import { resourceLabel } from '../../../core/i18n/label';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import { fleetRoster } from '../../../core/systems/fleetBattle';
import {
  platformUpgradeCost,
  repairOffers,
  type PlatformRepairPart,
  type PlatformUpgradeType,
} from '../../../core/systems/platformCost';
import type { PlatformView } from '../../../core/systems/platformSafety';
import { removePlatformMessage } from '../../../core/systems/platformTexts';
import { askConfirm } from '../../../features/confirmStore';
import { useGameStore } from '../../../features/gameStore';
import { goToPlatform } from '../../../features/platformNavigation';
import { useSectionOpen } from '../../../hooks/useSectionOpen';
import { ActionButton, Fold, Meter } from '../../ui';
import { IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';
import { PlatformStatus } from './PlatformStatus';

const VERDICT_CLASS = { danger: 'text-danger font-bold', warning: 'text-warning font-semibold', ok: 'text-accent' } as const;

const REPAIR_LABEL: Record<PlatformRepairPart, string> = { hull: 'Корпус', armor: 'Броня', shield: 'Щит' };

const UPGRADES: { type: PlatformUpgradeType; label: string; gives: string }[] = [
  { type: 'defense', label: 'Защита', gives: 'корпус и щит ×1.5, броня ×1.4 за уровень' },
  { type: 'mining', label: 'Добыча', gives: '+50% к добыче за уровень' },
  { type: 'storage', label: 'Хранилище', gives: '+50% к вместимости за уровень' },
];

const SMALL = 'btn hud-touch px-2.5 py-1 text-[0.75rem]';

export function PlatformCard({ view, isActive }: { view: PlatformView; isActive: boolean }) {
  const { platform, battle, verdict } = view;
  const credits = useGameStore((s) => s.currency.credits);
  const repair = useGameStore((s) => s.repairPlatform);
  const upgrade = useGameStore((s) => s.upgradePlatform);
  const remove = useGameStore((s) => s.removePlatform);
  const leave = useGameStore((s) => s.setActivePlatform);

  const hull = battle.threat.hullRatio;
  const repairs = repairOffers(platform);
  const lack = repairs ? repairs.all.cost.sub(credits) : D(0);
  const buildings = Object.keys(platform.grid.tiles ?? {}).length;
  const levels = UPGRADES.map(({ type }) => platform.upgrades?.[type] ?? 0);

  const askRemove = async () => {
    // Спрашиваем всегда: настройка «Подтверждение сноса» — про здания, а здесь уходит вся вторая база.
    const agreed = await askConfirm({
      title: `Удалить платформу «${platform.name}»?`,
      message: removePlatformMessage(buildings),
      confirmText: 'Удалить',
      type: 'alert',
    });
    if (agreed) remove(platform.id);
  };

  return (
    <article className={`space-y-2.5 rounded border p-3 ${verdict.tone === 'danger' ? 'border-danger/60' : isActive ? 'border-accent/60' : 'border-edge'}`}>
      <header>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="min-w-0 truncate text-sm font-bold">{platform.name}</h3>
          <span className="shrink-0 text-content-muted">
            {isActive ? 'вы здесь · ' : ''}
            <IconText>{GALAXIES[platform.galaxyId]?.name}</IconText>
          </span>
        </div>
        <p className={VERDICT_CLASS[verdict.tone]}>{verdict.text}</p>
      </header>

      <div>
        <Meter value={hull} tone={hull < 0.25 ? 'danger' : hull < 0.5 ? 'warning' : 'accent'} />
        <p className="mt-1 text-content-muted">
          Корпус {formatNumber(platform.hp)} / {formatNumber(platform.maxHp)}
          {platform.maxArmor.gt(0) && ` · броня ${formatNumber(platform.armor)} / ${formatNumber(platform.maxArmor)}`}
          {platform.shieldMaxHp.gt(0) && ` · щит ${formatNumber(platform.shieldHp)} / ${formatNumber(platform.shieldMaxHp)}`}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-1.5">
        {isActive ? (
          <ActionButton onClick={() => leave(null)}>Вернуться на базу</ActionButton>
        ) : (
          <ActionButton tone="primary" onClick={() => goToPlatform(platform.id)}>
            Перейти на платформу
          </ActionButton>
        )}
        {repairs && (
          <ActionButton onClick={() => repair(platform.id, 'all')} reason={lack.gt(0) ? `Не хватает ${formatNumber(lack)} ₡` : null}>
            Починить · {formatNumber(repairs.all.cost)} ₡
          </ActionButton>
        )}
        <SendShip platform={platform} needed={verdict.tone !== 'ok'} />
      </div>

      <PlatformStatus platform={platform} buildings={buildings} />

      <Fold title="Улучшения" note={UPGRADES.map(({ label }, i) => `${label.toLowerCase()} ${levels[i]}`).join(' · ')}>
        <ul className="space-y-1.5">
          {UPGRADES.map(({ type, label, gives }, i) => {
            const cost = platformUpgradeCost(type, levels[i]);
            const short = D(cost).sub(credits);
            return (
              <li key={type} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p>
                    <b>{label}</b> · уровень {levels[i]}
                  </p>
                  <p className="text-content-muted">{gives}</p>
                  {short.gt(0) && <p className="text-warning">Не хватает {formatNumber(short)} ₡</p>}
                </div>
                <button type="button" className={`${SMALL} shrink-0`} disabled={short.gt(0)} onClick={() => upgrade(platform.id, type)}>
                  {formatNumber(cost)} ₡
                </button>
              </li>
            );
          })}
        </ul>
      </Fold>

      <Fold title="Склад и оборона" note={`турелей ${battle.defense.turretCount}, кораблей ${battle.guards}`}>
        <Contents view={view} />
      </Fold>

      <Fold title="Ещё">
        {repairs && repairs.parts.length > 0 && (
          <div className="mb-3">
            <p className="mb-1 text-content-muted">Починить по частям:</p>
            <div className="flex flex-wrap gap-1.5">
              {repairs.parts.map(({ type, cost }) => (
                <button
                  key={type}
                  type="button"
                  className={SMALL}
                  disabled={credits.lt(cost)}
                  onClick={() => repair(platform.id, type)}
                >
                  {REPAIR_LABEL[type as PlatformRepairPart]} · {formatNumber(cost)} ₡
                </button>
              ))}
            </div>
          </div>
        )}
        <ActionButton tone="danger" onClick={() => void askRemove()}>
          Удалить платформу
        </ActionButton>
      </Fold>
    </article>
  );
}

/** Отправить на пост сильнейший корабль из резерва; резерва нет — показать, где его строят. */
function SendShip({ platform, needed }: { platform: SpacePlatform; needed: boolean }) {
  const open = useSectionOpen('fleet');
  const reserve = useGameStore((s) => fleetRoster(s.fleet.ships).reserve);
  const assignShip = useGameStore((s) => s.assignShip);
  if (!open) return null;
  if (reserve.length === 0) {
    return needed ? (
      <p className="self-center text-content-muted">
        Свободных кораблей нет: <PlaceLink target={{ to: 'section', section: 'fleet' }}>Флот</PlaceLink>
      </p>
    ) : null;
  }
  return (
    <ActionButton onClick={() => assignShip(reserve[0].id, platform.id)} title={`Сильнейший из резерва: ${reserve[0].name}`}>
      Прислать корабль · в резерве {reserve.length}
    </ActionButton>
  );
}

function Contents({ view: { platform, battle } }: { view: PlatformView }) {
  const stock = Object.entries(platform.resources ?? {}).filter(([, res]) => res?.amount?.gt(0));
  const { defense, guards, threat } = battle;
  return (
    <div className="space-y-2">
      {stock.length === 0 ? (
        <p className="text-content-muted">Склад платформы пуст.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
          {stock.map(([id, res]) => (
            <li key={id} className="flex justify-between gap-2">
              <span className="min-w-0 truncate text-content-secondary">{resourceLabel(id)}</span>
              <span className="font-mono tabular-nums">{formatNumber(res.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-content-secondary">
        Турелей {defense.turretCount} · радаров {defense.radarCount} · бронепластин {defense.armorCount} · кораблей {guards}
      </p>
      <p className="text-content-secondary">
        Урон обороны {formatNumber(threat.defenseDps)}/с · щит восстанавливает {formatNumber(defense.shieldRegenPerSecond)}/с
        {threat.enemies > 0 && ` · врагов ${threat.enemies}, бьют ${formatNumber(threat.incomingDps)}/с`}
      </p>
      {defense.damageTakenMultiplier < 1 && (
        <p className="text-content-muted">До платформы доходит {formatPercent(defense.damageTakenMultiplier, 0)} вражеского урона.</p>
      )}
    </div>
  );
}
