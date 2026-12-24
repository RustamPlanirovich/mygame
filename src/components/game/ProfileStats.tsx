/**
 * СТАТИСТИКА ПАРТИИ (Scens/17, §3.1).
 *
 * Эти счётчики жили в шапке: здания, технологии, флот, достижения, галактики, время в игре.
 * Шапка — «пульс» игры, в ней место числам, за которыми следят каждую секунду (кредиты,
 * энергия, наука). На счётчик «технологий 12/22» смотрят раз в полчаса, а в шапке он занимал
 * место всю партию и на телефоне выдавливал кнопку меню. Здесь они собраны в одну вкладку
 * профиля; клик по строке, как и раньше, открывает соответствующий раздел.
 *
 * Правила глав те же, что были в шапке: знаменатель технологий — по потолку эр главы, флот и
 * галактики — только с их главами (Scens/16, §1.1).
 */

import { useGameStore } from '../../features/gameStore';
import { useUiStore, type PanelSectionId } from '../../features/uiStore';
import { TECHNOLOGIES } from '../../core/constants/technologies';
import { ACHIEVEMENTS } from '../../core/constants/achievements';
import { GALAXIES } from '../../core/constants/galaxies';
import { getMapDefinition } from '../../core/constants/maps';
import {
  currentChapter,
  isSectionUnlocked,
  maxEraForPrestige,
  selectChapterPrestige,
} from '../../core/constants/chapters';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { GameIcon } from '../ui/icons';

function formatPlaytime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`;
}

interface Row {
  icon: string;
  label: string;
  value: string;
  /** Раздел, который открывает клик. Без него строка — просто число. */
  section?: PanelSectionId;
}

export function ProfileStats({ onNavigate }: { onNavigate: () => void }) {
  const openPanel = useUiStore((s) => s.open);

  const tiles = useGameStore((s) => s.grid.tiles);
  const technologies = useGameStore((s) => s.research.technologies);
  const ships = useGameStore((s) => s.fleet.ships.length);
  const achievements = useGameStore((s) => s.achievements.unlocked);
  const unlockedGalaxies = useGameStore((s) => s.galaxies.unlockedGalaxies?.length ?? 0);
  const stats = useGameStore((s) => s.stats);
  const mapId = useGameStore((s) => s.maps?.currentMapId ?? null);
  const realPrestiges = useGameStore((s) => s.prestige.prestigeCount);
  const prestigeCount = useGameStore(selectChapterPrestige);

  const chapter = currentChapter(prestigeCount);
  const eraCap = maxEraForPrestige(prestigeCount);
  const totalTech = Object.values(TECHNOLOGIES).filter((t) => t.era <= eraCap).length;
  const unlockedTech = Object.values(technologies).filter(Boolean).length;
  const map = mapId ? getMapDefinition(mapId) : null;
  // Окно профиля открыто недолго, а раздел за это время не откроется: читаем один раз на отрисовку.
  const isOpen = (section: PanelSectionId) => canOpenSection(useGameStore.getState(), section, prestigeCount);

  const playtimeSeconds =
    (stats?.totalPlayTime ?? 0) +
    (stats?.currentSessionStart ? Math.floor((Date.now() - stats.currentSessionStart) / 1000) : 0);

  const rows: Row[] = [
    { icon: 'book', label: 'Глава', value: `${chapter.number}. ${chapter.title}` },
    { icon: 'starburst', label: 'Перезапусков протокола', value: String(realPrestiges), section: 'prestige' },
    { icon: 'factory', label: 'Зданий на карте', value: String(Object.keys(tiles).length), section: 'build' },
    { icon: 'node', label: 'Изучено технологий', value: `${unlockedTech} / ${totalTech}`, section: 'research' },
    {
      icon: 'trophy',
      label: 'Достижения',
      value: `${Object.keys(achievements).length} / ${ACHIEVEMENTS.length}`,
      section: 'achievements',
    },
  ];
  if (isSectionUnlocked('fleet', prestigeCount)) {
    rows.push({ icon: 'rocket', label: 'Корабли флота', value: String(ships), section: 'fleet' });
  }
  if (isSectionUnlocked('galaxies', prestigeCount)) {
    rows.push({
      icon: 'galaxy',
      label: 'Открытые галактики',
      value: `${unlockedGalaxies} / ${Object.keys(GALAXIES).length}`,
      section: 'galaxies',
    });
  }
  if (map) rows.push({ icon: 'globe', label: 'Планета', value: map.name });
  rows.push({ icon: 'clock', label: 'Время в игре', value: formatPlaytime(playtimeSeconds) });

  return (
    <div className="space-y-1 p-4">
      {rows.map((row) => {
        const content = (
          <>
            <GameIcon icon={row.icon} size={15} className="shrink-0 text-info" />
            <span className="min-w-0 flex-1 truncate text-xs text-content-secondary">{row.label}</span>
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-content-primary">
              {row.value}
            </span>
          </>
        );
        const cls =
          'flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left';
        const style = { borderColor: 'var(--edge)', background: 'var(--surface-3)' };
        return row.section && isOpen(row.section) ? (
          <button
            key={row.label}
            type="button"
            className={`${cls} transition-colors hover:bg-white/[0.06]`}
            style={style}
            title="Открыть раздел"
            onClick={() => {
              openPanel(row.section!);
              onNavigate();
            }}
          >
            {content}
          </button>
        ) : (
          <div key={row.label} className={cls} style={style}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
