/**
 * ПРЕВЬЮ ПАЛИТРЫ: ОБРАЗЦЫ ИНТЕРФЕЙСА ИЗ НАСТОЯЩИХ КЛАССОВ.
 *
 * Цвет «ink 700» в поле ввода ничего не говорит о том, что он перекрасит. Здесь собраны живые
 * образцы — поверхности, текст всех уровней, кнопки, бейджи, предупреждения, — нарисованные теми
 * же классами и примитивами, что и игра. Черновик палитры применяется ко всему документу сразу
 * (features/themeTuning.ts), поэтому образцы меняются вместе с ползунком и никакой второй
 * реализации «как это будет выглядеть» здесь нет.
 */

import { Alert, Badge, Panel } from '../../ui';

const SURFACES: ReadonlyArray<{ className: string; label: string }> = [
  { className: 'bg-surface-base', label: 'Фон страницы' },
  { className: 'bg-surface-1', label: 'Поверхность 1' },
  { className: 'bg-surface-2', label: 'Панель' },
  { className: 'bg-surface-3', label: 'Карточка' },
  { className: 'bg-surface-raised', label: 'Приподнятая' },
];

export function ColorPreview() {
  return (
    <Panel className="shrink-0" title="Образцы" subtitle="Меняются вместе с палитрой — это настоящие классы интерфейса">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-wrap gap-1.5">
          {SURFACES.map((s) => (
            <span
              key={s.className}
              className={`${s.className} rounded border border-edge-subtle px-2 py-3 text-3xs text-content-muted`}
            >
              {s.label}
            </span>
          ))}
        </div>
        <div className="space-y-0.5 text-2xs">
          <p className="text-content-primary">Основной текст</p>
          <p className="text-content-secondary">Второстепенный текст</p>
          <p className="text-content-muted">Приглушённый текст</p>
          <p className="text-content-faint">Бледный текст</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary btn-xs">
            Основная
          </button>
          <button type="button" className="btn btn-xs">
            Обычная
          </button>
          <button type="button" className="btn-ghost btn-xs">
            Прозрачная
          </button>
          <button type="button" className="btn-danger btn-xs">
            Опасная
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="accent">акцент</Badge>
          <Badge tone="info">инфо</Badge>
          <Badge tone="warning">внимание</Badge>
          <Badge tone="danger">опасность</Badge>
          <Badge tone="neutral">нейтральный</Badge>
        </div>
        <div className="md:col-span-2 grid gap-2 md:grid-cols-2">
          <Alert tone="info" title="Сообщение">
            Так выглядит информационная плашка.
          </Alert>
          <Alert tone="danger" title="Ошибка">
            Так выглядит сообщение об ошибке.
          </Alert>
        </div>
      </div>
    </Panel>
  );
}
