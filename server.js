import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);

const HISTORY_LIMIT = 50;
const MAX_MESSAGE_LENGTH = 1000;

export function createChatServer() {
  const history = [];
  const members = new Map();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 8192 });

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
      const contents = await readFile(new URL(`./public/${file}`, import.meta.url));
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
    if (client.bufferedAmount > 256 * 1024) {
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

  function handleEvent(client, event) {
    if (event?.type === 'join' && !members.has(client)) {
      const name = typeof event.name === 'string' ? event.name.trim() : '';
      if (!name || name.length > 24 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
        send(client, { type: 'error', message: 'Enter a display name of 1 to 24 characters.' });
        return;
      }
      const member = { id: randomUUID(), name };
      members.set(client, member);
      send(client, { type: 'joined', member, history });
      broadcastPresence();
      return;
    }

    const member = members.get(client);
    if (event?.type !== 'message' || !member) {
      send(client, { type: 'error', message: 'Join the room before sending messages.' });
      return;
    }

    const body = typeof event.body === 'string' ? event.body.trim() : '';
    if (!body || body.length > MAX_MESSAGE_LENGTH) {
      send(client, { type: 'error', message: 'Enter a message of 1 to 1,000 characters.' });
      return;
    }

    const message = { id: randomUUID(), member, body, time: Date.now() };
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
