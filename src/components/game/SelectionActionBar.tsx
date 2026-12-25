/**
 * ПОЛОСА ВЫДЕЛЕНИЯ: что сделать сразу с несколькими зданиями (bigplan 10, 28 и 73).
 *
 * Появляется, только когда что-то выделено. Улучшение первым: ради него и выделяют, а поштучно это двадцать
 * нажатий на десять плавилен. У каждого действия — цена до нажатия, у серой кнопки — причина словами.
 * Снос отдельно, справа и красный, и спрашивает всегда, даже если вопрос об одиночном выключен в настройках:
 * это самый дорогой способ потерять прогресс.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { demolitionCostOf, demolitionOptionsOf, useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { isBuildingDisableable } from '../../core/constants/buildingCategories';
import type { GridCoord, ResourceType } from '../../core/gameTypes';
import { BUILDING_MODES, type BuildingMode } from '../../core/gameTypes.buildings';
import { plural } from '../../core/i18n/plural';
import { D, formatNumber, formatTime } from '../../core/math/format';
import { countModes, hasWorkMode } from '../../core/systems/bulkSettings';
import { bulkSkipNote, bulkUpgradeLabel, cannotStopNote } from '../../core/systems/bulkTexts';
import { formatRefundRange } from '../../core/systems/confirmTexts';
import { defenseLossNote } from '../../core/systems/defenseHelp';
import { planDemolition } from '../../core/systems/demolition';
import { energyAfterDemolition, energyWarning } from '../../core/systems/demolitionEnergy';
import { RUIN_REFUND_MAX, RUIN_REFUND_MIN } from '../../core/systems/deposits';
import { shortageOf } from '../../core/systems/placement';
import { shortageNote } from '../../core/systems/priceWait';
import { upgradePause } from '../../core/systems/upgradePause';
import { planBulkUpgrade, type BulkUpgradePlan } from '../../core/systems/upgradePlan';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { LOW_SCREEN, usePanelFullscreen } from '../../hooks/usePanelFullscreen';
import { PriceLine } from './build/BuildRow';
import { useActiveGrid } from './inspector/useActiveGrid';
import { IconText } from '../ui/icons';

function keyToCoord(key: string): GridCoord {
  const comma = key.indexOf(',');
  return { x: Number(key.slice(0, comma)), y: Number(key.slice(comma + 1)) };
}

// Узкие поля на телефоне: четыре кнопки помещаются в одну строку.
const BUTTON = 'btn hud-touch px-2 py-1.5 text-[12px] md:px-3';
const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Цена и срок улучшения; не хватает на всех — чего и сколько ждать. */
function UpgradeCost({ steps, plan }: { steps: number; plan: BulkUpgradePlan }) {
  const resources = useGameStore((s) => s.resources);
  const currency = useGameStore((s) => s.currency.credits);
  if (plan.eligible === 0) return null;
  const split = ({ credits = D(0), ...cost }: BulkUpgradePlan['price']) => ({
    cost,
    credits,
    shortage: shortageOf(
      cost,
      credits,
      (r) => ({ held: resources[r]?.amount ?? D(0), cap: resources[r]?.max ?? D(0) }),
      currency,
    ),
  });
  const full = split(plan.fullPrice);
  const lack = shortageNote(full.shortage, (r) => resources[r]?.production ?? D(0));
  // Часть улучшить можно — цена этой части; ни одного — во что обошлись бы все, и чего нет, красным.
  const shown = plan.items.length > 0 ? split(plan.price) : full;
  return (
    <div>
      <p className="text-content-muted">
        +{steps}: <PriceLine {...shown} />
        {plan.items.length > 0 && <span className="whitespace-nowrap"> · {formatTime(Math.ceil(plan.seconds))}</span>}
      </p>
      {lack && (
        <p className="text-warning">
          {plan.items.length > 0 ? 'на все не хватает' : 'не хватает'}: {lack}
        </p>
      )}
    </div>
  );
}

/** Простой на время работы — до нажатия: о восьми генераторах, вставших разом, узнавали уже без тока (bigplan 77). */
function PauseNote({ plan, onPlatform }: { plan: BulkUpgradePlan; onPlatform: boolean }) {
  const flows = useGameStore((s) => s.energyFlow.tiles);
  if (plan.items.length === 0) return null;
  // Вклад клеток известен только у базы: на платформе под теми же координатами — другие здания.
  const { energy, blackout } = upgradePause(onPlatform ? {} : flows, plan.items.map((item) => item.key));
  if (blackout) {
    return <p className="text-warning">Встанут все источники энергии сразу — на это время выработки не будет.</p>;
  }
  return (
    <p className="text-content-muted">
      На это время выпуск встанет<IconText>{energy > 0 && ` (−${formatNumber(energy)} ⚡/с)`}</IconText>.
    </p>
  );
}

const MODE_PRICE = [
  { mode: BUILDING_MODES.overclock, mood: 'ниже' },
  { mode: BUILDING_MODES.economy, mood: 'выше' },
];

/**
 * Режим сразу всем выделенным (bigplan 77): в «Настройках» клетки это три нажатия на каждое здание. На кнопке —
 * сколько зданий в этом режиме уже: по ней видно и что стоит сейчас, и что ещё не переключено.
 */
function ModeRow({ keys, onPick }: { keys: string[]; onPick: (mode: BuildingMode) => void }) {
  const grid = useGameStore((s) => s.grid);
  const count = countModes(grid, keys);
  return (
    <div className="space-y-1.5 border-t border-edge-subtle pt-1.5">
      <div role="group" aria-label="Режим работы выделенных зданий" className="grid grid-cols-3 gap-1.5">
        {Object.values(BUILDING_MODES).map((mode) => {
          const all = count[mode.id] === keys.length;
          return (
            <button
              key={mode.id}
              type="button"
              aria-pressed={all}
              onClick={() => onPick(mode.id)}
              className={`${BUTTON} flex-col gap-0 whitespace-nowrap`}
            >
              <span>
                {mode.name}
                {count[mode.id] > 0 && !all && <span className="tabular-nums"> · {count[mode.id]}</span>}
              </span>
              <span className="text-[11px] font-normal text-content-muted">
                выпуск {percent(mode.productionMultiplier)}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-content-muted">
        {MODE_PRICE.map(({ mode, mood }) => (
          <span key={mode.id} className="block">
            «{mode.name}»: сырьё {percent(mode.consumptionMultiplier)}, энергия {percent(mode.energyMultiplier)}, счастье {mood}.
          </span>
        ))}
      </p>
    </div>
  );
}

export function SelectionActionBar() {
  const selectedTiles = useUiStore((s) => s.selectedTiles);
  const clearSelectedTiles = useUiStore((s) => s.clearSelectedTiles);
  const panelOpen = useUiStore((s) => s.section !== null);
  const fullscreen = usePanelFullscreen();
  /*
   * Телефон боком: полоса в четыре ряда закрывала карту целиком, и снять лишнее было нельзя (bigplan 77). Там она в один
   * ряд, а цены открывает «Цены»: `data-brief` прячет всё, что ниже первого ряда, кроме выбора режима.
   */
  const low = useMediaQuery(LOW_SCREEN);
  const [costsOpen, setCostsOpen] = useState(false);
  const touch = useMediaQuery('(hover: none)');

  // Выделяют клетки той сетки, что на экране: на платформе панель считала здания базы (п. 49).
  const { grid, platformId } = useActiveGrid();
  const { tiles, tileDisabled, tileJobs, tileLevels, tileEvolutionLevels, depositReserves } = grid;
  const buildings = useGameStore((s) => s.buildings);
  // Улучшение и на платформе оплачивается складом базы (аудит 12.2026, п. 49).
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const flows = useGameStore((s) => s.energyFlow.tiles);
  const energyRates = useGameStore(
    useShallow(({ energyProduction, energyConsumption, energyDemonRent, energyOther }) => ({
      energyProduction, energyConsumption, energyDemonRent, energyOther,
    })),
  );
  const removeBuildingsAt = useGameStore((s) => s.removeBuildingsAt);
  const setBuildingsDisabled = useGameStore((s) => s.setBuildingsDisabled);
  const upgradeBuildingsAt = useGameStore((s) => s.upgradeBuildingsAt);
  const setBuildingsMode = useGameStore((s) => s.setBuildingsMode);

  const [confirming, setConfirming] = useState(false);
  const [modesOpen, setModesOpen] = useState(false);
  // Вопрос относился к прежнему набору: снятое Esc выделение оставляло его висеть для следующего.
  useEffect(() => {
    setConfirming(false);
    setModesOpen(false);
  }, [selectedTiles]);
  useEffect(() => setCostsOpen(false), [selectedTiles.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Выделение — просто координаты: на другой сетке под ними стоят другие здания.
  const lastPlatformId = useRef(platformId);
  useEffect(() => {
    if (lastPlatformId.current === platformId) return;
    lastPlatformId.current = platformId;
    clearSelectedTiles();
  }, [platformId, clearSelectedTiles]);

  useBackLayer(selectedTiles.length > 0, clearSelectedTiles);
  useBackLayer(confirming, () => setConfirming(false));

  /*
   * План сноса считается тем же кодом и по тем же правилам, что применяет стор, — иначе
   * показанная сумма возврата и фактическая расходились бы при любой правке правил. Долю за руину
   * бросает кубик при сносе, поэтому планов два: меньше и больше.
   */
  const [plan, most] = useMemo(
    () => {
      const options = demolitionOptionsOf(useGameStore.getState());
      return [RUIN_REFUND_MIN, RUIN_REFUND_MAX].map((ruinRefundRate) =>
        planDemolition(selectedTiles, tiles, buildings, demolitionCostOf, { ...options, ruinRefundRate }),
      );
    },
    // tileJobs и tileLevels — не аргументы, а повод пересчитать: опции читают их из стора сами. Уровень
    // входит в возврат (bigplan 72), и понижение выделенной клетки меняет сумму.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTiles, tiles, buildings, tileJobs, tileLevels, platformId],
  );

  const [one, five] = useMemo(() => {
    const held = (r: ResourceType) => resources[r]?.amount ?? D(0);
    const field = { tiles, tileLevels, tileJobs, depositReserves };
    return [1, 5].map((steps) => planBulkUpgrade(field, buildings, selectedTiles, held, credits, steps));
  }, [tiles, tileLevels, tileJobs, depositReserves, buildings, selectedTiles, resources, credits]);

  const built = useMemo(() => selectedTiles.filter((k) => tiles[k]), [selectedTiles, tiles]);

  // На телефоне раздел закрывает карту целиком: полосе над ним делать нечего.
  if (built.length === 0 || (panelOpen && fullscreen)) return null;

  // Сколько из выделенного реально можно выключить: склады и оборона не отключаются.
  const stoppable = built.filter((k) => isBuildingDisableable(tiles[k]));
  const anyEnabled = stoppable.some((k) => !tileDisabled?.[k]);
  const anyDisabled = stoppable.some((k) => tileDisabled?.[k]);
  // Режим платформа не читает: её здания работают без настроек клетки.
  const moded = platformId ? [] : built.filter((k) => hasWorkMode(tiles[k]));
  const coords = (keys: string[]) => keys.map(keyToCoord);
  const evolved = plan.keys.filter((k) => (tileEvolutionLevels?.[k] ?? 0) > 0).length;
  // Снос всех турелей за минуту до волны не говорил о волне ни слова (bigplan 77). Прогон — только пока вопрос на экране.
  const defenseLoss = confirming && !platformId ? defenseLossNote(useGameStore.getState(), plan.keys) : null;
  const refund = formatRefundRange(plan, most);
  const notes = [bulkSkipNote(one), cannotStopNote(built.map((k) => tiles[k]), buildings, isBuildingDisableable)].filter(Boolean);

  // Энергобаланс есть только у базы: на платформе своя сеть.
  const energyLoss = platformId ? undefined : energyWarning(energyAfterDemolition(energyRates, flows, plan.keys));
  const demolish = () => {
    removeBuildingsAt(coords(plan.keys));
    clearSelectedTiles();
  };

  return (
    // Тот же слой, что у остальных плашек над картой: с открытой панелью он уже на её ширину. Место —
    // как у полосы «в руке»: над строкой ИКАРа (.hud-dock).
    <div className="hud-free z-30">
      <div className="hud-dock flex justify-center">
        <section
          aria-label="Выделенные здания"
          data-map-dock=""
          data-brief={low && !confirming && !costsOpen ? '' : undefined}
          className={`hud-select pointer-events-auto w-full min-w-0 space-y-1.5 rounded-md border border-warning/50 bg-surface-2/95 px-3 text-[12px] leading-snug text-content-secondary shadow-elev-3 ${
            low ? 'py-1' : 'py-2 md:w-auto md:max-w-[640px]'
          }`}
        >
          {confirming ? (
            <>
              <p className="text-sm font-semibold text-content-primary">
                Снести {plan.keys.length} {plural(plan.keys.length, 'здание', 'здания', 'зданий')}?
              </p>
              {defenseLoss && <p className="text-warning">{defenseLoss}</p>}
              {/* Сумма возврата до подтверждения: это и есть цена ошибки. */}
              <p>
                Вернётся: {refund || 'ничего'} — {percent(plan.rate)} постройки
                {plan.upgraded.count > 0 && ` и ${percent(plan.upgraded.rate)} улучшений`}
                {plan.ruined.keys.length > 0 &&
                  `, за ${plan.ruined.keys.length} на выработанной жиле — ${percent(RUIN_REFUND_MIN)}–${percent(RUIN_REFUND_MAX)}`}
                .
              </p>
              {energyLoss && <p className="text-warning">{energyLoss}</p>}
              <p className="text-content-muted">
                Излишек сверх вместимости склада пропадёт.
                {evolved > 0 && ` Эволюция (${evolved} ${plural(evolved, 'здание', 'здания', 'зданий')}) пропадёт без возврата.`}
              </p>
              <div className="flex justify-end gap-2 pt-0.5">
                <button type="button" className={BUTTON} onClick={() => setConfirming(false)}>
                  Отмена
                </button>
                <button type="button" className={`${BUTTON} btn-danger`} onClick={demolish}>
                  Снести {plan.keys.length}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="hud-select-row flex flex-wrap items-center gap-2">
                <p className="mr-1 flex-1 whitespace-nowrap text-sm font-semibold text-content-primary md:flex-none">
                  {!low && 'Выделено '}
                  <span className="tabular-nums">{built.length}</span>
                </p>
                {low && (
                  <button
                    type="button"
                    className={`hud-select-costs ${BUTTON}`}
                    aria-expanded={costsOpen}
                    onClick={() => setCostsOpen(!costsOpen)}
                  >
                    Цены
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Снять выделение"
                  title="Снять выделение (Esc)"
                  onClick={clearSelectedTiles}
                  className="hud-select-close icon-btn hud-touch h-9 w-9 shrink-0 md:order-last md:h-8 md:w-8"
                >
                  <X size={18} />
                </button>
                <div className="hud-select-actions flex w-full flex-wrap items-center gap-1.5 md:w-auto md:gap-2">
                  <button
                    type="button"
                    className={`${BUTTON} btn-primary`}
                    disabled={one.items.length === 0}
                    onClick={() => upgradeBuildingsAt(coords(selectedTiles), 1)}
                  >
                    {bulkUpgradeLabel(one, 1)}
                  </button>
                  <button
                    type="button"
                    aria-label={bulkUpgradeLabel(five, 5)}
                    className={BUTTON}
                    disabled={five.items.length === 0}
                    onClick={() => upgradeBuildingsAt(coords(selectedTiles), 5)}
                  >
                    {five.items.length > 0 && five.items.length < five.eligible ? `${five.items.length} из ${five.eligible} +5` : '+5'}
                  </button>
                  {(anyEnabled || !anyDisabled) && (
                    <button
                      type="button"
                      className={BUTTON}
                      disabled={!anyEnabled}
                      onClick={() => setBuildingsDisabled(coords(stoppable), true)}
                    >
                      Выключить
                    </button>
                  )}
                  {anyDisabled && (
                    <button type="button" className={BUTTON} onClick={() => setBuildingsDisabled(coords(stoppable), false)}>
                      Включить
                    </button>
                  )}
                  {moded.length > 0 && (
                    <button
                      type="button"
                      className={BUTTON}
                      aria-expanded={modesOpen}
                      onClick={() => setModesOpen(!modesOpen)}
                    >
                      Режим
                      <ChevronDown size={14} className={`ml-0.5 inline transition-transform ${modesOpen ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={`hud-select-demolish ${BUTTON} btn-danger ml-auto md:ml-4`}
                    disabled={plan.keys.length === 0}
                    onClick={() => setConfirming(true)}
                  >
                    Снести
                  </button>
                </div>
              </div>
              {modesOpen && moded.length > 0 && <ModeRow keys={moded} onPick={(mode) => setBuildingsMode(moded, mode)} />}
              <UpgradeCost steps={1} plan={one} />
              <UpgradeCost steps={5} plan={five} />
              <PauseNote plan={one} onPlatform={platformId !== null} />
              {notes.length > 0 && <p className="text-content-muted">{notes.join('. ')}.</p>}
              {touch && <p className="text-content-muted">Касание здания — добавить его или убрать.</p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
