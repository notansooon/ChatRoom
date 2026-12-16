import { useLayoutEffect, useRef, useState } from 'react';

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function Avatar({ member }) {
  const initial = Array.from(member.name)[0];
  const color = initial.toLowerCase().codePointAt(0) % 5;
  return <span className="avatar" data-color={color} aria-hidden="true">{initial.toLocaleUpperCase()}</span>;
}

function ChatMessage({ message, onLocate }) {
  const date = new Date(message.time);
  const reference = message.reference;
  return (
    <li className="message">
      <Avatar member={message.member} />
      <div className="message-content">
        <div className="message-meta">
          <strong>{message.member.name}</strong>
          <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time>
        </div>
        {reference && (
          <button type="button" className="line-link" onClick={() => onLocate(reference)}>
            {reference.file}:{reference.line}
          </button>
        )}
        <p>{message.body}</p>
      </div>
    </li>
  );
}

function JoinForm({ room, state, name, onNameChange, inputRef }) {
  const joining = state.connection === 'connecting';
  return (
    <section className="welcome" id="welcome" aria-labelledby="welcome-title">
      <div className="welcome-icon" aria-hidden="true">&lt;/&gt;</div>
      <h2 id="welcome-title">Join the room</h2>
      <p>Join to edit shared files and talk through fixes together.</p>
      <form id="join-form" onSubmit={(event) => {
        event.preventDefault();
        room.join(name);
      }}>
        <label htmlFor="name">Display name</label>
        <input id="name" name="name" type="text" placeholder="e.g. Maya" maxLength={24}
               autoComplete="nickname" required value={name} ref={inputRef}
               onChange={(event) => onNameChange(event.target.value)} />
        <button className="button primary" id="join" type="submit" disabled={joining}>
          {joining ? 'Joining…' : 'Join room'}
        </button>
        <p className="error" id="join-error" role="alert">{state.joinError}</p>
      </form>
    </section>
  );
}

function Conversation({ room, state, reference, onClearReference, onLocate }) {
  const [body, setBody] = useState('');
  const [showJump, setShowJump] = useState(false);
  const input = useRef(null);
  const transcript = useRef(null);
  const followLatest = useRef(true);
  const previousHistory = useRef(-1);
  const { messages, member, historyRevision, messageError } = state;
  const online = state.connection === 'online';

  function scrollToLatest() {
    const pane = transcript.current;
    pane.scrollTop = pane.scrollHeight;
    followLatest.current = true;
    setShowJump(false);
  }

  useLayoutEffect(() => {
    const ownMessage = messages.at(-1)?.member.id === member.id;
    if (followLatest.current || previousHistory.current !== historyRevision || ownMessage) {
      scrollToLatest();
    } else {
      setShowJump(true);
    }
    previousHistory.current = historyRevision;
  }, [messages, historyRevision, member.id]);

  useLayoutEffect(() => {
    if (reference) scrollToLatest();
    input.current.focus();
  }, [reference]);

  function handleScroll() {
    const pane = transcript.current;
    followLatest.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop < 48;
    if (followLatest.current) setShowJump(false);
  }

  function send(event) {
    event.preventDefault();
    if (room.sendMessage(body.trim(), reference)) {
      setBody('');
      onClearReference();
      input.current.focus();
    }
  }

  return (
    <section className="conversation" id="conversation" aria-label="Conversation">
      <div className="transcript" id="transcript" ref={transcript} tabIndex={0}
           aria-label="Message history" onScroll={handleScroll}>
        <div className="transcript-content">
          {!messages.length && <p className="empty" id="empty">Start with a question, or use Discuss line in the editor.</p>}
          <ol className="messages" id="messages" role="log" aria-label="Chat messages">
            {messages.map((message) => <ChatMessage key={message.id} message={message} onLocate={onLocate} />)}
          </ol>
        </div>
      </div>
      <div className="compose">
        {showJump && (
          <button className="button new-messages" id="new-messages" type="button" onClick={() => {
            scrollToLatest();
            transcript.current.focus({ preventScroll: true });
          }}>Jump to latest</button>
        )}
        {reference && (
          <div className="reference" id="compose-reference">
            <span id="compose-reference-label">{reference.file}:{reference.line}</span>
            <button className="button quiet" id="remove-reference" type="button" aria-label="Remove line reference"
                    onClick={onClearReference}>×</button>
          </div>
        )}
        <form id="message-form" onSubmit={send}>
          <label className="visually-hidden" htmlFor="message">Message the room</label>
          <input id="message" name="message" type="text" maxLength={1000} autoComplete="off"
                 placeholder="Message the room…" required value={body} ref={input}
                 onChange={(event) => setBody(event.target.value)} />
          <button className="button primary" id="send" type="submit" disabled={!online || !body.trim()}>Send</button>
        </form>
        <p className="error" id="message-error" role="alert">{messageError}</p>
      </div>
    </section>
  );
}

export function Discussion({ room, state, reference, onClearReference, onLocate }) {
  const [name, setName] = useState('');
  const nameInput = useRef(null);
  const hasJoined = useRef(false);
  const joined = Boolean(state.member);
  useLayoutEffect(() => {
    if (joined) hasJoined.current = true;
    else if (hasJoined.current || state.joinError) nameInput.current?.focus();
  }, [joined, state.joinError]);

  return (
    <aside className="discussion" aria-labelledby="discussion-title">
      <header className="discussion-heading">
        <span className="chat-icon" aria-hidden="true"></span>
        <h2 id="discussion-title">Discussion</h2>
      </header>
      {joined
        ? <Conversation room={room} state={state} reference={reference} onClearReference={onClearReference} onLocate={onLocate} />
        : <JoinForm room={room} state={state} name={name} onNameChange={setName} inputRef={nameInput} />}
    </aside>
  );
}
