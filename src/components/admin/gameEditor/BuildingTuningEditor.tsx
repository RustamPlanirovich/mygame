/**
 * РЕДАКТОР ЗДАНИЙ: ЦЕНА, ВЫРАБОТКА, ПОТРЕБЛЕНИЕ, РАДИУСЫ, БОЙ, НАЗВАНИЕ.
 *
 * Правки — те же параметры игры (core/tuning), только ключи строит buildingTuning.ts:
 * `building.<id>.<поле>[.<ресурс>]`. Каталог «как в коде» берётся из getBaseBuildingCatalog —
 * значения по умолчанию в форме и на карте поэтому всегда одни и те же.
 *
 * ПОЧЕМУ СПИСОК ЗДАНИЙ — ИЗ КАТАЛОГА ИГРЫ, А НЕ ИЗ ТАБЛИЦЫ ЭМОДЗИ. Так уже ошиблись один раз:
 * редактор тайлов строил список по BUILDING_EMOJI, и тридцать зданий (культура, оборона,
 * политцентр), которые витрина карты показывала, в нём просто не существовали.
 */

import { useMemo, useState } from 'react';
import { Image as ImageIcon, Plus, RotateCcw, Search } from 'lucide-react';
import { EmptyState, Panel } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { getBuildingEmoji } from '../../../core/constants/buildingEmoji';
import { resourceLabel } from '../../../core/i18n/label';
import type { Building } from '../../../core/gameTypes';
import {
  BUILDING_MAP_FIELD_LABELS,
  buildingTuningFields,
  buildingTuningKey,
  describeBuildingTuningKey,
  parseBuildingTuningKey,
  type BuildingMapField,
} from '../../../core/tuning/buildingTuning';
import { matchesWords, searchWords } from '../../../core/tuning/paramSearch';
import type { TuningValue } from '../../../core/tuning/tuning';
import { TuningRow } from './TuningFields';

const MAP_FIELD_ORDER: readonly BuildingMapField[] = ['baseCost', 'production', 'consumption', 'productionMultipliers'];

const RESOURCE_IDS = Object.keys(RESOURCE_LABEL).sort((a, b) => resourceLabel(a).localeCompare(resourceLabel(b), 'ru'));

export function BuildingTuningEditor({
  catalog,
  table,
  onChange,
  onResetKeys,
  onOpenTile,
  query,
  onQuery,
}: {
  catalog: readonly Building[];
  table: Readonly<Record<string, TuningValue>>;
  onChange: (key: string, value: TuningValue | null) => void;
  onResetKeys: (keys: string[]) => void;
  /** Перейти к виду этого здания на карте (вкладка «Тайлы»). */
  onOpenTile: (buildingId: string) => void;
  /** Запрос держит редактор: с ним сюда приходят из поиска по числам. */
  query: string;
  onQuery: (query: string) => void;
}) {
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(catalog[0]?.id ?? '');

  /** Какие здания уже правлены — точка в списке, как у тайлов. */
  const changedIds = useMemo(() => {
    const ids = new Map<string, number>();
    for (const key of Object.keys(table)) {
      const parsed = parseBuildingTuningKey(key);
      if (parsed) ids.set(parsed.buildingId, (ids.get(parsed.buildingId) ?? 0) + 1);
    }
    return ids;
  }, [table]);

  const words = searchWords(query);
  const q = query.trim().toLowerCase();
  const visible = catalog.filter((b) => {
    if (onlyChanged && !changedIds.has(b.id)) return false;
    return q === '' || matchesWords(b.name, words) || b.id.includes(q);
  });

  const selected = catalog.find((b) => b.id === selectedId) ?? catalog[0];

  if (catalog.length === 0) {
    return <EmptyState title="Каталог зданий ещё не загружен" hint="Откройте вкладку ещё раз через секунду." />;
  }

  return (
    <div className="grid min-h-0 flex-1 gap-3 lg:min-h-[24rem] lg:grid-cols-[280px_1fr] lg:grid-rows-[minmax(0,1fr)]">
      <Panel title={`Здания (${catalog.length})`} className="h-[50vh] min-h-0 overflow-hidden lg:h-auto">
        <div className="flex h-full min-h-0 flex-col gap-2">
          <div className="relative shrink-0">
            <Search
              size={12}
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-content-faint"
              aria-hidden="true"
            />
            <input
              className="input input-xs w-full pl-6"
              placeholder="Поиск здания"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
            />
          </div>
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs text-content-muted">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
            Только изменённые
          </label>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {visible.length === 0 && <EmptyState title="Ничего не найдено" />}
            {visible.map((b) => {
              const active = b.id === selected?.id;
              const changed = changedIds.get(b.id) ?? 0;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedId(b.id)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-2xs transition ${
                    active ? 'bg-surface-raised text-content-primary' : 'text-content-muted hover:bg-surface-raised/60'
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    <GameIcon icon={getBuildingEmoji(b.id)} size={13} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{b.name}</span>
                  {changed > 0 && (
                    <span className="shrink-0 rounded bg-accent/15 px-1 text-3xs text-accent">{changed}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </Panel>

      {/*
        * Колонка прокручивается целиком, а панели в ней — shrink-0: иначе flex ужимал их под
        * высоту колонки, и поля одной панели наезжали на заголовок следующей.
        */}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        {selected && (
          <BuildingForm
            key={selected.id}
            building={selected}
            table={table}
            onChange={onChange}
            onResetKeys={onResetKeys}
            onOpenTile={onOpenTile}
          />
        )}
      </div>
    </div>
  );
}

function BuildingForm({
  building,
  table,
  onChange,
  onResetKeys,
  onOpenTile,
}: {
  building: Building;
  table: Readonly<Record<string, TuningValue>>;
  onChange: (key: string, value: TuningValue | null) => void;
  onResetKeys: (keys: string[]) => void;
  onOpenTile: (buildingId: string) => void;
}) {
  const fields = useMemo(() => buildingTuningFields(building), [building]);
  const ownKeys = Object.keys(table).filter((key) => parseBuildingTuningKey(key)?.buildingId === building.id);

  /** Ресурсы карты: что есть в каталоге плюс добавленные правкой. */
  const mapKeys = (field: BuildingMapField): string[] => {
    const keys = new Set(fields.maps[field]);
    for (const key of ownKeys) {
      const parsed = parseBuildingTuningKey(key);
      if (parsed?.kind === 'map' && parsed.field === field) keys.add(key);
    }
    return [...keys];
  };

  const row = (key: string) => {
    const param = describeBuildingTuningKey(key);
    if (!param) return null;
    return (
      <TuningRow key={key} param={param} value={table[key] ?? param.default} onChange={(v) => onChange(key, v)} />
    );
  };

  return (
    <>
      <Panel
        className="shrink-0"
        title={building.name}
        subtitle={`Правок у здания: ${ownKeys.length}`}
        actions={
          <>
            <button type="button" className="btn-ghost btn-xs" onClick={() => onOpenTile(building.id)}>
              <ImageIcon size={11} aria-hidden="true" />
              Иконка на карте
            </button>
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={ownKeys.length === 0}
              onClick={() => onResetKeys(ownKeys)}
            >
              <RotateCcw size={11} aria-hidden="true" />
              Сбросить здание
            </button>
          </>
        }
      >
        <div className="space-y-0.5">{fields.texts.map(row)}</div>
      </Panel>

      <Panel title="Цена и масштаб" className="shrink-0">
        <div className="space-y-0.5">
          {fields.scalars.map(row)}
        </div>
      </Panel>

      {MAP_FIELD_ORDER.map((field) => (
        <MapFieldPanel
          key={field}
          building={building}
          field={field}
          keys={mapKeys(field)}
          renderRow={row}
          onAdd={(res) => onChange(buildingTuningKey(building.id, field, res), 1)}
        />
      ))}

      <Panel className="shrink-0" title="Бой и защита" subtitle="Ноль у здания без боя — значит «не стреляет»">
        <div className="space-y-0.5">
          {fields.nested.combat.map(row)}
          {fields.nested.defense.map(row)}
        </div>
      </Panel>
    </>
  );
}

function MapFieldPanel({
  building,
  field,
  keys,
  renderRow,
  onAdd,
}: {
  building: Building;
  field: BuildingMapField;
  keys: string[];
  renderRow: (key: string) => React.ReactNode;
  onAdd: (resource: string) => void;
}) {
  const [adding, setAdding] = useState('');
  const present = new Set(keys.map((k) => parseBuildingTuningKey(k)).map((p) => (p?.kind === 'map' ? p.resource : '')));
  const options = RESOURCE_IDS.filter((res) => !present.has(res));

  return (
    <Panel
      className="shrink-0"
      title={BUILDING_MAP_FIELD_LABELS[field]}
      actions={
        <div className="flex items-center gap-1">
          <select
            className="input input-xs w-40"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            aria-label="Ресурс, который добавить"
          >
            <option value="">Добавить ресурс…</option>
            {options.map((res) => (
              <option key={res} value={res}>
                {resourceLabel(res)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-ghost btn-xs"
            disabled={adding === ''}
            onClick={() => {
              onAdd(adding);
              setAdding('');
            }}
            aria-label="Добавить"
          >
            <Plus size={11} aria-hidden="true" />
          </button>
        </div>
      }
    >
      {keys.length === 0 ? (
        <p className="text-3xs text-content-faint">
          У «{building.name}» здесь пусто. Ресурс можно добавить списком справа.
        </p>
      ) : (
        <div className="space-y-0.5">{keys.map(renderRow)}</div>
      )}
    </Panel>
  );
}
