/**
 * Персонажи сети (docs/CHARACTERS_PLAN.md): кто из «соседних станций» — нейросеть, чем он торгует, сколько
 * тратит, какую гильдию ведёт, проба перед включением, ответы, которым его научили, и удаление, когда хватит живых. Метка «ИИ» стоит
 * только здесь и в «Связи» персонала.
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { MessageCircleQuestion, Trash2, Users } from 'lucide-react';
import { Alert, Panel } from '../ui';
import { SCENARIO } from '../../core/constants/scenario';
import { resourceLabel } from '../../core/i18n/label';
import { openEditorGroup } from '../../features/adminWindow';
import { formatInt, formatWhen } from '../../utils/adminFormat';
import {
  forgetAnswer,
  getCharacters,
  removeCharacter,
  restoreCharacter,
  saveCharacter,
  tryCharacter,
  type AiUsage,
  type CharacterStation,
  type CharactersResponse,
  type CharacterTryResponse,
} from '../../utils/adminApi';
import {
  characterState, enableLabel, GUILD_PAUSED, guildLines, offWarning, removalWarning, silentSignalman, type Character,
} from './characterStatus';

type Run = (title: string, action: () => Promise<void>) => Promise<void>;

const chapterOf = (stepId: string) => (SCENARIO.find((s) => s.id === stepId)?.prestigeRequired ?? 0) + 1;

function UsageLine({ label, usage, limit }: { label: string; usage: AiUsage; limit?: number }) {
  return (
    <div className="flex flex-wrap gap-x-3 text-xs text-content-secondary">
      <span className="w-16 text-content-faint">{label}</span>
      <span>токенов: {formatInt(usage.tokens)}{limit !== undefined && ` из ${formatInt(limit)}`}</span>
      <span>ответил: {usage.answers}</span>
      <span>передал вам: {usage.handoffs}</span>
      {limit !== undefined && usage.tokens >= limit && <span className="text-warning">запас кончился, до завтра отвечаете вы</span>}
    </div>
  );
}

/** Что на складе и на бирже: администратор видит ту же заявку, что и игроки. */
function StationLine({ station, tradeDaily }: { station: CharacterStation; tradeDaily: number }) {
  const stock = Object.entries(station.stock).filter(([, amount]) => amount > 0);
  return (
    <ul className="space-y-0.5 text-2xs text-content-faint">
      <li>
        {formatInt(station.credits)} ₡{stock.map(([id, amount]) => `, ${resourceLabel(id).toLowerCase()} ${formatInt(amount)}`).join('')}.
        {' '}С игроками за сутки: {formatInt(station.traded)} из {formatInt(tradeDaily)} ₡.
      </li>
      {station.orders.map((o) => (
        <li key={`${o.type}-${o.resource}`} className="text-content-secondary">
          {o.type === 'buy' ? 'Покупает' : 'Продаёт'}: {resourceLabel(o.resource).toLowerCase()}, {formatInt(o.q)} по {o.p.toLocaleString('ru-RU')} ₡, ещё {Math.max(1, Math.round(o.h))} ч
        </li>
      ))}
      {station.loans.map((l) => (
        <li key={`${l.q}-${l.days}`} className="text-content-secondary">
          Даёт в долг: {formatInt(l.q)} ₡ на {l.days} дн. под {Math.round(l.rate)}%, {l.collateral ? 'с залогом' : `без залога от рейтинга ${l.score}`}
        </li>
      ))}
    </ul>
  );
}

/** Гильдия Старшей смены: своих заявок и склада у неё нет, спрашивают о ней только это. */
function GuildLines({ character }: { character: Character }) {
  const [title, ...lines] = guildLines(character, Date.now());
  return (
    <ul className="space-y-0.5 text-2xs text-content-faint">
      <li className="break-words text-content-secondary">{title}</li>
      {!character.enabled && character.station?.guild && <li className="text-warning">{GUILD_PAUSED}</li>}
      {lines.map((line) => <li key={line}>{line}</li>)}
    </ul>
  );
}

/** Ключ есть, а отвечать в «Связи» некому. Кнопка прямо здесь, чтобы не искать её в списке. */
export function SignalmanOff({ character, busy, onEnable }: { character: Character; busy: boolean; onEnable: () => void }) {
  return (
    <Alert tone="warning" title={`${character.name} выключен`}>
      <p>На вопросы в «Связи» отвечаете вы. Ключ и его проверка персонажа не включают.</p>
      <button type="button" className="btn-primary btn-xs mt-1.5" disabled={busy} onClick={onEnable}>{enableLabel(character.name)}</button>
    </Alert>
  );
}

function CharacterRow({ character, tradeDaily, hasKey, busy, run, onChange }: {
  character: Character; tradeDaily: number; hasKey: boolean | undefined; busy: boolean; run: Run; onChange: (data: CharactersResponse) => void;
}) {
  const [name, setName] = useState(character.name);
  const [asking, setAsking] = useState<'off' | 'remove' | null>(null);
  const save = (enabled: boolean) => void run('Не сохранено', async () => onChange(await saveCharacter(character.id, { name, enabled })));
  // Торговля, гильдия и готовые реплики нейросети не требуют, ответы — требуют.
  const locked = !character.enabled && !character.trades && !character.leads && !hasKey;
  const state = characterState(character, { hasKey, tradeDaily });
  const pause = offWarning(character);
  // Перед вопросом список читаем заново: пока он был открыт, в гильдию могли вступить, и «живых в ней нет» — уже неправда.
  const ask = (what: 'off' | 'remove') => void run('Список не обновился', async () => {
    onChange(await getCharacters());
    setAsking(what);
  });
  const act = () => {
    setAsking(null);
    if (asking === 'off') save(false);
    else void run('Не удалено', async () => onChange(await removeCharacter(character.id)));
  };
  return (
    <li className="space-y-1.5 border-b border-cyber-border pb-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded border border-warning/60 px-1.5 text-2xs text-warning">ИИ</span>
        <input className="input input-xs w-40" value={name} maxLength={24} aria-label="Имя персонажа" onChange={(e) => setName(e.target.value)} />
        <span className={`text-xs ${state.works ? 'text-cyber-green' : character.enabled ? 'text-warning' : 'text-content-faint'}`}>{state.text}</span>
        <span className="ml-auto flex gap-2">
          {name.trim() !== character.name && (
            <button type="button" className="btn btn-xs" disabled={busy} onClick={() => save(character.enabled)}>Сохранить имя</button>
          )}
          <button
            type="button"
            className={character.enabled ? 'btn btn-xs' : 'btn-primary btn-xs'}
            disabled={busy || locked}
            title={locked ? 'Сначала сохраните ключ провайдера' : undefined}
            onClick={() => (character.enabled && pause ? ask('off') : save(!character.enabled))}
          >
            {character.enabled ? 'Выключить' : 'Включить'}
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            aria-label={`Удалить персонажа ${character.name}`}
            title="Удалить"
            disabled={busy}
            onClick={() => ask('remove')}
          >
            <Trash2 size={12} />
          </button>
        </span>
      </div>
      <p className="text-xs text-content-secondary">{character.about}</p>
      {character.leads
        ? <GuildLines character={character} />
        : character.station && <StationLine station={character.station} tradeDaily={tradeDaily} />}
      {asking && (
        <div className="space-y-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-content-secondary">
          <p>{asking === 'off' ? pause : removalWarning(character)}</p>
          <div className="flex gap-2">
            <button type="button" className="btn-danger btn-xs" disabled={busy} onClick={act}>{asking === 'off' ? 'Выключить' : 'Удалить'}</button>
            {/* Фокус прокручивает к вопросу: у нижних персонажей он открывается за краем окна. */}
            <button type="button" className="btn-ghost btn-xs" autoFocus onClick={() => setAsking(null)}>Отмена</button>
          </div>
        </div>
      )}
    </li>
  );
}

function TryOut({ characters, busy, run, canAsk }: { characters: Character[]; busy: boolean; run: Run; canAsk: boolean }) {
  const [id, setId] = useState(characters[0].id);
  const character = characters.find((c) => c.id === id) ?? characters[0];
  const [question, setQuestion] = useState('');
  const [step, setStep] = useState(SCENARIO[0].id);
  const [reply, setReply] = useState<CharacterTryResponse | null>(null);
  const ask = () => void run('Не ответил', async () => {
    setReply(null);
    setReply(await tryCharacter(character.id, question, { chapter: chapterOf(step), step }));
  });
  return (
    <Panel title="Спросить для пробы" icon={<MessageCircleQuestion size={14} />}>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <input
          className="input input-xs w-full"
          value={question}
          maxLength={500}
          placeholder="Вопрос, как его задал бы игрок"
          aria-label="Вопрос"
          onChange={(e) => setQuestion(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="input input-xs"
            value={character.id}
            aria-label="Кого спросить"
            onChange={(e) => { setId(e.target.value); setReply(null); }}
          >
            {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input input-xs min-w-0 flex-1" value={step} aria-label="Где игрок" onChange={(e) => setStep(e.target.value)}>
            {SCENARIO.map((s) => <option key={s.id} value={s.id}>Глава {chapterOf(s.id)}: {s.title}</option>)}
          </select>
          <button type="submit" className="btn-primary btn-xs" disabled={busy || !canAsk || !question.trim()}>{busy ? 'Подождите…' : 'Спросить'}</button>
        </div>
        <p className="text-2xs text-content-faint">
          Проба никого не включает, игроки её не видят, токены тратит. {character.leads
            ? 'Отвечает, как в общем чате: коротко и только о своей гильдии и игре.'
            : character.trades
              ? 'Отвечает, как в общем чате: коротко и только о своих заявках и игре.'
              : 'Отвечает, как в «Связи».'}
        </p>
      </form>
      {reply && (
        <div className="mt-2 rounded border border-cyber-border p-2 text-xs text-content-secondary" role="status">
          {reply.action === 'answer' ? reply.text : reply.action === 'skip' ? 'Промолчал бы: ответ станции здесь не нужен.' : (
            <>
              <div>Передал бы вам: {reply.reason}</div>
              {reply.draft && <div className="text-content-faint">Его черновик: {reply.draft}</div>}
            </>
          )}
          <div className="mt-1 text-2xs text-content-faint">{(reply.ms / 1000).toFixed(1)} с, токенов: {formatInt(reply.tokens)}</div>
        </div>
      )}
    </Panel>
  );
}

/** Список держит AdminAi: выключенного Связиста он показывает и рядом с проверкой ключа. */
export function AdminCharacters({ data, onChange: setData, hasKey, children }: {
  data: CharactersResponse | null;
  onChange: (data: CharactersResponse) => void;
  /** Ключ провайдера сохранён; undefined — ещё не знаем. */
  hasKey: boolean | undefined;
  /** Настройки провайдера: на ПК они слева, вместе с пробой, а персонажи — справа. */
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);

  const run = useCallback<Run>(async (title, action) => {
    setBusy(true);
    try {
      await action();
      setError(null);
    } catch (e) {
      setError({ title, text: e instanceof Error ? e.message : 'Неизвестная ошибка' });
    }
    setBusy(false);
  }, []);

  useEffect(() => { void run('Персонажи не загрузились', async () => setData(await getCharacters())); }, [run, setData]);

  const silent = silentSignalman(data?.characters, hasKey);

  return (
    <>
      {error && <Alert tone="danger" title={error.title}>{error.text}</Alert>}
      {silent && (
        <SignalmanOff
          character={silent}
          busy={busy}
          onEnable={() => void run('Не включён', async () => setData(await saveCharacter(silent.id, { name: silent.name, enabled: true })))}
        />
      )}
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          {children}
          {data && data.characters.length > 0 && <TryOut characters={data.characters} busy={busy} run={run} canAsk={hasKey === true} />}
        </div>
      {data && (
        <div className="min-w-0 space-y-3">
          <Panel title="Персонажи" icon={<Users size={14} />}>
            <div className="space-y-3">
              <ul className="space-y-3">
                {data.characters.map((c) => (
                  <CharacterRow key={c.id} character={c} tradeDaily={data.tradeDaily} hasKey={hasKey} busy={busy} run={run} onChange={setData} />
                ))}
              </ul>
              {data.removed.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-content-faint">
                  Удалены:
                  {data.removed.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() => void run('Не возвращён', async () => setData(await restoreCharacter(c.id)))}
                    >
                      Вернуть: {c.name}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-2xs text-content-faint">
                Чего персонаж не знает — передаёт вам: вопрос появится в вашей «Связи» с причиной и черновиком. Метку «ИИ» видит только
                персонал. Чем больше на бирже заявок живых игроков, тем реже и меньше торгуют персонажи.
              </p>
              <div className="space-y-1">
                <UsageLine label="Сегодня" usage={data.usage.today} limit={data.usage.dailyTokens} />
                <UsageLine label="30 дней" usage={data.usage.month} />
              </div>
              <button type="button" className="btn btn-xs" onClick={() => openEditorGroup('Персонажи сети')}>Изменить пределы</button>
            </div>
          </Panel>

          <Panel title={`Запомненные ответы: ${data.answers.length}`}>
            {data.answers.length === 0 && (
              <p className="text-xs text-content-faint">Ответили игроку в «Связи» — нажмите там «Запомнить ответ», и в следующий раз персонаж ответит сам.</p>
            )}
            <ul className="space-y-2">
              {data.answers.map((a) => (
                <li key={a.id} className="flex items-start gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-content-secondary">{a.question}</div>
                    <div className="break-words text-content-faint">{a.answer}</div>
                    <div className="text-2xs text-content-faint">с главы {a.chapter} · {formatWhen(a.createdAt)}</div>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    aria-label={`Забыть ответ: ${a.question}`}
                    title="Забыть"
                    disabled={busy}
                    onClick={() => void run('Не удалено', async () => setData(await forgetAnswer(a.id)))}
                  >
                    <Trash2 size={12} />
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
      </div>
    </>
  );
}
