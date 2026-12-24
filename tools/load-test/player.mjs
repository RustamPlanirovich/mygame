/**
 * Один виртуальный игрок. Что и как часто он шлёт, снято с настоящего клиента в браузере: вход, затем автосейв раз
 * в 30 секунд, поток событий, курсы акций раз в минуту и запросы того экрана, который открыт.
 *
 * Активнее живого игрока он нарочно: экраны меняет каждые 6–18 секунд, треть времени торгует и пишет.
 */
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gzip = promisify(zlib.gzip);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const between = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Меньшее настоящий клиент не сжимает (src/features/saveTransport.ts). */
const GZIP_FROM = 64 * 1024;
const AUTOSAVE_MS = 30_000;
/** Те же паузы, что у вкладки (reconnectDelay в src/utils/serverStream.ts): перезапуск рвёт потоки у всех сразу. */
const reconnectDelay = (attempt) => [1_000, 2_000, 5_000, 10_000, 30_000, 60_000][Math.min(attempt, 5)] + Math.random() * 3_000;
export const RESOURCES = { ore: 2, ice: 3, carbon: 5, steel: 12 };
/** Кредиты в сейфе биржи (VAULT_CREDITS в server/market-vault.js): тот модуль без подключения к базе не загрузить. */
export const CREDITS = '__credits__';

/** Номера в адресе убираем: иначе у каждого игрока получился бы свой маршрут. */
const routeName = (method, path) => `${method} ${path.split('?')[0]
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/(ore|ice|carbon|steel)(?=\/|$)/, '/:resource')}`;

/**
 * @param {{ index: number, email: string, password: string, address: string, saveJson: string, guildId: string | null }} who
 * @param {{ base: string, record: Function, until: () => number, assets: string[] }} world
 */
export function createPlayer(who, world) {
  /** Что сервер подтвердил: в конце всё это обязано найтись в базе. */
  const acked = { mark: 0, sentMark: 0, chat: [], orders: [], vaultOps: [], deposits: 0, trades: 0 };
  /** Поток: что и когда получено, и в какие промежутки он был открыт. */
  const heard = new Map();
  const streamOpen = [];
  let token = null;
  let userId = null;
  let slotId = null;
  let save = null;
  let vaultSeq = 0;
  const writerId = randomUUID();
  const playing = () => Date.now() < world.until();
  /** Игра кончилась — ждать дальше незачем. */
  const pause = (ms) => sleep(Math.max(0, Math.min(ms, world.until() - Date.now())));

  async function call(method, path, body, { raw, headers = {} } = {}) {
    const started = performance.now();
    let status = 0;
    let reply = null;
    try {
      const response = await fetch(world.base + path, {
        method,
        headers: {
          'X-Forwarded-For': who.address, 'Accept-Encoding': 'gzip, br',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers,
        },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        signal: AbortSignal.timeout(60_000),
      });
      const text = await response.text();
      status = response.status;
      if (/json/.test(response.headers.get('content-type') ?? '')) reply = JSON.parse(text);
    } catch (e) {
      reply = { error: e.cause?.code ?? e.name };
    }
    world.record(routeName(method, path), performance.now() - started, status, reply?.error);
    return { status, body: reply };
  }
  const get = (path) => call('GET', path);
  const together = (...paths) => Promise.all(paths.map(get));

  async function login() {
    const { status, body } = await call('POST', '/api/auth/login', { email: who.email, password: who.password });
    if (status !== 200) return false;
    token = body.token;
    userId = body.user.id;
    slotId = body.user.current_slot_id;
    return true;
  }

  /** Вход в игру: страница с файлами сборки, затем пачка запросов, которой клиент встречает игрока. */
  async function enter({ page = true } = {}) {
    if (page) {
      await get('/');
      await together(...world.assets);
    }
    if (!token && !(await login())) return false;
    await get('/api/auth/session');
    const [loaded] = await together(`/api/saves/latest/manual?slotId=${slotId}`, '/api/plans', '/api/guilds/my', '/api/settings', '/api/tiles/visuals');
    if (loaded.status !== 200) return false;
    save = { id: loaded.body.working.saveId, revision: loaded.body.working.revision };
    vaultSeq = loaded.body.vaultSeq;
    await Promise.all([
      call('PUT', '/api/preferences/current-save', { currentSaveId: save.id }),
      call('POST', '/api/offline-trading/calculate', { slotId }),
      ...['/api/contact', '/api/announcements', '/api/preferences/pinned-resources', `/api/plans?slotId=${slotId}`,
        '/api/grants/pending', `/api/market/vault/pending?slotId=${slotId}`].map(get),
    ]);
    return true;
  }

  /** Что вкладка перечитывает после обрыва (catchUpAfterReconnect в src/hooks/useServerStream.ts). */
  const catchUp = () => together('/api/chat/global', ...(who.guildId ? [`/api/guilds/${who.guildId}/chat`] : []), '/api/guilds/my',
    `/api/grants/pending?slotId=${slotId}`, '/api/announcements', '/api/tiles/visuals', '/api/contact');

  /** Поток событий с переподключением, как в src/utils/serverStream.ts. */
  async function listen() {
    let attempt = 0;
    while (playing()) {
      const period = { from: Infinity, to: Infinity };
      try {
        const response = await fetch(`${world.base}/api/stream`, {
          headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': who.address, 'Accept-Encoding': 'gzip, br' },
          signal: world.closing,
        });
        if (response.status !== 200) throw new Error(String(response.status));
        period.from = Date.now();
        if (streamOpen.push(period) > 1) catchUp();
        attempt = 0;
        let rest = '';
        const decoder = new TextDecoder();
        for await (const chunk of response.body) {
          const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n\n');
          rest = parts.pop();
          for (const part of parts) {
            if (!part.startsWith('event: chat.message')) continue;
            const { id, guildId } = JSON.parse(part.slice(part.indexOf('data: ') + 6));
            heard.set(`${guildId ?? 'global'}:${id}`, Date.now());
          }
        }
      } catch { /* обрыв — обычное дело, переподключаемся */ }
      period.to = Date.now();
      if (!playing()) return;
      await pause(reconnectDelay(attempt));
      attempt += 1;
    }
  }

  /** Автосейв; каждый второй несёт взнос в сейф биржи — одной транзакцией с партией. */
  async function autosave() {
    const mark = acked.sentMark + 1;
    acked.sentMark = mark;
    const op = mark % 2 === 0 ? { id: randomUUID(), kind: 'deposit', resource: CREDITS, amount: '10' } : null;
    const head = JSON.stringify({ saveType: 'auto', slotId, saveId: save.id, baseRevision: save.revision, writerId, vaultSeq, ...(op && { vaultOp: op }) });
    const json = `${head.slice(0, -1)},"data":{"loadMark":${mark},${who.saveJson.slice(1)}}`;
    const packed = json.length >= GZIP_FROM;
    const { status, body } = await call('PUT', '/api/saves', null, {
      raw: packed ? await gzip(json) : json, headers: packed ? { 'Content-Encoding': 'gzip' } : {},
    });
    if (status === 200) {
      save = { id: body.save.id, revision: body.save.revision };
      vaultSeq = body.vaultSeq;
      acked.mark = mark;
      if (op) acked.vaultOps.push(op.id);
      return;
    }
    // Ответ потерялся или отказ: спрашиваем, на чём остановился сервер, как это делает игра.
    const working = (await get(`/api/saves/working?slotId=${slotId}`)).body?.working;
    if (working) {
      save = { id: working.saveId, revision: working.revision };
      vaultSeq = working.vaultSeq;
    }
  }

  async function say() {
    const guild = who.guildId && Math.random() < 0.5;
    const { status, body } = await call('POST', guild ? `/api/guilds/${who.guildId}/chat` : '/api/chat/global', {
      message: `Проверка связи ${who.index}, ${Math.random().toString(36).slice(2, 8)}`, chapter: 3,
    });
    if (status === 200) acked.chat.push({ key: `${guild ? who.guildId : 'global'}:${body.message.id}`, id: body.message.id, guildId: guild ? who.guildId : null, at: Date.now() });
  }

  async function trade() {
    const resource = pick(Object.keys(RESOURCES));
    const { status, body } = await call('POST', '/api/market/orders', {
      type: pick(['buy', 'sell']), resource, quantity: String(Math.round(between(10, 60))),
      pricePerUnit: (RESOURCES[resource] * between(0.85, 1.15)).toFixed(2),
    });
    if (status === 200) {
      acked.orders.push(body.order.id);
      acked.trades += body.executedTrades.length;
    }
    await together(`/api/market/orderbook/${resource}`, '/api/market/my-orders', '/api/market/vault');
    if (acked.orders.length > 0 && Math.random() < 0.3) await call('DELETE', `/api/market/orders/${pick(acked.orders)}`);
  }

  const screens = [
    [30, async () => { // биржа
      await together('/api/market/vault', '/api/market/prices', '/api/guilds/my', `/api/traders/${userId}`);
      await sleep(between(500, 2500));
      await trade();
      if (Math.random() < 0.5) { await sleep(between(2500, 5000)); await trade(); }
    }],
    [6, () => together('/api/market/vault', `/api/market/vault/pending?slotId=${slotId}`)],
    [6, () => together('/api/market/offers', '/api/market/offers/mine')],
    [6, () => get('/api/market/history?limit=50&offset=0')],
    [8, () => together(`/api/market/prices/${pick(Object.keys(RESOURCES))}/history?hours=24`, '/api/market/prices')],
    [4, () => get('/api/traders/leaderboard?limit=50&offset=0&sortBy=volume')],
    [10, async () => { // гильдия
      await together('/api/guilds/my', '/api/guilds?limit=50&offset=0');
      if (!who.guildId) return;
      await get(`/api/guilds/${who.guildId}/chat`);
      const amount = Math.round(between(1, 50));
      const { status } = await call('POST', `/api/guilds/${who.guildId}/treasury/deposit`, { amount: String(amount) });
      if (status === 200) acked.deposits += amount;
    }],
    [18, async () => { // чат
      await together('/api/guilds/my', '/api/chat/global');
      await sleep(between(500, 3000));
      await say();
    }],
    [8, () => together('/api/p2p/offers', '/api/p2p/my/offers', '/api/p2p/my/loans-as-lender', '/api/p2p/my/loans-as-borrower',
      '/api/p2p/my/profile', '/api/p2p/stats', '/api/p2p/requests', '/api/market/vault')],
    [4, () => get(`/api/plans?slotId=${slotId}`)],
  ];
  const openScreen = () => {
    let roll = Math.random() * screens.reduce((sum, [weight]) => sum + weight, 0);
    return screens.find(([weight]) => (roll -= weight) < 0)[1]();
  };

  /** Повторять, пока идёт игра. Первая задержка случайная: иначе сто автосейвов приходили бы в одну секунду. */
  async function every(ms, action) {
    await pause(Math.random() * ms);
    while (playing()) {
      const next = Date.now() + ms;
      await action();
      await pause(next - Date.now());
    }
  }

  async function play() {
    while (playing() && !(await enter())) { token = null; await pause(between(1000, 3000)); }
    if (!playing()) return;
    const stream = listen();
    await Promise.all([
      every(AUTOSAVE_MS, autosave),
      every(60_000, () => get('/api/market/stock-prices')),
      every(120_000, () => Promise.all([
        call('POST', '/api/offline-trading/heartbeat', { slotId }),
        call('POST', '/api/offline-trading/save-state', { slotId, autotraderEnabled: false, riskTolerance: 0.5, portfolio: [], balance: '0' }),
      ])),
      (async () => { while (playing()) { await pause(between(6000, 18_000)); if (playing()) await openScreen(); } })(),
    ]);
    // Последний автосейв перед выходом, как beforeunload.
    await autosave();
    await stream;
  }

  return { who, play, acked, heard, streamOpen, get userId() { return userId; }, get slotId() { return slotId; } };
}
