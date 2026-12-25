/**
 * Realtime-хаб: номер игрока приходит и числом, и строкой (аудит 12.2026, п. 96), а потоки
 * заблокированного игрока закрываются (п. 181).
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { createRealtimeHub } from './realtime.js';

let hub;
const connect = (userId, guildId = null, userRole = 'player') => {
  const req = Object.assign(new EventEmitter(), { userRole });
  const res = Object.assign(new EventEmitter(), {
    sent: [],
    ended: false,
    writeHead() {},
    write(chunk) { this.sent.push(chunk); return true; },
    end() { this.ended = true; req.emit('close'); },
  });
  hub.attach(req, res, { userId, guildId });
  res.events = () => res.sent.map((chunk) => /^event: (.+)$/m.exec(chunk)?.[1]).filter(Boolean);
  return res;
};

afterEach(() => hub?.closeAll());

describe('realtime-хаб', () => {
  it('исключённый из гильдии (номер строкой) её чат больше не получает', () => {
    hub = createRealtimeHub();
    const kicked = connect(7, 'g1');
    const stays = connect(8, 'g1');
    hub.setUserGuild('7', null);
    hub.broadcastToGuild('g1', 'chat.message', {});
    // Последнее, что он получает, — «состав изменился»: по нему вкладка снимает усиления гильдии.
    expect(kicked.events()).toEqual(['stream.ready', 'guild.changed']);
    expect(stays.events()).toEqual(['stream.ready', 'chat.message']);
  });

  it('личное событие доходит, как бы ни был записан номер, и только адресату', () => {
    hub = createRealtimeHub();
    const mine = connect('7');
    const other = connect(77);
    hub.sendToUser('7', 'account.banned', {});
    hub.sendToUser(7, 'account.banned', {});
    expect(mine.events()).toEqual(['stream.ready', 'account.banned', 'account.banned']);
    expect(other.events()).toEqual(['stream.ready']);
    expect(hub.hasUser('7')).toBe(true);
  });

  it('disconnectUser закрывает все вкладки игрока и не трогает остальных', () => {
    hub = createRealtimeHub();
    const tabs = [connect(7), connect(7)];
    const other = connect(8);
    expect(hub.disconnectUser('7')).toBe(2);
    expect(tabs.map((t) => t.ended)).toEqual([true, true]);
    expect(other.ended).toBe(false);
    expect(hub.connectionCount).toBe(1);
  });

  it('называет сборку, которая лежит на сервере: по ней вкладка узнаёт о выкатке (bigplan 77)', () => {
    hub = createRealtimeHub();
    const res = Object.assign(new EventEmitter(), { sent: [], writeHead() {}, write(chunk) { this.sent.push(chunk); return true; }, end() {} });
    hub.attach(Object.assign(new EventEmitter(), { userRole: 'player' }), res, { userId: 1, guildId: null, entry: 'assets/index-A.js' });
    expect(JSON.parse(/^data: (.+)$/m.exec(res.sent[0])[1]).entry).toBe('assets/index-A.js');
  });

  it('право модерации сообщает только модератору и администратору', () => {
    hub = createRealtimeHub();
    const ready = (role) => JSON.parse(/^data: (.+)$/m.exec(connect(1, null, role).sent[0])[1]).canModerate;
    expect([ready('player'), ready('moderator'), ready('admin')]).toEqual([false, true, true]);
  });
});
