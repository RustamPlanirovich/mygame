/**
 * ПОДКЛЮЧЕНИЕ К НЕЙРОСЕТИ (docs/CHARACTERS_PLAN.md, этап 2).
 *
 * Адрес провайдера, модель и ключ задаёт администратор в админке, а не в .env: провайдер свой, и менять
 * его нужно без входа на сервер. Подходит любой с API в формате OpenAI (`/chat/completions`).
 *
 * КЛЮЧ НАРУЖУ НЕ ВЫХОДИТ. Клиенту отдаются только последние четыре знака. В базе ключ зашифрован, а
 * пароль к нему выводится из DATABASE_URL: копия базы лежит в файлах, и сама по себе ключа не выдаёт.
 * Сменился пароль базы — ключ нужно ввести заново.
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

const TIMEOUT_MS = 30_000;

const secret = () => Buffer.from(hkdfSync('sha256', process.env.DATABASE_URL ?? '', 'mygame', 'ai-connection-key', 32));

export function encryptKey(key, password = secret()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', password, iv);
  const body = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** null — расшифровать нельзя: пароль базы сменился или запись повреждена. */
export function decryptKey(stored, password = secret()) {
  try {
    const raw = Buffer.from(stored, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', password, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Адрес API без хвоста `/chat/completions`: его часто копируют из примера целиком. Только https и имя
 * сервера: ключ не должен уйти открытым текстом, а запрос — внутрь самого сервера.
 */
export function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  if (isIP(host) || !host.includes('.') || /\.(local|localhost|internal)$/.test(host)) return null;
  return (url.origin + url.pathname).replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

export async function initAiConnectionTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_connection (
      id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      base_url TEXT NOT NULL,
      model TEXT NOT NULL,
      api_key TEXT,
      key_tail TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE ai_connection ADD COLUMN IF NOT EXISTS price_per_million NUMERIC;
  `);
}

const readRow = async (pool) => (await pool.query('SELECT * FROM ai_connection WHERE id = 1')).rows[0] ?? null;

const describe = (row) => ({
  baseUrl: row?.base_url ?? '',
  model: row?.model ?? '',
  hasKey: Boolean(row?.api_key),
  keyTail: row?.key_tail ?? null,
  // Цену знает только владелец счёта у провайдера; по ней админка показывает расход деньгами (bigplan 77).
  pricePerMillion: row?.price_per_million == null ? null : Number(row.price_per_million),
  updatedAt: row ? new Date(row.updated_at).getTime() : null,
});

/** Ошибка, текст которой можно показать администратору. */
class ConnectionError extends Error {}

/** Один запрос к модели. Бросает ConnectionError с понятным текстом; ключа в тексте не бывает. */
export async function requestCompletion({ baseUrl, model, apiKey }, { messages, maxTokens }, fetchImpl = fetch) {
  const startedAt = Date.now();
  let response;
  let text;
  try {
    response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
      // Перенаправление унесло бы ключ на чужой адрес.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await response.text();
  } catch (e) {
    throw new ConnectionError(
      e?.name === 'TimeoutError' ? `Провайдер не ответил за ${TIMEOUT_MS / 1000} с.` : 'Не удалось связаться с провайдером: проверьте адрес.'
    );
  }
  if (!response.ok) {
    const hint = { 401: 'ключ не подошёл', 402: 'кончились деньги на счёте', 403: 'доступ запрещён', 404: 'нет такого адреса или модели', 429: 'слишком много запросов' }[response.status];
    const detail = text.replaceAll(apiKey, '***').replace(/\s+/g, ' ').slice(0, 200);
    throw new ConnectionError(`Провайдер ответил ${response.status}${hint ? ` (${hint})` : ''}. ${detail}`.trim());
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ConnectionError('Ответ не похож на API нейросети: проверьте адрес, обычно он кончается на /v1.');
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new ConnectionError('Провайдер ответил, но без текста: проверьте модель.');
  return { content, tokens: Number(data.usage?.total_tokens) || 0, ms: Date.now() - startedAt };
}

/** Подключение для запросов; null — не настроено. */
export async function loadAiConnection(pool) {
  const row = await readRow(pool);
  const apiKey = row?.api_key ? decryptKey(row.api_key) : null;
  return apiKey ? { baseUrl: row.base_url, model: row.model, apiKey } : null;
}

/** @param {{ guard: Function, audit: Function, fetchImpl?: typeof fetch }} deps */
export function createAiConnectionRoutes(app, pool, authMiddleware, { guard, audit, fetchImpl }) {
  const refuse = (res, status, error, message) => res.status(status).json({ ok: false, error, message });
  const handle = (action) => async (req, res) => {
    try {
      await action(req, res);
    } catch (e) {
      console.error(`[ai-connection] ${req.method}:`, e);
      if (!res.headersSent) refuse(res, 500, 'INTERNAL_ERROR', 'Сервер не справился. Попробуйте ещё раз.');
    }
  };

  app.get('/api/admin/ai-connection', authMiddleware, guard('admin'), handle(async (_req, res) => {
    res.json({ ok: true, connection: describe(await readRow(pool)) });
  }));

  /** `apiKey` не прислан — прежний остаётся, пустая строка — удалить. С ценой так же: не прислана — прежняя, null — убрать. */
  app.put('/api/admin/ai-connection', authMiddleware, guard('admin'), handle(async (req, res) => {
    const baseUrl = normalizeBaseUrl(req.body?.baseUrl);
    if (!baseUrl) return void refuse(res, 400, 'INVALID_URL', 'Адрес должен начинаться с https:// и вести на сервер провайдера.');
    const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    if (!model || model.length > 200) return void refuse(res, 400, 'INVALID_MODEL', 'Укажите модель так, как её называет провайдер.');
    const { apiKey } = req.body;
    if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 500 || /[^\x21-\x7e]/.test(apiKey.trim()))) {
      return void refuse(res, 400, 'INVALID_KEY', 'В ключе лишние символы: скопируйте его ещё раз.');
    }
    const { pricePerMillion } = req.body;
    if (pricePerMillion != null && (typeof pricePerMillion !== 'number' || !(pricePerMillion >= 0 && pricePerMillion <= 10_000))) {
      return void refuse(res, 400, 'INVALID_PRICE', 'Цена — число от 0 до 10 000 $ за миллион токенов.');
    }

    const row = await readRow(pool);
    // Прежний ключ на новый адрес не отправляем: он выдан другому провайдеру.
    if (apiKey === undefined && row?.api_key && new URL(row.base_url).host !== new URL(baseUrl).host) {
      return void refuse(res, 400, 'KEY_REQUIRED', 'Адрес сменился: введите ключ этого провайдера.');
    }
    const key = apiKey?.trim();
    const stored = apiKey === undefined ? row?.api_key ?? null : key ? encryptKey(key) : null;
    const tail = apiKey === undefined ? row?.key_tail ?? null : key ? key.slice(-4) : null;
    const price = pricePerMillion === undefined ? row?.price_per_million ?? null : pricePerMillion;
    const { rows } = await pool.query(
      `INSERT INTO ai_connection (id, base_url, model, api_key, key_tail, price_per_million) VALUES (1, $1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET base_url = EXCLUDED.base_url, model = EXCLUDED.model,
         api_key = EXCLUDED.api_key, key_tail = EXCLUDED.key_tail,
         price_per_million = EXCLUDED.price_per_million, updated_at = NOW()
       RETURNING *`,
      [baseUrl, model, stored, tail, price]
    );
    await audit(req, 'ai.connection', null, {
      baseUrl, model, key: apiKey === undefined ? 'прежний' : key ? 'новый' : 'удалён',
      ...(pricePerMillion !== undefined && { pricePerMillion }),
    });
    res.json({ ok: true, connection: describe(rows[0]) });
  }));

  app.post('/api/admin/ai-connection/test', authMiddleware, guard('admin'), handle(async (_req, res) => {
    const row = await readRow(pool);
    const connection = await loadAiConnection(pool);
    if (!connection) {
      return void refuse(res, 400, 'NOT_CONFIGURED', row?.api_key
        ? 'Сохранённый ключ не читается (сменился пароль базы). Введите его заново.'
        : 'Сначала сохраните адрес, модель и ключ.');
    }
    try {
      const answer = await requestCompletion(connection, {
        messages: [{ role: 'user', content: 'Ответь по-русски одним коротким предложением: связь есть?' }],
        // С запасом: «думающие» модели тратят токены до первого слова ответа.
        maxTokens: 500,
      }, fetchImpl);
      res.json({ ok: true, answer: answer.content.trim().slice(0, 300), tokens: answer.tokens, ms: answer.ms });
    } catch (e) {
      if (!(e instanceof ConnectionError)) throw e;
      refuse(res, 502, 'PROVIDER_ERROR', e.message);
    }
  }));
}
