/**
 * РАСШИФРОВКА ПУНКТА: «ЧТО НУЖНО» (bigplan.md, пункт 37).
 *
 * Жалоба владельца игры: пункт «Пластик 0/100» показывал число и полоску — и больше ничего. Из
 * него нельзя было понять, что делать. Под пунктом теперь написано словами:
 *
 *   Нужно построить: Нефтеперерабатывающий завод · стоит 0 · нужна технология «…»
 *   Нужно добыть/произвести для «Нефтеперерабатывающий завод»:
 *     Нефть — вход 0.50/с · на складе 0            [+ подплан]
 *     Сталь — 50 на постройку · на складе 120
 *   Энергия: 600 на постройку, 2.00/с в работе
 *
 * Если игрок не знает, где берётся нефть, он нажимает на неё — и под пунктом появляется
 * ПОДПЛАН «Нефть» с такой же расшифровкой (решение о дубле и глубине принимает PlanCard).
 *
 * Расчёт — чистая функция explainRequirements (core/plans/planChain.ts). Здесь только данные
 * из игры и разметка. Про подписки: тик идёт 20 раз в секунду, поэтому расшифровка
 * пересчитывается не по тику, а по «ревизиям» — технологиям, карте жил и счётчику построек;
 * живые числа склада — отдельные мелкие подписки со строкой на выходе (как в PlanItemRow).
 */

import { useMemo } from 'react';
import { CornerDownRight, Hammer, Lock, Plus } from 'lucide-react';
import type { ResourceType } from '../../../core/gameTypes';
import {
  explainRequirements,
  type RequirementBuilding,
  type RequirementInput,
  type Requirements,
} from '../../../core/plans/planChain';
import { absentOnGrid } from '../../../core/systems/deposits';
import { calculateCost, calculateCreditCost, useGameStore } from '../../../features/gameStore';
import { useUiStore } from '../../../features/uiStore';
import { depositLabel, resourceLabel, technologyLabel } from '../../../core/i18n/label';
import { formatNumber } from '../../../core/math/format';
import { GameIcon } from '../../ui/icons';
import { resourceGlyph } from '../../ui/icons/resourceGlyph';

/** Что PlanCard знает о ресурсе в контексте всего списка. */
export type SubplanState =
  /** Такой пункт-ресурс в списке уже есть — клик подсветит его, а не создаст второй. */
  | 'in-plan'
  /** Можно добавить подпланом. */
  | 'can-add'
  /** Упёрлись в предел вложенности — только текст. */
  | 'too-deep';

interface PlanItemRequirementsProps {
  kind: 'building' | 'resource';
  refId: string;
  subplanState: (resource: string) => SubplanState;
  onPickResource: (input: RequirementInput, forBuilding: RequirementBuilding | null) => void;
}

/**
 * Число, которое меняется при каждой постройке и сносе, — одно на весь каталог, поэтому
 * Object.is в Zustand не будит строку на каждом тике. Вес по позиции нужен, чтобы «снёс одно,
 * построил другое» не давало ту же сумму.
 */
function useBuildRevision(): number {
  return useGameStore((s) => {
    let revision = 0;
    for (let i = 0; i < s.buildings.length; i += 1) revision += s.buildings[i].count * (i + 1);
    return revision;
  });
}

function useRequirements(kind: 'building' | 'resource', refId: string): Requirements | null {
  const technologies = useGameStore((s) => s.research.technologies);
  const deposits = useGameStore((s) => s.grid.deposits);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const buildRevision = useBuildRevision();

  return useMemo(
    () =>
      explainRequirements({ kind, refId }, useGameStore.getState().buildings, {
        unlockedTech: technologies,
        absentDeposits: absentOnGrid(deposits ?? {}),
        // Та же цена, что спишет покупка (рост по count и политики): показанная и списанная
        // цены обязаны совпадать — см. комментарий у calculateCost.
        costOf: (building) => calculateCost(building),
        creditCostOf: (building) => calculateCreditCost(building),
      }),
    // buildRevision и activePolicies — сигналы «каталог или цены изменились»; сами здания
    // и политики читаются через getState()/calculateCost в момент расчёта.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, refId, technologies, deposits, activePolicies, buildRevision],
  );
}

/** Сколько ресурса на складе — строкой, чтобы перерисовка шла только при смене видимого числа. */
function useStockLabel(resource: string): string {
  return useGameStore((s) => {
    const res = s.resources[resource as ResourceType];
    return res ? formatNumber(res.amount) : '0';
  });
}

/** Хватает ли на постройку — булево, меняется раз, а не каждый тик. */
function useHasEnough(resource: string, needed: RequirementInput['toBuild']): boolean {
  return useGameStore((s) => {
    if (!needed) return false;
    const res = s.resources[resource as ResourceType];
    return Boolean(res && res.amount.gte(needed));
  });
}

/** «1 здание», «2 здания», «5 зданий». */
function buildingsWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'здание';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'здания';
  return 'зданий';
}

function BuildingLine({ building }: { building: RequirementBuilding }) {
  const selectBuild = useGameStore((s) => s.selectBuild);
  const openSection = useUiStore((s) => s.open);
  const locked = building.lockedBy !== null;

  const handleBuild = () => {
    if (locked) return;
    selectBuild(building.refId);
    openSection('build');
  };

  return (
    <li className="flex items-start gap-1.5">
      <GameIcon icon="crane" size={11} className="shrink-0 translate-y-0.5 text-info" mono />
      <span className="min-w-0 flex-1 break-words">
        <span className="text-content-secondary">{building.label}</span>
        <span className={building.built > 0 ? 'text-accent' : 'text-content-faint'}>
          {' '}· стоит {building.built}
        </span>
        {building.lockedBy && (
          <span className="text-warning">
            {' '}
            · <Lock size={8} className="inline -translate-y-px" /> нужна технология «
            {technologyLabel(building.lockedBy)}»
          </span>
        )}
        {building.deposit && (
          <span className={building.depositAbsent ? 'text-warning' : 'text-content-faint'}>
            {' '}· ставится на жилу «{depositLabel(building.deposit)}»
            {building.depositAbsent && ' — на этой карте её нет'}
          </span>
        )}
      </span>
      {!locked && (
        <button
          type="button"
          onClick={handleBuild}
          title="Выбрать это здание в строительстве"
          aria-label="Выбрать это здание в строительстве"
          className="icon-btn h-5 w-5 shrink-0"
        >
          <Hammer size={10} />
        </button>
      )}
    </li>
  );
}

function InputLine({
  input,
  state,
  onPick,
}: {
  input: RequirementInput;
  state: SubplanState;
  onPick: () => void;
}) {
  const stock = useStockLabel(input.resource);
  const enough = useHasEnough(input.resource, input.toBuild);
  const label = resourceLabel(input.resource);

  const details: string[] = [];
  if (input.perSecond) details.push(`вход ${formatNumber(input.perSecond)}/с`);
  if (input.toBuild) details.push(`${formatNumber(input.toBuild)} на постройку`);

  const hint =
    state === 'in-plan'
      ? `«${label}» уже есть в списке — показать`
      : state === 'can-add'
        ? `Добавить подплан: где взять «${label}»`
        : 'Подпланы глубже не вкладываются — добавьте ресурс отдельным пунктом';

  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        disabled={state === 'too-deep'}
        title={hint}
        aria-label={hint}
        className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left transition-colors enabled:hover:bg-white/[0.06] disabled:cursor-default"
      >
        <GameIcon icon={resourceGlyph(input.resource)} size={11} className="shrink-0 translate-y-0.5" />
        <span className="min-w-0 flex-1 break-words">
          <span className="text-content-secondary underline decoration-dotted underline-offset-2">{label}</span>
          {details.length > 0 && <span className="text-content-faint"> — {details.join(', ')}</span>}
          <span className={enough ? 'text-accent' : 'text-content-faint'}> · на складе {stock}</span>
          {!input.producible && <span className="text-warning"> · зданиями не делается</span>}
        </span>
        {state === 'in-plan' && (
          <span className="flex shrink-0 items-center gap-0.5 text-info">
            <CornerDownRight size={10} />в плане
          </span>
        )}
        {state === 'can-add' && (
          <span className="flex shrink-0 items-center gap-0.5 text-content-faint">
            <Plus size={10} />
            подплан
          </span>
        )}
      </button>
    </li>
  );
}

export function PlanItemRequirements({ kind, refId, subplanState, onPickResource }: PlanItemRequirementsProps) {
  const requirements = useRequirements(kind, refId);
  if (!requirements) return null;

  const { build, moreProducers, inputsFor, inputs, energy, credits } = requirements;

  return (
    <div
      className="mt-1 space-y-1 rounded border px-1.5 py-1 text-3xs"
      style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
    >
      {build.length === 0 ? (
        <p className="text-warning">Ни одно здание это не производит — остаётся биржа или торговец.</p>
      ) : (
        <div>
          <p className="font-semibold text-content-muted">Нужно построить:</p>
          <ul className="mt-0.5 space-y-0.5">
            {build.map((building) => (
              <BuildingLine key={building.refId} building={building} />
            ))}
          </ul>
          {moreProducers > 0 && (
            <p className="pl-4 text-content-faint">
              …и ещё {moreProducers} {buildingsWord(moreProducers)}, которые это производят
            </p>
          )}
        </div>
      )}

      {inputs.length > 0 && (
        <div>
          <p className="font-semibold text-content-muted">
            Нужно добыть/произвести
            {kind === 'resource' && inputsFor ? ` для «${inputsFor.label}»` : ''}:
          </p>
          <ul className="mt-0.5 space-y-px">
            {inputs.map((input) => (
              <InputLine
                key={input.resource}
                input={input}
                state={subplanState(input.resource)}
                onPick={() => onPickResource(input, inputsFor)}
              />
            ))}
          </ul>
        </div>
      )}

      {energy && (
        <p className="flex items-start gap-1.5 text-content-faint">
          <GameIcon icon="bolt" size={11} className="shrink-0 translate-y-0.5 text-warning" mono />
          <span>
            Энергия:{' '}
            {[
              energy.toBuild && `${formatNumber(energy.toBuild)} на постройку`,
              energy.perSecond && `${formatNumber(energy.perSecond)}/с в работе`,
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        </p>
      )}

      {credits && (
        <p className="flex items-start gap-1.5 text-content-faint">
          <GameIcon icon="credits" size={11} className="shrink-0 translate-y-0.5 text-warning" mono />
          <span>Кредиты: {formatNumber(credits)} ₡ на постройку</span>
        </p>
      )}

      {build.length > 0 && inputs.length === 0 && !energy && !credits && (
        <p className="text-content-faint">Ресурсов ни на вход, ни на постройку не требует.</p>
      )}
    </div>
  );
}
