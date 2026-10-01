import { useRef, type CSSProperties } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { Field, Panel } from '../../ui';
import { TuningRow } from './TuningFields';
import { describeTuningKey, type TuningValue } from '../../../core/tuning/tuning';
import {
  HUD_COLOR,
  UI_BACKGROUND_IMAGE,
  UI_BACKGROUND_OPACITY,
  UI_STYLE,
  UI_STYLES,
  UI_STYLE_LABEL,
  hudInkRamp,
  isUiBackgroundUrl,
  isUiStyle,
  type HudAnchors,
  type UiStyle,
} from '../../../core/tuning/interfaceParams';
import type { TileAsset } from '../../../utils/tileVisualApi';

type HudStyle = Exclude<UiStyle, 'classic'>;

/** Опоры стиля из черновика редактора (а не из действующей конфигурации): превью — до сохранения. */
function draftAnchors(table: Readonly<Record<string, TuningValue>>, style: HudStyle): HudAnchors {
  const p = HUD_COLOR[style];
  return {
    base: String(table[p.base.key] ?? p.base.default),
    panel: String(table[p.panel.key] ?? p.panel.default),
    line: String(table[p.line.key] ?? p.line.default),
    text: String(table[p.text.key] ?? p.text.default),
  };
}

/*
 * Превью рисуется шкалой СВОЕГО стиля: иначе металл «Стального цеха» на странице «Командного
 * центра» выходил бы синим. Классике — шкала с <html>, то есть Dracula вместе с правками «Цветов».
 */
function previewVars(table: Readonly<Record<string, TuningValue>>, style: UiStyle): CSSProperties {
  if (style !== 'classic') return hudInkRamp(draftAnchors(table, style)) as CSSProperties;
  const root = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  for (const name of Object.keys(hudInkRamp(draftAnchors(table, 'command')))) {
    out[name] = root.getPropertyValue(name).trim();
  }
  return out as CSSProperties;
}

/**
 * Вкладка «Интерфейс» редактора игры: стиль HUD, его цвета и фоновое изображение.
 *
 * Правки идут в тот же черновик, что и остальные параметры (setTuning редактора): игра под
 * админкой перекрашивается сразу, а всем игрокам — после «Сохранить».
 */
export function InterfaceEditor({
  table,
  onChange,
  onResetKeys,
  assets,
  busy,
  onUpload,
}: {
  table: Readonly<Record<string, TuningValue>>;
  onChange: (key: string, value: TuningValue | null) => void;
  onResetKeys: (keys: string[]) => void;
  assets: readonly TileAsset[];
  busy: boolean;
  onUpload: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const styleRaw = table[UI_STYLE.key] ?? UI_STYLE.default;
  const style: UiStyle = isUiStyle(styleRaw) ? styleRaw : 'command';
  const backgroundRaw = table[UI_BACKGROUND_IMAGE.key];
  const backgroundUrl = isUiBackgroundUrl(backgroundRaw) ? backgroundRaw : '';
  const opacity = Number(table[UI_BACKGROUND_OPACITY.key] ?? UI_BACKGROUND_OPACITY.default);

  const colorParams = style === 'classic' ? null : HUD_COLOR[style];
  const ramp = style === 'classic' ? [] : Object.entries(hudInkRamp(draftAnchors(table, style)));

  const row = (key: string) => {
    const param = describeTuningKey(key);
    if (!param) return null;
    return <TuningRow key={key} param={param} value={table[key] ?? param.default} onChange={(v) => onChange(key, v)} />;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <Panel
        title="Стиль интерфейса"
        subtitle="Один на всех игроков. Карта и здания не меняются — только шапка, рельс, панели и фон за полем."
        className="shrink-0"
      >
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {UI_STYLES.map((id) => {
            const selected = id === style;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(UI_STYLE.key, id)}
                className={`flex flex-col gap-2 rounded-md border p-2 text-left transition-colors ${
                  selected ? 'border-info bg-info/10' : 'border-edge bg-surface-3 hover:border-edge-strong'
                }`}
              >
                <span className="hud-style-preview isolate" data-style={id} style={previewVars(table, id)} aria-hidden="true">
                  <b />
                  <i />
                  <s />
                  <u />
                </span>
                <span className="text-xs font-semibold text-content-primary">{UI_STYLE_LABEL[id].name}</span>
                <span className="text-3xs text-content-muted">{UI_STYLE_LABEL[id].hint}</span>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel
        title={colorParams ? `Цвета: ${UI_STYLE_LABEL[style].name}` : 'Цвета'}
        subtitle={
          colorParams
            ? 'Четыре опоры, из них строится вся нейтральная шкала стиля (полоса ниже). Шкала ink из вкладки «Цвета» здесь не действует.'
            : 'Классический стиль берёт цвета из вкладки «Цвета» (шкала ink и остальные).'
        }
        className="shrink-0"
        actions={
          colorParams ? (
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={() => onResetKeys(Object.values(colorParams).map((p) => p.key))}
            >
              Сбросить цвета стиля
            </button>
          ) : undefined
        }
      >
        {colorParams ? (
          <div className="space-y-2">
            <div className="flex h-6 overflow-hidden rounded border border-edge" aria-hidden="true">
              {ramp.map(([name, triple]) => (
                <span
                  key={name}
                  className="flex-1"
                  title={name.replace('--c-', '')}
                  style={{ background: `rgb(${triple})` }}
                />
              ))}
            </div>
            <div className="space-y-0.5">{Object.values(colorParams).map((p) => row(p.key))}</div>
          </div>
        ) : (
          <div className="text-2xs text-content-muted">У классического стиля своих цветов нет.</div>
        )}
      </Panel>

      <Panel
        title="Фоновое изображение"
        subtitle="Рисуется за картой и панелями поверх космоса стиля. Только загруженные файлы игры — PNG, JPG или WebP."
        className="shrink-0"
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="space-y-3">
            <Field label="Файл">
              <div className="flex flex-wrap gap-2">
                <select
                  className="input min-w-0 flex-1"
                  value={backgroundUrl}
                  onChange={(e) => onChange(UI_BACKGROUND_IMAGE.key, e.target.value || null)}
                >
                  <option value="">Без изображения — только космос стиля</option>
                  {assets.map((asset) => (
                    <option key={asset.url} value={asset.url}>
                      {asset.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-xs" disabled={busy} onClick={() => fileRef.current?.click()}>
                  <Upload size={11} aria-hidden="true" /> Загрузить
                </button>
                {backgroundUrl && (
                  <button type="button" className="btn-ghost btn-xs" onClick={() => onChange(UI_BACKGROUND_IMAGE.key, null)}>
                    <Trash2 size={11} aria-hidden="true" /> Убрать
                  </button>
                )}
              </div>
            </Field>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onUpload(file);
              }}
            />
            {row(UI_BACKGROUND_OPACITY.key)}
          </div>
          <div
            className="relative h-36 overflow-hidden rounded-md border border-edge bg-surface-base bg-cover bg-center"
            style={backgroundUrl ? { backgroundImage: `url("${backgroundUrl}")`, opacity: Math.max(0.15, opacity) } : undefined}
          >
            {!backgroundUrl && (
              <span className="absolute inset-0 flex items-center justify-center text-2xs text-content-faint">
                Изображение не выбрано
              </span>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
