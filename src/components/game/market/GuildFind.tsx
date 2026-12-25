/**
 * «Найти гильдию»: что она даёт → список с «Вступить» → создать свою → закрытая гильдия (bigplan 73, 77).
 *
 * Закрытая стояла первой и занимала пол-экрана телефона, хотя вступить в неё нельзя: список, за которым пришли,
 * начинался ниже края.
 */
import { useEffect, useState } from 'react';
import type { GuildMemberDTO, TradeGuildDTO } from '../../../core/gameTypes.market';
import { guildOffers } from '../../../core/systems/guildRules';
import { formatTimeLeft } from '../../../features/marketEscrow';
import { useMarketStore } from '../../../features/marketStore';
import { useUiStore } from '../../../features/uiStore';
import * as guildApi from '../../../utils/guildApi';
import { useNowTicker } from '../../../hooks/useNowTicker';
import { ActionButton, Alert, Fold } from '../../ui';
import { GuildDevelopmentCard } from './GuildDevelopmentCard';
import { GuildRoleLabel } from './GuildMembers';
import { guildNowText } from './guildTexts';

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

/** Кто в гильдии: раскрывается по нажатию на её строку, поэтому и грузится только тогда. */
function Roster({ guildId }: { guildId: string }) {
  const [state, setState] = useState<{ members: GuildMemberDTO[]; error?: string } | null>(null);
  useEffect(() => {
    let current = true;
    void guildApi.fetchGuildMembers(guildId).then((result) => current && setState(result));
    return () => {
      current = false;
    };
  }, [guildId]);
  if (!state || state.error) return <p className="text-xs text-content-muted">{state?.error ?? 'Загрузка…'}</p>;
  return (
    <ul className="space-y-0.5 text-xs text-content-secondary">
      {state.members.map((member) => (
        <li key={member.playerId} className="flex justify-between gap-2">
          <span className="truncate">{member.playerName}</span>
          <span className="shrink-0 text-content-muted">
            <GuildRoleLabel role={member.role} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function GuildRow({
  guild,
  mine,
  canJoin,
  busy,
  bannedUntil,
  now,
  onJoin,
}: {
  guild: TradeGuildDTO;
  mine: boolean;
  /** Игрок без гильдии: кнопка нужна. */
  canJoin: boolean;
  busy: boolean;
  /** До какого времени сюда не пустят исключённого. */
  bannedUntil: number | undefined;
  now: number;
  onJoin: () => void;
}) {
  const [open, setOpen] = useState(false);
  const room = guildApi.guildRoom(guild);
  const banned = bannedUntil !== undefined && bannedUntil > now;
  const refusal = banned ? `Через ${formatTimeLeft(bannedUntil, now)}` : guild.recruiting === false ? 'Набор закрыт' : room.full ? 'Мест нет' : null;
  const live = (guild.liveBoosts?.length ?? 0) > 0;
  return (
    <div className="rounded-md border border-edge bg-surface-3 px-3 py-2">
      <div className="flex items-center gap-3">
        <button type="button" className="hud-touch min-w-0 flex-1 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="block break-words text-sm font-semibold text-content-primary">
            {guild.name} <span className="text-content-muted">[{guild.tag}]</span>
          </span>
          <span className="block text-xs text-content-muted">
            Уровень {guild.level} · участников {room.text} <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          </span>
          <span className={`block text-xs ${live ? 'text-success' : 'text-content-muted'}`}>{guildNowText(guild, now)}</span>
        </button>
        {mine && <span className="badge shrink-0">Ваша</span>}
        {canJoin && (
          <button
            type="button"
            className="btn btn-primary hud-touch max-w-32 shrink-0 whitespace-normal"
            aria-label={refusal ? undefined : `Вступить в гильдию «${guild.name}»`}
            disabled={busy || refusal !== null}
            onClick={onJoin}
          >
            {refusal ?? 'Вступить'}
          </button>
        )}
      </div>
      {canJoin && banned && <p className="mt-1 text-xs text-warning">Вас исключили: вернуться сразу нельзя.</p>}
      {open && (
        <div className="mt-2 space-y-2 border-t border-edge pt-2">
          {canJoin && live && (
            <p className="text-xs text-content-muted">
              Усиление действует на тех, кто был в гильдии, когда его включили: уже идущее вам не достанется.
            </p>
          )}
          <Roster guildId={guild.id} />
        </div>
      )}
    </div>
  );
}

export function GuildFind() {
  const myGuild = useMarketStore((s) => s.myGuild);
  const guilds = useMarketStore((s) => s.guilds);
  const fetchGuilds = useMarketStore((s) => s.fetchGuilds);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const isLoading = useMarketStore((s) => s.isLoading);
  const setTab = useUiStore((s) => s.setGuildTab);
  const rules = useMarketStore((s) => s.guildRules);
  const bans = useMarketStore((s) => s.guildBans);
  const now = useNowTicker(30_000);

  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  // Где нажали, там и отказ: у формы создания он вставал над списком гильдий, и на телефоне его не было видно.
  const [error, setError] = useState<{ at: 'list' | 'form'; text: string } | null>(null);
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
  const enter = async (at: 'list' | 'form', action: Promise<guildApi.GuildActionResult>) => {
    setBusy(true);
    setError(null);
    const result = await action;
    if (result.ok) {
      await fetchMyGuild();
      setTab('mine');
    } else {
      setError({ at, text: result.error ?? 'Не получилось. Попробуйте ещё раз.' });
      // Отказ значит, что список на экране устарел: места заняли или приём закрыли.
      void fetchGuilds(query.trim());
    }
    setBusy(false);
  };

  const open = guilds.filter((guild) => !guild.membershipClosed);
  const closed = guilds.filter((guild) => guild.membershipClosed);

  return (
    <div className="space-y-3">
      {error?.at === 'list' && (
        <Alert tone="danger" onDismiss={() => setError(null)}>
          {error.text}
        </Alert>
      )}

      {/* Зачем вступать, узнавали только вступив: список гильдий молчал о пользе. */}
      {!myGuild && rules && (
        <section className="rounded-md border border-edge bg-surface-2 p-3 text-xs text-content-secondary">
          <h3 className="text-sm font-semibold text-content-primary">Что даёт гильдия</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {guildOffers(rules).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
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
        {open.map((guild) => (
          <GuildRow
            key={guild.id}
            guild={guild}
            mine={guild.id === myGuild?.id}
            canJoin={!myGuild}
            busy={busy}
            bannedUntil={bans.find((ban) => ban.guildId === guild.id)?.until}
            now={now}
            onJoin={() => void enter('list', guildApi.joinGuild(guild.id))}
          />
        ))}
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
              Вы станете лидером: усиления за казну включаете вы и назначенные вами офицеры.
            </p>
            <ActionButton
              tone="primary"
              reason={busy ? 'Создаём…' : createProblem(name, tag)}
              onClick={() => void enter('form', guildApi.createGuild(name.trim(), tag))}
            >
              Создать гильдию
            </ActionButton>
            {error?.at === 'form' && (
              <Alert tone="danger" onDismiss={() => setError(null)}>
                {error.text}
              </Alert>
            )}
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
