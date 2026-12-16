# Common Room

A live coding room built with React, the browser WebSocket API, Node.js, and `ws`. Join with a display name to share source files, edit them together, and discuss specific lines.

## Run locally

With Node.js 22 or later:

```sh
npm ci
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in two tabs and join with a different name in each. Try fixing the missing parenthesis in `checkout.js` and watch the edit appear in the other tab. **Check syntax** reports JavaScript or JSON syntax errors in the browser.

Use **Import files** to share UTF-8 source files. The room holds eight files, including the two starter files, and accepts up to 32 KB per file. **Discuss line** attaches the current editor line to a chat message. Clicking the reference opens that line in the shared file. **Download** saves a local copy of the editor contents.

The server binds to loopback by default. Set `HOST` and `PORT` to override the bind address and port.

The React entry point is `src/main.jsx`. `npm start` builds the browser bundle with esbuild, then starts the Node server on the same port for both the page and WebSocket. Run `npm run build` after editing the frontend if the server is already running.

## How it works

The Node server serves the UI and accepts WebSocket upgrades on `/chat`. Joined clients receive messages, presence updates, and changes to the shared files over that same connection. The server checks a file's revision before accepting an edit. If two edits collide, the browser keeps the local draft and lets its author choose the current room version or share the draft.

Files and the latest 50 chat messages live in memory until the server restarts. Clients reconnect automatically and load the latest room state. Anyone who can reach the app can join. Syntax checks parse source text and report grammar errors.

## Test

```sh
npm test
```

The integration tests start a server on an ephemeral loopback port and exercise actual WebSocket connections.
