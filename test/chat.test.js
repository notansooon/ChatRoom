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
  assert.match(await response.text(), /<div id="root"><\/div>/);
  const app = await fetch(`${room.url}/app.js`);
  assert.equal(app.status, 200);
  assert.match(app.headers.get('content-type'), /javascript/);
  await app.arrayBuffer();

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

test('shares files, preserves concurrent drafts, and attaches line references', { timeout: 5000 }, async (t) => {
  const room = await openRoom(t);
  const maya = await room.connect();
  const theo = await room.connect();
  maya.send({ type: 'file:import', files: [{ name: 'logic.js', text: '' }] });
  await maya.receive('error');

  maya.send({ type: 'join', name: 'Maya' });
  const { workspace } = await maya.receive('joined');
  assert.ok(workspace.files.some((file) => file.name === 'checkout.js'));
  await maya.receive('presence');
  theo.send({ type: 'join', name: 'Theo' });
  assert.deepEqual((await theo.receive('joined')).workspace, workspace);
  await maya.receive('presence');
  await theo.receive('presence');

  const file = { name: 'logic.js', text: 'const answer = 41;\n' };
  maya.send({ type: 'file:import', files: [file, { ...file, name: '../rejected.js' }] });
  await maya.receive('workspace:error');
  maya.send({ type: 'file:import', files: [file] });
  const imported = await maya.receive('file:imported');
  assert.deepEqual(imported.files, [{ ...file, version: 0 }]);
  assert.deepEqual(await theo.receive('file:imported'), imported);

  const newerText = 'const answer = 42;\n';
  maya.send({ type: 'file:edit', name: file.name, text: newerText, version: 0 });
  const changed = await maya.receive('file:updated');
  assert.deepEqual(changed.file, { ...file, text: newerText, version: 1 });
  assert.deepEqual(await theo.receive('file:updated'), changed);
  theo.send({ type: 'file:edit', name: file.name, text: 'const answer = 43;\n', version: 0 });
  assert.deepEqual((await theo.receive('file:conflict')).file, changed.file);

  const reference = { file: file.name, line: 1 };
  theo.send({ type: 'message', body: 'This is the fix.', reference });
  const message = await maya.receive('message');
  assert.deepEqual(message.message.reference, reference);
  assert.deepEqual(await theo.receive('message'), message);

  const robin = await room.connect();
  robin.send({ type: 'join', name: 'Robin' });
  const lateJoin = await robin.receive('joined');
  assert.deepEqual(lateJoin.workspace.files.find((entry) => entry.name === file.name), changed.file);
  assert.deepEqual(lateJoin.history, [message.message]);
});
