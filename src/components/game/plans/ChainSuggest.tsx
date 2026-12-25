/**
 * «ЧТО НУЖНО, ЧТОБЫ ЭТО СДЕЛАТЬ» — подсказка цепочки (bigplan.md, пункт 37).
 *
 * Ровно та задача, из которой вырос весь раздел: игрок хочет компьютер, а чтобы его собрать,
 * нужно здание, которому нужно другое здание, которому нужна руда. Руками это разворачивается
 * в десяток пунктов, и половина теряется.
 *
 * Расчёт — чистая функция core/plans/planChain.ts. Здесь только выбор цели, галочки и одна
 * отправка пачкой: предвыбраны пункты, которых у игрока ЕЩЁ НЕТ (уже построенное показываем,
 * но не отмечаем — иначе список сразу забивается тем, что и так стоит на карте).
 */

import { useMemo, useState } from 'react';
import { Lightbulb, Lock, Plus } from 'lucide-react';
import type { ResourceType } from '../../../core/gameTypes';
import { suggestChain, type ChainSuggestion } from '../../../core/plans/planChain';
import { buildingGateOf, isBuildingOpen } from '../../../core/systems/buildingAccess';
import { calculateCost, useGameStore } from '../../../features/gameStore';
import { baseFits, planStep, type PlanStep } from '../../../features/planSteps';
import type { PlanItemDraft } from '../../../utils/plansApi';
import { resourceLabel } from '../../../core/i18n/label';
import { formatPrice } from '../../../core/math/format';
import { GameIcon } from '../../ui/icons';
import { RefPicker } from './RefPicker';
import { UI_COLOR, cssColor } from '../../../core/tuning/colorParams';

interface SuggestedItem extends ChainSuggestion {
  step: PlanStep | null;
  /** Названия зданий, которым нужен ресурс, — ещё не построенных. */
  consumers: string[];
  /** Сколько ресурса уйдёт на постройку этих зданий; null — нужен только в работе. */
  amount: number | null;
}

/** Цепочка для этой партии: что открыто, чему есть место, сколько покупать. */
function suggestItems(kind: 'building' | 'resource', refId: string): SuggestedItem[] {
  const state = useGameStore.getState();
  const gate = buildingGateOf(state);
  const chain = suggestChain({ kind, refId }, state.buildings, {
    isOpen: (building) => isBuildingOpen(building, gate),
    canPlace: baseFits(state),
  });
  return chain.map((item) => {
    const waiting = item.usedBy.flatMap((id) => state.buildings.filter((b) => b.id === id && b.count === 0));
    const amount = Math.ceil(waiting.reduce((sum, b) => sum + (calculateCost(b)[item.refId as ResourceType]?.toNumber() ?? 0), 0));
    return {
      ...item,
      step: planStep(item, state),
      consumers: waiting.map((b) => b.name),
      amount: amount > 0 && Number.isSafeInteger(amount) ? amount : null,
    };
  });
}

/** Зачем пункт в списке — иначе через день «Плавильня» не объяснит сама себя. */
function reasonOf(item: SuggestedItem): string | null {
  if (item.kind === 'resource') return item.consumers.length > 0 ? `для «${item.consumers.join('», «')}»` : null;
  // «Для Экраны» не склонить: говорим, что здание даёт.
  return item.producesFor ? `даёт «${resourceLabel(item.producesFor)}»` : null;
}

interface ChainSuggestProps {
  /** Цель списка, если она задана при создании — тогда подсказка сразу знает, что разворачивать. */
  goalKind: 'building' | 'resource' | null;
  goalRef: string | null;
  /**
   * Раскрыть сразу. Ставится для ПУСТОГО списка с целью: игрок только что сказал «хочу пластик»
   * и ждёт ответа «вот что для этого построить», а не ещё одной кнопки. В непустом списке
   * подсказка остаётся свёрнутой — там уже есть что читать.
   */
  autoOpen?: boolean;
  onAdd: (drafts: PlanItemDraft[]) => Promise<boolean>;
}

export function ChainSuggest({ goalKind, goalRef, autoOpen = false, onAdd }: ChainSuggestProps) {
  const [open, setOpen] = useState(autoOpen && Boolean(goalRef));
  const [kind, setKind] = useState<'building' | 'resource'>(goalKind ?? 'resource');
  const [refId, setRefId] = useState<string | null>(goalRef);
  /*
   * Только явный выбор игрока. Раньше хранился список снятых галочек, а построенное отсекалось
   * отдельно — и отметить второй такой же завод было нельзя: клик по нему ничего не менял
   * (аудит 12.2026, п. 191).
   */
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  /*
   * Каталог и технологии читаем через getState() в момент расчёта: подписка на s.buildings
   * означала бы пересчёт цепочки 20 раз в секунду вместе с тиком. Пересчитывается на смену
   * цели — этого достаточно, потому что дерево технологий за время открытой панели не меняется.
   */
  const suggestions = useMemo<SuggestedItem[]>(
    () => (open && refId ? suggestItems(kind, refId) : []),
    [open, kind, refId],
  );

  // Пока игрок не тронул галочку, отмечено то, чего на карте ещё нет; ресурс — если его ждёт ещё не построенное.
  const isChecked = (s: SuggestedItem) =>
    choice[s.refId] ?? (s.kind === 'building' ? s.built === 0 : s.usedBy.length === 0 || s.consumers.length > 0);
  const checked = suggestions.filter(isChecked);

  const toggle = (s: SuggestedItem) => {
    const next = !isChecked(s);
    setChoice((prev) => ({ ...prev, [s.refId]: next }));
  };

  const addChecked = async () => {
    if (checked.length === 0 || busy) return;
    setBusy(true);
    const ok = await onAdd(
      checked.map((s) => ({
        kind: s.kind,
        refId: s.refId,
        text: reasonOf(s),
        targetCount: s.kind === 'resource' ? s.amount : null,
      })),
    );
    setBusy(false);
    if (ok) {
      setOpen(false);
      setChoice({});
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost btn-xs btn-block">
        <Lightbulb size={12} />
        Подсказать цепочку
      </button>
    );
  }

  return (
    <div
      className="space-y-1.5 rounded-md border p-2"
      style={{ borderColor: cssColor(UI_COLOR.amber[300], 0.3), background: 'var(--surface-2)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wider text-warning">
          <Lightbulb size={11} />
          Что нужно, чтобы это сделать
        </span>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-xs">
          Скрыть
        </button>
      </div>

      <div className="flex gap-1">
        {(['resource', 'building'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => {
              setKind(option);
              setRefId(null);
              setChoice({});
            }}
            className="flex-1 rounded border px-1.5 py-1 text-3xs font-semibold transition-colors"
            style={{
              borderColor: kind === option ? 'var(--info)' : 'var(--edge)',
              background: kind === option ? cssColor(UI_COLOR.azure[400], 0.14) : 'var(--surface-3)',
              color: kind === option ? 'var(--info)' : 'var(--text-muted)',
            }}
          >
            {option === 'resource' ? 'Нужен ресурс' : 'Нужно здание'}
          </button>
        ))}
      </div>

      <RefPicker
        kind={kind}
        value={refId}
        onChange={(id) => {
          setRefId(id);
          setChoice({});
        }}
        placeholder={kind === 'resource' ? 'Что хочу получить…' : 'Что хочу построить…'}
      />

      {refId && suggestions.length === 0 && (
        <p className="text-3xs text-content-faint">
          Для этой цели цепочки нет: ресурс либо добывается с месторождений, либо покупается на бирже.
        </p>
      )}

      {suggestions.length > 0 && (
        <>
          <p className="text-3xs text-content-faint">
            Стройте сверху вниз: каждому заводу сырьё готовит кто-то выше. Уже построенное не отмечено.
          </p>
          {/* Без своей прокрутки: на телефоне палец застревал в окошке внутри списка (bigplan 77). */}
          <div className="space-y-0.5">
            {suggestions.map((s) => (
              <label
                key={s.refId}
                className="flex cursor-pointer items-start gap-1.5 rounded px-1 py-1 transition-colors hover:bg-white/[0.05]"
              >
                <input
                  type="checkbox"
                  checked={isChecked(s)}
                  onChange={() => toggle(s)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                />
                <GameIcon icon={s.kind === 'building' ? 'crane' : 'crate'} size={12} className="shrink-0 translate-y-0.5 text-info" mono />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-xs text-content-secondary">
                    {s.step?.title ?? s.label}
                    {s.amount !== null && ` — ${formatPrice(s.amount)}`}
                  </span>
                  <span className="block text-3xs text-content-faint">
                    {reasonOf(s) ?? 'цель списка'}
                    {s.built > 0 && ` · уже есть: ${s.built}`}
                    {/* Стоящему место уже нашлось: жила понадобится, только если захотят ещё один. */}
                    {s.step?.obstacle && s.built === 0 && (
                      <span className="text-warning">
                        {' · '}
                        <Lock size={8} className="inline" /> {s.step.obstacle}
                      </span>
                    )}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={addChecked}
            disabled={checked.length === 0 || busy}
            className="btn btn-info btn-xs btn-block"
          >
            <Plus size={12} />
            {busy ? 'Добавляю…' : `Добавить отмеченные (${checked.length})`}
          </button>
        </>
      )}
    </div>
  );
}
