/**
 * «Найти гильдию»: список с «Вступить» → создать свою → закрытая гильдия (bigplan 73).
 *
 * Закрытая стояла первой и занимала пол-экрана телефона, хотя вступить в неё нельзя: список, за которым пришли,
 * начинался ниже края.
 */
import { useEffect, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { useUiStore } from '../../../features/uiStore';
import * as guildApi from '../../../utils/guildApi';
import { ActionButton, Alert, Fold } from '../../ui';
import { GuildDevelopmentCard } from './GuildDevelopmentCard';

/** Почему тег не годится; null — годится или ещё не введён. */
function guildTagProblem(tag: string): string | null {
  if (!tag || /^[A-Za-z0-9]+$/.test(tag)) return null;
  return /[а-яё]/i.test(tag)
    ? 'В теге только латиница: переключите раскладку клавиатуры.'
    : 'В теге только латинские буквы и цифры, без пробелов и знаков.';
}

/** Чего ещё не хватает, чтобы создать: серая кнопка обязана сказать, почему она серая. */
function createProblem(name: string, tag: string): string | null {
  if (name.trim().length < 3) return 'Название — от 3 символов.';
  if (tag.length < 2) return 'Тег — от 2 символов.';
  return guildTagProblem(tag);
}

export function GuildFind() {
  const myGuild = useMarketStore((s) => s.myGuild);
  const guilds = useMarketStore((s) => s.guilds);
  const fetchGuilds = useMarketStore((s) => s.fetchGuilds);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const isLoading = useMarketStore((s) => s.isLoading);
  const setTab = useUiStore((s) => s.setGuildTab);

  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Поиск идёт сам, через треть секунды после последней буквы; дальше список обновляется раз в полминуты.
  useEffect(() => {
    const first = window.setTimeout(() => void fetchGuilds(query.trim()), query ? 300 : 0);
    const repeat = window.setInterval(() => void fetchGuilds(query.trim()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [fetchGuilds, query]);

  /** Вступили или создали — сразу показываем свою гильдию. Отказ — словами, а не кодом сервера. */
  const enter = async (action: Promise<guildApi.GuildActionResult>) => {
    setBusy(true);
    setError(null);
    const result = await action;
    if (result.ok) {
      await fetchMyGuild();
      setTab('mine');
    } else {
      setError(result.error ?? null);
      // Отказ значит, что список на экране устарел: места заняли или приём закрыли.
      void fetchGuilds(query.trim());
    }
    setBusy(false);
  };

  const open = guilds.filter((guild) => !guild.membershipClosed);
  const closed = guilds.filter((guild) => guild.membershipClosed);

  return (
    <div className="space-y-3">
      {error && (
        <Alert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Название или тег"
        aria-label="Поиск гильдии по названию или тегу"
        className="hud-touch w-full px-3 py-1.5 text-sm"
      />

      <div className="space-y-1.5">
        {open.map((guild) => {
          const room = guildApi.guildRoom(guild);
          const mine = guild.id === myGuild?.id;
          return (
            <div key={guild.id} className="flex items-center gap-3 rounded-md border border-edge bg-surface-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="break-words text-sm font-semibold text-content-primary">
                  {guild.name} <span className="text-content-muted">[{guild.tag}]</span>
                </div>
                <div className="text-xs text-content-muted">
                  Уровень {guild.level} · участников {room.text}
                </div>
              </div>
              {mine && <span className="badge shrink-0">Ваша</span>}
              {!myGuild && (
                <button
                  type="button"
                  className="btn btn-primary hud-touch shrink-0"
                  aria-label={`Вступить в гильдию «${guild.name}»`}
                  disabled={busy || room.full}
                  onClick={() => void enter(guildApi.joinGuild(guild.id))}
                >
                  {room.full ? 'Мест нет' : 'Вступить'}
                </button>
              )}
            </div>
          );
        })}
        {open.length === 0 && (
          <p className="px-1 text-xs text-content-muted">
            {isLoading ? 'Загрузка…' : query.trim() ? 'Такой гильдии нет.' : 'Гильдий пока нет — создайте первую.'}
          </p>
        )}
        {myGuild && <p className="px-1 text-xs text-content-muted">Чтобы вступить в другую, сначала покиньте свою.</p>}
      </div>

      {!myGuild && (
        <Fold title="Создать свою гильдию" note="бесплатно">
          <div className="space-y-2">
            <label className="block text-xs text-content-muted">
              Название, 3–24 символа
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={24}
                className="hud-touch mt-1 w-full px-3 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs text-content-muted">
              Тег, 2–4 латинские буквы или цифры
              <input
                value={tag}
                onChange={(e) => setTag(e.target.value.toUpperCase())}
                maxLength={4}
                className="hud-touch mt-1 w-full px-3 py-1.5 text-sm"
              />
            </label>
            <p className="text-xs text-content-muted">
              Вы станете лидером. С уровнем открываются бонусы торговли и места для участников.
            </p>
            <ActionButton
              tone="primary"
              reason={busy ? 'Создаём…' : createProblem(name, tag)}
              onClick={() => void enter(guildApi.createGuild(name.trim(), tag))}
            >
              Создать гильдию
            </ActionButton>
          </div>
        </Fold>
      )}

      {closed.map((guild) => (
        <Fold key={guild.id} title={`${guild.name} [${guild.tag}]`} note="вступить нельзя">
          <GuildDevelopmentCard guild={guild} />
        </Fold>
      ))}
    </div>
  );
}
