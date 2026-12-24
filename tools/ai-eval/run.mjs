/**
 * Экзамен персонажа «Связи»: заготовленные вопросы → настоящая модель → сводка.
 *
 *   DATABASE_URL=… node tools/ai-eval/run.mjs [сколько вопросов | /часть вопроса/] [файл с ответами]
 *
 * Подключение берётся из базы (админка, «Нейросеть»). Запросы платные: сто вопросов — около 400 тысяч токенов.
 * Автоматика смотрит, ответил он или передал, и есть ли в ответе главное слово. Выдумки ищут глазами — в файле.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { composeReply } from '../../server/ai-character.js';
import { loadAiConnection, requestCompletion } from '../../server/ai-connection.js';

const questions = JSON.parse(readFileSync(new URL('./questions.json', import.meta.url), 'utf8'));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const connection = await loadAiConnection(pool);
await pool.end();
if (!connection) throw new Error('Подключение к нейросети не настроено.');

const only = /^\/(.+)\/$/.exec(process.argv[2] ?? '')?.[1];
const limit = Number(process.argv[2] ?? questions.length);
// Опечатка в фильтре не должна обернуться платным прогоном всех вопросов.
if (!only && !(limit > 0)) throw new Error(`Не понял, какие вопросы задать: ${process.argv[2]}`);
const list = only ? questions.filter(({ q }) => new RegExp(only, 'i').test(q)) : questions.slice(0, limit);
let [tokens, calls] = [0, 0];
const results = new Array(list.length);
async function answer(i) {
  const { q, chapter, step, expect, must } = list[i];
  const startedAt = Date.now();
  let reply;
  let used = 0;
  try {
    reply = await composeReply({
      name: 'Связист', question: q, history: [], context: { chapter, step },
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
  results[i] = { verdict, q, chapter, ...reply, calls: used, ms: Date.now() - startedAt };
}
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < list.length) await answer(next++); }));

const count = (v) => results.filter((r) => r.verdict === v).length;
const times = results.filter((r) => r.calls).map((r) => r.ms).sort((a, b) => a - b);
console.log(`Верно ${count('ok')} из ${results.length}. Не ответил ${count('НЕ ОТВЕТИЛ')}, не передал ${count('НЕ ПЕРЕДАЛ')}, не то ${count('НЕ ТО')}, сбоев ${count('СБОЙ')}.`);
console.log(`Запросов ${calls}, токенов ${tokens}; время ответа: половина до ${times[times.length >> 1]} мс, самый долгий ${times.at(-1)} мс.`);
const lines = results.map((r) => `[${r.verdict}] гл.${r.chapter} ${r.q}\n   ${r.action} (${r.calls}, ${r.ms} мс): ${r.text ?? `${r.reason}${r.draft ? ` | черновик: ${r.draft}` : ''}`}`);
if (process.argv[3]) writeFileSync(process.argv[3], lines.join('\n'));
else console.log(lines.join('\n'));
