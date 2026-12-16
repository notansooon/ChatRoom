import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { FILE_LIMIT, starterFiles, validCode, validFileName } from './room-files.js';

const assets = new Map([
  ['/', ['./public/index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['./dist/app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['./public/styles.css', 'text/css; charset=utf-8']],
]);

const HISTORY_LIMIT = 50;
const MAX_MESSAGE_LENGTH = 1000;

export function createChatServer({ recentMessages = [] } = {}) {
  const history = recentMessages.slice(-HISTORY_LIMIT);
  const members = new Map();
  const workspaceId = randomUUID();
  const files = new Map(starterFiles.map((file) => [file.name, file]));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

  const server = createServer(async (request, response) => {
    const asset = assets.get(request.url.split('?')[0]);
    if (!asset) {
      response.writeHead(404).end('Not found');
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    try {
      const [file, contentType] = asset;
      const contents = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : contents);
    } catch {
      response.writeHead(500).end('Unable to load the chat room');
    }
  });

  server.on('upgrade', (request, socket, head) => {
    const origin = request.headers.origin;
    const host = request.headers.host;
    if (request.url !== '/chat' || (origin && origin !== `http://${host}` && origin !== `https://${host}`)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }

    sockets.handleUpgrade(request, socket, head, (client) => {
      sockets.emit('connection', client);
    });
  });

  function send(client, event) {
    if (client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > 4 * 1024 * 1024) {
      client.terminate();
      return;
    }
    client.send(JSON.stringify(event));
  }

  function broadcast(event) {
    for (const client of members.keys()) send(client, event);
  }

  function broadcastPresence() {
    broadcast({ type: 'presence', members: [...members.values()] });
  }

  function importFiles(client, incoming) {
    const names = new Set(files.keys());
    if (!Array.isArray(incoming) || incoming.length < 1 || incoming.length + names.size > FILE_LIMIT) {
      send(client, { type: 'workspace:error', message: `The room can hold up to ${FILE_LIMIT} files.` });
      return;
    }
    for (const file of incoming) {
      if (!validFileName(file?.name) || !validCode(file?.text)) {
        send(client, { type: 'workspace:error', message: 'Choose UTF-8 text files up to 32 KB each.' });
        return;
      }
      if (names.has(file.name)) {
        send(client, { type: 'workspace:error', message: `${file.name} is already in the room.` });
        return;
      }
      names.add(file.name);
    }
    const added = incoming.map(({ name, text }) => ({ name, text: text.replace(/\r\n?/g, '\n'), version: 0 }));
    for (const file of added) files.set(file.name, file);
    broadcast({ type: 'file:imported', files: added, memberId: members.get(client).id });
  }

  function editFile(client, event, member) {
    const file = files.get(event.name);
    if (!file || !validCode(event.text)) {
      send(client, { type: 'workspace:error', name: event.name, message: 'Edits must be text and fit within 32 KB.' });
      return;
    }
    if (event.version !== file.version) {
      send(client, { type: 'file:conflict', file });
      return;
    }
    const updated = { ...file, text: event.text.replace(/\r\n?/g, '\n'), version: file.version + 1 };
    files.set(file.name, updated);
    broadcast({ type: 'file:updated', file: updated, memberId: member.id, memberName: member.name });
  }

  function handleEvent(client, event) {
    if (event?.type === 'join' && !members.has(client)) {
      const name = typeof event.name === 'string' ? event.name.trim() : '';
      if (!name || name.length > 24 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
        send(client, { type: 'error', message: 'Enter a display name of 1 to 24 characters.' });
        return;
      }
      const member = { id: randomUUID(), name };
      members.set(client, member);
      send(client, { type: 'joined', member, history, workspace: { id: workspaceId, files: [...files.values()] } });
      broadcastPresence();
      return;
    }

    const member = members.get(client);
    if (!member) {
      send(client, { type: 'error', message: 'Join the room before sending messages.' });
      return;
    }

    if (event.type === 'file:import') return importFiles(client, event.files);
    if (event.type === 'file:edit') return editFile(client, event, member);
    if (event.type !== 'message') {
      send(client, { type: 'error', message: 'Invalid chat event.' });
      return;
    }

    const body = typeof event.body === 'string' ? event.body.trim() : '';
    if (!body || body.length > MAX_MESSAGE_LENGTH) {
      send(client, { type: 'error', message: 'Enter a message of 1 to 1,000 characters.' });
      return;
    }

    const message = { id: randomUUID(), member, body, time: Date.now() };
    if (event.reference != null) {
      const { file, line } = event.reference;
      if (!files.has(file) || !Number.isInteger(line) || line < 1 || line > 32769) {
        send(client, { type: 'error', message: 'Choose a line from a shared file.' });
        return;
      }
      message.reference = { file, line };
    }
    history.push(message);
    if (history.length > HISTORY_LIMIT) history.shift();
    broadcast({ type: 'message', message });
  }

  sockets.on('connection', (client) => {
    client.alive = true;
    client.on('error', () => client.terminate());
    client.on('pong', () => { client.alive = true; });
    client.on('close', () => {
      if (members.delete(client)) broadcastPresence();
    });
    client.on('message', (data, isBinary) => {
      let event;
      try {
        if (!isBinary) event = JSON.parse(data.toString());
      } catch {
        // Invalid JSON receives the same response as an unsupported frame.
      }
      if (!event || typeof event !== 'object' || Array.isArray(event)) {
        send(client, { type: 'error', message: 'Invalid chat event.' });
        return;
      }
      handleEvent(client, event);
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (!client.alive) {
        client.terminate();
        continue;
      }
      if (client.readyState === WebSocket.OPEN) {
        client.alive = false;
        client.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createChatServer();
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => {
    const address = host.includes(':') ? `[${host}]` : host;
    console.log(`Common Room is running at http://${address}:${server.address().port}`);
  });
}
