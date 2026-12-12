# Common Room

A single-room chat app built with the browser WebSocket API, Node.js, and `ws`. Join with a display name to exchange messages and see who else is in the room.

## Run locally

With Node.js 22 or later:

```sh
npm ci
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in two tabs, join with a different display name in each, and send a message from either tab. Both tabs show the message and update their member lists when someone joins or leaves.

The server binds to loopback by default. Set `HOST` and `PORT` to override the bind address and port.

## How it works

The Node server serves the UI and accepts WebSocket upgrades on `/chat`. Each connection joins with a display name. The server assigns a connection ID, validates incoming messages, and broadcasts accepted messages and presence updates to joined clients. Clients reconnect automatically after an unexpected disconnect and receive the latest 50 messages. History lives in memory and resets when the server restarts. Display names are labels, and anyone who can reach the app can join.

## Test

```sh
npm test
```

The integration tests start a server on an ephemeral loopback port and exercise actual WebSocket connections.
