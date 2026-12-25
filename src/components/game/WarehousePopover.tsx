import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../../core/gameTypes';
import { RESOURCE_LABEL } from '../../core/constants/labels';
import { formatNumber } from '../../core/math/format';
import { plural } from '../../core/i18n/plural';
import { awaySpan } from '../../core/i18n/away';
import { forecastText } from '../../core/systems/awayForecast';
import { OFFLINE_MAX_SECONDS } from '../../core/systems/offlineProgress';
import { isTradeable } from '../../core/systems/spotMarket';
import { isBuildCategoryOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { useAwayPreview } from '../../features/awayPreview';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { useUiStore } from '../../features/uiStore';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { Fold } from '../ui';
import { Pin, X, Search } from 'lucide-react';

type Stock = { amount: Decimal; max: Decimal; production: Decimal };

/** Меньше сотой доли — остаток после округления, а не запас. */
const isHeld = (stock: Stock) => stock.amount.gte(0.01) || !stock.production.eq(0);
const isFull = (stock: Stock) => stock.max.gt(0) && stock.amount.gte(stock.max);

/** Через сколько секунд склад наполнится при нынешнем приходе. Бесконечность — не наполнится. */
const secondsToFull = (stock: Stock): number =>
  stock.production.gt(0) && stock.max.gt(stock.amount) ? stock.max.sub(stock.amount).div(stock.production).toNumber() : Infinity;
/** Дальше суток — «нескоро»: точное число только отвлекает. */
const DAY_SECONDS = 86_400;

function rateTone(rate: Decimal): string {
  if (rate.gt(0)) return 'text-cyber-green';
  return rate.lt(0) ? 'text-cyber-red' : 'text-cyber-text-dim';
}

/** Одна строка склада. У полного вместо скорости — «Продать»: ноль в секунду и так понятен (bigplan 73). */
function StockRow({ id, stock, pin, children }: { id: ResourceType; stock: Stock; pin: ReactNode; children?: ReactNode }) {
  // Накопитель энергии полон почти всегда: срок у него ни о чём не говорит.
  const fullIn = id === 'energy' ? Infinity : secondsToFull(stock);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <span className="min-w-0 flex-1 truncate text-sm text-cyber-text">{RESOURCE_LABEL[id]}</span>
      <span className="font-mono text-xs tabular-nums text-cyber-text">
        {formatNumber(stock.amount)}
        <span className="text-cyber-text-dim"> / {formatNumber(stock.max)}</span>
      </span>
      {children || (
        <span className={`w-20 text-right font-mono text-xs tabular-nums ${rateTone(stock.production)}`}>
          {stock.production.gt(0) ? '+' : ''}
          {formatNumber(stock.production)}/с
        </span>
      )}
      {pin}
      {fullIn < DAY_SECONDS && <span className="-mt-1 w-full text-xs text-cyber-text-dim">полон через {awaySpan(Math.max(60, fullIn))}</span>}
    </li>
  );
}

export function WarehousePopover(props: {
  open: boolean;
  onClose: () => void;
  resources: Record<ResourceType, { amount: Decimal; max: Decimal; production: Decimal }>;
  isPinned: (id: ResourceType) => boolean;
  togglePin: (id: ResourceType) => void;
  /** Достигнут лимит закреплённых ресурсов — новые звёздочки не сработают. */
  isFull?: boolean;
  maxPins?: number;
}) {
  const { open, onClose, resources, isPinned, togglePin } = props;
  const openMarket = useUiStore((s) => s.openMarket);
  const marketOpen = useSectionOpen('market');
  const storageOpen = useGameStore((s) => isBuildCategoryOpen('storage', selectChapterPrestige(s), s.scenario));
  const pinLimitReached = props.isFull ?? false;
  const maxPins = props.maxPins ?? 0;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    // `pointerdown`, а не `mousedown`: касание карты гасит мышиные события (FactoryGrid, аудит
    // 12.2026, п. 114), и на телефоне окно склада осталось бы висеть поверх неё.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t) return;
      if (panelRef.current?.contains(t)) return;
      // Кнопки, которые склад открывают (шапка, нижняя полоса), закрывают его сами: иначе нажатие
      // закрыло бы окно здесь и тут же открыло снова.
      if (t.closest?.('[data-warehouse-toggle]')) return;
      onClose();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, onClose]);

  const preview = useAwayPreview(open);
  const leaving = preview ? forecastText(preview) : '';

  const entries = useMemo(() => {
    const all = Object.keys(resources) as ResourceType[];
    
    // Группировка ресурсов для логической сортировки
    const groups = {
      basic: ['energy', 'ore', 'ice', 'carbon', 'steel'] as ResourceType[],
      phase2_basic: ['natural_gas', 'oil', 'sand', 'gasoline', 'plastic', 'glass', 'chemicals'] as ResourceType[],
      phase2_metals: ['copper', 'uranium', 'chrome', 'titanium'] as ResourceType[],
      phase2_advanced: ['semiconductors', 'dynamite', 'fiber'] as ResourceType[],
      phase2_complex: ['integrated_circuit', 'battery', 'engine', 'display', 'computer', 'liquid_fuel', 'chrome_alloy', 'titanium_alloy', 'enriched_uranium'] as ResourceType[],
      phase2_military: ['weapon', 'artillery', 'radar', 'nuclear_bomb'] as ResourceType[],
      phase2_space: ['jet_engine', 'satellite', 'rocket', 'spaceship', 'console', 'space_station'] as ResourceType[],
      special: ['dark_matter', 'robot', 'waste', 'radioactive_waste'] as ResourceType[],
    };
    
    // Собираем в правильном порядке
    const ordered: ResourceType[] = [];
    for (const group of Object.values(groups)) {
      for (const res of group) {
        if (all.includes(res)) {
          ordered.push(res);
        }
      }
    }
    
    // Добавляем ресурсы которые не попали ни в одну группу
    for (const res of all) {
      if (!ordered.includes(res)) {
        ordered.push(res);
      }
    }
    
    return ordered.map((k) => ({ key: k, ...resources[k] }));
  }, [resources]);

  // Фильтрация по поиску
  const filteredEntries = useMemo(() => {
    if (!searchQuery.trim()) return entries;
    const query = searchQuery.toLowerCase().trim();
    return entries.filter(({ key }) => {
      const label = RESOURCE_LABEL[key]?.toLowerCase() || key.toLowerCase();
      return label.includes(query) || key.includes(query);
    });
  }, [entries, searchQuery]);

  // Фокус на поле поиска при открытии
  useEffect(() => {
    if (open && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
    if (!open) {
      setSearchQuery('');
    }
  }, [open]);

  if (!open) return null;

  const pinButton = (key: ResourceType) => {
    // У энергии закрепления нет: запас и так всегда в шапке.
    if (key === 'energy') return <span className="w-7 shrink-0" />;
    const pinned = isPinned(key);
    const refused = !pinned && pinLimitReached;
    return (
      <button
        type="button"
        // Без disabled на достигнутом лимите клик просто ничего не делал: normalizePins
        // отрезает всё за пределами MAX_PINS, и это читалось как «кнопка не работает».
        disabled={refused}
        aria-pressed={pinned}
        aria-label={`${pinned ? 'Открепить' : 'Закрепить'}: ${RESOURCE_LABEL[key]}`}
        className={`icon-btn hud-touch w-7 shrink-0 ${pinned ? 'text-cyber-green' : refused ? 'opacity-40' : 'text-cyber-text-dim'}`}
        onClick={() => togglePin(key)}
        title={pinned ? 'Открепить' : refused ? `Закреплено максимум ${maxPins} ресурсов — открепите любой` : 'Закрепить в шапке'}
      >
        <Pin size={13} className={pinned ? 'fill-current' : ''} />
      </button>
    );
  };
  const goTo = (go: () => void) => () => {
    onClose();
    go();
  };
  const searching = searchQuery.trim() !== '';
  // Полный накопитель энергии — норма, а не потеря товара: чинить в нём нечего.
  const full = searching ? [] : entries.filter((e) => e.key !== 'energy' && isFull(e));
  // Кто наполнится раньше — выше: сюда заходят перед уходом (bigplan 77). Остальные — в привычном порядке.
  // По минутам, а не секундам: соседние строки не должны меняться местами под пальцем.
  const fullIn = (e: (typeof entries)[number]) => Math.round((e.key === 'energy' ? DAY_SECONDS : Math.min(secondsToFull(e), DAY_SECONDS)) / 60);
  const held = filteredEntries.filter((e) => !full.includes(e) && (searching || isHeld(e))).sort((a, b) => fullIn(a) - fullIn(b));
  const none = searching ? [] : entries.filter((e) => !full.includes(e) && !isHeld(e));

  return (
    <div
      ref={panelRef}
      className="absolute right-3 sm:right-4 top-full mt-2 w-[min(560px,calc(100vw-1.5rem))] max-h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom))] md:max-h-[calc(100dvh-8rem)] cyber-panel z-50 flex flex-col"
      role="dialog"
      aria-label="Склад"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-3 flex-shrink-0">
        <div className="text-sm text-cyber-green uppercase tracking-wider font-bold">Склад</div>
        <button 
          type="button" 
          className="p-1.5 rounded border border-cyber-gray/50 hover:border-cyber-red hover:bg-cyber-red/10 transition-colors" 
          onClick={onClose} 
          title="Закрыть (Esc)"
        >
          <X size={14} className="text-cyber-text-dim hover:text-cyber-red" />
        </button>
      </div>

      {/* Search */}
      <div className="relative mb-3 flex-shrink-0">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-cyber-text-dim" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Поиск ресурса..."
          className="w-full pl-8 pr-3 py-2 bg-cyber-black/50 border border-cyber-gray/50 rounded text-sm text-cyber-text placeholder:text-cyber-text-dim focus:border-cyber-blue focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-cyber-text-dim hover:text-cyber-text"
            onClick={() => setSearchQuery('')}
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {!searching && leaving && preview && (
          <p className="text-sm text-cyber-text">
            {leaving}{' '}
            <span className="text-xs text-cyber-text-dim">
              Без вас база идёт на {Math.round(preview.efficiency * 100)} % и не дольше {awaySpan(OFFLINE_MAX_SECONDS)}.
            </span>
          </p>
        )}
        {full.length > 0 && (
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-cyber-red">Полны ({full.length})</h3>
              {storageOpen && (
                <button
                  type="button"
                  className="btn btn-xs hud-touch"
                  onClick={goTo(() => followGoalLink({ target: { to: 'catalog', category: 'storage' } }))}
                >
                  Расширить склад
                </button>
              )}
            </div>
            <p className="text-xs text-cyber-text-dim">Здания, которые это делают, стоят, пока нет места.</p>
            <ul className="divide-y divide-cyber-gray/30">
              {full.map(({ key, ...stock }) => (
                <StockRow key={key} id={key} stock={stock} pin={pinButton(key)}>
                  {marketOpen && isTradeable(key) && (
                    <button type="button" className="btn btn-xs hud-touch w-20" onClick={goTo(() => openMarket('spot', key))}>
                      Продать
                    </button>
                  )}
                </StockRow>
              ))}
            </ul>
          </section>
        )}
        {held.length > 0 && (
          <section>
            {!searching && <h3 className="text-sm font-semibold text-cyber-text">Есть на складе</h3>}
            <ul className="divide-y divide-cyber-gray/30">
              {held.map(({ key, ...stock }) => <StockRow key={key} id={key} stock={stock} pin={pinButton(key)} />)}
            </ul>
          </section>
        )}
        {none.length > 0 && (
          <Fold title={`Ещё ${none.length}, ${plural(none.length, 'которого', 'которых', 'которых')} нет`}>
            <ul className="divide-y divide-cyber-gray/30">
              {none.map(({ key, ...stock }) => <StockRow key={key} id={key} stock={stock} pin={pinButton(key)} />)}
            </ul>
          </Fold>
        )}
        {searching && held.length === 0 && (
          <p className="py-4 text-center text-sm text-cyber-text-dim">Ничего не найдено по запросу «{searchQuery}»</p>
        )}
      </div>

      {/* Footer */}
      <div className="text-[11px] text-cyber-text-dim mt-3 pt-2 border-t border-cyber-gray/30 flex-shrink-0 flex items-center gap-2">
        <Pin size={10} className="text-cyber-green" />
        <span>Закреплённые стоят в шапке</span>
      </div>
    </div>
  );
}
