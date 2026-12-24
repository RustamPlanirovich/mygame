/**
 * Мелкие блоки, общие для вкладок инспектора клетки. Перенесены из TileInspector без
 * изменения смысла; модель (типы, расчёты) — в соседнем model.ts.
 */

import type { ReactNode } from 'react';
import type { PlatformTileState } from '../../../core/gameTypes';

/**
 * Почему здание на платформе не работает — словами и с указанием, что делать
 * (bigplan.md, пункт 45).
 *
 * Раньше платформенные здания работали без энергии и без сырья вообще, так что объяснять
 * было нечего. Теперь правила те же, что на базе, и молчание здесь было бы худшим из
 * возможных вариантов: снаружи неработающее здание неотличимо от бага.
 */
export function PlatformTileNotice({ state }: { state: PlatformTileState }) {
  const NOTICE: Record<PlatformTileState, { tone: 'ok' | 'warn' | 'info'; title: string; hint?: string }> = {
    working: { tone: 'ok', title: 'Работает' },
    building: { tone: 'info', title: 'Идёт стройка', hint: 'Здание начнёт работать, когда работа завершится.' },
    support: { tone: 'info', title: 'Вспомогательное здание', hint: 'Ресурсов не производит: обороняет платформу или питает её.' },
    no_power: {
      tone: 'warn',
      title: 'нет энергии',
      hint: 'Энергия с главной базы на платформу не передаётся. Постройте электростанцию прямо здесь.',
    },
    no_input: {
      tone: 'warn',
      title: 'нет сырья',
      hint: 'Вход берётся со склада платформы. Привезите сырьё караваном или добывайте его на платформе.',
    },
    no_fuel: {
      tone: 'warn',
      title: 'нет топлива',
      hint: 'Станция не даёт энергии. Привезите топливо караваном (раздел «Караваны») или поставьте солнечную панель: ей оно не нужно.',
    },
    no_deposit: {
      tone: 'warn',
      title: 'стоит не на своей жиле',
      hint: 'Добытчик работает только на подходящем месторождении. Снесите и поставьте на нужную клетку.',
    },
    storage_full: {
      tone: 'warn',
      title: 'склад платформы полон',
      hint: 'Включите авто-транспортировку, отправьте караван или прокачайте «Хранилище».',
    },
  };

  const notice = NOTICE[state];
  const color = { ok: 'text-accent', warn: 'text-danger', info: 'text-content-muted' }[notice.tone];

  return (
    <div className="space-y-1">
      <p className="flex items-baseline gap-2 text-sm font-semibold leading-snug text-content-primary">
        <span aria-hidden="true" className={`shrink-0 text-[12px] ${color}`}>
          {notice.tone === 'ok' ? '●' : '■'}
        </span>
        {notice.tone === 'warn' ? `Стоит: ${notice.title}` : notice.title}
      </p>
      {notice.hint && <p className="text-[12px] leading-snug text-content-muted">{notice.hint}</p>}
    </div>
  );
}

/** Заголовок секции внутри вкладки: одна строка мелким шрифтом, как в соседних панелях. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-[12px] font-semibold text-content-primary">{children}</div>;
}
