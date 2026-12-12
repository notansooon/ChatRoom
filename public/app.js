const element = (id) => document.getElementById(id);
const joinForm = element('join-form');
const nameInput = element('name');
const joinButton = element('join');
const joinError = element('join-error');
const connection = element('connection');
const welcome = element('welcome');
const conversation = element('conversation');
const transcript = element('transcript');
const messages = element('messages');
const empty = element('empty');
const newMessages = element('new-messages');
const messageForm = element('message-form');
const messageInput = element('message');
const sendButton = element('send');
const messageError = element('message-error');
const members = element('members');
const memberCount = element('member-count');
const presenceNote = element('presence-note');
const profile = element('profile');
const profileName = element('profile-name');

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
let socket;
let retryTimer;
let retryDelay = 500;
let displayName = '';
let currentMember;
let online = false;

function showStatus(state, label) {
  connection.dataset.state = state;
  connection.textContent = label;
}

function updateComposer() {
  sendButton.disabled = !online || !messageInput.value.trim();
}

function scrollToLatest() {
  transcript.scrollTop = transcript.scrollHeight;
  newMessages.hidden = true;
}

function nearLatest() {
  return transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 48;
}

function createAvatar(member) {
  const avatar = document.createElement('span');
  const initial = Array.from(member.name)[0];
  avatar.className = 'avatar';
  avatar.dataset.color = initial.toLowerCase().codePointAt(0) % 5;
  avatar.textContent = initial.toLocaleUpperCase();
  avatar.setAttribute('aria-hidden', 'true');
  return avatar;
}

function renderMembers(roster) {
  showPresenceNote(roster.length ? '' : 'Join to see who’s here.');
  memberCount.hidden = !roster.length;
  memberCount.textContent = roster.length;
  const items = roster.map((member) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'member-name';
    name.textContent = member.id === currentMember?.id ? `${member.name} (you)` : member.name;
    item.append(createAvatar(member), name);
    return item;
  });
  members.replaceChildren(...items);
}

function showPresenceNote(note) {
  presenceNote.textContent = note;
  presenceNote.hidden = !note;
}

function renderMessage(message) {
  const item = document.createElement('li');
  const content = document.createElement('div');
  const info = document.createElement('div');
  const name = document.createElement('strong');
  const time = document.createElement('time');
  const body = document.createElement('p');
  const date = new Date(message.time);

  item.className = 'message';
  content.className = 'message-content';
  info.className = 'message-meta';
  name.textContent = message.member.name;
  time.dateTime = date.toISOString();
  time.textContent = timeFormat.format(date);
  body.textContent = message.body;

  info.append(name, time);
  content.append(info, body);
  item.append(createAvatar(message.member), content);
  return item;
}

function startConnection() {
  const url = new URL('/chat', window.location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const connectionSocket = new WebSocket(url);
  socket = connectionSocket;
  const joinTimeout = setTimeout(() => connectionSocket.close(), 5000);

  connectionSocket.addEventListener('open', () => {
    if (socket !== connectionSocket) return;
    connectionSocket.send(JSON.stringify({ type: 'join', name: displayName }));
  });

  connectionSocket.addEventListener('message', ({ data }) => {
    if (socket !== connectionSocket) return;
    const event = JSON.parse(data);
    switch (event.type) {
      case 'joined': {
        clearTimeout(joinTimeout);
        const firstJoin = !currentMember;
        currentMember = event.member;
        online = true;
        retryDelay = 500;
        showStatus('online', 'Live');
        profileName.textContent = currentMember.name;
        welcome.hidden = true;
        conversation.hidden = false;
        profile.hidden = false;
        messages.replaceChildren(...event.history.map(renderMessage));
        empty.hidden = Boolean(event.history.length);
        updateComposer();
        scrollToLatest();
        if (firstJoin) messageInput.focus();
        break;
      }
      case 'presence':
        renderMembers(event.members);
        break;
      case 'message': {
        const follow = nearLatest() || event.message.member.id === currentMember.id;
        empty.hidden = true;
        messages.append(renderMessage(event.message));
        if (messages.childElementCount > 200) messages.firstElementChild.remove();
        if (follow) scrollToLatest();
        else newMessages.hidden = false;
        break;
      }
      case 'error':
        if (currentMember) {
          messageError.textContent = event.message;
        } else {
          socket = undefined;
          connectionSocket.close();
          resetJoin(event.message);
        }
        break;
    }
  });

  connectionSocket.addEventListener('close', () => {
    clearTimeout(joinTimeout);
    if (socket !== connectionSocket) return;
    socket = undefined;
    online = false;
    updateComposer();
    if (!currentMember) {
      resetJoin('Couldn’t connect. Try joining again.');
      return;
    }
    showStatus('waiting', 'Reconnecting');
    renderMembers([]);
    showPresenceNote('Waiting for the connection.');
    retryTimer = setTimeout(startConnection, retryDelay);
    retryDelay = Math.min(8000, retryDelay * 2);
  });
}

function resetJoin(error = '') {
  joinButton.disabled = false;
  joinButton.textContent = 'Join chat';
  showStatus('idle', 'Guest');
  joinError.textContent = error;
  nameInput.focus();
}

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (socket) return;
  displayName = nameInput.value.trim();
  if (!displayName) {
    joinError.textContent = 'Enter a display name.';
    nameInput.focus();
    return;
  }
  joinError.textContent = '';
  joinButton.disabled = true;
  joinButton.textContent = 'Joining…';
  showStatus('waiting', 'Connecting');
  startConnection();
});

messageInput.addEventListener('input', updateComposer);
messageForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const body = messageInput.value.trim();
  if (!online || socket?.readyState !== WebSocket.OPEN || !body) return;
  socket.send(JSON.stringify({ type: 'message', body }));
  messageInput.value = '';
  messageError.textContent = '';
  updateComposer();
  messageInput.focus();
});

element('leave').addEventListener('click', () => {
  clearTimeout(retryTimer);
  const oldSocket = socket;
  socket = undefined;
  oldSocket?.close();
  currentMember = undefined;
  online = false;
  retryDelay = 500;

  profile.hidden = true;
  conversation.hidden = true;
  welcome.hidden = false;
  messageInput.value = '';
  messageError.textContent = '';
  messages.replaceChildren();
  renderMembers([]);
  updateComposer();
  resetJoin();
});

transcript.addEventListener('scroll', () => {
  if (nearLatest()) newMessages.hidden = true;
});
newMessages.addEventListener('click', () => {
  scrollToLatest();
  transcript.focus({ preventScroll: true });
});
