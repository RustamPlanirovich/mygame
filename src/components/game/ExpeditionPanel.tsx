/**
 * РАЗДЕЛ «ЭКСПЕДИЦИЯ» (раскладка — bigplan 73): запуск с длительностью и шансами → отчёт → модули.
 *
 * Кнопка запуска стояла последней, под модулями корабля, а отчёт — строкой в 10 px над ними.
 */
import { SHIP_MODULE_DEFS, SHIP_SLOT_LABEL } from '../../core/constants/ship';
import type { ResourceType, ShipModuleId, ShipSlot, StarChartUpgradeId } from '../../core/gameTypes';
import { STAR_CHART_UPGRADE_DEFS } from '../../core/constants/starChart';
import { D, formatMultiplier } from '../../core/math/format';
import { EXPEDITION_COST, expeditionPlan } from '../../core/systems/expeditionLoot';
import { formatRemaining } from '../../core/systems/jobs';
import { canPay, costLines } from '../../core/systems/shipCost';
import { shortageRows } from '../../core/systems/shortage';
import { pieces } from '../../core/systems/spotDeal';
import { useGameStore } from '../../features/gameStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { calculateArtifactBonuses, canEquipArtifact } from '../../utils/artifactHelpers';
import { ActionButton } from '../ui';
import { CostText, Shortage } from './fleet/Cost';
import { PlaceLink } from './PlaceLink';

const SLOTS: ShipSlot[] = ['hull', 'engine', 'cargo'];
const RECON = { to: 'icarus', tab: 'recon' } as const;

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function ExpeditionPanel() {
  return (
    <div className="space-y-3 p-3 text-[0.75rem] leading-snug">
      <Launch />
      <Report />
      <section className="space-y-2">
        <h3 className="text-sm font-bold">Модули корабля</h3>
        {SLOTS.map((slot) => (
          <ModuleSlot key={slot} slot={slot} />
        ))}
        <ReconNote />
      </section>
    </div>
  );
}

/**
 * Что даёт «Разведка» и сколько на неё накоплено деталей. Детали тратят только там, а счётчик стоял у модулей и звал
 * улучшать то, что уже на пределе (bigplan 77).
 */
function ReconNote() {
  const parts = useGameStore((s) => s.meta.blueprints);
  const done = useGameStore((s) => Object.entries(STAR_CHART_UPGRADE_DEFS).every(([id, def]) => s.starChart.levels[id as StarChartUpgradeId] >= def.maxLevel));
  if (done) return <p className="text-content-muted">«Разведка» улучшена до предела: быстрее и чаще уже не выйдет.</p>;
  return (
    <p className="text-content-muted">
      Быстрее летать и чаще встречать аномалии помогает <PlaceLink target={RECON}>Разведка</PlaceLink>. Деталей матрицы на неё:{' '}
      {pieces(D(parts))}
    </p>
  );
}

function Launch() {
  const active = useGameStore((s) => s.expedition.active);
  const endsAt = useGameStore((s) => s.expedition.endsAt);
  const ship = useGameStore((s) => s.ship);
  const starChart = useGameStore((s) => s.starChart);
  const energy = useGameStore((s) => s.resources.energy.amount);
  const steel = useGameStore((s) => s.resources.steel.amount);
  const start = useGameStore((s) => s.startExpedition);
  const success = useGameStore((s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).expeditionSuccess);
  const now = useNowTicker(1000);

  const scannersFull = starChart.levels.anomaly >= STAR_CHART_UPGRADE_DEFS.anomaly.maxLevel;
  const { durationMs, rewardMult, chances } = expeditionPlan(ship, starChart, success);
  const have: Partial<Record<string, typeof energy>> = { energy, steel };
  const lines = costLines(EXPEDITION_COST, (id) => have[id]);

  return (
    <section className="space-y-2">
      <ActionButton
        block
        tone="primary"
        onClick={start}
        reason={active ? `В пути: вернётся через ${formatRemaining(endsAt - now)}` : canPay(lines) ? null : 'Не хватает ресурсов на вылет'}
      >
        Отправить на разведку · {formatRemaining(durationMs)}
      </ActionButton>
      <p className="text-content-secondary">
        Цена: <CostText lines={lines} />
      </p>
      {!active && <Shortage rows={shortageRows(lines, useGameStore.getState())} />}
      <ul className="space-y-0.5 text-content-secondary">
        <li>Добыча: руда, лёд и углерод, {formatMultiplier(rewardMult)}. Приходит на склад базы — что не влезло, пропадает.</li>
        <li>Шанс привезти ещё и сталь: {percent(chances.steel)}</li>
        <li>
          Аномалия (ещё сталь и деталь матрицы): {percent(chances.anomaly)}
          {scannersFull ? (
            ' (предел)'
          ) : (
            <>
              {' '}
              · <PlaceLink target={RECON}>поднять: Сканеры</PlaceLink>
            </>
          )}
        </li>
        {success > 1 && <li>Артефакты поднимают оба шанса: {formatMultiplier(success)}</li>}
      </ul>
    </section>
  );
}

function Report() {
  const report = useGameStore((s) => s.expedition.lastReport);
  const found = useGameStore((s) => s.artifacts.discovered.find((a) => a.id === s.expedition.foundArtifactId));
  const equipped = useGameStore((s) => s.artifacts.equipped);
  const discovered = useGameStore((s) => s.artifacts.discovered);
  const maxSlots = useGameStore((s) => s.artifacts.maxSlots);
  const equip = useGameStore((s) => s.equipArtifact);
  if (!report && !found) return null;
  const worn = found ? equipped.includes(found.id) : false;

  return (
    <section className="space-y-2 rounded border border-edge p-3">
      {report && <p className="text-content-primary">{report}</p>}
      {found && (
        <div className="space-y-1">
          <p className="font-semibold text-accent">Древний артефакт: {found.name}</p>
          {worn && <p className="text-content-muted">Надет и действует.</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {!worn && (
              <ActionButton
                tone="primary"
                onClick={() => equip(found.id)}
                reason={canEquipArtifact(found, equipped, discovered, maxSlots) ? null : 'Нет свободных мест: снимите другой артефакт'}
              >
                Надеть
              </ActionButton>
            )}
            <PlaceLink target={{ to: 'section', section: 'artifacts' }}>Все артефакты</PlaceLink>
          </div>
        </div>
      )}
    </section>
  );
}

/** Что даёт модуль — тем же, что считает вылет. */
function moduleEffect(id: ShipModuleId): string {
  const { expeditionDurationMult, rewardMult, steelBonusChanceAdd } = SHIP_MODULE_DEFS[id];
  const signed = (share: number) => `${share > 0 ? '+' : '−'}${Math.round(Math.abs(share) * 100)}%`;
  return [
    expeditionDurationMult !== 1 && `время ${signed(expeditionDurationMult - 1)}`,
    rewardMult !== 1 && `добыча ${signed(rewardMult - 1)}`,
    steelBonusChanceAdd !== 0 && `шанс стали ${signed(steelBonusChanceAdd)}`,
  ]
    .filter(Boolean)
    .join(', ');
}

function ModuleSlot({ slot }: { slot: ShipSlot }) {
  const active = useGameStore((s) => s.expedition.active);
  const installed = useGameStore((s) => s.ship.installed[slot]);
  const unlocked = useGameStore((s) => s.ship.unlocked);
  const resources = useGameStore((s) => s.resources);
  const select = useGameStore((s) => s.selectShipModule);
  const unlock = useGameStore((s) => s.unlockShipModule);

  const all = Object.values(SHIP_MODULE_DEFS).filter((def) => def.slot === slot);
  const owned = all.filter(({ id }) => unlocked[id]);
  const inFlight = active ? 'Корабль в пути' : null;

  return (
    <article className="space-y-1.5 rounded border border-edge p-3">
      <p>
        <span className="text-content-muted">{SHIP_SLOT_LABEL[slot]}:</span>{' '}
        <b>{SHIP_MODULE_DEFS[installed]?.name ?? 'не установлен'}</b>
        {all[all.length - 1]?.id === installed && <span className="text-accent"> · лучший</span>}
        {moduleEffect(installed) && <span className="text-content-muted"> · {moduleEffect(installed)}</span>}
      </p>
      {/* Прежний модуль хуже во всём, и вернуть его незачем: список звал выбирать из одного. */}
      {owned
        .filter((def) => all.indexOf(def) > all.findIndex(({ id }) => id === installed))
        .map(({ id, name }) => (
          <ActionButton key={id} onClick={() => select(slot, id)} reason={inFlight}>
            Поставить «{name}»
          </ActionButton>
        ))}
      {all
        .filter(({ id }) => !unlocked[id])
        .map(({ id, name, cost }) => {
          const lines = costLines(cost, (res) => resources[res as ResourceType]?.amount);
          return (
            <div key={id} className="space-y-1">
              <ActionButton onClick={() => unlock(id)} reason={inFlight ?? (canPay(lines) ? null : 'Не хватает ресурсов')}>
                Собрать «{name}»
              </ActionButton>
              <p className="text-content-secondary">
                {moduleEffect(id)} · <CostText lines={lines} />
              </p>
            </div>
          );
        })}
    </article>
  );
}
