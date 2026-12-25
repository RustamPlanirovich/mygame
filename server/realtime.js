/**
 * REALTIME-КАНАЛ: ОДИН SSE-ПОТОК НА ИГРОКА (bigplan.md, пункт 24)
 *
 * До этого у проекта не было ни WebSocket, ни SSE — вообще ни одного упоминания. Из-за этого
 * три пункта плана были нереализуемы иначе, чем опросом: общий чат (12), чат гильдии (13) и
 * всплывающее сообщение о новом заказе на бирже (17). Каждый из них своим `setInterval` — это
 * N запросов в секунду на игрока при том, что данные меняются редко.
 *
 * ПОЧЕМУ SSE, А НЕ WEBSOCKET
 * Весь трафик здесь односторонний: сервер сообщает клиенту о событиях, а клиент отвечает
 * обычными POST-запросами, которые и так есть. SSE — это простой HTTP-ответ, он не требует
 * отдельного протокола, переживает reverse proxy без настройки Upgrade и авторизуется тем же
 * `authMiddleware`, что и остальные ручки. WebSocket дал бы дуплекс, который тут не нужен,
 * и вторую систему авторизации.
 *
 * ПОЧЕМУ ТОКЕН НЕ В URL
 * Браузерный EventSource не умеет ставить заголовки, поэтому «обычный» способ — `?token=...`.
 * Мы так не делаем: токен попал бы в access-логи nginx, в Referer и в историю. Клиент читает
 * поток через fetch + ReadableStream (см. utils/serverStream.ts) и передаёт токен в
 * `Authorization`, как все остальные запросы.
 *
 * ГРАНИЦЫ ОТВЕТСТВЕННОСТИ
 * Хаб ничего не хранит и ничего не гарантирует: пропущенные во время разрыва события НЕ
 * досылаются. Это осознанно — чат и тосты о заказах имеют смысл только «сейчас», а история
 * чата подтягивается обычным GET при открытии панели. Всё, что должно выживать, живёт в БД.
 */

/** Сколько секунд между heartbeat-комментариями. */
const HEARTBEAT_SECONDS = 25;

/**
 * Максимум одновременных подключений на одного игрока.
 * Несколько вкладок — норма, но открытые пачками они держат по соединению каждая.
 */
const MAX_CONNECTIONS_PER_USER = 4;

export function createRealtimeHub() {
  /** @type {Set<{userId:number, guildId:string|null, res:import('express').Response}>} */
  const clients = new Set();

  /*
   * Номер игрока приходит в хаб из двух источников: из сессии — числом, из тела запроса —
   * строкой. Сравнение `===` их не совмещало, и исключённый из гильдии (kick передаёт
   * targetPlayerId из JSON) продолжал получать её чат (аудит 12.2026, п. 96). Приводим к
   * числу здесь, а не в каждом вызове: следующий вызывающий об этом не вспомнит.
   */
  const samePlayer = (client, userId) => client.userId === Number(userId);

  function countFor(userId) {
    let n = 0;
    for (const c of clients) if (samePlayer(c, userId)) n++;
    return n;
  }

  /** Отправить одному клиенту. Ошибку записи трактуем как разрыв. */
  function write(client, event, payload) {
    try {
      client.res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      return true;
    } catch {
      clients.delete(client);
      return false;
    }
  }

  return {
    /** Сколько сейчас живых подключений (для /api/health и админки). */
    get connectionCount() {
      return clients.size;
    },

    /** Кто сейчас на связи (по одному разу на игрока) — для диагностики рассылок. */
    connectedUserIds() {
      return [...new Set([...clients].map((c) => c.userId))];
    },

    /**
     * Разослать событие всем подключённым.
     * @param {(client: {userId:number, guildId:string|null}) => boolean} [filter]
     *        Кому отправлять. По умолчанию — всем.
     * @returns {number} скольким соединениям событие реально ушло.
     *
     * Счётчик возвращается не для красоты: рассылка — самая незаметная часть системы.
     * Условие статуса ордера было сломано так, что событие не уходило НИ РАЗУ, и это
     * никак не проявлялось. Вызывающий код логирует это число (см. market.js).
     */
    broadcast(event, payload, filter) {
      let sent = 0;
      for (const client of [...clients]) {
        if (filter && !filter(client)) continue;
        if (write(client, event, payload)) sent++;
      }
      return sent;
    },

    /** Разослать только участникам гильдии. */
    broadcastToGuild(guildId, event, payload) {
      if (!guildId) return;
      this.broadcast(event, payload, (c) => c.guildId === guildId);
    },

    /** Отправить конкретному игроку (все его вкладки). */
    sendToUser(userId, event, payload) {
      this.broadcast(event, payload, (c) => samePlayer(c, userId));
    },

    /**
     * Подключён ли игрок прямо сейчас.
     *
     * Нужно админке (bigplan.md, пункт 9): выдачу ресурсов онлайн-игроку можно применить
     * безопасно ТОЛЬКО если ему есть куда её дослать. Иначе его автосохранение перезапишет
     * патч в БД, и выдача исчезнет.
     */
    hasUser(userId) {
      return countFor(userId) > 0;
    },

    /**
     * Запомнить/обновить гильдию игрока, чтобы фильтр по гильдии работал без запроса в БД
     * на каждое сообщение. Вызывается при входе в гильдию и выходе из неё.
     */
    setUserGuild(userId, guildId) {
      for (const client of [...clients]) {
        if (!samePlayer(client, userId)) continue;
        client.guildId = guildId ?? null;
        // Усиления гильдии живут на сервере: исключённый узнаёт об этом сразу, а не после перезагрузки.
        write(client, 'guild.changed', {});
      }
    },

    /**
     * Закрыть потоки игрока: блокировка, выход со всех устройств, удаление аккаунта.
     *
     * Поток проверяет сессию один раз, при подключении. Без закрытия заблокированный игрок
     * продолжал получать чат и заявки, пока сам не закроет вкладку (аудит 12.2026, п. 181).
     * @returns {number} сколько соединений закрыто.
     */
    disconnectUser(userId) {
      let closed = 0;
      for (const client of [...clients]) {
        if (!samePlayer(client, userId)) continue;
        clients.delete(client);
        closed++;
        try {
          client.res.end();
        } catch {
          /* соединение уже мертво */
        }
      }
      return closed;
    },

    /** Подключить ответ Express как SSE-поток. */
    attach(req, res, { userId, guildId, entry = null }) {
      if (countFor(userId) >= MAX_CONNECTIONS_PER_USER) {
        res.status(429).json({ ok: false, error: 'TOO_MANY_STREAMS' });
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // nginx по умолчанию буферизует ответ, и события копились бы до закрытия потока.
        'X-Accel-Buffering': 'no',
      });

      const client = { userId: Number(userId), guildId: guildId ?? null, res };
      clients.add(client);

      // Сразу подтверждаем подключение: клиенту нужно знать, что канал живой, а не «висит».
      // canModerate — показывать ли в чате кнопку удаления; само право проверяет ручка админки.
      const canModerate = req.userRole === 'admin' || req.userRole === 'moderator';
      write(client, 'stream.ready', { at: Date.now(), canModerate, entry });

      /*
       * Heartbeat как SSE-комментарий (строка, начинающаяся с ':'). Нужен по двум причинам:
       * прокси рвут «молчащие» соединения по таймауту, и разрыв иначе обнаружился бы только
       * при следующем событии — то есть, возможно, никогда.
       */
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
          clients.delete(client);
        }
      }, HEARTBEAT_SECONDS * 1000);

      const cleanup = () => {
        clearInterval(heartbeat);
        clients.delete(client);
      };

      req.on('close', cleanup);
      req.on('error', cleanup);
      res.on('error', cleanup);
    },

    /** Закрыть все соединения (graceful shutdown). */
    closeAll() {
      for (const client of [...clients]) {
        try {
          client.res.end();
        } catch {
          /* соединение уже мертво */
        }
      }
      clients.clear();
    },
  };
}

/**
 * Единственный экземпляр на процесс.
 *
 * ВАЖНОЕ ОГРАНИЧЕНИЕ: хаб живёт в памяти процесса, поэтому при запуске в кластере (несколько
 * инстансов PM2) игроки на разных инстансах не увидят события друг друга. Сейчас
 * ecosystem.config.cjs держит instances: 1, так что это верно; при переходе на кластер понадобится
 * общая шина (Postgres LISTEN/NOTIFY или Redis pub/sub) — точка расширения ровно одна, этот файл.
 */
export const realtimeHub = createRealtimeHub();
