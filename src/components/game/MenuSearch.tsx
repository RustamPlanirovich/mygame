/**
 * ПОИСК В ШАПКЕ «МЕНЮ» (bigplan 77). Расширение поля, звук, займы и чертежи лежат внутри разделов, и по списку разделов
 * их не найти. Ищет тот же поиск, что в «Справке»: он приходит вместе с ней, поэтому здесь только само поле.
 */
import { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useUiStore } from '../../features/uiStore';

export function MenuSearch({ query, onChange, onEnter }: { query: string; onChange: (query: string) => void; onEnter: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const searchAt = useUiStore((s) => s.searchAt);
  useEffect(() => {
    // Клавиша «/» только что: иначе меню, открытое мышью через минуту, снова забирало бы клавиатуру.
    if (Date.now() - searchAt < 1000) input.current?.focus();
  }, [searchAt]);

  return (
    <div className="hud-menu-search relative min-w-0 flex-1">
      <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-content-faint" />
      <input
        ref={input}
        type="text"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter();
          // В поле ввода общий Escape молчит: первый убирает набранное, второй закрывает меню.
          if (e.key === 'Escape') {
            if (query) onChange('');
            else useUiStore.getState().close();
          }
        }}
        aria-label="Найти место или ответ"
        placeholder="Найти: звук, поле, займы…"
        className="w-full rounded border border-edge bg-surface-base pl-7 pr-8 text-sm text-content-primary placeholder-content-faint focus:border-accent focus:outline-none"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
          aria-label="Очистить поиск"
          className="absolute right-0 top-0 flex h-full w-8 items-center justify-center text-content-faint hover:text-content-primary"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
