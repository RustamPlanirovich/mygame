/**
 * Персонажи сети (docs/CHARACTERS_PLAN.md): кто из «соседних станций» — нейросеть, сколько он тратит,
 * проба перед включением и ответы, которым его научили. Метка «ИИ» стоит только здесь и в «Связи» персонала.
 */

import { useCallback, useEffect, useState } from 'react';
import { MessageCircleQuestion, Trash2, Users } from 'lucide-react';
import { Alert, Panel } from '../ui';
import { SCENARIO } from '../../core/constants/scenario';
import { formatInt, formatWhen } from '../../utils/adminFormat';
import {
  forgetAnswer,
  getCharacters,
  saveCharacter,
  tryCharacter,
  type AiUsage,
  type CharactersResponse,
  type CharacterTryResponse,
} from '../../utils/adminApi';

type Character = CharactersResponse['characters'][number];
type Run = (title: string, action: () => Promise<void>) => Promise<void>;

const chapterOf = (stepId: string) => (SCENARIO.find((s) => s.id === stepId)?.prestigeRequired ?? 0) + 1;

function UsageLine({ label, usage, limit }: { label: string; usage: AiUsage; limit?: number }) {
  return (
    <div className="flex flex-wrap gap-x-3 text-xs text-content-secondary">
      <span className="w-16 text-content-faint">{label}</span>
      <span>токенов: {formatInt(usage.tokens)}{limit !== undefined && ` из ${formatInt(limit)}`}</span>
      <span>ответил: {usage.answers}</span>
      <span>передал вам: {usage.handoffs}</span>
    </div>
  );
}

function CharacterRow({ character, canEnable, busy, run, onChange }: {
  character: Character; canEnable: boolean; busy: boolean; run: Run; onChange: (data: CharactersResponse) => void;
}) {
  const [name, setName] = useState(character.name);
  const save = (enabled: boolean) => void run('Не сохранено', async () => onChange(await saveCharacter(character.id, { name, enabled })));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded border border-warning/60 px-1.5 text-2xs text-warning">ИИ</span>
      <input className="input input-xs w-40" value={name} maxLength={24} aria-label="Имя персонажа" onChange={(e) => setName(e.target.value)} />
      <span className={`text-xs ${character.enabled ? 'text-cyber-green' : 'text-content-faint'}`}>
        {character.enabled ? 'отвечает игрокам' : 'выключен'}
      </span>
      <span className="ml-auto flex gap-2">
        {name.trim() !== character.name && (
          <button type="button" className="btn btn-xs" disabled={busy} onClick={() => save(character.enabled)}>Сохранить имя</button>
        )}
        <button
          type="button"
          className={character.enabled ? 'btn btn-xs' : 'btn-primary btn-xs'}
          disabled={busy || (!character.enabled && !canEnable)}
          title={!character.enabled && !canEnable ? 'Сначала сохраните ключ провайдера' : undefined}
          onClick={() => save(!character.enabled)}
        >
          {character.enabled ? 'Выключить' : 'Включить'}
        </button>
      </span>
    </div>
  );
}

function TryOut({ character, busy, run, canAsk }: { character: Character; busy: boolean; run: Run; canAsk: boolean }) {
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
          <select className="input input-xs min-w-0 flex-1" value={step} aria-label="Где игрок" onChange={(e) => setStep(e.target.value)}>
            {SCENARIO.map((s) => <option key={s.id} value={s.id}>Глава {chapterOf(s.id)}: {s.title}</option>)}
          </select>
          <button type="submit" className="btn-primary btn-xs" disabled={busy || !canAsk || !question.trim()}>{busy ? 'Подождите…' : 'Спросить'}</button>
        </div>
        <p className="text-2xs text-content-faint">Игроки этого не видят. Работает и у выключенного персонажа, токены тратит.</p>
      </form>
      {reply && (
        <div className="mt-2 rounded border border-cyber-border p-2 text-xs text-content-secondary" role="status">
          {reply.action === 'answer' ? reply.text : (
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

export function AdminCharacters({ canEnable }: { canEnable: boolean }) {
  const [data, setData] = useState<CharactersResponse | null>(null);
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

  useEffect(() => { void run('Персонажи не загрузились', async () => setData(await getCharacters())); }, [run]);

  return (
    <>
      {error && <Alert tone="danger" title={error.title}>{error.text}</Alert>}
      {data && (
        <>
          <Panel title="Персонажи" icon={<Users size={14} />}>
            <div className="space-y-3">
              {data.characters.map((c) => (
                <CharacterRow key={c.id} character={c} canEnable={canEnable} busy={busy} run={run} onChange={setData} />
              ))}
              <p className="text-2xs text-content-faint">
                Отвечает новичкам в «Связи» по справке игры. Чего не знает — передаёт вам: вопрос появится в вашей «Связи» с причиной и
                черновиком. Метку «ИИ» видит только персонал.
              </p>
              <div className="space-y-1">
                <UsageLine label="Сегодня" usage={data.usage.today} limit={data.usage.dailyTokens} />
                <UsageLine label="30 дней" usage={data.usage.month} />
              </div>
              <p className="text-2xs text-content-faint">Пределы меняются в «Редакторе игры», группа «Персонажи сети».</p>
            </div>
          </Panel>

          {data.characters[0] && <TryOut character={data.characters[0]} busy={busy} run={run} canAsk={canEnable} />}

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
        </>
      )}
    </>
  );
}
