/**
 * СВЯЗЬ С РАЗРАБОТЧИКОМ (bigplan.md, пункт 65): у игрока — свой диалог, у персонала — очередь
 * вопросов и ответ прямо из игры. Открыта с первой минуты, поэтому стоит отдельным разделом, а
 * когда глава открывает чат — ещё и вкладкой в нём.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { useChatStore } from '../../features/chatStore';
import { MAX_CONTACT_LENGTH, useContactStore, type ContactThread } from '../../features/contactStore';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { currentChapter, selectChapterPrestige } from '../../core/constants/chapters';
import { getScenarioStep } from '../../core/constants/scenario';
import { scenarioGoal } from '../../core/systems/scenarioGoal';
import type { ContactMessagePayload } from '../../utils/serverStream';
import { formatWhen } from '../../utils/adminFormat';
import { openAdmin } from '../../features/adminWindow';
import { EmptyState } from '../ui';
import { OWN_DIALOG } from '../../utils/contactDraft';
import { MessageComposer } from './MessageComposer';

/** Где игрок застрял. Уходит вместе с вопросом, чтобы не переспрашивать «а что у вас на экране». */
function playerContext(): ContactThread['context'] {
  const state = useGameStore.getState();
  return {
    chapter: currentChapter(selectChapterPrestige(state)).number,
    // Та же цель, что на карточке: срочную обычный порядок шагов не назвал бы (bigplan 73).
    step: scenarioGoal(state).stepId ?? undefined,
  };
}

function contextText({ chapter, step }: ContactThread['context']): string {
  const title = step ? getScenarioStep(step)?.title : undefined;
  return [chapter && `глава ${chapter}`, title && `шаг «${title}»`].filter(Boolean).join(', ');
}

function Dialog({ draftKey, messages, side, playerName, above, status, onSend, placeholder, empty }: {
  /** Чей это черновик: свой диалог или диалог конкретного игрока. */
  draftKey: string;
  messages: ContactMessagePayload[];
  side: 'player' | 'staff';
  playerName: string;
  /** Что показать над полем ввода; `insert` кладёт в него текст. */
  above?: (insert: (text: string) => void) => ReactNode;
  status?: string;
  onSend: (text: string) => Promise<boolean>;
  placeholder: string;
  empty: string;
}) {
  // Черновик живёт дольше панели: её закрывают, чтобы посмотреть на карту и дописать (bigplan 71).
  const text = useUiStore((s) => s.contactDrafts[draftKey] ?? '');
  const setDraft = useUiStore((s) => s.setContactDraft);
  const setText = (next: string) => setDraft(draftKey, next);
  const [sending, setSending] = useState(false);
  const isMine = (m: ContactMessagePayload) => (m.author === 'player') === (side === 'player');
  // Метка «ИИ» — только персоналу: игроку о нейросети говорит справка.
  const authorName = (m: ContactMessagePayload) => {
    if (m.author === 'player') return playerName;
    if (m.author === 'staff') return 'Разработчик';
    return side === 'staff' ? `${m.name} · ИИ` : m.name;
  };
  const listRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length, status]);

  const submit = async () => {
    const value = text.trim();
    if (!value || value.length > MAX_CONTACT_LENGTH || sending) return;
    setSending(true);
    const sent = await onSend(value);
    setSending(false);
    // Не ушло — текст остаётся в поле.
    if (sent) setText('');
  };

  return (
    <>
      <div ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded border border-cyber-border bg-cyber-black/40 p-2">
        {messages.length === 0 && <EmptyState title="Сообщений пока нет" hint={empty} />}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${isMine(m) ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded border px-2 py-1.5 text-xs leading-snug ${
              isMine(m) ? 'border-cyber-border bg-cyber-bg-dark' : 'border-cyber-green/40 bg-cyber-green/10'
            }`}>
              <div className="mb-0.5 text-2xs text-cyber-text-dim">{authorName(m)} · {formatWhen(m.createdAt)}</div>
              <div className="whitespace-pre-wrap break-words text-cyber-text">{m.message}</div>
            </div>
          </div>
        ))}
        {status && <p className="text-[11px] text-cyber-text-dim" role="status">{status}</p>}
      </div>
      {above?.(setText)}
      <MessageComposer
        value={text}
        onChange={setText}
        onSend={() => void submit()}
        placeholder={placeholder}
        max={MAX_CONTACT_LENGTH}
        countFrom={1500}
        rows={3}
        busy={sending}
      />
    </>
  );
}

function PlayerContact() {
  const messages = useContactStore((s) => s.messages);
  const load = useContactStore((s) => s.load);
  const send = useContactStore((s) => s.send);
  const markRead = useContactStore((s) => s.markRead);
  const character = useContactStore((s) => s.character);
  const answering = useContactStore((s) => s.answering);
  const waiting = useContactStore((s) => s.waiting);
  const withStaff = useContactStore((s) => s.withStaff);

  useEffect(() => { void load(); }, [load]);
  // Диалог на экране — ответ прочитан.
  useEffect(() => { void markRead(); }, [markRead, messages.length]);

  return (
    <>
      <p className="text-[11px] leading-snug text-cyber-text-dim">
        {/* Пять строк мелкого серого нужны один раз — до первого письма; дальше важно только, кто отвечает сейчас. */}
        {messages.length === 0
          ? `Не получается, непонятно или сломалось — напишите. ${
              character
                ? `Сначала отвечает ${character} с соседней станции, а чего не знает, передаёт разработчику.`
                : 'Отвечает человек, который делает игру.'
            } Ответ придёт сюда, даже если вы закроете вкладку. Диалог видят только вы и команда игры.`
          : withStaff || !character
            ? 'Сейчас вам отвечает разработчик.'
            : `Первым отвечает ${character}, чего не знает — передаёт разработчику.`}{' '}
        <button type="button" className="place-link" onClick={() => useUiStore.getState().openHelp({ entryId: 'contact' })}>
          Кто отвечает на вопросы<span aria-hidden="true"> ▸</span>
        </button>
      </p>
      <Dialog
        draftKey={OWN_DIALOG}
        messages={messages}
        side="player"
        playerName="Вы"
        status={
          answering
            ? `${character ?? 'Соседняя станция'} ищет ответ…`
            : waiting
              ? 'Вопрос у разработчика — он отвечает сам, обычно в течение суток. Можно закрыть: о новом ответе скажем.'
              : undefined
        }
        onSend={(text) => send(text, playerContext())}
        placeholder="Ваш вопрос…"
        empty="Задайте любой вопрос: что делать дальше, где что находится, что не работает."
      />
    </>
  );
}

function ThreadRow({ thread, onOpen }: { thread: ContactThread; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`w-full rounded border px-2 py-1.5 text-left hover:bg-white/[0.06] ${
        thread.waiting > 0 ? 'border-warning/60 bg-warning/10' : 'border-cyber-border'
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs">
        <span className="truncate font-medium text-cyber-blue">
          {thread.playerName} <span className="font-normal text-cyber-text-dim">{thread.email}</span>
        </span>
        {thread.online && <span className="shrink-0 text-2xs text-cyber-green">в игре</span>}
        <span className="ml-auto shrink-0 text-2xs text-cyber-text-dim">
          {thread.waitingSince ? `вопрос: ${formatWhen(thread.waitingSince)}` : formatWhen(thread.last.createdAt)}
        </span>
      </div>
      <div className="truncate text-[11px] text-cyber-text">
        {thread.last.author !== 'player' && (
          <span className="text-cyber-text-dim">{thread.last.author === 'character' ? `${thread.last.name} · ИИ` : 'Ответ'}: </span>
        )}
        {thread.last.message}
      </div>
      {thread.waiting > 0 && thread.handoff && (
        <div className="truncate text-2xs text-warning">Передал персонаж: {thread.handoff.reason}</div>
      )}
    </button>
  );
}

/** Ответ разработчика, который персонаж в следующий раз даст сам. Личное из вопроса убирает тот, кто сохраняет. */
function RememberAnswer({ question, answer }: { question: string; answer: string }) {
  const remember = useContactStore((s) => s.remember);
  const [draft, setDraft] = useState<{ question: string; answer: string } | null>(null);
  const [saved, setSaved] = useState(false);

  if (saved) return <p className="text-right text-2xs text-cyber-green">Запомнил: такой вопрос персонаж ответит сам</p>;
  if (!draft) {
    return (
      <button type="button" className="btn btn-xs self-end" onClick={() => setDraft({ question: question.slice(0, 500), answer })}>
        Запомнить ответ
      </button>
    );
  }
  const field = 'w-full resize-none rounded border border-cyber-border bg-cyber-bg-dark px-2 py-1 text-xs text-cyber-text';
  return (
    <div className="space-y-1.5 rounded border border-cyber-border p-2">
      <p className="text-[11px] text-cyber-text-dim">Ответ получат и другие игроки: уберите личное, оставьте общее.</p>
      <textarea className={field} rows={2} maxLength={500} aria-label="Вопрос" value={draft.question}
        onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
      <textarea className={field} rows={3} maxLength={MAX_CONTACT_LENGTH} aria-label="Ответ" value={draft.answer}
        onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-xs" onClick={() => setDraft(null)}>Отмена</button>
        <button
          type="button"
          className="btn-primary btn-xs"
          disabled={!draft.question.trim() || !draft.answer.trim()}
          onClick={() => void remember(draft.question, draft.answer).then(setSaved)}
        >
          Запомнить
        </button>
      </div>
    </div>
  );
}

function StaffContact() {
  const threads = useContactStore((s) => s.threads);
  const openedId = useContactStore((s) => s.openedId);
  const opened = useContactStore((s) => s.opened);
  const openedPlayer = useContactStore((s) => s.openedPlayer);
  const loadThreads = useContactStore((s) => s.loadThreads);
  const openThread = useContactStore((s) => s.openThread);
  const reply = useContactStore((s) => s.reply);
  const markHandled = useContactStore((s) => s.markHandled);
  const character = useContactStore((s) => s.character);

  useEffect(() => { void loadThreads(); }, [loadThreads]);

  if (openedId === null) {
    return (
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {threads.length === 0 && (
          <EmptyState title="Вопросов нет" hint="Когда игрок напишет в «Связь», диалог появится здесь." />
        )}
        {threads.map((t) => (
          <ThreadRow key={t.playerId} thread={t} onOpen={() => void openThread(t.playerId)} />
        ))}
      </div>
    );
  }

  const thread = threads.find((t) => t.playerId === openedId);
  const player = thread ?? openedPlayer;
  const where = thread ? contextText(thread.context) : '';
  const last = opened[opened.length - 1];
  const question = opened.filter((m) => m.author === 'player').at(-1);
  const waiting = thread !== undefined && thread.waiting > 0;
  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" className="btn hud-touch flex shrink-0 items-center gap-1 px-2 py-1 text-xs" onClick={() => void openThread(null)}>
          <ArrowLeft size={11} /> Все вопросы
        </button>
        {/* Чтобы помочь, нужна карточка: уровень, склад, сохранения. Раньше имя запоминали и искали в админке. */}
        <button
          type="button"
          className="hud-touch min-w-0 flex-1 truncate text-left text-xs text-cyber-blue hover:underline"
          title="Открыть карточку игрока"
          onClick={() => openAdmin({ tab: 'contact', playerId: openedId })}
        >
          {player?.playerName ?? 'Игрок'} <span className="text-cyber-text-dim">{player?.email}</span>
        </button>
        {(waiting || (thread?.withStaff && character)) && (
          <button
            type="button"
            className="btn btn-xs flex shrink-0 items-center gap-1"
            title={waiting ? 'Убрать из очереди, не отвечая' : 'На следующий вопрос ответит персонаж, а не вы'}
            onClick={() => void markHandled()}
          >
            <Check size={11} /> {waiting ? 'Без ответа' : 'Вернуть персонажу'}
          </button>
        )}
      </div>
      {where && <p className="text-[11px] text-cyber-text-dim">Когда писал: {where}</p>}
      <Dialog
        // Черновик ответа принадлежит диалогу: в чужом он ушёл бы не тому игроку.
        key={openedId}
        draftKey={String(openedId)}
        messages={opened}
        side="staff"
        playerName={player?.playerName ?? 'Игрок'}
        above={(insert) => waiting && thread.handoff && (
          <div className="rounded border border-warning/60 bg-warning/10 px-2 py-1.5 text-[11px] text-cyber-text">
            Передал персонаж: {thread.handoff.reason}
            {thread.handoff.draft && (
              <div className="mt-1 flex items-start gap-2">
                <span className="min-w-0 flex-1 text-cyber-text-dim">Его черновик: {thread.handoff.draft}</span>
                <button type="button" className="btn btn-xs shrink-0" onClick={() => insert(thread.handoff?.draft ?? '')}>Вставить</button>
              </div>
            )}
          </div>
        )}
        onSend={reply}
        placeholder="Ответ игроку…"
        empty={openedPlayer ? 'Вы ещё не переписывались: напишите первым.' : 'Загрузка…'}
      />
      {last && last.author !== 'player' && thread && (
        <p className="text-right text-2xs text-cyber-text-dim">
          {Number(thread.readId) >= Number(last.id) ? 'Игрок прочитал ответ' : 'Игрок ответ ещё не видел'}
        </p>
      )}
      {last?.author === 'staff' && question && character && (
        <RememberAnswer key={last.id} question={question.message} answer={last.message} />
      )}
    </>
  );
}

/** Панель бывает на экране дважды: сбоку и вкладкой админки. Закрыли одну — вторая ещё видна. */
let shownPanels = 0;

export function ContactPanel() {
  const isStaff = useChatStore((s) => s.canModerate);
  const error = useContactStore((s) => s.error);

  useEffect(() => {
    shownPanels += 1;
    useContactStore.setState({ visible: true });
    return () => {
      shownPanels -= 1;
      useContactStore.setState({ visible: shownPanels > 0 });
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      {isStaff ? <StaffContact /> : <PlayerContact />}
      {error && <div className="text-[11px] text-cyber-red" role="alert">{error}</div>}
    </div>
  );
}
