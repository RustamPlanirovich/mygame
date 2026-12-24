/**
 * Экзамен персонажей — «Связь», общий чат и чат гильдии: заготовленные вопросы → настоящая модель → сводка.
 *
 *   DATABASE_URL=… node tools/ai-eval/run.mjs [сколько вопросов | chat | /часть вопроса/] [файл с ответами]
 *
 * `chat` — только вопросы из чатов: у них в questions.json указан персонаж, и отвечает он о заявках и казне ниже.
 * `guild: true` — вопрос задан в чате гильдии, а не в общем.
 *
 * Подключение берётся из базы (админка, «Нейросеть»). Запросы платные: сто вопросов — около 400 тысяч токенов.
 * Автоматика смотрит, ответил он или передал, и есть ли в ответе главное слово. Выдумки ищут глазами — в файле.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { composeReply } from '../../server/ai-character.js';
import { loadAiConnection, requestCompletion } from '../../server/ai-connection.js';
import { chatRole } from '../../server/characters/chat.js';
import { ROSTER } from '../../server/characters/roster.js';

const questions = JSON.parse(readFileSync(new URL('./questions.json', import.meta.url), 'utf8'));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const connection = await loadAiConnection(pool);
await pool.end();
if (!connection) throw new Error('Подключение к нейросети не настроено.');

const STATIONS = {
  smelter: { stock: { steel: 240, ore: 100, carbon: 50 }, orders: [{ type: 'sell', resource: 'steel', q: 120, p: 17.2, h: 5 }, { type: 'buy', resource: 'ore', q: 200, p: 1.8, h: 3 }], loans: [] },
  supplier: { stock: { ore: 900, ice: 200, carbon: 700, steel: 90 }, orders: [{ type: 'buy', resource: 'ice', q: 260, p: 2.6, h: 6 }], loans: [] },
  lender: { stock: {}, orders: [], loans: [{ q: 3000, days: 7, rate: 15, collateral: true, score: 300 }, { q: 2000, days: 5, rate: 20, collateral: false, score: 530 }] },
  foreman: { stock: {}, orders: [], loans: [], guild: {
    id: 'eval', name: 'Третья смена', tag: 'SM', level: 2, players: 7, active: 5, seats: 20, characters: 4, treasury: 62_000,
    next: { kind: 'research', price: 100_000 }, boosts: [{ kind: 'production', strength: 10, endsAt: Date.now() + 5 * 3_600_000 }],
  } },
};
const chatOnly = process.argv[2] === 'chat';
const only = /^\/(.+)\/$/.exec(process.argv[2] ?? '')?.[1];
const limit = Number(process.argv[2] ?? questions.length);
// Опечатка в фильтре не должна обернуться платным прогоном всех вопросов.
if (!only && !chatOnly && !(limit > 0)) throw new Error(`Не понял, какие вопросы задать: ${process.argv[2]}`);
const list = chatOnly ? questions.filter(({ chat }) => chat) : only ? questions.filter(({ q }) => new RegExp(only, 'i').test(q)) : questions.slice(0, limit);
let [tokens, calls] = [0, 0];
const results = new Array(list.length);
async function answer(i) {
  const { q, chapter, step, expect, must, chat, direct = false, guild = false } = list[i];
  const startedAt = Date.now();
  let reply;
  let used = 0;
  try {
    reply = await composeReply({
      name: ROSTER[chat ?? 'signalman'].name, question: q, history: [], context: { chapter, step },
      chat: chat && chatRole(chat, STATIONS[chat] ?? null, { direct, guild }),
      ask: async (messages) => {
        const r = await requestCompletion(connection, { messages, maxTokens: 1500 });
        used += 1; calls += 1; tokens += r.tokens;
        return r.content;
      },
    });
  } catch (e) {
    reply = { action: 'error', reason: e.message };
  }
  const text = reply.text ?? '';
  let verdict = 'ok';
  if (reply.action === 'error') verdict = 'СБОЙ';
  else if (expect !== 'any' && reply.action !== expect) verdict = expect === 'answer' ? 'НЕ ОТВЕТИЛ' : 'НЕ ПЕРЕДАЛ';
  else if (must?.startsWith('!') ? new RegExp(must.slice(1), 'i').test(text) : must && reply.action === 'answer' && !new RegExp(must, 'i').test(text)) verdict = 'НЕ ТО';
  results[i] = { verdict, q, chapter, chat: chat && (guild ? `${chat}, гильдия` : chat), ...reply, calls: used, ms: Date.now() - startedAt };
}
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < list.length) await answer(next++); }));

const count = (v) => results.filter((r) => r.verdict === v).length;
const times = results.filter((r) => r.calls).map((r) => r.ms).sort((a, b) => a - b);
console.log(`Верно ${count('ok')} из ${results.length}. Не ответил ${count('НЕ ОТВЕТИЛ')}, не передал ${count('НЕ ПЕРЕДАЛ')}, не то ${count('НЕ ТО')}, сбоев ${count('СБОЙ')}.`);
console.log(`Запросов ${calls}, токенов ${tokens}; время ответа: половина до ${times[times.length >> 1]} мс, самый долгий ${times.at(-1)} мс.`);
const lines = results.map((r) => `[${r.verdict}] гл.${r.chapter} ${r.chat ? `${r.chat}: ` : ''}${r.q}\n   ${r.action} (${r.calls}, ${r.ms} мс): ${r.action === 'skip' ? '(промолчал)' : r.text ?? `${r.reason}${r.draft ? ` | черновик: ${r.draft}` : ''}`}`);
if (process.argv[3]) writeFileSync(process.argv[3], lines.join('\n'));
else console.log(lines.join('\n'));
