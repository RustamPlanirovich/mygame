/**
 * ВЫБОР ПЛАНЕТЫ СЛЕДУЮЩЕГО ЗАПУСКА (раскладка — bigplan 73).
 *
 * Две колонки пополам стояли и на телефоне: названия обрезались, описание не помещалось. Теперь там одна
 * колонка, и описание раскрывается под нажатой строкой; на ПК оно стоит справа со своей прокруткой. Вместо
 * трёх фильтров список сразу поделён на открытые планеты и закрытые — с условием у каждой закрытой.
 */

import { useState } from 'react';
import { Lock, Map } from 'lucide-react';
import {
  MAP_DEFINITIONS,
  SANDBOX_RULES,
  getMapDefinition,
  isMapUnlocked,
  isSandboxMap,
  mapCompletionGoal,
  type MapUnlockProgress,
} from '../../core/constants/maps';
import type { DepositType } from '../../core/gameTypes';
import { MODIFIER_LABEL, type MapDefinition, type MapDifficulty, type MapSize } from '../../core/gameTypes.maps';
import { depositLabel, resourceLabel, technologyLabel } from '../../core/i18n/label';
import { plural } from '../../core/i18n/plural';
import { D, formatNumber } from '../../core/math/format';
import { absentDeposits } from '../../core/systems/deposits';
import { describeMapBonus } from '../../core/systems/mapBonuses';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ActionButton, Alert, Modal } from '../ui';
import { GameIcon, IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

interface MapSelectorProps {
  /** Что решает, открыта ли планета, — тот же прогресс, по которому решает стор (mapUnlockProgressOf). */
  progress: MapUnlockProgress;
  /** Планета, выбранная для следующего запуска. */
  value: string;
  /** Планета этого забега. */
  currentMapId?: string;
  onSelectMap: (mapId: string) => void;
  onClose: () => void;
}

const DIFFICULTY: Record<MapDifficulty, { name: string; tone: string }> = {
  easy: { name: 'Легко', tone: 'text-accent' },
  normal: { name: 'Нормально', tone: 'text-info' },
  hard: { name: 'Сложно', tone: 'text-warning' },
  extreme: { name: 'Экстрим', tone: 'text-warning' },
  nightmare: { name: 'Кошмар', tone: 'text-danger' },
};

const SIZE_NAMES: Record<MapSize, string> = {
  tiny: 'крошечная',
  small: 'маленькая',
  medium: 'средняя',
  large: 'большая',
  huge: 'огромная',
};

function requirementText({ unlockRequirement: req }: MapDefinition): string {
  switch (req.type) {
    case 'technology':
      return `Нужна технология «${technologyLabel(req.technologyId ?? '')}»`;
    case 'ascension':
      return `Нужно вознесение уровня ${req.ascensionLevel}`;
    case 'playtime':
      return `Нужно наиграть ${req.playtimeHours} ${plural(req.playtimeHours ?? 0, 'час', 'часа', 'часов')}`;
    default:
      return 'Доступна с начала игры';
  }
}

export function MapSelector({ progress, value, currentMapId, onSelectMap, onClose }: MapSelectorProps) {
  const [selectedId, setSelectedId] = useState(value);
  // Одно описание, а не два с `hidden`: место ему выбирает ширина экрана.
  const wide = useMediaQuery('(min-width: 768px)');

  const selected = getMapDefinition(selectedId);
  const isOpen = (map: MapDefinition) => isMapUnlocked(map, progress);
  const groups = [
    { title: 'Открытые', maps: MAP_DEFINITIONS.filter(isOpen) },
    { title: 'Закрытые', maps: MAP_DEFINITIONS.filter((map) => !isOpen(map)) },
  ].filter(({ maps }) => maps.length > 0);

  return (
    <Modal
      open
      onClose={onClose}
      title="Где перезапустить протокол"
      icon={<Map size={18} />}
      size="xl"
      fixedHeight
      footer={
        <div className="flex items-start justify-end gap-3">
          <button type="button" onClick={onClose} className="btn">
            Отмена
          </button>
          <ActionButton
            tone="primary"
            onClick={() => onSelectMap(selectedId)}
            reason={selected && !isOpen(selected) ? requirementText(selected) : null}
          >
            Выбрать{selected ? ` «${selected.name}»` : ''}
          </ActionButton>
        </div>
      }
    >
      <div className="md:flex md:h-full">
        <div className="space-y-4 p-3 md:w-1/2 md:overflow-y-auto md:border-r md:border-edge">
          {groups.map(({ title, maps }) => (
            <section key={title} className="space-y-1.5">
              <h3 className="text-[0.75rem] font-semibold text-content-muted">
                {title}: {maps.length}
              </h3>
              {maps.map((map) => (
                <div key={map.id}>
                  <MapRow
                    map={map}
                    locked={!isOpen(map)}
                    selected={map.id === selectedId}
                    current={map.id === currentMapId}
                    onSelect={() => setSelectedId(map.id)}
                  />
                  {!wide && map.id === selectedId && <MapPreview map={map} onClose={onClose} />}
                </div>
              ))}
            </section>
          ))}
        </div>
        {wide && selected && (
          <div className="w-1/2 overflow-y-auto">
            <MapPreview map={selected} onClose={onClose} />
          </div>
        )}
      </div>
    </Modal>
  );
}

function MapRow({
  map,
  locked,
  selected,
  current,
  onSelect,
}: {
  map: MapDefinition;
  locked: boolean;
  selected: boolean;
  current: boolean;
  onSelect: () => void;
}) {
  const difficulty = DIFFICULTY[map.difficulty];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`hud-touch flex w-full items-center gap-3 rounded border p-2.5 text-left ${
        selected ? 'border-accent bg-surface-3' : 'border-edge hover:border-accent/50'
      }`}
    >
      <GameIcon icon={map.emoji} size={24} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${locked ? 'text-content-muted' : 'text-content-primary'}`}>
          {map.name}
          {current && <span className="text-[0.75rem] font-normal text-accent"> · вы здесь</span>}
        </span>
        <span className="block text-[0.75rem] text-content-muted">
          <span className={difficulty.tone}>{difficulty.name}</span> · {SIZE_NAMES[map.size]}
        </span>
        {locked && <span className="block text-[0.75rem] text-warning">{requirementText(map)}</span>}
      </span>
      {locked && <Lock size={14} className="shrink-0 text-content-muted" />}
    </button>
  );
}

function MapPreview({ map, onClose }: { map: MapDefinition; onClose: () => void }) {
  const start = [
    ...Object.entries(map.startingResources).map(([id, amount]) => `${resourceLabel(id)} ${formatNumber(D(amount ?? 0))}`),
    `${formatNumber(D(map.startingCredits))} ₡`,
  ].join(' · ');
  const missing = absentDeposits(map.availableDeposits as DepositType[]);
  const rows: [string, string][] = [
    ['Поле', `${map.gridDimensions.width}×${map.gridDimensions.height}`],
    ['Пройдена при', `${mapCompletionGoal(map)} зданиях`],
    ['Стартовые запасы', start],
    ['Жилы', map.availableDeposits.map(depositLabel).join(', ')],
    // Чего нет, решает не меньше: углерод и песок замечали пропавшими уже на новой планете (bigplan 77).
    ...(missing.length > 0 ? [['Нет жил', missing.map(depositLabel).join(', ')] as [string, string]] : []),
  ];

  return (
    <div className="space-y-3 p-3 text-[0.75rem] md:p-4">
      <h3 className="hidden text-base font-bold md:block">{map.name}</h3>
      <p className="text-content-secondary">
        <IconText>{map.description}</IconText>
      </p>
      {/* Правила песочницы игрок обязан видеть ДО выбора, а не на экране престижа (аудит 12.2026, п. 68). */}
      {isSandboxMap(map.id) && (
        <>
          <Alert tone="warning">{SANDBOX_RULES}</Alert>
          {/* Раньше песочница стоила забега: другого входа, кроме престижа, у неё не было (bigplan 77). */}
          <p>
            Попробовать, не теряя забег:{' '}
            <PlaceLink target={{ to: 'window', window: 'saves' }} onGo={onClose}>
              «Сохранения» → «Новая игра»
            </PlaceLink>
          </p>
        </>
      )}
      <dl className="space-y-1.5">
        {rows.map(([name, text]) => (
          <div key={name} className="flex gap-3">
            <dt className="w-28 shrink-0 text-content-muted">{name}</dt>
            <dd className="min-w-0 text-content-primary">{text}</dd>
          </div>
        ))}
      </dl>
      {(map.bonuses?.length ?? 0) > 0 && (
        <div>
          <p className="font-semibold text-content-secondary">Бонусы планеты</p>
          <ul className="text-accent">
            {map.bonuses!.map((bonus, i) => (
              <li key={i}>{describeMapBonus(bonus)}</li>
            ))}
          </ul>
        </div>
      )}
      {map.modifiers.length > 0 && (
        <div>
          <p className="font-semibold text-content-secondary">Особенности</p>
          <ul className="text-warning">
            {map.modifiers.map((id) => (
              <li key={id}>{MODIFIER_LABEL[id]}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
