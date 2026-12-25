/**
 * Один список производства (bigplan.md, пункт 37).
 *
 * Карточка свёрнута по умолчанию и показывает только заголовок и прогресс: у игрока обычно
 * несколько списков, и развернуть все — значит потерять обзор в панели шириной 400px.
 * Развёрнутость держим локально, а не в сейве: это состояние одного открытия панели.
 *
 * Пункты рисуются деревом: клик по ресурсу в расшифровке «что нужно» добавляет подплан под
 * пунктом. Решение «добавить или подсветить уже добавленное» принимается здесь, потому что
 * только карточка видит весь список (см. findResourceItem в core/plans/planTree.ts).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, MoreHorizontal, Pin } from 'lucide-react';
import type { PlanItem, PlanItemDraft, PlanItemPatch, ProductionPlan } from '../../../utils/plansApi';
import type { RequirementBuilding, RequirementInput } from '../../../core/plans/planChain';
import {
  buildPlanTree,
  canNestUnder,
  findResourceItem,
  type PlanTreeNode,
} from '../../../core/plans/planTree';
import { isBuilt, nextPlanItem, planProgress } from '../../../core/plans/planProgress';
import { useBuiltCount } from './useBuiltCount';
import { AddItemForm } from './AddItemForm';
import { ChainSuggest } from './ChainSuggest';
import { PlanItemRow } from './PlanItemRow';
import type { SubplanState } from './PlanItemRequirements';
import { UI_COLOR, cssColor } from '../../../core/tuning/colorParams';

/** Сколько горит подсветка найденного/добавленного пункта. */
const HIGHLIGHT_MS = 1600;
/** Потолок целевого количества — тот же, что у колонки INTEGER на сервере. */
const MAX_TARGET_COUNT = 1_000_000_000;

interface PlanCardProps {
  plan: ProductionPlan;
  /** Только что созданный список разворачиваем сам: игрок пришёл его заполнять, а не смотреть. */
  defaultExpanded?: boolean;
  onRename: (title: string) => void;
  onTogglePinned: (pinned: boolean) => void;
  onToggleArchived: (archived: boolean) => void;
  onRemove: () => void;
  /** Созданные пункты или null при отказе (см. plansStore.addItems). */
  onAddItems: (drafts: PlanItemDraft[]) => Promise<PlanItem[] | null>;
  onPatchItem: (itemId: number, patch: PlanItemPatch) => void;
  onRemoveItem: (itemId: number) => void;
}

export function PlanCard({
  plan,
  defaultExpanded = false,
  onRename,
  onTogglePinned,
  onToggleArchived,
  onRemove,
  onAddItems,
  onPatchItem,
  onRemoveItem,
}: PlanCardProps) {
  // Закреплённый раскрыт сразу: в «Планы» заходят по его полосе над картой (bigplan 77).
  const [expanded, setExpanded] = useState(defaultExpanded || plan.pinned);
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(plan.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [highlight, setHighlight] = useState<{ id: number; nonce: number } | null>(null);
  /** Ресурсы, подплан по которым уже в полёте: двойной клик не должен создавать два пункта. */
  const pendingRef = useRef(new Set<string>());

  const built = useBuiltCount(plan.items);
  const tree = useMemo(() => buildPlanTree(plan.items), [plan.items]);

  /*
   * Только что созданный список должен открыться развёрнутым, но начальное значение useState
   * для этого не годится: карточка монтируется, как только стор получил ответ сервера, а
   * PlansPanel узнаёт id нового списка на тик позже — и defaultExpanded приходил уже в
   * смонтированную, свёрнутую карточку. Игрок создавал «Сделать: Пластик» и видел закрытую
   * строку вместо подсказки, ради которой указывал цель.
   */
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!defaultExpanded) return;
    setExpanded(true);
    // Под раскрытым закреплённым новый список оставался за краем: казалось, что он не создался (bigplan 77).
    cardRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [defaultExpanded]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const flash = (id: number) => setHighlight((prev) => ({ id, nonce: (prev?.nonce ?? 0) + 1 }));

  /** ChainSuggest и AddItemForm ждут «получилось или нет», а не сами пункты. */
  const addItemsOk = (drafts: PlanItemDraft[]) =>
    onAddItems(drafts).then((created) => created !== null);

  const subplanStateFor = (parent: PlanItem) => (resource: string): SubplanState => {
    if (findResourceItem(plan.items, resource)) return 'in-plan';
    return canNestUnder(plan.items, parent.id) ? 'can-add' : 'too-deep';
  };

  /**
   * Клик по ресурсу в расшифровке. Уже есть в списке — подсвечиваем его (второй «сталь» была
   * бы той же работой, записанной дважды). Нет — добавляем подпланом под этот пункт.
   */
  const pickResource = async (
    parent: PlanItem,
    input: RequirementInput,
    forBuilding: RequirementBuilding | null,
  ) => {
    const existing = findResourceItem(plan.items, input.resource);
    if (existing) {
      flash(existing.id);
      return;
    }
    if (!canNestUnder(plan.items, parent.id) || pendingRef.current.has(input.resource)) return;

    // Цель подплана — сколько нужно на постройку: «Сталь 0/50» говорит больше, чем «Сталь 0».
    // Для входа «в работе» числа-цели нет: там важна не сумма, а то, что ресурс вообще идёт.
    const needed = input.toBuild ? Math.ceil(input.toBuild.toNumber()) : null;
    const draft: PlanItemDraft = {
      kind: 'resource',
      refId: input.resource,
      parentItemId: parent.id,
      text: forBuilding ? `для «${forBuilding.label}»` : null,
      targetCount: needed !== null && Number.isFinite(needed) ? Math.min(needed, MAX_TARGET_COUNT) : null,
    };

    pendingRef.current.add(input.resource);
    try {
      const created = await onAddItems([draft]);
      if (created?.[0]) flash(created[0].id);
    } finally {
      pendingRef.current.delete(input.resource);
    }
  };

  const nextId = nextPlanItem(plan.items, built)?.id;
  const renderNode = (node: PlanTreeNode<PlanItem>) => (
    <div key={node.item.id}>
      <PlanItemRow
        item={node.item}
        built={isBuilt(node.item, built)}
        isNext={node.item.id === nextId}
        highlightNonce={highlight?.id === node.item.id ? highlight.nonce : 0}
        subplanState={subplanStateFor(node.item)}
        onPickResource={(input, forBuilding) => pickResource(node.item, input, forBuilding)}
        onToggleDone={(value) => onPatchItem(node.item.id, { done: value })}
        onTogglePinned={(value) => onPatchItem(node.item.id, { pinned: value })}
        onRemove={() => onRemoveItem(node.item.id)}
      />
      {node.children.length > 0 && (
        // Отступ с линией слева: видно, к какому пункту относится подплан, даже когда их много.
        <div className="ml-2 mt-1 space-y-1 border-l pl-1.5" style={{ borderColor: 'var(--edge-strong)' }}>
          {node.children.map(renderNode)}
        </div>
      )}
    </div>
  );

  const { done, total } = planProgress(plan.items, built);
  const ratio = total > 0 ? done / total : 0;
  const complete = total > 0 && done === total;

  const commitRename = () => {
    const title = draftTitle.trim();
    setRenaming(false);
    if (title.length > 0 && title !== plan.title) onRename(title);
    else setDraftTitle(plan.title);
  };

  return (
    <div
      ref={cardRef}
      className="rounded-md border"
      style={{
        borderColor: complete ? cssColor(UI_COLOR.mint[400], 0.35) : 'var(--edge)',
        background: 'var(--surface-2)',
      }}
    >
      <div className="flex items-center gap-1 px-1.5 py-1.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="icon-btn h-7 w-7 shrink-0"
          title={expanded ? 'Свернуть' : 'Развернуть'}
          aria-label={expanded ? 'Свернуть' : 'Развернуть'}
        >
          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>

        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              maxLength={120}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') {
                  setDraftTitle(plan.title);
                  setRenaming(false);
                }
              }}
              className="w-full rounded px-1.5 py-1 text-xs"
            />
          ) : (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="block w-full text-left"
            >
              <span className="block truncate text-xs font-semibold text-content-primary">
                {plan.title}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="font-mono text-3xs tabular-nums text-content-faint">
                  {done}/{total}
                </span>
                <span className="meter h-1 min-w-0 flex-1">
                  <span
                    className="meter-fill block h-full"
                    style={{
                      width: `${Math.round(ratio * 100)}%`,
                      background: complete ? 'var(--accent)' : 'var(--info)',
                    }}
                  />
                </span>
              </span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onTogglePinned(!plan.pinned)}
            title={plan.pinned ? 'Убрать с карты' : 'Закрепить над картой'}
            aria-label={plan.pinned ? 'Убрать с карты' : 'Закрепить над картой'}
            className="icon-btn h-7 w-7"
            style={{ color: plan.pinned ? 'var(--warning)' : undefined }}
          >
            <Pin size={14} />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Переименовать, убрать в архив, удалить"
            aria-label="Что сделать со списком"
            aria-expanded={menuOpen}
            className="icon-btn h-7 w-7"
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
      </div>

      {/*
        Словами и под «…»: четыре серых значка по 24 px стояли вплотную, и карандаш, архив и корзину различали
        только по подсказке, которой на телефоне нет (bigplan 77). Корзина — отдельно, у другого края.
      */}
      {menuOpen && (
        <div className="flex flex-wrap items-center gap-1.5 border-t px-1.5 py-1.5" style={{ borderColor: 'var(--edge)' }}>
          <button
            type="button"
            onClick={() => {
              setDraftTitle(plan.title);
              setRenaming(true);
              setMenuOpen(false);
            }}
            className="btn hud-touch px-2 text-xs"
          >
            Переименовать
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onToggleArchived(!plan.archived);
            }}
            className="btn hud-touch px-2 text-xs"
          >
            {plan.archived ? 'Вернуть из архива' : 'В архив'}
          </button>
          {/* Удаление списка — в два клика: вместе с ним уходят все пункты и заметки. */}
          <button
            type="button"
            onClick={() => (confirmRemove ? onRemove() : setConfirmRemove(true))}
            onBlur={() => setConfirmRemove(false)}
            className={`btn ${confirmRemove ? 'btn-danger' : ''} hud-touch ml-auto px-2 text-xs`}
          >
            {confirmRemove ? 'Точно удалить?' : 'Удалить'}
          </button>
        </div>
      )}

      {expanded && (
        <div className="space-y-1.5 border-t px-1.5 py-1.5" style={{ borderColor: 'var(--edge)' }}>
          {plan.items.length === 0 ? (
            <p className="px-1 text-3xs text-content-faint">
              Список пуст. Добавьте здание, ресурс или заметку — или попросите подсказать цепочку.
            </p>
          ) : (
            <div className="space-y-1">{tree.map(renderNode)}</div>
          )}

          <ChainSuggest
            goalKind={plan.goalKind}
            goalRef={plan.goalRef}
            autoOpen={plan.items.length === 0}
            onAdd={addItemsOk}
          />
          <AddItemForm onAdd={(draft) => addItemsOk([draft])} />
        </div>
      )}
    </div>
  );
}
