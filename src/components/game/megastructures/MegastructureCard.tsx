/** Одна мегаструктура: что даёт, что мешает, взносы, стройка или переключатель «Работает». */
import { useGameStore } from '../../../features/gameStore';
import { askConfirm } from '../../../features/confirmStore';
import { MEGASTRUCTURES, getMegastructureRewards, megastructureEffects, megastructureSwitchNote } from '../../../core/constants/megastructures';
import { prestigeRunMultipliers } from '../../../core/constants/prestige';
import type { MegastructureId } from '../../../core/gameTypes';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import { rewardLabel } from '../../../core/i18n/rewardLabel';
import { formatRemaining, progressOf, remainingMs } from '../../../core/systems/jobs';
import { megastructureTechnologies } from '../../../core/systems/megastructureAccess';
import { canFundMegastructure, hasFunds } from '../../../core/systems/megastructureFunding';
import { megastructureWaste } from '../../../core/systems/ecologyOutlook';
import { baseOutputMeter } from '../../../core/systems/outputMeter';
import { ActionButton, Meter } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';
import { TechLink } from '../TechLink';
import { MegastructureFunding } from './MegastructureFunding';

export function MegastructureCard({ id, now, openFunding }: { id: MegastructureId; now: number; openFunding: boolean }) {
  const cancel = useGameStore((s) => s.cancelMegastructure);
  const toggle = useGameStore((s) => s.toggleMegastructure);
  const { megastructures, research, politics, pollution, prestige } = useGameStore.getState();

  const { name, icon, description, effects, requiredTechnology } = MEGASTRUCTURES[id];
  const built = megastructures.built[id];
  const job = megastructures.constructionQueue.find((c) => c.megastructureId === id);
  const active = built?.active || false;
  const technologies = megastructureTechnologies(id, research.technologies, politics.activePolicies);
  const gate = canFundMegastructure(id, { technologies, megastructures });
  const waste = megastructureWaste(
    effects.productionBonus ?? 1,
    // Сумма работающих мегаструктур — та же, что читает тик.
    megastructureEffects(megastructures.built).production,
    active,
    pollution,
    baseOutputMeter.waste,
  );
  // «Освободитель» удваивает и этот приток: карточка обязана называть то, что придёт (bigplan 73).
  const influence = (effects.influenceBonus ?? 0) * prestigeRunMultipliers(prestige).influence;

  const gives = [
    effects.energyProduction && `энергия +${formatNumber(effects.energyProduction)}/с`,
    effects.productionBonus && `производство +${formatPercent(effects.productionBonus - 1, 0)}`,
    effects.researchBonus && `исследования +${formatPercent(effects.researchBonus - 1, 0)}`,
    influence > 0 && `влияние +${formatNumber(D(influence))}/с`,
    effects.energyConsumption !== undefined && `расход энергии зданиями −${formatPercent(1 - effects.energyConsumption, 0)}`,
    effects.instantCaravans && 'караваны между галактиками прибывают сразу',
    effects.special,
  ].filter(Boolean);

  const confirmCancel = async () => {
    const agreed = await askConfirm({
      title: 'Остановить стройку?',
      message: `${name}: пройденное время пропадёт, а взносы останутся внесёнными — их можно забрать или начать стройку заново.`,
      confirmText: 'Остановить',
      type: 'alert',
    });
    if (agreed) cancel(id);
  };

  return (
    <article className={`space-y-2 rounded border p-2.5 text-[0.75rem] leading-snug ${built ? 'border-accent/50' : job ? 'border-warning/50' : 'border-edge'}`}>
      <header className="flex items-start justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-content-primary">
          <GameIcon icon={icon} size={18} className="shrink-0 text-info" />
          {name}
        </h3>
        {/* Метка, а не кнопка: переключатель — внизу карточки, рядом с тем, что он изменит (bigplan 73). */}
        {built && <span className={`shrink-0 font-semibold ${active ? 'text-accent' : 'text-content-muted'}`}>{active ? 'Работает' : 'Выключена'}</span>}
      </header>
      <p className="text-content-primary">
        {built ? 'Даёт' : 'Даст'}: {gives.join(', ')}.
      </p>
      {waste && (
        <p className={waste.bad ? 'text-warning' : 'text-content-muted'}>
          {waste.text}
          {waste.bad && <> <PlaceLink target={{ to: 'section', section: 'power' }}>Чем очистить</PlaceLink></>}
        </p>
      )}
      {!built && <p className="text-content-secondary">За постройку: {rewardLabel(getMegastructureRewards(id))}</p>}
      <p className="text-content-muted">
        <IconText>{description}</IconText>
      </p>

      {job && (
        <div className="space-y-1.5 border-t border-edge pt-2">
          <p className="flex justify-between gap-2 text-warning">
            <span>Строится: {(progressOf(job, now) * 100).toFixed(1)} %</span>
            <span>осталось {formatRemaining(remainingMs(job, now))}</span>
          </p>
          <Meter value={progressOf(job, now)} tone="warning" />
          {/* Стройку из старого сейва, без записи о взносах, отменить нельзя: возвращать нечего. */}
          {hasFunds(megastructures.funds[id]) && (
            <ActionButton block onClick={() => void confirmCancel()}>
              Остановить стройку
            </ActionButton>
          )}
        </div>
      )}

      {!built && !job && (
        <>
          {!technologies[requiredTechnology] && (
            <p className="text-warning">
              Сначала изучите <TechLink id={requiredTechnology} />
            </p>
          )}
          <MegastructureFunding id={id} locked={!gate.ok} open={openFunding} />
        </>
      )}

      {built && (
        <div className="border-t border-edge pt-1">
          <button
            type="button"
            role="switch"
            aria-checked={active}
            onClick={() => toggle(id, !active)}
            className="flex min-h-11 w-full items-center gap-2 text-left"
          >
            <span className="flex-1 text-sm font-semibold text-content-primary">Работает</span>
            <span className={`relative h-4 w-8 shrink-0 rounded-full ${active ? 'bg-accent' : 'bg-surface-4'}`}>
              <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-content-primary transition-all ${active ? 'left-[1.125rem]' : 'left-0.5'}`} />
            </span>
          </button>
          <p className="text-content-secondary">{megastructureSwitchNote(id, active)}</p>
          <p className="mt-1 text-content-muted">Построена {new Date(built.completedAt).toLocaleDateString('ru-RU')}</p>
        </div>
      )}
    </article>
  );
}
