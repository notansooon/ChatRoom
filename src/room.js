import { FILE_BYTES, FILE_LIMIT, starterFiles, validCode, validFileName } from '../room-files.js';

export function createRoom() {
  const listeners = new Set();
  const drafts = new Map();
  let files = new Map(starterFiles.map((file) => [file.name, file]));
  let socket;
  let joinTimer;
  let retryTimer;
  let saveTimer;
  let retryDelay = 500;
  let displayName = '';
  let workspaceId;

  const firstFile = starterFiles[0];
  let state = {
    connection: 'preview',
    member: null,
    members: [],
    messages: [],
    historyRevision: 0,
    files: starterFiles,
    activeName: firstFile.name,
    text: firstFile.text,
    draft: null,
    editedLocally: false,
    importing: false,
    importRevision: 0,
    joinError: '',
    messageError: '',
    fileError: '',
  };

  function update(changes) {
    const next = { ...state, ...changes };
    const draft = drafts.get(next.activeName);
    next.draft = draft ? { ...draft } : null;
    next.text = draft?.text ?? files.get(next.activeName).text;
    state = next;
    for (const listener of listeners) listener();
  }

  function send(event) {
    if (state.connection !== 'online' || socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(event));
    return true;
  }

  function publishPending() {
    for (const [name, draft] of drafts) {
      if (draft.sent !== undefined || draft.conflict || !validCode(draft.text)) continue;
      if (send({ type: 'file:edit', name, text: draft.text, version: draft.version })) {
        draft.sent = draft.text;
      }
    }
  }

  function receiveWorkspace({ member, workspace, history }) {
    files = new Map(workspace.files.map((file) => [file.name, file]));
    let fileError = '';
    for (const [name, draft] of drafts) {
      const file = files.get(name);
      if (!file) {
        drafts.delete(name);
        fileError = 'The room restarted. Reimport any files you still want to share.';
        continue;
      }
      if (draft.text === file.text) {
        drafts.delete(name);
        continue;
      }
      const sameRoom = workspaceId === workspace.id;
      const accepted = sameRoom && draft.sent === file.text;
      draft.conflict = !accepted && (draft.conflict || !sameRoom || draft.version !== file.version);
      draft.version = file.version;
      draft.sent = undefined;
    }
    workspaceId = workspace.id;
    const activeName = files.has(state.activeName) ? state.activeName : files.keys().next().value;
    update({
      member,
      connection: 'online',
      messages: history,
      historyRevision: state.historyRevision + 1,
      files: [...files.values()],
      activeName,
      editedLocally: drafts.has(activeName),
      importing: false,
      fileError,
    });
    publishPending();
  }

  function receiveFile({ file, memberId }) {
    const draft = drafts.get(file.name);
    files.set(file.name, file);
    if (draft) {
      if (draft.text === file.text) {
        drafts.delete(file.name);
      } else if (memberId === state.member.id) {
        draft.sent = undefined;
        draft.version = file.version;
        publishPending();
      } else {
        draft.sent = undefined;
        draft.conflict = true;
      }
    }
    const remoteChangedEditor = state.activeName === file.name && !draft && state.text !== file.text;
    update({ files: [...files.values()], editedLocally: state.editedLocally && !remoteChangedEditor });
  }

  function startConnection() {
    const url = new URL('/chat', window.location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connection = new WebSocket(url);
    socket = connection;
    joinTimer = setTimeout(() => connection.close(), 5000);

    connection.addEventListener('open', () => {
      if (socket === connection) connection.send(JSON.stringify({ type: 'join', name: displayName }));
    });

    connection.addEventListener('message', ({ data }) => {
      if (socket !== connection) return;
      const event = JSON.parse(data);
      switch (event.type) {
        case 'joined':
          if (!event.workspace?.files?.length) {
            closeConnection();
            update({ connection: 'preview', joinError: 'Restart Common Room with npm start to load the coding room.' });
            break;
          }
          clearTimeout(joinTimer);
          retryDelay = 500;
          receiveWorkspace(event);
          break;
        case 'presence':
          update({ members: event.members });
          break;
        case 'message':
          update({ messages: [...state.messages, event.message].slice(-200) });
          break;
        case 'file:imported': {
          for (const file of event.files) files.set(file.name, file);
          const ownImport = event.memberId === state.member.id;
          update({
            files: [...files.values()],
            ...(ownImport && {
              activeName: event.files[0].name,
              editedLocally: false,
              importing: false,
              importRevision: state.importRevision + 1,
              fileError: '',
            }),
          });
          break;
        }
        case 'file:updated':
        case 'file:conflict':
          receiveFile(event);
          break;
        case 'workspace:error': {
          const draft = drafts.get(event.name);
          if (draft) draft.sent = undefined;
          update({ fileError: event.message, importing: Boolean(draft) && state.importing });
          break;
        }
        case 'error':
          if (state.member) {
            update({ messageError: event.message });
          } else {
            closeConnection();
            update({ connection: 'preview', joinError: event.message });
          }
          break;
      }
    });

    connection.addEventListener('close', () => {
      if (socket !== connection) return;
      clearTimeout(joinTimer);
      socket = undefined;
      if (!state.member) {
        update({ connection: 'preview', joinError: 'Couldn’t connect. Try joining again.' });
        return;
      }
      update({ connection: 'reconnecting', members: [], importing: false });
      retryTimer = setTimeout(startConnection, retryDelay);
      retryDelay = Math.min(8000, retryDelay * 2);
    });
  }

  function closeConnection() {
    clearTimeout(joinTimer);
    clearTimeout(retryTimer);
    clearTimeout(saveTimer);
    const connection = socket;
    socket = undefined;
    connection?.close();
  }

  function join(name) {
    if (socket) return;
    displayName = name.trim();
    if (!displayName) {
      update({ joinError: 'Enter a display name.' });
      return;
    }
    update({ connection: 'connecting', joinError: '' });
    startConnection();
  }

  function leave() {
    publishPending();
    closeConnection();
    drafts.clear();
    retryDelay = 500;
    workspaceId = undefined;
    files = new Map(starterFiles.map((file) => [file.name, file]));
    update({
      connection: 'preview',
      member: null,
      members: [],
      messages: [],
      files: starterFiles,
      activeName: firstFile.name,
      editedLocally: false,
      importing: false,
      joinError: '',
      messageError: '',
      fileError: '',
    });
  }

  function edit(text) {
    if (state.connection !== 'online') return;
    const name = state.activeName;
    const file = files.get(name);
    const draft = drafts.get(name) ?? { version: file.version };
    draft.text = text;
    if (text === file.text && draft.sent === undefined) drafts.delete(name);
    else drafts.set(name, draft);
    update({ editedLocally: true, fileError: '' });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(publishPending, 180);
  }

  async function importFiles(selected) {
    if (!selected.length || state.importing || state.connection !== 'online') return;
    update({ importing: true, fileError: '' });
    const connection = socket;
    try {
      const names = new Set(files.keys());
      if (names.size + selected.length > FILE_LIMIT) throw new Error(`The room can hold up to ${FILE_LIMIT} files.`);
      const incoming = [];
      for (const file of selected) {
        if (!validFileName(file.name) || file.size > FILE_BYTES) throw new Error('Choose text files up to 32 KB each.');
        if (names.has(file.name)) throw new Error(`${file.name} is already in the room.`);
        names.add(file.name);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n');
        if (!validCode(text)) throw new Error(`${file.name} is not a supported text file.`);
        incoming.push({ name: file.name, text });
      }
      if (socket !== connection) return;
      if (!send({ type: 'file:import', files: incoming })) throw new Error('Reconnect to import files.');
    } catch (error) {
      if (socket !== connection) return;
      update({
        importing: false,
        fileError: error instanceof TypeError ? 'Choose UTF-8 text files.' : error.message,
      });
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    dispose: closeConnection,
    join,
    leave,
    edit,
    importFiles,
    selectFile(name) {
      if (name !== state.activeName && files.has(name)) update({ activeName: name, editedLocally: false });
    },
    discardDraft() {
      drafts.delete(state.activeName);
      update({ editedLocally: false, fileError: '' });
    },
    shareDraft() {
      const draft = drafts.get(state.activeName);
      if (!draft || !validCode(draft.text)) return;
      draft.version = files.get(state.activeName).version;
      draft.conflict = false;
      publishPending();
      update({ fileError: '' });
    },
    sendMessage(body, reference) {
      if (!body || !send({ type: 'message', body, reference })) return false;
      update({ messageError: '' });
      return true;
    },
  };
}
