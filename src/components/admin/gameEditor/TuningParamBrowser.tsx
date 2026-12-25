/**
 * СПИСОК ПАРАМЕТРОВ ИГРЫ: РАЗДЕЛЫ СЛЕВА, ПОЛЯ СПРАВА.
 *
 * Один компонент на три вкладки редактора — «Цвета», «Баланс», «Тексты»: они отличаются только
 * тем, какие виды параметров показывают. Список строится из реестра (core/tuning/tuning.ts),
 * куда параметры попадают сами при объявлении в коде, — отдельного перечня «что можно
 * править» нет, и разъехаться с кодом ему не с чем.
 *
 * ПОЧЕМУ ПОИСК ИДЁТ ПО ВСЕМ РАЗДЕЛАМ СРАЗУ. Админ ищет «интервал волн», а не вспоминает, в
 * какую группу его положил программист. Найденное показывается с подписью раздела.
 */

import { useMemo, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { EmptyState, Panel } from '../../ui';
import {
  type TuningKind,
  type TuningParam,
  type TuningValue,
} from '../../../core/tuning/tuning';
import { searchParams } from '../../../core/tuning/paramSearch';
import { TuningRow } from './TuningFields';

/** Совпадения на соседней вкладке редактора: «ещё 3 на вкладке „Здания“». */
export interface FoundElsewhere {
  id: string;
  label: string;
  count: number;
  open: () => void;
}

/** Сколько строк рисуем за раз при поиске по всему: тысяча полей ввода тормозит любой браузер. */
const SEARCH_LIMIT = 200;

export function TuningParamBrowser({
  params,
  kinds,
  table,
  onChange,
  onResetKeys,
  emptyHint,
  preview,
  query,
  onQuery,
  elsewhere,
  initialGroup = '',
}: {
  /** Все объявленные параметры; компонент сам отберёт нужные виды. */
  params: readonly TuningParam[];
  kinds: readonly TuningKind[];
  /** Рабочая таблица правок: только отличия от значений по умолчанию. */
  table: Readonly<Record<string, TuningValue>>;
  onChange: (key: string, value: TuningValue | null) => void;
  onResetKeys: (keys: string[]) => void;
  emptyHint?: string;
  /** Необязательное превью над полями (для цветов — образцы интерфейса). */
  preview?: React.ReactNode;
  /** Запрос держит редактор: с ним переходят на соседнюю вкладку. */
  query: string;
  onQuery: (query: string) => void;
  elsewhere: readonly FoundElsewhere[];
  /** Раздел, с которого начать, — когда сюда привели с другого экрана. */
  initialGroup?: string;
}) {
  const [onlyChanged, setOnlyChanged] = useState(false);

  const own = useMemo(() => params.filter((p) => kinds.includes(p.kind)), [params, kinds]);

  const groups = useMemo(() => {
    const map = new Map<string, TuningParam[]>();
    for (const p of own) {
      let list = map.get(p.group);
      if (!list) map.set(p.group, (list = []));
      list.push(p);
    }
    // По алфавиту: порядок объявления — это порядок загрузки модулей, искать по нему неудобно.
    return [...map.entries()]
      .map(([name, list]) => ({ name, params: list }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [own]);

  const [groupName, setGroupName] = useState<string>(initialGroup);
  const activeGroup = groups.find((g) => g.name === groupName) ?? groups[0];

  const valueOf = (p: TuningParam): TuningValue => table[p.key] ?? p.default;

  const searching = query.trim() !== '';

  const visible = useMemo(() => {
    const pool = searching ? searchParams(own, query) : (activeGroup?.params ?? []);
    return onlyChanged ? pool.filter((p) => p.key in table) : pool;
  }, [own, activeGroup, searching, query, onlyChanged, table]);

  // Разбивка по подразделам — в порядке первого появления: так, как их объявил код.
  const sections = useMemo(() => {
    const map = new Map<string, TuningParam[]>();
    for (const p of visible.slice(0, SEARCH_LIMIT)) {
      const name = searching ? `${p.group}${p.section ? ` › ${p.section}` : ''}` : (p.section ?? '');
      let list = map.get(name);
      if (!list) map.set(name, (list = []));
      list.push(p);
    }
    return [...map.entries()];
  }, [visible, searching]);

  if (own.length === 0) {
    return <EmptyState title="Параметров пока нет" hint={emptyHint} />;
  }

  const changedIn = (list: readonly TuningParam[]) => list.filter((p) => p.key in table).length;

  return (
    <div className="grid min-h-0 flex-1 gap-3 lg:min-h-[24rem] lg:grid-cols-[260px_1fr] lg:grid-rows-[minmax(0,1fr)]">
      <Panel title="Разделы" className="h-[40vh] min-h-0 overflow-hidden lg:h-auto">
        <div className="flex h-full min-h-0 flex-col gap-2">
          <div className="relative shrink-0">
            <Search
              size={12}
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-content-faint"
              aria-hidden="true"
            />
            <input
              className="input input-xs w-full pl-6"
              placeholder="Поиск по всем разделам"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
            />
          </div>
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs text-content-muted">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
            Только изменённые
          </label>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {groups.map((g) => {
              const active = !searching && g.name === activeGroup?.name;
              const changed = changedIn(g.params);
              return (
                <button
                  key={g.name}
                  type="button"
                  onClick={() => {
                    setGroupName(g.name);
                    onQuery('');
                  }}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-2xs transition ${
                    active ? 'bg-surface-raised text-content-primary' : 'text-content-muted hover:bg-surface-raised/60'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  <span className="shrink-0 text-3xs text-content-faint">{g.params.length}</span>
                  {changed > 0 && (
                    <span className="shrink-0 rounded bg-accent/15 px-1 text-3xs text-accent">{changed}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </Panel>

      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        {preview}
        {/* shrink-0: колонка прокручивается целиком, панель не ужимается под её высоту. */}
        <Panel
          className="shrink-0"
          title={searching ? `Найдено: ${visible.length}` : (activeGroup?.name ?? '')}
          subtitle={
            searching && visible.length > SEARCH_LIMIT
              ? `Показаны первые ${SEARCH_LIMIT} — уточните запрос`
              : 'Правка видна сразу в этом браузере; всем — после «Сохранить для всех»'
          }
          actions={
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={changedIn(visible) === 0}
              onClick={() => onResetKeys(visible.map((p) => p.key))}
              title="Вернуть значения по умолчанию всем показанным параметрам"
            >
              <RotateCcw size={11} aria-hidden="true" />
              Сбросить показанные
            </button>
          }
        >
          {elsewhere.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-content-muted">
              {visible.length > 0 ? 'Ещё есть:' : 'Есть на другой вкладке:'}
              {elsewhere.map((tab) => (
                <button key={tab.id} type="button" className="btn btn-xs" onClick={tab.open}>{tab.label}: {tab.count}</button>
              ))}
            </div>
          )}
          {visible.length === 0 ? (
            <EmptyState
              title={onlyChanged ? 'Изменённых нет' : 'Ничего не найдено'}
              hint={onlyChanged ? undefined : 'Поищите одним словом: «разгон». Названия и цена одного здания — на вкладке «Здания».'}
            />
          ) : (
            <div className="space-y-3">
              {sections.map(([name, list]) => (
                <section key={name || '—'}>
                  {name && (
                    <h4 className="mb-1 border-b border-edge-subtle pb-1 text-3xs font-semibold uppercase tracking-wider text-content-faint">
                      {name}
                    </h4>
                  )}
                  <div className="space-y-0.5">
                    {list.map((p) => (
                      <TuningRow
                        key={p.key}
                        param={p}
                        value={valueOf(p)}
                        onChange={(v) => onChange(p.key, v)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
