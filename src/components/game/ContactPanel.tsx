/**
 * СВЯЗЬ С РАЗРАБОТЧИКОМ (bigplan.md, пункт 65): у игрока — свой диалог, у персонала — очередь
 * вопросов и ответ прямо из игры. Открыта с первой минуты, поэтому стоит отдельным разделом, а
 * когда глава открывает чат — ещё и вкладкой в нём.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Send } from 'lucide-react';
import { useChatStore } from '../../features/chatStore';
import { MAX_CONTACT_LENGTH, useContactStore, type ContactThread } from '../../features/contactStore';
import { useGameStore } from '../../features/gameStore';
import { currentChapter, selectChapterPrestige } from '../../core/constants/chapters';
import { currentScenarioStep, getScenarioStep } from '../../core/constants/scenario';
import type { ContactMessagePayload } from '../../utils/serverStream';
import { formatWhen } from '../../utils/adminFormat';
import { EmptyState } from '../ui';

/** Где игрок застрял. Уходит вместе с вопросом, чтобы не переспрашивать «а что у вас на экране». */
function playerContext(): ContactThread['context'] {
  const state = useGameStore.getState();
  const prestige = selectChapterPrestige(state);
  return {
    chapter: currentChapter(prestige).number,
    step: currentScenarioStep(prestige, state.scenario.completedIds)?.id,
  };
}

function contextText({ chapter, step }: ContactThread['context']): string {
  const title = step ? getScenarioStep(step)?.title : undefined;
  return [chapter && `глава ${chapter}`, title && `шаг «${title}»`].filter(Boolean).join(', ');
}

function Dialog({ messages, mine, names, onSend, placeholder, empty }: {
  messages: ContactMessagePayload[];
  mine: ContactMessagePayload['author'];
  names: Record<ContactMessagePayload['author'], string>;
  onSend: (text: string) => Promise<boolean>;
  placeholder: string;
  empty: string;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const submit = async () => {
    const value = text.trim();
    if (!value || sending) return;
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
          <div key={m.id} className={`flex ${m.author === mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded border px-2 py-1.5 text-xs leading-snug ${
              m.author === mine ? 'border-cyber-border bg-cyber-bg-dark' : 'border-cyber-green/40 bg-cyber-green/10'
            }`}>
              <div className="mb-0.5 text-[10px] text-cyber-text-dim">{names[m.author]} · {formatWhen(m.createdAt)}</div>
              <div className="whitespace-pre-wrap break-words text-cyber-text">{m.message}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_CONTACT_LENGTH))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          rows={3}
          className="min-h-0 flex-1 resize-none rounded border border-cyber-border bg-cyber-bg-dark px-2 py-1.5 text-xs text-cyber-text placeholder:text-cyber-text-dim"
        />
        <button
          type="button"
          className="btn-primary btn-xs flex items-center gap-1"
          aria-label="Отправить"
          disabled={sending || text.trim().length === 0}
          onClick={() => void submit()}
        >
          <Send size={12} />
        </button>
      </div>
    </>
  );
}

function PlayerContact() {
  const messages = useContactStore((s) => s.messages);
  const load = useContactStore((s) => s.load);
  const send = useContactStore((s) => s.send);
  const markRead = useContactStore((s) => s.markRead);

  useEffect(() => { void load(); }, [load]);
  // Диалог на экране — ответ прочитан.
  useEffect(() => { void markRead(); }, [markRead, messages.length]);

  return (
    <>
      <p className="text-[11px] leading-snug text-cyber-text-dim">
        Не получается, непонятно или сломалось — напишите. Отвечает человек, который делает игру; ответ
        придёт сюда, даже если вы закроете вкладку. Диалог видят только вы и команда игры.
      </p>
      <Dialog
        messages={messages}
        mine="player"
        names={{ player: 'Вы', staff: 'Разработчик' }}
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
        thread.waiting > 0 ? 'border-cyber-orange/60 bg-cyber-orange/10' : 'border-cyber-border'
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs">
        <span className="truncate font-medium text-cyber-blue">{thread.playerName}</span>
        {thread.online && <span className="shrink-0 text-[10px] text-cyber-green">в игре</span>}
        <span className="ml-auto shrink-0 text-[10px] text-cyber-text-dim">
          {thread.waitingSince ? `вопрос: ${formatWhen(thread.waitingSince)}` : formatWhen(thread.last.createdAt)}
        </span>
      </div>
      <div className="truncate text-[11px] text-cyber-text">
        {thread.last.author === 'staff' && <span className="text-cyber-text-dim">Ответ: </span>}
        {thread.last.message}
      </div>
    </button>
  );
}

function StaffContact() {
  const threads = useContactStore((s) => s.threads);
  const openedId = useContactStore((s) => s.openedId);
  const opened = useContactStore((s) => s.opened);
  const loadThreads = useContactStore((s) => s.loadThreads);
  const openThread = useContactStore((s) => s.openThread);
  const reply = useContactStore((s) => s.reply);
  const markHandled = useContactStore((s) => s.markHandled);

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
  const where = thread ? contextText(thread.context) : '';
  const last = opened[opened.length - 1];
  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-xs flex items-center gap-1" onClick={() => void openThread(null)}>
          <ArrowLeft size={11} /> Все вопросы
        </button>
        <span className="min-w-0 flex-1 truncate text-xs text-cyber-blue">{thread?.playerName ?? 'Игрок'}</span>
        {thread && thread.waiting > 0 && (
          <button
            type="button"
            className="btn btn-xs flex shrink-0 items-center gap-1"
            title="Убрать из очереди, не отвечая"
            onClick={() => void markHandled()}
          >
            <Check size={11} /> Без ответа
          </button>
        )}
      </div>
      {where && <p className="text-[11px] text-cyber-text-dim">Когда писал: {where}</p>}
      <Dialog
        // Черновик ответа принадлежит диалогу: в чужом он ушёл бы не тому игроку.
        key={openedId}
        messages={opened}
        mine="staff"
        names={{ player: thread?.playerName ?? 'Игрок', staff: 'Разработчик' }}
        onSend={reply}
        placeholder="Ответ игроку…"
        empty="Загрузка…"
      />
      {last?.author === 'staff' && thread && (
        <p className="text-right text-[10px] text-cyber-text-dim">
          {Number(thread.readId) >= Number(last.id) ? 'Игрок прочитал ответ' : 'Игрок ответ ещё не видел'}
        </p>
      )}
    </>
  );
}

export function ContactPanel() {
  const isStaff = useChatStore((s) => s.canModerate);
  const error = useContactStore((s) => s.error);

  useEffect(() => {
    useContactStore.setState({ visible: true });
    return () => useContactStore.setState({ visible: false });
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      {isStaff ? <StaffContact /> : <PlayerContact />}
      {error && <div className="text-[11px] text-cyber-red" role="alert">{error}</div>}
    </div>
  );
}
