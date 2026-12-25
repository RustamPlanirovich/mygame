/**
 * «ПРЕСТИЖ» — четыре вкладки вместо одного листа на девять экранов (bigplan 73).
 *
 * Открывается та, что нужна сейчас: есть готовое вознесение — оно, хватает очков — улучшения, иначе перезапуск.
 * Ссылка с названной вкладкой (цель, каталог, ИКАР) всегда ведёт на неё. Свой выбор раздел делает один раз, при
 * открытии: после покупки последнего доступного улучшения вкладка не должна убегать из-под курсора.
 */
import { useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore, type PrestigeTabId } from '../../features/uiStore';
import { ascensionStatus } from '../../core/constants/ascension';
import { availableBlueprints, isBlueprintOwned } from '../../core/constants/blueprints';
import { selectChapterPrestige } from '../../core/constants/chapters';
import { isSandboxMap } from '../../core/constants/maps';
import { achievedEndingIds } from '../../core/constants/megastructures';
import { formatPoints } from '../../core/systems/confirmTexts';
import { defaultPrestigeTab, prestigeShop } from '../../core/systems/prestigeShop';
import { useNowTicker } from '../../hooks/useNowTicker';
import { Tabs } from '../ui';
import { AscensionTab } from './prestige/AscensionTab';
import { BlueprintsTab } from './prestige/BlueprintsTab';
import { RestartTab } from './prestige/RestartTab';
import { UpgradesTab } from './prestige/UpgradesTab';

/** Подпись вкладки в две строки: название и число, ради которого её открывают. */
const label = (title: string, note: string) => (
  <span className="flex flex-col items-center leading-tight">
    <span className="text-[0.75rem]">{title}</span>
    <span className="text-[0.6875rem] font-normal tabular-nums text-content-muted">{note}</span>
  </span>
);

function chooseTab(): PrestigeTabId {
  const state = useGameStore.getState();
  const canAscend = ascensionStatus(state).met && !isSandboxMap(state.maps?.currentMapId);
  return defaultPrestigeTab(prestigeShop(state.prestige, achievedEndingIds(state)), canAscend);
}

/** Числа под названиями вкладок. Раз в секунду: ради них незачем обходить поле на каждом шаге игры. */
function useNotes() {
  const second = useNowTicker(1000);
  const restarts = useGameStore((s) => s.prestige.prestigeCount);
  return useMemo(() => {
    const state = useGameStore.getState();
    const needs = ascensionStatus(state);
    const lines = [needs.prestiges, needs.quantumPoints, needs.megastructures];
    const blueprints = availableBlueprints(selectChapterPrestige(state));
    return {
      blueprints: `${blueprints.filter((bp) => isBlueprintOwned(bp, state)).length} из ${blueprints.length}`,
      restart: isSandboxMap(state.maps?.currentMapId) ? 'песочница' : `+${formatPoints(needs.quantumPoints.pending)} QP`,
      ascension: needs.met
        ? `+${formatPoints(state.calculateAscensionGain())} AP`
        : // «48 %» было долей самого отстающего условия, и чего именно — не говорило (bigplan 77).
          `условий ${lines.filter((line) => line.met).length} из ${lines.length}`,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- раз в секунду и сразу после перезапуска
  }, [second, restarts]);
}

export function PrestigePanel() {
  const [first] = useState(chooseTab);
  const tab = useUiStore((s) => s.prestigeTab) ?? first;
  const setTab = useUiStore((s) => s.setPrestigeTab);
  const points = useGameStore((s) => s.prestige.availableQuantumPoints);
  const notes = useNotes();

  return (
    <div className="px-2.5 pb-0 pt-1">
      <Tabs
        className="mb-3"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'upgrades', label: label('Улучшения', `${formatPoints(points)} QP`) },
          { id: 'blueprints', label: label('Чертежи', notes.blueprints) },
          { id: 'prestige', label: label('Перезапуск', notes.restart) },
          { id: 'ascension', label: label('Вознесение', notes.ascension) },
        ]}
      />
      {tab === 'upgrades' && <UpgradesTab />}
      {tab === 'blueprints' && <BlueprintsTab />}
      {tab === 'prestige' && <RestartTab />}
      {tab === 'ascension' && <AscensionTab />}
      {(tab === 'upgrades' || tab === 'blueprints') && <div className="h-3" />}
    </div>
  );
}
