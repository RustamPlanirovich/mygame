/**
 * Настройки здания: режим, автопродажа, правила. Живут во вкладке «Настройки» инспектора (Scens/17, §3.8).
 *
 * Одной страницей, без подвкладок (bigplan 73): вкладки внутри вкладок прятали автопродажу, а «Режим»
 * открывался вторым выключателем, пятью режимами — два из них тоже «выключено» — и пресетами, которые
 * выбирали один из тех же режимов. Выключатель теперь один — в «Обзоре».
 */

import { useMemo, type ReactNode } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { EmptyState, Fold, NumberField, Switch } from '../../ui';
import { chapterPrestigeOf, isSectionUnlocked } from '../../../core/constants/chapters';
import {
  BUILDING_MODES,
  createDefaultTileSettings,
  type BuildingMode,
  type TileBuildingSettings,
} from '../../../core/gameTypes.buildings';
import {
  COMPARATOR_LABEL,
  MATCH_LABEL,
  RULE_ACTIONS,
  RULE_GROUP_LABEL,
  RULE_METRICS,
  RULE_METRIC_GROUPS,
  availableActions,
  availableTemplates,
  describeRule,
  rulesControlling,
  rulesOf,
  validateRule,
  type BuildingRule,
  type RuleAction,
  type RuleActionType,
  type RuleComparator,
  type RuleMatch,
  type RuleMetric,
  type RuleTemplate,
  type RuleTemplateContext,
  type RuleTrigger,
} from '../../../core/systems/buildingRules';
import { copySettings, siblingsOf, type SettingsPart } from '../../../core/systems/bulkSettings';
import { requiredDepositForBuilding } from '../../../core/systems/deposits';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { TRADEABLE_RESOURCES } from '../../../core/constants/market';
import { resourceLabel } from '../../../core/i18n/label';
import { happinessReason } from '../../../core/systems/cultureAdvice';
import { workModeLimits } from '../../../utils/happinessCalculator';
import type { ResourceType } from '../../../core/gameTypes';
import { GameIcon } from '../../ui/icons';

export interface BuildingSettingsContentProps {
  tileKey: string;
  /** Пришли по ссылке «Правила» из «Обзора»: блок правил сразу раскрыт. */
  openRules?: boolean;
}

export function BuildingSettingsContent({ tileKey, openRules = false }: BuildingSettingsContentProps) {
  const buildingId = useGameStore((s) => s.grid.tiles[tileKey]);
  const buildings = useGameStore((s) => s.buildings);
  const tileSettings = useGameStore((s) => s.grid.tileSettings?.[tileKey]);
  // Автопродажа идёт на биржу: до её главы блока нет (Scens/16, §1.4).
  const marketUnlocked = useGameStore((s) => isSectionUnlocked('market', chapterPrestigeOf(s)));
  const setBuildingMode = useGameStore((s) => s.setBuildingMode);

  const building = useMemo(() => buildings.find((b) => b.id === buildingId), [buildings, buildingId]);
  if (!buildingId || !building) return <EmptyState title="Здание не найдено" />;

  // Создаём дефолтные настройки если их нет
  const settings: TileBuildingSettings = tileSettings ?? createDefaultTileSettings(tileKey, buildingId);
  /*
   * Какими ручными переключателями распоряжаются правила: переключатель, который правило вернёт обратно
   * через секунду, обязан сказать об этом заранее — иначе он читается как сломанная кнопка.
   */
  const rules = rulesOf(settings);
  const consumedResources = Object.keys(building.consumption ?? {}) as ResourceType[];
  const producedResources = Object.keys(building.production ?? {}) as ResourceType[];
  const working = rules.filter((r) => r.enabled).length;

  return (
    <div className="space-y-4 text-[12px]">
      <ModeChoice
        mode={settings.mode}
        modeRules={rulesControlling(rules, 'mode')}
        usesRaw={consumedResources.some((resource) => resource !== 'energy')}
        onChange={(mode) => setBuildingMode(tileKey, mode)}
      >
        <ApplyToAll tileKey={tileKey} part="mode" />
      </ModeChoice>
      {marketUnlocked && producedResources.length > 0 && (
        <AutoSell settings={settings} tileKey={tileKey} producedResources={producedResources} rules={rules} />
      )}
      <Fold
        title="Правила"
        note={rules.length > 0 ? `включено ${working} из ${rules.length}` : 'нет'}
        defaultOpen={openRules || rules.length > 0}
      >
        <Rules
          settings={settings}
          tileKey={tileKey}
          canDisable={isBuildingDisableable(buildingId)}
          consumedResources={consumedResources}
          producedResources={producedResources}
          extractor={requiredDepositForBuilding(buildingId) !== null}
        />
        <ApplyToAll tileKey={tileKey} part="rules" />
      </Fold>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// БЛОКИ
// ═══════════════════════════════════════════════════════════════

interface RuleControlNoteProps {
  rules: BuildingRule[];
  /** Чем распоряжаются правила, с большой буквы: «Остановкой», «Режимом», «Автопродажей». */
  what: string;
  /** Что будет, если игрок всё равно нажмёт. */
  hint: string;
}

/**
 * Пометка «этим управляет правило» (bigplan 42).
 *
 * Ручное управление НЕ запирается: запертая кнопка не объясняет, почему она заперта, и
 * заставляет игрока идти искать причину. Правило всё равно сильнее — оно перещёлкнет обратно
 * на ближайшей проверке, — поэтому честнее сказать об этом прямо и назвать виновника.
 */
function RuleControlNote({ rules, what, hint }: RuleControlNoteProps) {
  if (rules.length === 0) return null;

  return (
    <div className="mt-2 rounded border border-info/40 bg-info/10 p-2 text-[12px] text-content-muted">
      <p className="text-content-primary">
        <GameIcon icon="🤖" /> {what} управляет {rules.length > 1 ? 'правила' : 'правило'}: {rules.map(r => describeRule(r)).join('; ')}
      </p>
      <p className="mt-0.5">{hint}</p>
    </div>
  );
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;

function ModeChoice({
  mode,
  modeRules,
  usesRaw,
  onChange,
  children,
}: {
  mode: BuildingMode;
  /** Правила, распоряжающиеся режимом работы. */
  modeRules: BuildingRule[];
  /** Шахта сырья не берёт: «сырьё 200 %» у неё читалось как угроза жиле (bigplan 77). */
  usesRaw: boolean;
  onChange: (mode: BuildingMode) => void;
  children: ReactNode;
}) {
  const limits = workModeLimits();
  // Решают здесь, поэтому и нынешний счёт — здесь: одно «до −20» не говорило, сколько уже потеряно (bigplan 77).
  const factors = useGameStore((s) => s.culture.happiness.factors);
  const modes = factors.filter(({ id }) => id === 'work_overclock' || id === 'work_economy').map((factor) => happinessReason(factor));
  return (
    <section>
      <h3 className="mb-1.5 text-sm font-semibold text-content-primary">Режим работы</h3>
      <div role="radiogroup" aria-label="Режим работы" className="space-y-1.5">
        {Object.values(BUILDING_MODES).map((one) => (
          <button
            key={one.id}
            type="button"
            role="radio"
            aria-checked={mode === one.id}
            onClick={() => onChange(one.id)}
            className={`hud-touch flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left ${
              mode === one.id ? 'border-accent bg-accent/10' : 'border-edge hover:border-info'
            }`}
          >
            <GameIcon icon={one.emoji} size={16} className="shrink-0 text-content-muted" />
            <span className="min-w-0 flex-1 text-sm font-semibold text-content-primary">{one.name}</span>
            <span className="shrink-0 text-right leading-snug text-content-muted">
              выпуск {percent(one.productionMultiplier)}
              <br />
              {usesRaw && `сырьё ${percent(one.consumptionMultiplier)} · `}энергия {percent(one.energyMultiplier)}
            </span>
          </button>
        ))}
      </div>
      {(limits.overclock > 0 || limits.economy > 0) && (
        <p className="mt-1.5 text-[12px] leading-snug text-content-muted">
          Счастье базы:{' '}
          {[
            limits.overclock > 0 && `форсаж снижает его, до −${limits.overclock}`,
            limits.economy > 0 && `экономия поднимает, до +${limits.economy}`,
          ]
            .filter(Boolean)
            .join('; ')}{' '}
          — по доле таких шахт и заводов.
          {modes.map(({ id, name, value, why }) => (
            <span key={id} className={`block ${value < 0 ? 'text-warning' : 'text-accent'}`}>
              {name} сейчас: {why} → {value < 0 ? '−' : '+'}
              {Math.abs(value)}
            </span>
          ))}
        </p>
      )}
      <RuleControlNote
        rules={modeRules}
        what="Режимом"
        hint="Выбранный вручную режим продержится до ближайшей проверки правил."
      />
      {children}
    </section>
  );
}

interface AutoSellProps {
  settings: TileBuildingSettings;
  tileKey: string;
  producedResources: ResourceType[];
  /** Все правила клетки: по ним видно, чью автопродажу дёргает автоматика. */
  rules: BuildingRule[];
}

function AutoSell({ settings, tileKey, producedResources, rules }: AutoSellProps) {
  const updateAutoSell = useGameStore((s) => s.updateAutoSell);

  return (
    <section>
      <h3 className="mb-1.5 text-sm font-semibold text-content-primary">Автопродажа</h3>
      <div className="space-y-2">
        {producedResources.map((resource) => {
          const config = settings.autoSell.find((c) => c.resource === resource);
          const isEnabled = config?.enabled ?? false;
          const threshold = config?.threshold ?? 80;
          // Правила именно по ЭТОМУ ресурсу: продажа стали не должна помечать выключатель руды.
          const sellRules = rulesControlling(rules, 'autoSell', resource);
          const update = (patch: { enabled?: boolean; threshold?: number }) =>
            updateAutoSell(tileKey, { enabled: isEnabled, resource, threshold, keepAmount: config?.keepAmount ?? '0', ...patch });

          return (
            <div key={resource}>
              <Switch
                checked={isEnabled}
                onChange={(enabled) => update({ enabled })}
                hint={isEnabled ? `продаёт за ₡ по цене «Рынка», когда склад полнее ${threshold} %` : 'не продаёт сама'}
              >
                {resourceLabel(resource)}
              </Switch>
              {isEnabled && (
                <input
                  type="range"
                  aria-label="Порог заполнения склада, %"
                  min="10"
                  max="95"
                  step="5"
                  value={threshold}
                  onChange={(e) => update({ threshold: Number(e.target.value) })}
                  className="mt-1 w-full"
                />
              )}
              <RuleControlNote
                rules={sellRules}
                what="Автопродажей"
                hint="Выключатель и порог переставит ближайшая проверка правил."
              />
            </div>
          );
        })}
      </div>
      <ApplyToAll tileKey={tileKey} part="autoSell" />
    </section>
  );
}

/**
 * «Применить ко всем таким же · 15» (bigplan 77): то же самое пятнадцать раз подряд — сорок пять нажатий.
 * У всех уже так — кнопка серая и говорит об этом.
 */
function ApplyToAll({ tileKey, part }: { tileKey: string; part: SettingsPart }) {
  const tiles = useGameStore((s) => s.grid.tiles);
  const tileSettings = useGameStore((s) => s.grid.tileSettings);
  const copy = useGameStore((s) => s.copyTileSettings);
  const count = useMemo(() => siblingsOf(tiles, tileKey).length + 1, [tiles, tileKey]);
  const differ = useMemo(() => copySettings({ tiles, tileSettings }, tileKey, part).changed, [tiles, tileSettings, tileKey, part]);
  if (count === 1) return null;
  return (
    <button
      type="button"
      disabled={differ === 0}
      onClick={() => copy(tileKey, part)}
      className="btn btn-block hud-touch mt-2 px-2.5 py-1.5 text-[12px]"
    >
      {differ === 0 ? `У всех таких же · ${count} — так же` : `Применить ко всем таким же · ${count}`}
    </button>
  );
}

/** Выключатель без подписи: у карточки правила место строки занимает его имя. */
function RuleSwitch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={on ? 'Включено' : 'Выключено'}
      onClick={() => onChange(!on)}
      className={`icon-btn relative h-6 w-11 shrink-0 rounded-full border ${on ? 'border-accent bg-accent' : 'border-edge bg-surface-1'}`}
    >
      <span
        className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-content-primary transition-all ${on ? 'left-6' : 'left-1'}`}
      />
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════
// ПРАВИЛА АВТОМАТИЗАЦИИ (bigplan 42)
// ═══════════════════════════════════════════════════════════════

/*
 * Здесь была вкладка «Условия» — обманка: список складывался в сейв, но НИКТО его не читал,
 * а кнопка «+ Добавить условие» всегда вставляла один и тот же захардкоженный «энергия > 80%
 * → включить», менять в нём было нечего. Теперь это конструктор: блоки-условия из
 * `core/systems/buildingRules.ts` собираются в правило, а игровой цикл его исполняет.
 *
 * Вся логика — в чистом модуле; здесь только редактирование. Любое изменение сразу пишется
 * через `upsertBuildingRule`: черновика с кнопкой «Сохранить» нет намеренно, иначе уход с
 * вкладки (или клик по другой клетке) терял бы набранное правило.
 */

interface RulesProps {
  settings: TileBuildingSettings;
  tileKey: string;
  /** Умеет ли игра останавливать это здание: у неотключаемых нет и кнопки в инспекторе. */
  canDisable: boolean;
  consumedResources: ResourceType[];
  producedResources: ResourceType[];
  /** Добытчик: только у него есть жила, о которой можно предупредить. */
  extractor: boolean;
}

function Rules({ settings, tileKey, canDisable, consumedResources, producedResources, extractor }: RulesProps) {
  const upsertBuildingRule = useGameStore((s) => s.upsertBuildingRule);
  const removeBuildingRule = useGameStore((s) => s.removeBuildingRule);

  const rules = useMemo(() => rulesOf(settings), [settings]);

  // Ресурсы здания идут первыми: правило почти всегда про то, что здание само делает.
  const ownResources = useMemo(() => {
    const seen = new Set<ResourceType>();
    const list: ResourceType[] = [];
    for (const r of [...producedResources, ...consumedResources]) {
      if (seen.has(r)) continue;
      seen.add(r);
      list.push(r);
    }
    return list;
  }, [producedResources, consumedResources]);

  const templates = useMemo(() => {
    const ctx: RuleTemplateContext = {
      produced: producedResources[0],
      consumed: consumedResources[0],
      tradeableProduced: producedResources.find(r => TRADEABLE_RESOURCES.includes(r)),
      extractor,
    };
    return { ctx, list: availableTemplates(ctx) };
  }, [producedResources, consumedResources, extractor]);

  const addEmptyRule = () => {
    const seed = String(Date.now());
    upsertBuildingRule(tileKey, {
      id: `rule_${seed}`,
      enabled: true,
      match: 'all',
      triggers: [
        {
          id: `rule_${seed}_t0`,
          metric: 'resource_fill',
          resource: ownResources[0],
          op: 'gt',
          value: RULE_METRICS.resource_fill.defaultValue,
        },
      ],
      action: canDisable ? { type: 'disable' } : { type: 'notify' },
    });
  };

  const applyTemplate = (template: RuleTemplate) => {
    for (const rule of template.build(templates.ctx, String(Date.now())) ?? []) upsertBuildingRule(tileKey, rule);
  };
  /** Сценарий уже стоит: второе нажатие добавило бы те же правила ещё раз. */
  const isAdded = (template: RuleTemplate): boolean => {
    const first = template.build(templates.ctx, 'probe')?.[0];
    return rules.some((rule) => rule.name === first?.name);
  };

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-content-muted">
        Правило срабатывает, <b>когда</b> его условия выполняются, и само ничего не возвращает: обратное действие —
        это второе правило. Готовый сценарий добавляет сразу оба. Проверка идёт раз в секунду, сверху вниз:
        нижнее правило переписывает верхнее.
      </p>

      {/* Готовые сценарии */}
      {templates.list.length > 0 && (
        <div className="rounded-lg bg-surface-1 p-3">
          <p className="mb-2 text-[12px] font-medium text-content-primary">Готовые сценарии</p>
          {/* Описание — рядом, а не подсказкой: на телефоне её нет, а в нём и сказано, что и когда вернётся. */}
          <ul className="space-y-1.5">
            {templates.list.map((template) => {
              const added = isAdded(template);
              return (
                <li key={template.id}>
                  <button
                    type="button"
                    disabled={added}
                    onClick={() => applyTemplate(template)}
                    className="btn btn-block hud-touch px-2.5 py-1.5 text-left text-[12px]"
                  >
                    <GameIcon icon={template.icon} className="shrink-0" />
                    <span className="min-w-0 flex-1 whitespace-normal leading-snug">
                      <span className="font-semibold">{template.name}</span>
                      {added && ' — добавлен'}
                      <span className="block font-normal text-content-muted">{template.description}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {rules.length === 0 ? (
        <EmptyState
          title="Правил нет"
          hint="Здание работает так, как настроено выше."
          action={
            <button onClick={addEmptyRule} className="btn btn-info">
              + Своё правило
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {rules.map((rule, index) => (
            <RuleCard
              key={rule.id}
              rule={rule}
              index={index}
              canDisable={canDisable}
              ownResources={ownResources}
              onChange={(next) => upsertBuildingRule(tileKey, next)}
              onRemove={() => removeBuildingRule(tileKey, rule.id)}
            />
          ))}
          <button
            onClick={addEmptyRule}
            className="w-full rounded border border-dashed border-edge px-4 py-2 text-[12px] text-content-muted hover:border-info hover:text-content-primary"
          >
            + Своё правило
          </button>
        </div>
      )}
    </div>
  );
}

interface RuleCardProps {
  rule: BuildingRule;
  index: number;
  canDisable: boolean;
  ownResources: ResourceType[];
  onChange: (rule: BuildingRule) => void;
  onRemove: () => void;
}

function RuleCard({ rule, index, canDisable, ownResources, onChange, onRemove }: RuleCardProps) {
  const problems = validateRule(rule, canDisable);
  const actionMeta = RULE_ACTIONS[rule.action.type];

  const patchTrigger = (triggerId: string, patch: Partial<RuleTrigger>) => {
    onChange({
      ...rule,
      triggers: rule.triggers.map(t => (t.id === triggerId ? { ...t, ...patch } : t)),
    });
  };

  const addTrigger = () => {
    onChange({
      ...rule,
      triggers: [
        ...rule.triggers,
        {
          id: `${rule.id}_t${rule.triggers.length}_${Date.now()}`,
          metric: 'energy_coverage',
          op: 'lt',
          value: RULE_METRICS.energy_coverage.defaultValue,
        },
      ],
    });
  };

  const patchAction = (patch: Partial<RuleAction>) => {
    onChange({ ...rule, action: { ...rule.action, ...patch } });
  };

  return (
    <div
      className={`rounded-lg border p-3 ${
        rule.enabled ? 'border-edge bg-surface-1' : 'border-edge-subtle bg-surface-1/50'
      }`}
    >
      {/* Заголовок */}
      <div className="mb-3 flex items-center gap-2">
        <RuleSwitch on={rule.enabled} label={`Правило ${index + 1}`} onChange={(enabled) => onChange({ ...rule, enabled })} />
        <span className="text-[12px] text-content-muted">#{index + 1}</span>
        <input
          type="text"
          value={rule.name ?? ''}
          onChange={(e) => onChange({ ...rule, name: e.target.value })}
          placeholder="Название правила"
          className="flex-1 rounded px-2 py-1 text-sm"
        />
        <button onClick={onRemove} className="text-danger" title="Удалить правило">
          <GameIcon icon="✕" />
        </button>
      </div>

      {/* Условия */}
      <div className="mb-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-sm font-medium text-content-primary">Если</span>
          <select
            value={rule.match}
            onChange={(e) => onChange({ ...rule, match: e.target.value as RuleMatch })}
            className="rounded px-2 py-1 text-[12px]"
          >
            {(Object.keys(MATCH_LABEL) as RuleMatch[]).map(m => (
              <option key={m} value={m}>{MATCH_LABEL[m]}</option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          {rule.triggers.map(trigger => (
            <TriggerRow
              key={trigger.id}
              trigger={trigger}
              ownResources={ownResources}
              onChange={(patch) => patchTrigger(trigger.id, patch)}
              onRemove={
                rule.triggers.length > 1
                  ? () => onChange({ ...rule, triggers: rule.triggers.filter(t => t.id !== trigger.id) })
                  : undefined
              }
            />
          ))}
        </div>

        <button
          onClick={addTrigger}
          className="mt-2 rounded border border-dashed border-edge px-3 py-1 text-[12px] text-content-muted hover:border-info hover:text-content-primary"
        >
          + Условие
        </button>
      </div>

      {/* Действие */}
      <div className="flex flex-wrap items-center gap-2 border-t border-edge pt-3">
        <span className="text-sm font-medium text-content-primary">То</span>
        <select
          value={rule.action.type}
          onChange={(e) => patchAction({ type: e.target.value as RuleActionType })}
          className="rounded px-2 py-1 text-[12px]"
          title={actionMeta?.hint}
        >
          {availableActions(canDisable).map(meta => (
            <option key={meta.id} value={meta.id}>{meta.label}</option>
          ))}
        </select>

        {actionMeta?.needsMode && (
          <select
            value={rule.action.mode ?? ''}
            onChange={(e) => patchAction({ mode: e.target.value as BuildingMode })}
            className="rounded px-2 py-1 text-[12px]"
          >
            <option value="">— режим —</option>
            {Object.values(BUILDING_MODES).map(mode => (
              <option key={mode.id} value={mode.id}>{mode.name}</option>
            ))}
          </select>
        )}

        {actionMeta?.needsResource && (
          <ResourceSelect
            value={rule.action.resource}
            ownResources={ownResources}
            tradeableOnly
            onChange={(resource) => patchAction({ resource })}
          />
        )}

        {actionMeta?.needsThreshold && (
          <label className="flex items-center gap-1 text-[12px] text-content-muted">
            при
            <NumberField
              min={0}
              max={100}
              value={rule.action.threshold ?? 80}
              onCommit={(threshold) => patchAction({ threshold })}
              className="w-16 rounded px-2 py-1 text-[12px]"
            />
            % склада
          </label>
        )}

        {rule.action.type === 'notify' && (
          <input
            type="text"
            value={rule.action.message ?? ''}
            onChange={(e) => patchAction({ message: e.target.value })}
            placeholder="Текст уведомления (по умолчанию — описание правила)"
            className="min-w-[12rem] flex-1 rounded px-2 py-1 text-[12px]"
          />
        )}
      </div>

      {/* Итог и проблемы */}
      <p className="mt-3 text-[12px] text-content-muted">{describeRule({ ...rule, name: undefined })}</p>

      {problems.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[12px] text-warning">
          {problems.map((problem, i) => (
            <li key={i}>
              <GameIcon icon="⚠️" /> {problem}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface TriggerRowProps {
  trigger: RuleTrigger;
  ownResources: ResourceType[];
  onChange: (patch: Partial<RuleTrigger>) => void;
  onRemove?: () => void;
}

function TriggerRow({ trigger, ownResources, onChange, onRemove }: TriggerRowProps) {
  const meta = RULE_METRICS[trigger.metric];

  return (
    <div className="flex flex-wrap items-center gap-2 rounded bg-surface-2 p-2">
      <select
        value={trigger.metric}
        onChange={(e) => {
          const metric = e.target.value as RuleMetric;
          const nextMeta = RULE_METRICS[metric];
          /*
           * Значение подставляем осмысленное: порог предыдущей метрики (например, 80% склада)
           * в новой единице (кредиты, цена) означал бы совсем другое, и правило сработало бы
           * не так. Ресурс переносим ТОЛЬКО если он есть в новом наборе: у цены набор
           * ограничен биржей, и «руда» осталась бы выбранной в поле, где её нет в списке —
           * в селекте пусто, а правило молча не срабатывает.
           */
          const pool = resourcePool(nextMeta.tradeableOnly);
          const kept = trigger.resource && pool.includes(trigger.resource) ? trigger.resource : undefined;
          onChange({
            metric,
            value: nextMeta.defaultValue,
            resource: nextMeta.needsResource
              ? kept ?? ownResources.find(r => pool.includes(r))
              : undefined,
          });
        }}
        className="rounded px-2 py-1 text-[12px]"
        title={meta?.hint}
      >
        {RULE_METRIC_GROUPS.map(group => (
          <optgroup key={group.group} label={RULE_GROUP_LABEL[group.group]}>
            {group.metrics.map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </optgroup>
        ))}
        {/* Старое правило с убранной метрикой: без своей строки селект показал бы чужую. */}
        {meta?.retired && <option value={meta.id}>{meta.label}</option>}
      </select>

      {meta?.needsResource && (
        <ResourceSelect
          value={trigger.resource}
          ownResources={ownResources}
          tradeableOnly={meta.tradeableOnly}
          onChange={(resource) => onChange({ resource })}
        />
      )}

      <select
        value={trigger.op}
        onChange={(e) => onChange({ op: e.target.value as RuleComparator })}
        className="rounded px-2 py-1 text-[12px]"
      >
        {(Object.keys(COMPARATOR_LABEL) as RuleComparator[]).map(op => (
          <option key={op} value={op}>{COMPARATOR_LABEL[op]}</option>
        ))}
      </select>

      <NumberField
        value={trigger.value}
        onCommit={(value) => onChange({ value })}
        className="w-24 rounded px-2 py-1 text-[12px]"
        aria-label="Значение условия"
      />
      <span className="text-[12px] text-content-muted">{meta?.unit}</span>

      <div className="flex-1" />

      {onRemove && (
        <button onClick={onRemove} className="text-danger" title="Убрать условие">
          <GameIcon icon="✕" />
        </button>
      )}
    </div>
  );
}

/** Из чего вообще можно выбирать: у цены набор ограничен тем, что торгуется на бирже. */
function resourcePool(tradeableOnly?: boolean): ResourceType[] {
  return tradeableOnly ? TRADEABLE_RESOURCES : (Object.keys(RESOURCE_LABEL) as ResourceType[]);
}

interface ResourceSelectProps {
  value: ResourceType | undefined;
  ownResources: ResourceType[];
  tradeableOnly?: boolean;
  onChange: (resource: ResourceType) => void;
}

/**
 * Выбор ресурса. Ресурсы здания вынесены в отдельную группу сверху: искать «руду» среди
 * полусотни позиций для шахты, которая ничего кроме руды не делает, — лишняя работа.
 */
function ResourceSelect({ value, ownResources, tradeableOnly, onChange }: ResourceSelectProps) {
  const pool = resourcePool(tradeableOnly);
  const own = ownResources.filter(r => pool.includes(r));
  const rest = pool.filter(r => !own.includes(r));

  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value as ResourceType)}
      className="rounded px-2 py-1 text-[12px]"
    >
      <option value="">— ресурс —</option>
      {own.length > 0 && (
        <optgroup label="Ресурсы этого здания">
          {own.map(r => (
            <option key={r} value={r}>{resourceLabel(r)}</option>
          ))}
        </optgroup>
      )}
      <optgroup label={tradeableOnly ? 'Все торгуемые' : 'Все ресурсы'}>
        {rest.map(r => (
          <option key={r} value={r}>{resourceLabel(r)}</option>
        ))}
      </optgroup>
    </select>
  );
}
