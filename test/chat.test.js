import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createChatServer } from '../server.js';

async function openRoom(t) {
  const server = createChatServer();
  const clients = new Set();
  t.after(async () => {
    for (const client of clients) {
      if (client.readyState === WebSocket.CLOSED) continue;
      const closed = once(client, 'close');
      client.terminate();
      await closed;
    }
    await new Promise((resolve) => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;

  return {
    url: `http://${host}`,
    async connect() {
      const client = new WebSocket(`ws://${host}/chat`, { origin: `http://${host}` });
      clients.add(client);
      const events = on(client, 'message', { close: ['close'] });
      await once(client, 'open');
      return {
        send(data) { client.send(JSON.stringify(data)); },
        async receive(type) {
          const { value } = await events.next();
          assert.ok(value, `Expected ${type} before the connection closed`);
          const event = JSON.parse(value[0].toString());
          assert.equal(event.type, type);
          return event;
        },
        async close() {
          const closed = once(client, 'close');
          client.close();
          await closed;
        },
      };
    },
  };
}

test('shares messages, presence, and recent history across independent connections', { timeout: 5000 }, async (t) => {
  const room = await openRoom(t);
  const response = await fetch(room.url);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Join the room/);

  const maya = await room.connect();
  maya.send({ type: 'join', name: 'Maya' });
  const firstJoin = await maya.receive('joined');
  assert.deepEqual(firstJoin.history, []);
  assert.deepEqual((await maya.receive('presence')).members, [firstJoin.member]);

  const theo = await room.connect();
  theo.send({ type: 'join', name: 'Theo' });
  const secondJoin = await theo.receive('joined');
  assert.deepEqual((await theo.receive('presence')).members, [firstJoin.member, secondJoin.member]);
  assert.deepEqual((await maya.receive('presence')).members, [firstJoin.member, secondJoin.member]);

  maya.send({ type: 'message', body: 'Hello, Theo!' });
  const greeting = await maya.receive('message');
  assert.equal(greeting.message.body, 'Hello, Theo!');
  assert.deepEqual(greeting.message.member, firstJoin.member);
  assert.deepEqual(await theo.receive('message'), greeting);

  theo.send({ type: 'message', body: 'Hey, Maya!' });
  const reply = await maya.receive('message');
  assert.equal(reply.message.body, 'Hey, Maya!');
  assert.deepEqual(await theo.receive('message'), reply);

  await theo.close();
  assert.deepEqual((await maya.receive('presence')).members, [firstJoin.member]);

  const robin = await room.connect();
  robin.send({ type: 'join', name: 'Robin' });
  assert.deepEqual((await robin.receive('joined')).history, [greeting.message, reply.message]);
});

test('validates chat events before they enter the room', { timeout: 5000 }, async (t) => {
  const room = await openRoom(t);
  const client = await room.connect();
  client.send({ type: 'message', body: 'Hello' });
  await client.receive('error');

  client.send({ type: 'join', name: '  ' });
  await client.receive('error');
  client.send({ type: 'join', name: 'Maya' });
  await client.receive('joined');
  await client.receive('presence');

  client.send({ type: 'message', body: '  ' });
  await client.receive('error');
  client.send({ type: 'message', body: 'a'.repeat(1001) });
  await client.receive('error');
  client.send({ type: 'message', body: 'A valid message' });
  assert.equal((await client.receive('message')).message.body, 'A valid message');
});
