import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parse } from 'acorn';
import { validCode } from '../room-files.js';

const extensions = {
  js: ['JS', 'JavaScript'], mjs: ['JS', 'JavaScript'], cjs: ['JS', 'JavaScript'],
  json: ['{}', 'JSON'], ts: ['TS', 'TypeScript'], tsx: ['TS', 'TSX'],
  jsx: ['JS', 'JSX'], py: ['PY', 'Python'], html: ['<>', 'HTML'],
  css: ['#', 'CSS'], md: ['MD', 'Markdown'], sh: ['$>', 'Shell'],
};

function language(name) {
  return extensions[name.split('.').pop().toLowerCase()] ?? ['TXT', 'Plain text'];
}

export function FileIcon({ name, id }) {
  const [label, type] = language(name);
  return <span className="file-icon" id={id} data-kind={type} aria-hidden="true">{label}</span>;
}

function syntaxIssue(name, text) {
  const type = language(name)[1];
  try {
    if (type === 'JSON') {
      JSON.parse(text);
    } else if (type === 'JavaScript') {
      parse(text, { ecmaVersion: 'latest', sourceType: /\.cjs$/i.test(name) ? 'commonjs' : 'module' });
    } else {
      return { kind: 'unsupported', message: 'Syntax checking is available for JavaScript and JSON.' };
    }
    return { kind: 'success', message: 'No syntax errors found.' };
  } catch (error) {
    const pos = /position (\d+)/i.exec(error.message)?.[1];
    const line = error.loc?.line ?? (pos === undefined ? null : text.slice(0, Number(pos)).split('\n').length);
    const message = error.message.replace(/ \(\d+:\d+\)$/, '');
    const token = message === 'Unexpected token' && text[error.pos];
    return { kind: 'error', message: token ? `${message} ${JSON.stringify(token)}` : message, line };
  }
}

function highlight(text, name) {
  if (language(name)[1] === 'Plain text') return text + '\n';
  const tokens = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|`(?:\\[\s\S]|[^`\\])*`?)|(\b\d+(?:\.\d+)?\b)|(\b(?:async|await|break|class|const|continue|def|else|export|false|for|from|function|if|import|in|let|new|null|return|throw|true|try|undefined|var|while)\b)|(\b[A-Za-z_$][\w$]*(?=\s*\())/g;
  const colors = ['comment', 'string', 'number', 'keyword', 'function'];
  const parts = [];
  let previous = 0;
  for (const token of text.matchAll(tokens)) {
    if (previous < token.index) parts.push(text.slice(previous, token.index));
    const color = colors[token.slice(1).findIndex(Boolean)];
    parts.push(<span key={token.index} className={`token-${color}`}>{token[0]}</span>);
    previous = token.index + token[0].length;
  }
  parts.push(text.slice(previous) + '\n');
  return parts;
}

function Diagnostics({ result, file, onLocate }) {
  const icon = { error: '!', success: '✓' }[result.kind] ?? '·';
  return (
    <section className="diagnostics" aria-labelledby="diagnostics-title">
      <header className="diagnostics-heading">
        <h2 id="diagnostics-title">Diagnostics</h2>
        {result.kind === 'error' && <span className="diagnostic-count" id="diagnostic-count">1 error</span>}
      </header>
      <div className="diagnostic-body" id="diagnostic-body" aria-live="polite">
        <div className="diagnostic-result" data-kind={result.kind}>
          <span className="diagnostic-icon" aria-hidden="true">{icon}</span>
          <div>
            <strong>{result.message}</strong>
            {result.line && (
              <button className="line-link" type="button" onClick={() => onLocate({ file, line: result.line })}>
                {file}:{result.line}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function CodeEditor({ room, state, navigation, onLocate, onDiscuss }) {
  const { activeName, text, draft, fileError, editedLocally, importRevision, member, connection } = state;
  const online = connection === 'online';
  const [location, setLocation] = useState({ line: 1, column: 1 });
  const [checked, setChecked] = useState(null);
  const textarea = useRef(null);
  const gutter = useRef(null);
  const code = useRef(null);
  const selection = useRef({ start: 0, end: 0, top: 0, left: 0 });
  const previousFile = useRef(activeName);
  const handledNavigation = useRef(null);
  const previousImport = useRef(importRevision);

  const highlighted = useMemo(() => highlight(text, activeName), [text, activeName]);
  const lineNumbers = useMemo(() => text.split('\n').map((_, index) => index + 1).join('\n'), [text]);
  const diagnostic = useMemo(() => {
    if (checked?.file === activeName && checked.text === text) return checked.result;
    if (editedLocally) return { kind: 'pending', message: 'Check syntax to verify your changes.' };
    return syntaxIssue(activeName, text);
  }, [activeName, text, editedLocally, checked]);

  function rememberCursor() {
    const input = textarea.current;
    const { selectionStart: start, selectionEnd: end, scrollTop: top, scrollLeft: left } = input;
    selection.current = { start, end, top, left };
    const before = input.value.slice(0, start);
    const line = before.split('\n').length;
    const column = start - before.lastIndexOf('\n');
    setLocation((old) => old.line === line && old.column === column ? old : { line, column });
    return line;
  }

  function syncScroll() {
    const { scrollTop, scrollLeft } = textarea.current;
    gutter.current.scrollTop = scrollTop;
    code.current.scrollTop = scrollTop;
    code.current.scrollLeft = scrollLeft;
    selection.current = { ...selection.current, top: scrollTop, left: scrollLeft };
  }

  useLayoutEffect(() => {
    const input = textarea.current;
    if (navigation && navigation.file === activeName && handledNavigation.current !== navigation) {
      handledNavigation.current = navigation;
      const rows = text.split('\n');
      const row = Math.max(0, Math.min(rows.length - 1, navigation.line - 1));
      const start = rows.slice(0, row).reduce((offset, content) => offset + content.length + 1, 0);
      input.focus();
      input.setSelectionRange(start, start + rows[row].length);
      const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
      input.scrollTop = Math.max(0, (row - 2) * lineHeight);
    } else if (activeName !== previousFile.current) {
      input.setSelectionRange(0, 0);
      input.scrollTop = 0;
      input.scrollLeft = 0;
    } else {
      const { start, end, top, left } = selection.current;
      input.setSelectionRange(start, end);
      input.scrollTop = top;
      input.scrollLeft = left;
    }
    if (previousImport.current !== importRevision) input.focus();
    previousFile.current = activeName;
    previousImport.current = importRevision;
    syncScroll();
    rememberCursor();
  }, [activeName, text, navigation, importRevision]);

  function download() {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const invalid = Boolean(draft && !validCode(draft.text));
  const conflict = Boolean(draft?.conflict);
  const warning = conflict
    ? 'Someone changed this file while you were editing. Your draft is still here.'
    : invalid ? 'This file exceeds 32 KB or contains unsupported characters.' : fileError;
  const saveStatus = draft
    ? (conflict || invalid ? 'Draft needs review' : online ? 'Syncing changes…' : 'Draft · offline')
    : online ? 'Synced with room' : member ? 'Waiting to reconnect' : 'Read-only preview';

  return (
    <section className="code-panel" aria-label="Shared editor">
      <div className="editor-toolbar">
        <div className="file-tab">
          <FileIcon name={activeName} id="active-file-icon" />
          <strong id="active-file">{activeName}</strong>
        </div>
        <div className="editor-actions">
          <button className="button quiet" id="download-file" type="button" onClick={download}>Download</button>
          <button className="button quiet" id="discuss-line" type="button" disabled={!online}
                  onClick={() => onDiscuss({ file: activeName, line: rememberCursor() })}>Discuss line</button>
          <button className="button primary" id="check-syntax" type="button"
                  onClick={() => setChecked({ file: activeName, text, result: syntaxIssue(activeName, text) })}>
            <span aria-hidden="true">✓</span> Check syntax
          </button>
        </div>
      </div>
      <div className="editor-shell">
        <div className="gutter" id="gutter" ref={gutter} aria-hidden="true">
          <div id="line-numbers">{lineNumbers}</div>
        </div>
        <div className="editor-stack">
          <pre className="code-highlight" id="code-highlight" ref={code} aria-hidden="true">{highlighted}</pre>
          <label htmlFor="code-editor" className="visually-hidden" id="editor-label">Code editor for {activeName}</label>
          <textarea id="code-editor" className="editor" ref={textarea} spellCheck={false} autoCapitalize="off"
                    autoComplete="off" wrap="off" readOnly={!online} value={text}
                    onScroll={syncScroll} onSelect={rememberCursor} onClick={rememberCursor} onKeyUp={rememberCursor}
                    onChange={(event) => {
                      rememberCursor();
                      room.edit(event.target.value);
                    }} />
        </div>
      </div>
      <div className="editor-footer">
        <span id="save-status" role="status">{saveStatus}</span>
        <span id="cursor-location">Ln {location.line}, Col {location.column}</span>
      </div>
      {warning && (
        <div className="workspace-notice" id="workspace-notice">
          <p id="workspace-error" role="alert">{warning}</p>
          {conflict && (
            <div className="conflict-actions" id="conflict-actions">
              <button className="button" id="use-room-version" type="button" onClick={() => {
                room.discardDraft();
                textarea.current.focus();
              }}>Use room version</button>
              <button className="button" id="publish-draft" type="button" disabled={!online || invalid} onClick={() => {
                room.shareDraft();
                textarea.current.focus();
              }}>Share my draft</button>
            </div>
          )}
        </div>
      )}
      <Diagnostics result={diagnostic} file={activeName} onLocate={onLocate} />
    </section>
  );
}
