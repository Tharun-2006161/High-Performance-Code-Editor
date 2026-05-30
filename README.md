# CodeFlow Editor

A browser-based VS Code-style code editor built with vanilla JavaScript and Vite, featuring advanced keyboard shortcut handling, a real-time event debugging dashboard, undo/redo history, debounced syntax highlighting, and full Docker support.

---

## Features

| Feature | Shortcut |
|---|---|
| **Save** | `Ctrl+S` / `Cmd+S` |
| **Undo** | `Ctrl+Z` / `Cmd+Z` |
| **Redo** | `Ctrl+Shift+Z` / `Cmd+Shift+Z` |
| **Indent** (Tab) | `Tab` |
| **Outdent** | `Shift+Tab` |
| **Auto-indent on Enter** | `Enter` |
| **Toggle Comment** | `Ctrl+/` / `Cmd+/` |
| **Chord Shortcut** | `Ctrl+K` → `Ctrl+C` (within 2s) |
| **Cancel chord** | `Escape` |

### Core Capabilities

- **Keyboard Event Handling**: Uses `keydown` for shortcuts/special keys and `input` for text changes (modern standard).
- **Undo/Redo Stack**: Array-based history stacks — every content change creates a new entry.
- **IME Composition Support**: Listens to `compositionstart/update/end` to correctly handle languages like Japanese, Chinese, Korean.
- **Debounced Syntax Highlighting**: Highlight logic runs at most once per 200ms of idle typing — verified via `window.getHighlightCallCount()`.
- **Cross-platform Modifiers**: All shortcuts support both `Ctrl` (Windows/Linux) and `Cmd` (macOS).
- **Event Dashboard**: Real-time log panel displaying every `keydown`, `keyup`, `input`, and `composition` event fired from the editor.

---

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) v18 or later
- [npm](https://npmjs.com/) v9 or later

### Local Development

```bash
# Clone and enter the project
cd code-Editor

# Copy environment variables
cp .env.example .env

# Install dependencies
npm install

# Start the development server
npm run dev
```

The app will be available at [http://localhost:3000](http://localhost:3000).

---

## Docker

### Using Docker Compose (recommended)

```bash
# Build and start the container
docker-compose up --build

# Run detached
docker-compose up --build -d

# Stop
docker-compose down
```

The app will be accessible at [http://localhost:3000](http://localhost:3000).

The `docker-compose.yml` includes a **healthcheck** that polls `http://localhost:3000` every 10 seconds until the server is up.

### Verify Container Health

```bash
# Check container status (should show "healthy" after ~30s)
docker-compose ps

# Or via Docker directly
docker inspect --format='{{.State.Health.Status}}' $(docker ps -q)
```

---

## Environment Variables

Copy `.env.example` to `.env` before running locally.

| Variable | Default | Description |
|---|---|---|
| `APP_PORT` | `3000` | Port the application server listens on |
| `NODE_ENV` | `development` | Runtime environment mode |

---

## Project Structure

```
code-Editor/
├── index.html              # Main HTML (editor + dashboard layout)
├── vite.config.js          # Vite dev server config
├── package.json            # Dependencies and npm scripts
├── Dockerfile              # Docker image definition
├── docker-compose.yml      # Container orchestration
├── .env.example            # Environment variable documentation
├── README.md               # This file
└── src/
    ├── main.js             # Core application logic
    └── styles.css          # Full dark-theme stylesheet
```

---

## Automated Testing API

The application exposes these functions on the `window` object for automated verification:

### `window.getEditorState()`

Returns the current editor state.

```js
window.getEditorState();
// => { content: "hello world", historySize: 3 }
```

### `window.getHighlightCallCount()`

Returns the number of times the syntax highlight function has run. Use to verify debouncing (should be 1 after rapid typing, not N).

```js
window.getHighlightCallCount();
// => 1
```

### `window.setEditorContent(string)`

Programmatically sets editor content and pushes to history. Useful for test setup.

```js
window.setEditorContent('const x = 1;');
```

### `window.getEventLog()`

Returns an array of text content from all event log entries in the dashboard.

```js
window.getEventLog();
// => ["action  Action: Save  10:45:23.001", ...]
```

### `window.getHistoryStacks()`

Returns the raw undo and redo stacks for debugging.

```js
window.getHistoryStacks();
// => { undoStack: ["", "h", "he", ...], redoStack: [] }
```

---

## Required `data-test-id` Elements

| `data-test-id` | Element | Description |
|---|---|---|
| `editor-container` | `<div>` | Main editor wrapper |
| `editor-input` | `<textarea>` | The editable code area |
| `event-dashboard` | `<div>` | Right-side event log panel |
| `event-log-list` | `<div>` | Container holding log entries |
| `event-log-entry` | `<div>` (per event) | Individual event log row |

---

## Design Decisions

### Why `keydown` for shortcuts?

`keydown` fires **before** any character is inserted into the DOM, which allows calling `event.preventDefault()` to block the browser's default behavior (e.g., preventing `Ctrl+S` from opening the save dialog). It also fires for **every** key including non-character keys like `Tab`, `Escape`, `Enter`, and modifier-only presses— unlike the deprecated `keypress` event.

### Why `input` for text tracking?

The `input` event fires **after** any content modification, including:
- Regular typing
- Clipboard paste (`Ctrl+V`)
- IME composition
- Drag-and-drop text

This makes it the reliable single source of truth for "the editor's content just changed."

### Undo/Redo Stack Design

Two arrays are used:
- `undoStack`: holds past states (current state is always the **last** element)
- `redoStack`: holds future states (cleared on any new edit)

**Undo**: pop from `undoStack` → push to `redoStack` → apply the new last element of `undoStack`.  
**Redo**: pop from `redoStack` → push to `undoStack` → apply that state.

### Debouncing Strategy

A `debounce(fn, 200)` wrapper wraps `runSyntaxHighlight()`. Each call to `updateHighlightDebounced()` resets the 200ms timer. Syntax highlighting only executes once after typing stops, preventing lag during rapid input.

### IME Composition Handling

`compositionstart` sets `isComposing = true`, preventing intermediate IME states from being pushed to the undo stack. `compositionend` resets the flag and pushes the final composed text as a single history entry.

### Cross-platform Modifier Detection

All shortcut handlers check `event.ctrlKey || event.metaKey` to support both Windows/Linux (`Ctrl`) and macOS (`Cmd`) in all evaluation environments.

---

## License

MIT
# High-Performance-Code-Editor
