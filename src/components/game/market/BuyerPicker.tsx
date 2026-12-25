/** Кому предложить: поиск по имени в игре среди тех, кто уже торговал на бирже (bigplan 77). */
import { useEffect, useState } from 'react';
import { displayPlayerName, findTraders } from '../../../utils/marketApi';
import { getUserId } from '../../../utils/settingsApi';

export interface Buyer {
  id: string;
  name: string;
}

/** Больше на телефоне не нужно: имя проще дописать, чем листать. */
const SHOWN = 6;
/** Пауза после последней буквы: запрос на каждую букву имени серверу ни к чему. */
const TYPING_MS = 300;

export function BuyerPicker({ value, onChange }: { value: Buyer | null; onChange: (buyer: Buyer | null) => void }) {
  const [query, setQuery] = useState('');
  /** null — ещё ищем. `failed` — сервер не ответил, а не «никого нет». */
  const [found, setFound] = useState<Buyer[] | 'failed' | null>(null);

  useEffect(() => {
    let current = true;
    setFound(null);
    const timer = setTimeout(async () => {
      const result = await findTraders(query.trim(), SHOWN + 1).catch(() => null);
      if (!current) return;
      const me = getUserId();
      setFound(
        result?.ok
          ? result.traders.filter((t) => t.playerId !== me).slice(0, SHOWN).map((t) => ({ id: t.playerId, name: displayPlayerName(t.playerName) }))
          : 'failed',
      );
    }, query ? TYPING_MS : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 truncate text-content-primary">{value.name}</span>
        <button type="button" className="btn hud-touch shrink-0 text-xs" onClick={() => onChange(null)}>
          Другому
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Имя в игре"
        aria-label="Кому: имя в игре"
        className="hud-touch w-full px-2 py-1.5 text-sm"
      />
      {found === null && <p className="text-xs text-content-muted">Ищем…</p>}
      {found === 'failed' && <p className="text-xs text-danger">Сервер не ответил — попробуйте ещё раз.</p>}
      {Array.isArray(found) && (
        <>
          <div className="flex flex-wrap gap-1">
            {found.map((buyer) => (
              <button key={buyer.id} type="button" className="btn hud-touch max-w-full truncate text-xs" onClick={() => onChange(buyer)}>
                {buyer.name}
              </button>
            ))}
          </div>
          {found.length === 0 && (
            <p className="text-xs text-content-muted">
              {query.trim()
                ? 'С таким именем на бирже ещё никто не торговал.'
                : 'Здесь появятся игроки, которые уже торговали на бирже. Пока можно предложить любому.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}
