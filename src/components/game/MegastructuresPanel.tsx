/**
 * «МЕГАСТРУКТУРЫ» (bigplan 73): вкладки «Стройка» и «Концовки». Одним списком концовки стояли под четырьмя
 * стройками, и до награды за концовку игрок прокручивал пять экранов.
 */
import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore, type MegaTabId } from '../../features/uiStore';
import { ENDING_COUNT, MEGASTRUCTURES, achievedEndingIds, megastructureEffects } from '../../core/constants/megastructures';
import type { MegastructureId } from '../../core/gameTypes';
import { D, formatNumber, formatPercent } from '../../core/math/format';
import { ECOLOGY_ALARM } from '../../core/systems/ecologyAdvice';
import { megastructureInfluence } from '../../core/systems/influenceIncome';
import { endingWaits } from '../../core/systems/endingOrder';
import { currentMegastructure } from '../../core/systems/megastructureFunding';
import { megastructureTechnologies } from '../../core/systems/megastructureAccess';
import { useNowTicker } from '../../hooks/useNowTicker';
import { Tabs } from '../ui';
import { EcologyAdviceNote } from './EcologyAdviceNote';
import { EndingsTab } from './megastructures/EndingsTab';
import { MegastructureCard } from './megastructures/MegastructureCard';

const IDS = Object.keys(MEGASTRUCTURES) as MegastructureId[];

export function MegastructuresPanel() {
  // Открывались на той вкладке, где закрыли, и стройку заслоняли концовки, где делать нечего (bigplan 77).
  const [first] = useState<MegaTabId>(() => (endingWaits(useGameStore.getState()) ? 'endings' : 'build'));
  const tab = useUiStore((s) => s.megaTab) ?? first;
  const setTab = useUiStore((s) => s.setMegaTab);
  // Взнос, стройка и концовка видны сразу; склад и сроки — раз в секунду (bigplan.md, пункт 25).
  useGameStore((s) => s.megastructures);
  useGameStore((s) => s.endgame);
  useGameStore((s) => s.prestige.upgrades);
  const now = useNowTicker(1000);
  const collected = achievedEndingIds(useGameStore.getState()).length;

  return (
    <div className="space-y-3 p-2.5">
      <Tabs<MegaTabId>
        items={[
          { id: 'build', label: 'Стройка' },
          { id: 'endings', label: `Концовки ${collected}/${ENDING_COUNT}` },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'build' ? <Build now={now} /> : <EndingsTab />}
    </div>
  );
}

function Build({ now }: { now: number }) {
  const { megastructures, prestige, research, politics } = useGameStore.getState();
  // Сумма работающих мегаструктур — та же, что читает тик.
  const effects = megastructureEffects(megastructures.built);
  const active = [
    effects.production !== 1 && `производство +${formatPercent(effects.production - 1, 0)}`,
    effects.research !== 1 && `исследования +${formatPercent(effects.research - 1, 0)}`,
    effects.energyConsumption !== 1 && `расход энергии −${formatPercent(1 - effects.energyConsumption, 0)}`,
    effects.influencePerSecond > 0 && `влияние +${formatNumber(D(megastructureInfluence(megastructures.built, prestige)))}/с`,
  ].filter(Boolean);
  const current = currentMegastructure(megastructures, (id) => megastructureTechnologies(id, research.technologies, politics.activePolicies));

  return (
    <div className="space-y-3">
      <div className="space-y-1 text-[0.75rem] leading-snug">
        {active.length > 0 && <p className="text-accent">Сейчас работает: {active.join(', ')}</p>}
        <p className="text-content-secondary">
          Цену вносят частями: внесённое лежит отдельно от склада, и предел склада ему не мешает.
        </p>
        {/* О потере взносов игрок узнаёт здесь, а не после престижа (аудит 12.2026, п. 44). */}
        <p className="text-warning">Престиж и вознесение сносят мегаструктуры и сжигают взносы: заберите внесённое до перезапуска.</p>
      </div>
      <EcologyAdviceNote below={ECOLOGY_ALARM} />
      {IDS.map((id) => (
        <MegastructureCard key={id} id={id} now={now} openFunding={id === current} />
      ))}
    </div>
  );
}
