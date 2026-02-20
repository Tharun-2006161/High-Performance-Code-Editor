/**
 * CodeFlow Editor - Main Application
 *
 * A browser-based VS Code-style code editor featuring:
 * - Advanced keyboard shortcut handling (keydown events)
 * - Undo/Redo history stack
 * - Real-time event debugging dashboard
 * - Debounced syntax highlighting
 * - Two-step chorded shortcuts (Ctrl+K, Ctrl+C)
 * - Auto-indentation on Enter
 * - Tab/Shift+Tab indentation
 * - Comment toggling (Ctrl+/)
 * - Cross-platform Ctrl/Cmd support
 * - IME composition event handling
 */

// ============================================================
// STATE
// ============================================================

/** @type {string[]} Undo history stack */
const undoStack = [''];

/** @type {string[]} Redo history stack */
const redoStack = [];

/** Whether we are in the middle of an IME composition session */
let isComposing = false;

/** Tracks whether the first chord key (Ctrl+K) has been pressed */
let chordPending = false;

/** Timer ID for the chord 2-second window */
let chordTimer = null;

/** Counter for how many times the syntax highlight function has run */
let highlightCallCount = 0;

/** Event statistics */
const stats = { total: 0, keydown: 0 };

/** Active filter for the dashboard */
let activeFilter = 'all';

/** Whether "Actions only" checkbox is checked */
let actionsOnly = false;

// ============================================================
// DOM REFERENCES
// ============================================================

const editor = document.getElementById('editor-input');
const logList = document.getElementById('event-log-list');
const lineNumbers = document.getElementById('line-numbers');
const highlightOverlay = document.getElementById('highlight-overlay');
const chordStatus = document.getElementById('chord-status');
const cursorPos = document.getElementById('cursor-position');
const selectionInfo = document.getElementById('selection-info');
const lineCount = document.getElementById('line-count');
const historyCount = document.getElementById('history-count');
const saveStatusEl = document.getElementById('save-status');
const statTotal = document.getElementById('stat-total');
const statKeydown = document.getElementById('stat-keydown');
const statHighlights = document.getElementById('stat-highlights');
const statHistory = document.getElementById('stat-history');

// ============================================================
// UTILITIES
// ============================================================

/**
 * Returns true if the platform-appropriate modifier key is held.
 * Uses metaKey for Mac, ctrlKey for Windows/Linux.
 * @param {KeyboardEvent} event
 */
function isModifierKey(event) {
  const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform);
  return isMac ? event.metaKey : event.ctrlKey;
}

/**
 * Returns true if EITHER ctrl or meta is held (for cross-platform testing).
 * @param {KeyboardEvent} event
 */
function isAnyModifier(event) {
  return event.ctrlKey || event.metaKey;
}

/**
 * Creates a debounced version of a function.
 * @param {Function} fn
 * @param {number} delay in ms
 */
function debounce(fn, delay) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

/**
 * Pads a string to a minimum length.
 * @param {string} str
 * @param {number} len
 */
function pad(str, len) {
  return String(str).padStart(len, ' ');
}

/**
 * Gets the current timestamp as HH:MM:SS.mmm
 */
function getTimestamp() {
  const now = new Date();
  return `${pad(now.getHours(), 2)}:${pad(now.getMinutes(), 2)}:${pad(now.getSeconds(), 2)}.${String(now.getMilliseconds()).padStart(3,'0')}`;
}

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================

function createToastContainer() {
  let c = document.querySelector('.toast-container');
  if (!c) {
    c = document.createElement('div');
    c.className = 'toast-container';
    document.body.appendChild(c);
  }
  return c;
}

/**
 * Shows a transient toast notification.
 * @param {string} message
 * @param {'success'|'info'|'warning'|'error'} type
 */
function showToast(message, type = 'info') {
  const container = createToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 2000);
}

// ============================================================
// EVENT DASHBOARD LOGGING
// ============================================================

/** Remove the empty-state placeholder if present */
function removeEmptyState() {
  const empty = logList.querySelector('.log-empty');
  if (empty) empty.remove();
}

/**
 * Logs an event to the dashboard.
 * @param {string} type  - "keydown" | "keyup" | "input" | "compositionstart" | ... | "action"
 * @param {Object} data  - { key, code, ctrlKey, shiftKey, altKey, metaKey, inputType, action }
 */
function logEvent(type, data = {}) {
  // Update global stats
  stats.total++;
  if (type === 'keydown') stats.keydown++;
  updateStats();

  // Apply active filter
  const normalizedType = type.startsWith('composition') ? 'composition' : type;
  if (activeFilter !== 'all' && normalizedType !== activeFilter) return;
  if (actionsOnly && type !== 'action') return;

  removeEmptyState();

  const entry = document.createElement('div');
  entry.setAttribute('data-test-id', 'event-log-entry');
  entry.className = 'log-entry';

  // Build modifier string
  const mods = [];
  if (data.ctrlKey)  mods.push('Ctrl');
  if (data.metaKey)  mods.push('Cmd');
  if (data.shiftKey) mods.push('Shift');
  if (data.altKey)   mods.push('Alt');
  const modStr = mods.length ? mods.join('+') + '+' : '';

  if (type === 'action') {
    entry.innerHTML = `
      <div class="log-entry-header">
        <span class="log-type-badge badge-action">action</span>
        <span class="log-entry-action">${escapeHtml(data.action || '')}</span>
        <span class="log-timestamp">${getTimestamp()}</span>
      </div>
    `;
    // Make sure action entries are always shown
    entry.style.display = '';
  } else if (type === 'keydown' || type === 'keyup') {
    const keyDisplay = data.key === ' ' ? 'Space' : (data.key || '');
    entry.innerHTML = `
      <div class="log-entry-header">
        <span class="log-type-badge badge-${type}">${type}</span>
        <span class="log-modifiers">${escapeHtml(modStr)}</span>
        <span class="log-key">${escapeHtml(keyDisplay)}</span>
        <span class="log-code">${escapeHtml(data.code || '')}</span>
        <span class="log-timestamp">${getTimestamp()}</span>
      </div>
    `;
  } else if (type === 'input') {
    entry.innerHTML = `
      <div class="log-entry-header">
        <span class="log-type-badge badge-input">input</span>
        <span class="log-key">[${escapeHtml(data.inputType || 'text')}]</span>
        <span class="log-timestamp">${getTimestamp()}</span>
      </div>
    `;
  } else {
    // composition events
    entry.innerHTML = `
      <div class="log-entry-header">
        <span class="log-type-badge badge-composition">IME</span>
        <span class="log-key">${escapeHtml(type)}</span>
        <span class="log-code">${escapeHtml(data.data || '')}</span>
        <span class="log-timestamp">${getTimestamp()}</span>
      </div>
    `;
  }

  logList.insertBefore(entry, logList.firstChild);

  // Keep max 200 entries to avoid memory issues
  const entries = logList.querySelectorAll('[data-test-id="event-log-entry"]');
  if (entries.length > 200) {
    for (let i = 200; i < entries.length; i++) entries[i].remove();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================================
// LINE NUMBERS
// ============================================================

function updateLineNumbers() {
  const lines = editor.value.split('\n');
  lineNumbers.textContent = lines.map((_, i) => pad(i + 1, 3)).join('\n');
  lineCount.textContent = `${lines.length} line${lines.length !== 1 ? 's' : ''}`;
}

// ============================================================
// CURSOR POSITION
// ============================================================

function updateCursorPosition() {
  const val = editor.value;
  const pos = editor.selectionStart;
  const beforeCursor = val.substring(0, pos);
  const lineNum = (beforeCursor.match(/\n/g) || []).length + 1;
  const col = pos - beforeCursor.lastIndexOf('\n');

  cursorPos.textContent = `Ln ${lineNum}, Col ${col}`;

  const selLen = editor.selectionEnd - editor.selectionStart;
  if (selLen > 0) {
    selectionInfo.textContent = `${selLen} selected`;
  } else {
    selectionInfo.textContent = 'No Selection';
  }
}

// ============================================================
// STATS PANEL
// ============================================================

function updateStats() {
  statTotal.textContent = stats.total;
  statKeydown.textContent = stats.keydown;
  statHighlights.textContent = highlightCallCount;
  statHistory.textContent = undoStack.length;
  historyCount.textContent = undoStack.length;
  document.getElementById('stat-history').textContent = undoStack.length;
}

// ============================================================
// UNDO / REDO HISTORY
// ============================================================

/**
 * Pushes a new state onto the undo stack.
 * Clears the redo stack (new branch).
 * @param {string} content
 */
function pushHistory(content) {
  // Don't push if same as last state
  if (undoStack.length > 0 && undoStack[undoStack.length - 1] === content) return;
  undoStack.push(content);
  redoStack.length = 0; // clear redo on new change
  updateStats();
}

/**
 * Performs undo: pops from undoStack, pushes to redoStack.
 */
function performUndo() {
  if (undoStack.length <= 1) {
    showToast('Nothing to undo', 'warning');
    return;
  }
  // Move current state to redo
  const current = undoStack.pop();
  redoStack.push(current);
  // Apply previous state
  const previous = undoStack[undoStack.length - 1];
  editor.value = previous;
  updateLineNumbers();
  updateHighlight();
  updateCursorPosition();
  updateStats();
  logEvent('action', { action: 'Action: Undo' });
  showToast('Undo', 'info');
  markUnsaved();
}

/**
 * Performs redo: pops from redoStack, pushes to undoStack.
 */
function performRedo() {
  if (redoStack.length === 0) {
    showToast('Nothing to redo', 'warning');
    return;
  }
  const next = redoStack.pop();
  undoStack.push(next);
  editor.value = next;
  updateLineNumbers();
  updateHighlight();
  updateCursorPosition();
  updateStats();
  logEvent('action', { action: 'Action: Redo' });
  showToast('Redo', 'info');
  markUnsaved();
}

// ============================================================
// SAVE
// ============================================================

function performSave() {
  saveStatusEl.textContent = '✓ Saved';
  saveStatusEl.classList.remove('unsaved');
  logEvent('action', { action: 'Action: Save' });
  showToast('File saved!', 'success');
}

function markUnsaved() {
  saveStatusEl.textContent = '● Unsaved';
  saveStatusEl.classList.add('unsaved');
}

// ============================================================
// TAB INDENTATION
// ============================================================

/**
 * Inserts indentation (2 spaces) at the start of the current line.
 * @param {KeyboardEvent} event
 */
function handleTabIndent(event) {
  event.preventDefault();
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const val = editor.value;

  if (event.shiftKey) {
    // --- OUTDENT ---
    // Find the start of the current line
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const lineContent = val.substring(lineStart);

    if (lineContent.startsWith('  ')) {
      // Remove 2 leading spaces
      const newVal = val.substring(0, lineStart) + lineContent.substring(2);
      editor.value = newVal;
      // Adjust cursor
      const newPos = Math.max(lineStart, start - 2);
      editor.setSelectionRange(newPos, newPos);
    }
  } else {
    // --- INDENT ---
    // Find start of current line
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const newVal = val.substring(0, lineStart) + '  ' + val.substring(lineStart);
    editor.value = newVal;
    // Move cursor forward by 2
    editor.setSelectionRange(start + 2, end + 2);
  }

  pushHistory(editor.value);
  updateLineNumbers();
  updateHighlightDebounced();
  updateCursorPosition();
  markUnsaved();
}

// ============================================================
// AUTO-INDENT ON ENTER
// ============================================================

/**
 * Handles the Enter key to auto-indent matching the previous line.
 * @param {KeyboardEvent} event
 */
function handleEnter(event) {
  event.preventDefault();
  const start = editor.selectionStart;
  const val = editor.value;

  // Find the start of the current line
  const lineStart = val.lastIndexOf('\n', start - 1) + 1;
  const currentLine = val.substring(lineStart, start);

  // Extract leading whitespace
  const indent = currentLine.match(/^(\s*)/)[1];

  const newVal = val.substring(0, start) + '\n' + indent + val.substring(start);
  editor.value = newVal;
  const newPos = start + 1 + indent.length;
  editor.setSelectionRange(newPos, newPos);

  pushHistory(editor.value);
  updateLineNumbers();
  updateHighlightDebounced();
  updateCursorPosition();
  markUnsaved();
}

// ============================================================
// COMMENT TOGGLE (Ctrl+/)
// ============================================================

/**
 * Toggles // comments on the current line or all selected lines.
 * @param {KeyboardEvent} event
 */
function handleCommentToggle(event) {
  event.preventDefault();
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const val = editor.value;

  // Find the range of lines in the selection
  const lineStart = val.lastIndexOf('\n', start - 1) + 1;
  let lineEnd = val.indexOf('\n', end);
  if (lineEnd === -1) lineEnd = val.length;

  const selectedText = val.substring(lineStart, lineEnd);
  const lines = selectedText.split('\n');

  // Determine if all lines are commented
  const allCommented = lines.every(line => line.trimStart().startsWith('// ') || line.trimStart() === '//');

  const newLines = lines.map(line => {
    if (allCommented) {
      // Remove comment
      return line.replace(/^(\s*)\/\/ ?/, '$1');
    } else {
      // Add comment
      return line.replace(/^(\s*)/, '$1// ');
    }
  });

  const newText = newLines.join('\n');
  const newVal = val.substring(0, lineStart) + newText + val.substring(lineEnd);
  editor.value = newVal;

  // Restore selection approximately
  const delta = newText.length - selectedText.length;
  editor.setSelectionRange(start, end + delta);

  pushHistory(editor.value);
  updateLineNumbers();
  updateHighlightDebounced();
  updateCursorPosition();
  markUnsaved();
  logEvent('action', { action: allCommented ? 'Action: Uncomment' : 'Action: Comment' });
  showToast(allCommented ? 'Uncommented' : 'Commented', 'info');
}

// ============================================================
// CHORD SHORTCUT (Ctrl+K → Ctrl+C)
// ============================================================

/**
 * Initiates the chord sequence on Ctrl+K.
 */
function startChord() {
  chordPending = true;
  clearTimeout(chordTimer);
  chordStatus.textContent = '⌨ Chord: waiting for Ctrl+C...';
  chordStatus.classList.add('active');
  showToast('Chord started: press Ctrl+C within 2s', 'info');

  chordTimer = setTimeout(() => {
    resetChord();
    logEvent('action', { action: 'Action: Chord Timeout' });
  }, 2000);
}

/**
 * Completes the chord on Ctrl+C (only if chordPending is true).
 */
function completeChord() {
  clearTimeout(chordTimer);
  chordPending = false;
  chordStatus.textContent = '';
  chordStatus.classList.remove('active');
  logEvent('action', { action: 'Action: Chord Success' });
  showToast('Chord Success! Ctrl+K → Ctrl+C', 'success');
}

/**
 * Resets chord state.
 */
function resetChord() {
  chordPending = false;
  clearTimeout(chordTimer);
  chordStatus.textContent = '';
  chordStatus.classList.remove('active');
}

// ============================================================
// SYNTAX HIGHLIGHTING
// ============================================================

const JS_KEYWORDS = /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|delete|typeof|instanceof|in|of|class|extends|import|export|default|async|await|try|catch|finally|throw|void|null|undefined)\b/g;
const JS_STRINGS_DQ  = /"(?:[^"\\]|\\.)*"/g;
const JS_STRINGS_SQ  = /'(?:[^'\\]|\\.)*'/g;
const JS_STRINGS_BT  = /`(?:[^`\\]|\\.)*`/g;
const JS_NUMBERS     = /\b(\d+\.?\d*)\b/g;
const JS_COMMENTS_SL = /(\/\/[^\n]*)/g;
const JS_COMMENTS_ML = /(\/\*[\s\S]*?\*\/)/g;
const JS_BOOLEANS    = /\b(true|false)\b/g;
const JS_FUNCTIONS   = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g;

/**
 * The actual syntax highlighting function (intentionally expensive for demo).
 * Increments highlightCallCount.
 */
function runSyntaxHighlight() {
  highlightCallCount++;
  statHighlights.textContent = highlightCallCount;

  let code = editor.value;

  // Escape HTML first to prevent XSS
  let html = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Apply tokens safely using a placeholder strategy to avoid RE conflicts
  const placeholders = [];
  let idx = 0;

  function protect(match, cls) {
    const token = `\x00${idx++}\x00`;
    placeholders.push({ token, html: `<span class="tok-${cls}">${match}</span>` });
    return token;
  }

  // Order matters: comments > strings > keywords
  html = html.replace(JS_COMMENTS_ML, m => protect(m, 'comment'));
  html = html.replace(JS_COMMENTS_SL, m => protect(m, 'comment'));
  html = html.replace(JS_STRINGS_BT,  m => protect(m, 'string'));
  html = html.replace(JS_STRINGS_DQ,  m => protect(m, 'string'));
  html = html.replace(JS_STRINGS_SQ,  m => protect(m, 'string'));
  html = html.replace(JS_BOOLEANS, m => protect(m, 'boolean'));
  html = html.replace(JS_KEYWORDS,   m => protect(m, 'keyword'));
  html = html.replace(JS_NUMBERS,    m => protect(m, 'number'));
  html = html.replace(JS_FUNCTIONS,  (m, fn) => protect(fn, 'function') + m.slice(fn.length));

  // Restore protected tokens
  for (const { token, html: wrapped } of placeholders) {
    html = html.replace(token, wrapped);
  }

  highlightOverlay.innerHTML = html;
}

/** Debounced version — fires at most once per 200ms of idle time */
const updateHighlightDebounced = debounce(runSyntaxHighlight, 200);

/** Alias for clarity in non-debounced contexts */
function updateHighlight() {
  runSyntaxHighlight();
}

// ============================================================
// KEYDOWN — CENTRAL SHORTCUT HUB
// ============================================================

editor.addEventListener('keydown', (event) => {
  logEvent('keydown', {
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
  });

  const mod = isAnyModifier(event); // Supports both Ctrl and Cmd

  // --- TAB / SHIFT+TAB ---
  if (event.key === 'Tab') {
    handleTabIndent(event);
    return;
  }

  // --- ENTER (auto-indent) ---
  if (event.key === 'Enter' && !mod) {
    handleEnter(event);
    return;
  }

  // --- ESCAPE: reset chord state ---
  if (event.key === 'Escape') {
    if (chordPending) {
      resetChord();
      logEvent('action', { action: 'Action: Chord Cancelled' });
    }
    return;
  }

  if (!mod) return; // All remaining shortcuts require a modifier

  // --- CHORD HANDLING: Ctrl+K → Ctrl+C ---
  if (chordPending) {
    // We're in chord mode — check if Ctrl+C completes it
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      completeChord();
      return;
    } else {
      // Any other key press resets the chord
      resetChord();
      logEvent('action', { action: 'Action: Chord Reset' });
    }
  }

  // --- SAVE: Ctrl+S / Cmd+S ---
  if (event.key.toLowerCase() === 's' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    performSave();
    return;
  }

  // --- UNDO: Ctrl+Z / Cmd+Z ---
  if (event.key.toLowerCase() === 'z' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    performUndo();
    return;
  }

  // --- REDO: Ctrl+Shift+Z / Cmd+Shift+Z ---
  if (event.key.toLowerCase() === 'z' && event.shiftKey && !event.altKey) {
    event.preventDefault();
    performRedo();
    return;
  }

  // --- COMMENT TOGGLE: Ctrl+/ / Cmd+/ ---
  if (event.key === '/' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    handleCommentToggle(event);
    return;
  }

  // --- CHORD FIRST KEY: Ctrl+K ---
  if (event.key.toLowerCase() === 'k' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    startChord();
    return;
  }
});

// ============================================================
// KEYUP
// ============================================================

editor.addEventListener('keyup', (event) => {
  logEvent('keyup', {
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
  });
  updateCursorPosition();
});

// ============================================================
// INPUT EVENT — TEXT CHANGE HANDLER
// ============================================================

editor.addEventListener('input', (event) => {
  logEvent('input', { inputType: event.inputType });

  // Don't update history during IME composition (intermediate states)
  if (!isComposing) {
    pushHistory(editor.value);
    updateLineNumbers();
    updateHighlightDebounced();
    updateCursorPosition();
    markUnsaved();
  }
});

// ============================================================
// IME COMPOSITION EVENTS
// ============================================================

editor.addEventListener('compositionstart', (event) => {
  isComposing = true;
  logEvent('compositionstart', { data: event.data });
});

editor.addEventListener('compositionupdate', (event) => {
  logEvent('compositionupdate', { data: event.data });
});

editor.addEventListener('compositionend', (event) => {
  isComposing = false;
  logEvent('compositionend', { data: event.data });
  // Now that IME is done, push the final composed text to history
  pushHistory(editor.value);
  updateLineNumbers();
  updateHighlightDebounced();
  updateCursorPosition();
  markUnsaved();
});

// ============================================================
// SELECTION CHANGE
// ============================================================

editor.addEventListener('click', updateCursorPosition);
editor.addEventListener('keyup', updateCursorPosition);
editor.addEventListener('mouseup', updateCursorPosition);
document.addEventListener('selectionchange', () => {
  if (document.activeElement === editor) {
    updateCursorPosition();
  }
});

// ============================================================
// FILTER BUTTONS
// ============================================================

document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeFilter = btn.dataset.filter;
  });
});

// ============================================================
// CLEAR LOG
// ============================================================

document.getElementById('clear-log').addEventListener('click', () => {
  logList.innerHTML = `
    <div class="log-empty">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">
        <path d="M18 8h1a4 4 0 0 1 0 8h-1"/>
        <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/>
        <line x1="6" y1="1" x2="6" y2="4"/>
        <line x1="10" y1="1" x2="10" y2="4"/>
        <line x1="14" y1="1" x2="14" y2="4"/>
      </svg>
      <p>Log cleared. Focus the editor and start typing to see events</p>
    </div>`;
  stats.total = 0;
  stats.keydown = 0;
  updateStats();
});

// Actions-only checkbox
document.getElementById('filter-actions').addEventListener('change', (e) => {
  actionsOnly = e.target.checked;
});

// ============================================================
// INITIAL SETUP
// ============================================================

updateLineNumbers();
updateCursorPosition();
updateStats();

// Sync scroll between editor and overlay + line numbers
editor.addEventListener('scroll', () => {
  highlightOverlay.scrollTop = editor.scrollTop;
  highlightOverlay.scrollLeft = editor.scrollLeft;
  lineNumbers.scrollTop = editor.scrollTop;
});

// ============================================================
// WINDOW API — for automated testing
// ============================================================

/**
 * Returns the current editor state for automated verification.
 * @returns {{ content: string, historySize: number }}
 */
window.getEditorState = function () {
  return {
    content: editor.value,
    historySize: undoStack.length,
  };
};

/**
 * Returns the number of times syntax highlighting has been executed.
 * Used to verify debouncing.
 * @returns {number}
 */
window.getHighlightCallCount = function () {
  return highlightCallCount;
};

/**
 * Programmatically sets the editor content (preserves history).
 * Useful for automated testing.
 * @param {string} content
 */
window.setEditorContent = function (content) {
  editor.value = content;
  pushHistory(content);
  updateLineNumbers();
  updateHighlight();
  updateCursorPosition();
  markUnsaved();
};

/**
 * Returns the full undo and redo stacks (for debugging).
 * @returns {{ undoStack: string[], redoStack: string[] }}
 */
window.getHistoryStacks = function () {
  return {
    undoStack: [...undoStack],
    redoStack: [...redoStack],
  };
};

/**
 * Returns all event log entries currently in the dashboard.
 * @returns {string[]}
 */
window.getEventLog = function () {
  return Array.from(logList.querySelectorAll('[data-test-id="event-log-entry"]'))
    .map(el => el.textContent.trim());
};

// Expose editor element for testing convenience
window.__editorInstance = {
  element: editor,
  getEditorState: window.getEditorState,
  getHighlightCallCount: window.getHighlightCallCount,
  setEditorContent: window.setEditorContent,
  getHistoryStacks: window.getHistoryStacks,
  getEventLog: window.getEventLog,
};
