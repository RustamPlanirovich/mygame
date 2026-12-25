/**
 * РЕНДЕР СТАТЬИ СПРАВКИ.
 *
 * Прошлая версия собирала HTML регулярками и отдавала его в `dangerouslySetInnerHTML`:
 * `.replace(/^## (.*)/gm, '<h2 …>$2</h2>')` — с ошибкой в номере группы, из-за которой
 * подзаголовки печатались как «$2». Плюс любая `<` в тексте статьи ломала бы вёрстку.
 *
 * Здесь — разбор в React-узлы. Подмножество разметки маленькое и закрытое, потому что
 * статьи пишем мы же, а не игрок:
 *
 *   ## Заголовок          — раздел статьи
 *   ### Подзаголовок      — подраздел
 *   - пункт               — список
 *   1. пункт              — нумерованный список
 *   | a | b |             — таблица (первая строка — шапка)
 *   > текст               — врезка «важно знать»
 *   ! текст               — врезка «осторожно»
 *   + текст               — врезка «совет»
 *   = формула             — блок с формулой, моноширинный
 *   пустая строка         — граница абзаца
 *
 * Внутри строки: **жирный**, `код` и «Название места» — оно нажимается, если такое место открыто (helpLinks.ts).
 * Эмодзи прогоняются через IconText, поэтому в справке они рисуются тем же набором иконок, что и весь остальной
 * интерфейс.
 */

import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { IconText } from '../../ui/icons';
import type { GoalTarget } from '../../../core/systems/goalLinks';
import { splitNames } from './helpLinks';

// ─────────────────────────────────────────────────────────────── инлайн-разметка

/** Куда ведёт название и что сделать по нажатию. Живёт одну отрисовку статьи: помнит, что уже было ссылкой. */
interface Links {
  /** Куда ведёт имя; null — никуда или место ещё закрыто. `before` — текст перед ним. */
  resolve: (name: string, before: string) => GoalTarget | null;
  onLink: (target: GoalTarget) => void;
  /** Ссылка — первое упоминание в каждой части статьи: подчёркнутое в каждой строке читать нельзя. */
  seen: Set<string>;
}

/** Текст, в котором «названия мест» — кнопки. Без стрелки «▸»: посреди фразы она мешает читать. */
function withLinks(text: string, keyPrefix: string, links: Links, parts = splitNames(text)): ReactNode[] {
  let before = '';
  return parts.map((part, i) => {
    const key = `${keyPrefix}-l${i}`;
    const target = part.name ? links.resolve(part.name, before) : null;
    before = part.text;
    const id = target && JSON.stringify(target);
    if (!target || !id || links.seen.has(id)) return <IconText key={key}>{part.text}</IconText>;
    links.seen.add(id);
    return (
      <button key={key} type="button" className="place-link" onClick={() => links.onLink(target)}>
        {part.text}
      </button>
    );
  });
}

/**
 * `**жирный**` и `` `код` `` в узлы. Остальной текст идёт через IconText — иначе эмодзи в
 * справке рисовались бы системным шрифтом, а во всей игре — глифами Material Icons.
 */
function inline(text: string, keyPrefix: string, links: Links): ReactNode[] {
  const out: ReactNode[] = [];
  // Один проход обоими маркерами: раздельные проходы дали бы вложенность,
  // которую пришлось бы разбирать ещё раз.
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  const plain = (value: string) => {
    if (!value) return;
    out.push(...withLinks(value, `${keyPrefix}-t${i++}`, links));
  };

  while ((match = re.exec(text)) !== null) {
    plain(text.slice(last, match.index));
    if (match[1] !== undefined) {
      const bold = match[1];
      // Здание и технологию в статьях выделяют жирным, без кавычек: их имена ни с чем не спутать.
      const kind = links.resolve(bold, '')?.to;
      const parts = kind === 'building' || kind === 'technology' ? [{ text: bold, name: bold }] : undefined;
      out.push(
        <strong key={`${keyPrefix}-b${i++}`} className="font-semibold text-content-primary">
          {withLinks(bold, `${keyPrefix}-b${i}`, links, parts)}
        </strong>,
      );
    } else if (match[2] !== undefined) {
      out.push(
        <code
          key={`${keyPrefix}-c${i++}`}
          className="rounded bg-white/5 px-1 py-px font-mono text-xs text-info"
        >
          {match[2]}
        </code>,
      );
    }
    last = re.lastIndex;
  }
  plain(text.slice(last));

  return out;
}

// ─────────────────────────────────────────────────────────────────────── блоки

type Block =
  | { kind: 'h2'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'note'; tone: 'info' | 'warn' | 'tip'; text: string }
  | { kind: 'formula'; lines: string[] };

const TABLE_ROW = /^\|(.*)\|$/;

function splitRow(line: string): string[] {
  const inner = line.replace(TABLE_ROW, '$1');
  return inner.split('|').map((cell) => cell.trim());
}

/** Разделительная строка таблицы (`|---|---|`) — её не рисуем. */
function isDivider(cells: string[]): boolean {
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/**
 * Начинает ли строка НОВЫЙ блок.
 *
 * Нужна для переноса строк: статьи набраны с мягким переносом на ~100 символов, поэтому один
 * пункт списка почти всегда занимает две-три строки исходника. Без этой проверки сборщик
 * пунктов останавливался на первой же строке-продолжении, и длинный пункт разваливался на
 * список из одного элемента плюс абзац — текст не терялся, но читалось это как сломанная
 * вёрстка. Проверять «продолжение ли это» можно только от обратного: продолжение — всё, что
 * не начинает новый блок.
 */
function startsBlock(line: string): boolean {
  return (
    line.startsWith('#') ||
    line.startsWith('- ') ||
    line.startsWith('> ') ||
    line.startsWith('! ') ||
    line.startsWith('+ ') ||
    line.startsWith('= ') ||
    TABLE_ROW.test(line) ||
    /^\d+\.\s/.test(line)
  );
}

export function parseHelpMarkup(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      i += 1;
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push({ kind: 'h3', text: line.slice(4).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push({ kind: 'h2', text: line.slice(3).trim() });
      i += 1;
      continue;
    }

    // Таблица: подряд идущие строки в трубах.
    if (TABLE_ROW.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && TABLE_ROW.test(lines[i].trim())) {
        const cells = splitRow(lines[i].trim());
        if (!isDivider(cells)) rows.push(cells);
        i += 1;
      }
      blocks.push({ kind: 'table', rows });
      continue;
    }

    /*
     * Списки. Пункт продолжается на следующих строках, пока они не начинают новый блок и не
     * пусты, — иначе мягкий перенос в исходнике рвал бы пункт пополам (см. startsBlock).
     */
    const listKind: Block['kind'] | null = line.startsWith('- ')
      ? 'ul'
      : /^\d+\.\s/.test(line)
        ? 'ol'
        : null;
    if (listKind === 'ul' || listKind === 'ol') {
      const items: string[] = [];
      const isItemStart = (value: string) =>
        listKind === 'ul' ? value.startsWith('- ') : /^\d+\.\s/.test(value);
      const stripMarker = (value: string) =>
        listKind === 'ul' ? value.slice(2).trim() : value.replace(/^\d+\.\s*/, '');

      while (i < lines.length) {
        const current = lines[i].trim();
        if (isItemStart(current)) {
          items.push(stripMarker(current));
          i += 1;
          continue;
        }
        // Продолжение последнего пункта.
        if (current && items.length > 0 && !startsBlock(current)) {
          items[items.length - 1] = `${items[items.length - 1]} ${current}`;
          i += 1;
          continue;
        }
        break;
      }
      blocks.push(listKind === 'ul' ? { kind: 'ul', items } : { kind: 'ol', items });
      continue;
    }

    const noteTone =
      line.startsWith('> ') ? 'info' : line.startsWith('! ') ? 'warn' : line.startsWith('+ ') ? 'tip' : null;
    if (noteTone) {
      const marker = line[0];
      const collected: string[] = [];
      while (i < lines.length) {
        const current = lines[i].trim();
        if (current.startsWith(`${marker} `)) {
          collected.push(current.slice(2).trim());
          i += 1;
          continue;
        }
        // Врезка без маркера на следующей строке — продолжение последнего абзаца врезки.
        if (current && collected.length > 0 && !startsBlock(current)) {
          collected[collected.length - 1] = `${collected[collected.length - 1]} ${current}`;
          i += 1;
          continue;
        }
        break;
      }
      /*
       * Врезка — ОДИН абзац: строки склеиваются. Иначе перенос внутри врезки рвал бы фразу
       * на середине («…считается по шагам, а» / «попадание в зону — по сумме координат»).
       * Нужны две врезки подряд — разделите их пустой строкой.
       */
      blocks.push({ kind: 'note', tone: noteTone, text: collected.join(' ') });
      continue;
    }

    if (line.startsWith('= ')) {
      const collected: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('= ')) {
        collected.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push({ kind: 'formula', lines: collected });
      continue;
    }

    // Абзац: всё до пустой строки или до начала другого блока.
    const paragraph: string[] = [];
    while (i < lines.length) {
      const current = lines[i].trim();
      if (!current || startsBlock(current)) break;
      paragraph.push(current);
      i += 1;
    }
    blocks.push({ kind: 'p', lines: paragraph });
  }

  return blocks;
}

// ────────────────────────────────────────────────────────────────────── вывод

const NOTE_STYLE = {
  info: { box: 'border-info/30 bg-info/8', label: 'Важно', labelClass: 'text-info' },
  warn: { box: 'border-warning/30 bg-warning/8', label: 'Осторожно', labelClass: 'text-warning' },
  tip: { box: 'border-accent/30 bg-accent/8', label: 'Совет', labelClass: 'text-accent' },
} as const;

/**
 * Таблица. Две-три колонки помещаются всегда — строки переносятся; широкая прокручивается, и край с тенью и
 * стрелкой говорит, что справа есть ещё: на телефоне обрывалось «120 с (первая волна забе…» без намёка (bigplan 77).
 */
function ScrollTable({ columns, children }: { columns: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = box.current;
    if (el) setMore(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
  };
  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative rounded border border-edge-subtle">
      <div ref={box} onScroll={measure} className="overflow-x-auto">
        <table className="w-full border-collapse text-xs" style={columns > 3 ? { minWidth: `${columns * 7.5}rem` } : undefined}>
          {children}
        </table>
      </div>
      {more && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-end"
          style={{ background: 'linear-gradient(90deg, transparent, rgb(var(--c-ink-925)))' }}
        >
          <ChevronRight size={18} className="text-info" />
        </div>
      )}
    </div>
  );
}

function renderBlock(block: Block, index: number, links: Links): ReactNode {
  const key = `b${index}`;

  switch (block.kind) {
    case 'h2':
      links.seen.clear();
      return (
        <h4
          key={key}
          className="mt-6 flex items-center gap-2 border-b border-edge-subtle pb-1 text-sm font-semibold uppercase tracking-wide text-accent first:mt-0"
        >
          {inline(block.text, key, links)}
        </h4>
      );

    case 'h3':
      return (
        <h5 key={key} className="mt-4 text-xs font-semibold uppercase tracking-wide text-info">
          {inline(block.text, key, links)}
        </h5>
      );

    case 'p':
      return (
        <p key={key} className="text-sm leading-relaxed text-content-secondary">
          {inline(block.lines.join(' '), key, links)}
        </p>
      );

    case 'ul':
      return (
        <ul key={key} className="space-y-1">
          {block.items.map((item, n) => (
            <li key={n} className="flex gap-2 text-sm leading-relaxed text-content-secondary">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-accent/70" />
              <span className="min-w-0">{inline(item, `${key}-${n}`, links)}</span>
            </li>
          ))}
        </ul>
      );

    case 'ol':
      return (
        <ol key={key} className="space-y-1">
          {block.items.map((item, n) => (
            <li key={n} className="flex gap-2 text-sm leading-relaxed text-content-secondary">
              <span className="shrink-0 font-mono text-xs font-semibold text-accent">{n + 1}.</span>
              <span className="min-w-0">{inline(item, `${key}-${n}`, links)}</span>
            </li>
          ))}
        </ol>
      );

    case 'table': {
      const [head, ...rest] = block.rows;
      if (!head) return null;
      return (
        <ScrollTable key={key} columns={head.length}>
          <thead>
            <tr className="bg-white/5">
              {head.map((cell, n) => (
                <th
                  key={n}
                  className="border-b border-edge-subtle px-2 py-1.5 text-left font-semibold uppercase tracking-wide text-content-faint"
                >
                  {inline(cell, `${key}-h${n}`, links)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rest.map((row, r) => (
              <tr key={r} className="odd:bg-white/[0.02]">
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className={`border-b border-edge-subtle px-2 py-1.5 align-top ${
                      c === 0 ? 'text-content-primary' : 'text-content-secondary'
                    }`}
                  >
                    {inline(cell, `${key}-${r}-${c}`, links)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      );
    }

    case 'note': {
      const style = NOTE_STYLE[block.tone];
      return (
        <div key={key} className={`rounded border-l-2 px-3 py-2 ${style.box}`}>
          <div className={`mb-0.5 text-xs font-semibold ${style.labelClass}`}>
            {style.label}
          </div>
          <p className="text-xs leading-relaxed text-content-secondary">
            {inline(block.text, key, links)}
          </p>
        </div>
      );
    }

    case 'formula':
      return (
        <pre
          key={key}
          className="overflow-x-auto rounded border border-edge-subtle bg-surface-base/60 px-3 py-2 font-mono text-xs leading-relaxed text-accent"
        >
          {block.lines.join('\n')}
        </pre>
      );
  }
}

/** Готовая статья: разметка → блоки → узлы. */
export const HelpMarkup: React.FC<{ source: string } & Omit<Links, 'seen'>> = ({ source, resolve, onLink }) => {
  const blocks = React.useMemo(() => parseHelpMarkup(source), [source]);
  const links: Links = { resolve, onLink, seen: new Set() };
  return <div className="space-y-3">{blocks.map((block, index) => renderBlock(block, index, links))}</div>;
};
