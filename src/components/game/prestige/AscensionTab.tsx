/**
 * ВКЛАДКА «ВОЗНЕСЕНИЕ» (bigplan 73): чего не хватает → что уйдёт → кнопка. Требования стояли под двумя блоками
 * множителей, и «сколько до него осталось» искали прокруткой.
 *
 * Усиления за AP поднимаются наверх, когда на них есть очки: после вознесения сюда приходят именно за ними.
 */
import { useMemo, useState } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { askConfirm } from '../../../features/confirmStore';
import { ascendWithCopy } from '../../../features/ascend';
import { ascensionSummaryNow } from '../../../features/restartFacts';
import { ASCENSION_UNLOCKS, ASCENSION_UPGRADES, ascensionRunMultipliers, ascensionStatus } from '../../../core/constants/ascension';
import { isSandboxMap } from '../../../core/constants/maps';
import { formatMultiplier, formatNumber, formatPercent } from '../../../core/math/format';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { restartQuestion } from '../../../core/systems/restartSummary';
import { useNowTicker } from '../../../hooks/useNowTicker';
import { ActionButton, Fold, Meter } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { OutcomeBlocks } from '../OutcomeBlocks';
import { PlaceLink } from '../PlaceLink';
import { BottomBar } from './BottomBar';

function Need({ label, have, need, met }: { label: React.ReactNode; have: number; need: number; met: boolean }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-content-primary">
          <GameIcon icon={met ? '✓' : '✗'} size={13} className={met ? 'text-accent' : 'text-warning'} /> {label}
        </span>
        <span className={`shrink-0 font-mono tabular-nums ${met ? 'text-accent' : 'text-warning'}`}>
          {formatPoints(have)} из {formatPoints(need)}
        </span>
      </div>
      {!met && <Meter value={have} max={need} tone="warning" className="mt-1" />}
    </li>
  );
}

function AscensionUpgrades() {
  const ascension = useGameStore((s) => s.ascension);
  const buy = useGameStore((s) => s.buyAscensionUpgrade);
  return (
    <section>
      <h3 className="text-sm font-semibold text-content-primary">
        Усиления за AP <span className="font-normal text-content-muted">· у вас {formatPoints(ascension.ascensionPoints)} AP</span>
      </h3>
      <p className="mb-2 text-[0.75rem] text-content-muted">Не сгорают никогда: ни престиж, ни вознесение их не трогает.</p>
      <div className="space-y-2">
        {Object.values(ASCENSION_UPGRADES).map((upgrade) => {
          const level = ascension.upgrades[upgrade.id] ?? 0;
          const missing = upgrade.cost - ascension.ascensionPoints;
          return (
            <div key={upgrade.id} className="flex items-center justify-between gap-2 rounded border border-edge p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-content-primary">
                  <GameIcon icon={upgrade.icon} size={14} /> {upgrade.name}
                </p>
                <p className="text-[0.75rem] text-content-secondary">
                  +{formatPercent(upgrade.bonus, 0)} {upgrade.effectLabel} за уровень
                  {level > 0 && ` · уровень ${level}, сейчас +${formatPercent(upgrade.bonus * level, 0)}`}
                </p>
              </div>
              {missing <= 0 ? (
                <ActionButton tone="info" className="shrink-0" onClick={() => buy(upgrade.id)}>
                  Купить за {formatPoints(upgrade.cost)} AP
                </ActionButton>
              ) : (
                <span className="shrink-0 text-[0.75rem] font-semibold text-content-muted">не хватает {formatPoints(missing)} AP</span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AscensionUnlockList() {
  const ascension = useGameStore((s) => s.ascension);
  const multipliers = ascensionRunMultipliers(ascension);
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-content-primary">Что открывают вознесения</h3>
      <ul className="space-y-1 text-[0.75rem]">
        {ASCENSION_UNLOCKS.map(({ id, count, label, where }) => {
          const open = ascension.unlocks[id];
          return (
            <li key={id} className={open ? 'text-accent' : 'text-content-secondary'}>
              {count}-е: {label} — {where}
              {open && ' · открыто'}
            </li>
          );
        })}
      </ul>
      {ascension.ascensionCount > 0 && (
        <Fold title="Что вознесения уже дают" className="mt-2">
          <ul className="space-y-0.5 text-[0.75rem] text-content-secondary">
            <li>получение QP: {formatMultiplier(multipliers.qpGain)}</li>
            <li>производство: {formatMultiplier(multipliers.globalProduction)}</li>
            <li>скорость исследований: {formatMultiplier(multipliers.researchSpeed)}</li>
            <li>стартовые кредиты каждого забега: +{formatNumber(multipliers.startingCredits)} ₡</li>
            <li className="text-content-muted">
              Вознесений: {ascension.ascensionCount}. Заработано за всё время: {formatPoints(ascension.lifetimeAscensionPoints)} AP.
            </li>
          </ul>
        </Fold>
      )}
    </section>
  );
}

export function AscensionTab() {
  const second = useNowTicker(1000);
  const upgrades = useGameStore((s) => s.ascension.upgrades);
  const points = useGameStore((s) => s.ascension.ascensionPoints);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps?.currentMapId));
  const [busy, setBusy] = useState(false);

  const view = useMemo(() => {
    const state = useGameStore.getState();
    // Те же требования проверяет стор (checkAscensionRequirements).
    return { needs: ascensionStatus(state), summary: ascensionSummaryNow(), gain: state.calculateAscensionGain() };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- раз в секунду и сразу после покупки за AP
  }, [second, upgrades]);
  const { prestiges, quantumPoints, megastructures, met } = view.needs;
  const canAscend = met && !inSandbox;
  const hasPoints = Object.values(ASCENSION_UPGRADES).some((upgrade) => upgrade.cost <= points);

  // Вознесение стирало всё одним кликом (аудит 12.2026, п. 127): спрашиваем всегда, а копию партии кладём сами.
  const confirmAscension = async () => {
    const agreed = await askConfirm({
      title: 'Вознестись?',
      ...restartQuestion(
        ascensionSummaryNow(),
        'Отменить нельзя. Но перед сбросом партия сохранится копией «Перед вознесением» — открыть её можно в «Сохранениях».',
      ),
      confirmText: 'Вознестись',
      type: 'alert',
    });
    if (!agreed) return;
    setBusy(true);
    try {
      await ascendWithCopy();
    } finally {
      setBusy(false);
    }
  };

  const unmet = [
    !prestiges.met && 'престижей',
    !quantumPoints.met && 'Quantum Points',
    !megastructures.met && 'мегаструктур',
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      {hasPoints && <AscensionUpgrades />}
      <section>
        <h3 className="mb-1.5 text-sm font-semibold text-content-primary">
          {met ? 'Всё готово' : 'Чего не хватает'}
        </h3>
        <ul className="space-y-2 text-[0.75rem]">
          <Need label="Престижей" {...prestiges} />
          <Need label="Quantum Points с прошлого вознесения" {...quantumPoints} />
          <Need
            label={<PlaceLink target={{ to: 'megastructures', tab: 'build' }}>Мегаструктур в этом забеге</PlaceLink>}
            {...megastructures}
          />
        </ul>
        {/* Из чего сложилась сумма: QP этого забега ещё не на счёте, но в требование уже идут (bigplan 72). */}
        <p className="mt-1.5 text-[0.75rem] leading-snug text-content-muted">
          Quantum Points: {formatPoints(quantumPoints.earned)} зачислено престижами + {formatPoints(quantumPoints.pending)} дал бы
          престиж сейчас.
          {megastructures.have > 0 && ' Перезапускаться ради них не нужно: престиж снёс бы мегаструктуры.'} При вознесении QP
          этого забега на счёт не придут.
        </p>
      </section>
      <OutcomeBlocks blocks={restartQuestion(view.summary).blocks} className="rounded border border-edge p-2.5" />
      {!hasPoints && <AscensionUpgrades />}
      <AscensionUnlockList />
      <BottomBar>
        <button
          type="button"
          className="btn-primary btn-lg w-full"
          disabled={!canAscend || busy}
          onClick={() => void confirmAscension()}
        >
          {busy ? 'Сохраняю копию…' : `ВОЗНЕСТИСЬ: +${formatPoints(view.gain)} AP`}
        </button>
        {inSandbox ? (
          <p className="mt-1 text-[0.75rem] text-warning">
            Из «Творческого режима» вознестись нельзя: выпуск здесь ускорен. Начните забег на обычной планете.
          </p>
        ) : (
          unmet.length > 0 && <p className="mt-1 text-[0.75rem] text-warning">Не хватает: {unmet.join(', ')}.</p>
        )}
      </BottomBar>
    </div>
  );
}
