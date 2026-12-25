/** ПОВТОРЯЕМЫЕ ИССЛЕДОВАНИЯ: правила одной строкой сверху, каждое — строкой, форма взноса — по нажатию (bigplan 73). */
import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { REPEATABLE_RESEARCHES } from '../../core/constants/repeatableResearch';
import { sumRepeatableLevels } from '../../utils/repeatableResearchHelpers';
import { BUY_STEPS, stepLevels, type BuyStep } from '../../core/systems/prestigeShop';
import { useNowTicker } from '../../hooks/useNowTicker';
import { Segmented } from '../ui';
import { RepeatableResearchItem } from './RepeatableResearchItem';

export function RepeatableResearchList() {
  // Взнос и уровень видны сразу, склад и сроки — раз в секунду.
  const repeatable = useGameStore((s) => s.repeatableResearch);
  useNowTicker(1000);
  const [step, setStep] = useState<BuyStep>(1);

  return (
    <div className="space-y-2">
      <p className="text-[0.75rem] leading-snug text-warning">
        Взносы назад не отдаются. Они и уровни переживают престиж, а при вознесении сгорают.
      </p>
      <p className="text-[0.75rem] leading-snug text-content-secondary">
        Платить можно частями: внесённое лежит отдельно от склада. Каждый следующий уровень дороже. Всего уровней:{' '}
        {/* Уровни лежат в `researches`; сам `repeatableResearch` хранит рядом и другие поля (аудит 12.2026, п. 187). */}
        <b className="text-content-primary">{sumRepeatableLevels(repeatable?.researches)}</b>.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-content-secondary">
        <span>Уровней за раз:</span>
        <Segmented items={BUY_STEPS} value={step} onChange={setStep} label="Сколько уровней поднимать за раз" />
      </div>
      {Object.values(REPEATABLE_RESEARCHES).map((research) => (
        <RepeatableResearchItem key={research.id} research={research} atOnce={stepLevels(step)} />
      ))}
    </div>
  );
}
