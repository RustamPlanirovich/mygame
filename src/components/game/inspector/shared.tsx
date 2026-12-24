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
      title: 'НЕТ ЭНЕРГИИ',
      hint: 'Энергия с главной базы на платформу не передаётся. Постройте электростанцию прямо здесь.',
    },
    no_input: {
      tone: 'warn',
      title: 'НЕТ ВХОДНОГО СЫРЬЯ',
      hint: 'Вход берётся со склада платформы. Привезите сырьё караваном или добывайте его на платформе.',
    },
    no_fuel: {
      tone: 'warn',
      title: 'НЕТ ТОПЛИВА',
      hint: 'Станция не даёт энергии. Привезите топливо караваном («Логистика») или поставьте солнечную панель: ей оно не нужно.',
    },
    no_deposit: {
      tone: 'warn',
      title: 'НЕ НА СВОЕЙ ЖИЛЕ',
      hint: 'Добытчик работает только на подходящем месторождении. Снесите и поставьте на нужную клетку.',
    },
    storage_full: {
      tone: 'warn',
      title: 'СКЛАД ПЛАТФОРМЫ ПОЛОН',
      hint: 'Включите авто-транспортировку, отправьте караван или прокачайте «Хранилище».',
    },
  };

  const notice = NOTICE[state];
  const cls =
    notice.tone === 'ok'
      ? 'bg-green-900/20 border-green-500/30 text-green-300'
      : notice.tone === 'warn'
      ? 'bg-amber-900/25 border-amber-500/50 text-amber-200'
      : 'bg-cyan-900/20 border-cyan-500/30 text-cyan-300';

  return (
    <div className={`text-xs p-2 rounded border ${cls}`}>
      <div className="font-bold">🛰️ Платформа: {notice.title}</div>
      {notice.hint && <div className="text-[10px] opacity-80 mt-1">{notice.hint}</div>}
    </div>
  );
}

/** Заголовок секции внутри вкладки: одна строка мелким шрифтом, как в соседних панелях. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="text-xs text-cyber-text-dim mb-2">{children}</div>;
}
