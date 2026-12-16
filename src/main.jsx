import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { CodeEditor, FileIcon } from './CodeEditor.jsx';
import { Avatar, Discussion } from './Discussion.jsx';
import { createRoom } from './room.js';

const connectionStatus = {
  preview: ['idle', 'Preview'],
  connecting: ['waiting', 'Connecting'],
  reconnecting: ['waiting', 'Reconnecting'],
  online: ['online', 'Live'],
};

function TopBar({ state, onLeave }) {
  const [kind, label] = connectionStatus[state.connection];
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-icon" aria-hidden="true">&gt;_</span>
        <span>Common Room</span>
      </div>
      <h1 id="room-title">Coding room</h1>
      <div className="session">
        <span className="connection" id="connection" role="status" data-state={kind}>{label}</span>
        {state.member && <button className="button leave" id="leave" type="button" onClick={onLeave}>Leave room</button>}
      </div>
    </header>
  );
}

function Sidebar({ room, state }) {
  const input = useRef(null);
  const { files, activeName, members, member, connection, importing } = state;
  return (
    <aside className="sidebar" aria-label="Files and participants">
      <section className="explorer" aria-labelledby="file-heading">
        <header className="section-heading">
          <h2 id="file-heading">Files</h2>
          <span id="file-count">{files.length}</span>
        </header>
        <ul id="file-list" className="file-list" aria-label="Shared files">
          {files.map(({ name }) => (
            <li key={name}>
              <button className="file-button" type="button" aria-current={activeName === name}
                      onClick={() => room.selectFile(name)}>
                <FileIcon name={name} />
                <span className="file-label">{name}</span>
              </button>
            </li>
          ))}
        </ul>
        <input id="file-input" type="file" ref={input} multiple hidden onChange={(event) => {
          const selected = [...event.target.files];
          event.target.value = '';
          room.importFiles(selected);
        }} />
        <button className="button import" id="import-files" type="button"
                disabled={connection !== 'online' || importing} onClick={() => input.current.click()}>
          <span aria-hidden="true">+</span> Import files
        </button>
        <p className="rail-note">Files are shared with the room.</p>
      </section>
      <section className="presence" aria-labelledby="presence-title">
        <header className="section-heading">
          <h2 id="presence-title">In the room</h2>
          <span id="member-count" hidden={!members.length}>{members.length}</span>
        </header>
        {!members.length && (
          <p className="rail-note presence-note" id="presence-note">
            {connection === 'reconnecting' ? 'Waiting for the connection.' : 'Join to see who’s here.'}
          </p>
        )}
        <ul id="members" className="members">
          {members.map((entry) => (
            <li key={entry.id}>
              <Avatar member={entry} />
              <span className="member-name">{entry.name}{entry.id === member?.id ? ' (you)' : ''}</span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

function App() {
  const [room] = useState(createRoom);
  const state = useSyncExternalStore(room.subscribe, room.getSnapshot);
  const [reference, setReference] = useState();
  const [navigation, setNavigation] = useState();
  const attached = state.files.some((file) => file.name === reference?.file) ? reference : undefined;

  useEffect(() => room.dispose, [room]);

  function locate(location) {
    if (!state.files.some((file) => file.name === location.file)) return;
    room.selectFile(location.file);
    setNavigation({ ...location });
  }

  function leave() {
    room.leave();
    setReference(undefined);
    setNavigation(undefined);
  }

  return (
    <div className="workspace">
      <TopBar state={state} onLeave={leave} />
      <main className="room" aria-labelledby="room-title">
        <Sidebar room={room} state={state} />
        <CodeEditor room={room} state={state} navigation={navigation} onLocate={locate} onDiscuss={setReference} />
        <Discussion room={room} state={state} reference={attached} onClearReference={() => setReference(undefined)}
                    onLocate={locate} />
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
