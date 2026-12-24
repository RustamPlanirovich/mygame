import React from 'react';
import { useGameStore } from '../../features/gameStore';
import { REPEATABLE_RESEARCHES } from '../../core/constants/repeatableResearch';
import { RepeatableResearchItem } from './RepeatableResearchItem';
import { sumRepeatableLevels } from '../../utils/repeatableResearchHelpers';
import { GameIcon } from '../ui/icons';

export const RepeatableResearchList: React.FC = () => {
  // Уровни лежат в `researches`; сам `repeatableResearch` хранит рядом и другие поля, и сумма по
  // нему печатала «0[object Object]» (аудит 12.2026, п. 187).
  const totalLevels = useGameStore((s) => sumRepeatableLevels(s.repeatableResearch?.researches));

  return (
    <div className="repeatable-research-list space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <GameIcon icon="🔬" />
            <span>Повторяемые исследования</span>
          </h3>
          <div className="text-right text-xs text-gray-400">
            Всего уровней: <span className="font-bold text-cyan-400">{totalLevels}</span>
          </div>
        </div>

        <p className="text-gray-300 text-xs">
          Уровни не кончаются, но каждый следующий дороже. Платить можно частями: внесённое лежит отдельно от
          склада, поэтому предел склада не мешает. Уровни и взносы переживают престиж и сбрасываются при
          вознесении.
        </p>
      </div>

      {/* Колонки по ширине панели, а не окна (аудит 12.2026, п. 185) */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-3">
        {Object.values(REPEATABLE_RESEARCHES).map((research) => (
          <RepeatableResearchItem key={research.id} research={research} />
        ))}
      </div>
    </div>
  );
};
