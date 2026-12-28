# Architecture

Flow is a desktop productivity / focus-timer app built with **Electron**, **React + Vite + TypeScript**, and a small **Express + Sequelize** backend. The React UI runs in an Electron window (or a normal browser in dev), talks to the backend over HTTP, and talks to Electron's main process over IPC for the timer, mini widget, and window controls.

All paths below are relative to the project root (`D:\Flow`).

---

## 1. Electron Main Process

The "brain" of the desktop app. It runs in Node.js, owns the countdown timer, creates windows, and saves local timer state.

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| Main process entry | Creates the frameless main window (loads `http://localhost:3000` in dev or `dist/index.html` in production), registers the `Ctrl/Cmd+K` global show/hide shortcut, and starts auto-save. | `electron/main.js` |
| Authoritative timer engine | Owns the single source of truth for the timer (`IDLE` / `RUNNING` / `PAUSED`), counts down every second, tracks total focus time and per-day focus minutes, and emits `timer-update` / `timer-complete` events to the windows. Supports adding 5-minute extensions to focus sessions (extension applies to the current session and resets to the base mode duration on stop/completion). | `electron/main.js` |
| Mini widget window | Creates a small transparent, always-on-top, frameless widget window in the top-right corner and loads the plain-HTML widget UI into it. | `electron/main.js` + `electron/widget.html` |
| Widget positioning & resizing | Handles `widget-resize` IPC so the widget can grow downward when its menu opens and stay anchored to the right edge. | `electron/main.js` |
| Widget hide/show logic | Handles `toggle-widget`, `HIDE_WIDGET` (optionally hide temporarily for N minutes), polls the cursor against the widget bounds to emit `widget-hover` (works even over draggable regions), and forwards widget button commands (`START_FOCUS`, `START_BREAK`, `STOP_TIMER`, `SET_CATEGORY`). | `electron/main.js` |
| IPC command handlers | Listens for `timer-command` (`START`, `STOP`, `PAUSE`, `RESUME`, `EXTEND`, `SET_CATEGORY`, `SYNC_CATEGORIES`, `SET_CLIENT`, `SYNC_CLIENTS`, `SET_PROJECT`, `SYNC_PROJECTS`), `widget-command`, `widget-resize`, `window-control` (minimize / maximize / close). | `electron/main.js` |
| Local timer persistence | Saves the timer snapshot as JSON (`user-data.json` in Electron's `app.getPath('userData')`) on changes, every 30s while running, and on quit. Closing the app stops any active timer and writes an `IDLE` snapshot with a full duration; startup never resumes a previous session (even if an older snapshot says `RUNNING`/`PAUSED`, it is normalized to `IDLE`). Focus stats, categories, and the active client/project are still restored. | `electron/main.js` |
| App metadata / scripts | Declares Electron as the entry (`main: electron/main.js`), npm scripts, and dependencies. The Electron dev script waits for Vite (`tcp:3000`) and the backend health check before launching; the server watcher excludes SQLite and log files so DB writes don't restart it. | `package.json` |
| Hidden dev launcher | VBScript wrapper used by the Start Menu shortcut (`Flow.lnk`). Runs `npm run dev` via `wscript.exe` with no visible console window and appends all output to `logs\dev.log`. | `scripts/launch-flow-dev.vbs` |

---

## 2. Preload / IPC Bridge

The secure bridge between the sandboxed renderer pages and the main process.

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| Preload bridge | Exposes `window.electron` with `send`, `receive`, and `removeListener`. Only whitelisted channels are allowed. Used by the React app, the widget HTML, and window controls. | `electron/preload.js` |

**Whitelisted channels**

- Renderer → Main (`send`): `timer-command`, `widget-command`, `toggle-widget`, `widget-resize`, `window-control`
- Main → Renderer (`receive`): `timer-update`, `timer-complete`, `widget-update` (listed but not currently emitted by main), `widget-hover` (sent to the widget when the cursor enters/leaves its bounds)

---

## 3. Renderer (UI)

Everything the user sees. Built with React 19, TypeScript, Tailwind CSS, and `lucide-react` icons. There is no router or state library: `App.tsx` holds the current page in state, and `AuthContext` holds the logged-in user.

### App shell & shared code

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| HTML shell | Vite entry page; loads Inter / Bebas Neue fonts, sets title "Flow", mounts `index.tsx`. (Contains an unused import map.) | `index.html` |
| React entry point | Mounts `<App />` inside `<AuthProvider>`. | `index.tsx` |
| Root app / router | Auth gate (shows `LoginPage` when logged out). Holds current page, current date, day/week view mode, data loading state, and dev-mode toggle. Fetches categories, clients, projects, and planned/actual time blocks from the API, polls every 30s, and does optimistic add/update/delete with rollback. Also provides in-memory client/project CRUD for Guest Mode. Keeps `FocusTimer` mounted (hidden with CSS) so the timer survives page switches, merges the running timer session block into the Mission Control timeline for real-time display, and remembers the vertical timeline scroll position separately for the Home and Plan pages so it is restored after navigating away. Gives the Trends page a full-viewport flex layout while keeping the same global page header/title style as every other page. | `App.tsx` |
| Data fetching client | Single wrapper around `fetch` for all backend calls: `/api` prefix, cookies included, 15s timeout, JSON parsing, global 401 → `UNAUTHORIZED` error, ngrok header. Exports auth, categories, clients, projects, time-block (with client/project filter params), history, reset, and seed functions. | `services/api.ts` |
| Auth context | React context that checks the session on mount (`/api/auth/me`), retrying transient network/startup failures before giving up and only clearing the user on a 401, exposes `login`, `loginAsGuest`, `logout`, `user`, and `isLoading`. Guest users get a fake local user with `isGuest: true`. | `context/AuthContext.tsx` |
| Shared types | TypeScript interfaces for `Category`, `Client`, `Project`, `TimeBlock` (optional `clientId` / `projectId`, plus a client-only `isLive` marker for the active timer preview), `CategoryStat`, `Metric`, and the `TimerState` enum. | `types.ts` |
| Constants | Master/default categories, category color class maps, and legacy mock block arrays. | `constants.ts` |
| Analytics helpers | Pure functions for duration formatting, category breakdown percentages, peak productive hour, total productive minutes, and planned-vs-actual schedule metrics (uses a per-minute bitmask; ignores breaks). | `utils/analytics.ts` |
| Sound manager | Singleton that preloads and plays notification WAVs (`keyboard_click.wav` on start, `chime.wav` on completion, `bubble.wav` on break finish) and stores the mute flag in `localStorage` (`flowstate_muted`). | `utils/SoundManager.ts` |
| Shared dropdown | Reusable select/dropdown used by every form dropdown in the app. Renders a portaled listbox (so scrollable cards and modals never clip it), auto-flips upward near the bottom of the viewport, animates open/close, marks the active option with a green checkmark, and supports keyboard navigation (`ArrowUp` / `ArrowDown` / `Home` / `End` / `Escape`) plus outside-click dismissal. Exports the shared trigger, panel, and option style constants that `FocusTimer`'s custom category menu also reuses. | `components/Dropdown.tsx` |

### Components

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| Sidebar | Fixed left navigation bar with Home, Plan, Projects, Clients, Trends, Focus, optional Test (dev mode only), plus Account and Settings buttons. | `components/Sidebar.tsx` |
| Login / Register page | Username + password login and account creation form, plus a "Guest Mode" button and custom window controls. | `components/LoginPage.tsx` |
| Window controls | Custom minimize / maximize / close buttons that send `window-control` over IPC (used because the Electron window is frameless). | `components/WindowControls.tsx` |
| Focus timer | Pomodoro-style timer UI with Focus 25/50 and Break 5/10 modes, a "+ 5 min" extension button below the timer while a focus timer is running, a portaled, animated, keyboard-accessible category dropdown with an active checkmark and a "Default" (uncategorized) option (add / rename / delete categories; a deleted active category falls back to Default), optional client/project dropdowns sharing the same dropdown style (synced to Electron for persistence and restore), mute toggle, fullscreen toggle, widget toggle, dev "test complete" button, and sound playback. Sends commands to Electron and renders `timer-update` / `timer-complete` events. While a Focus or Break session is running or paused it emits a live-growing preview `TimeBlock` (same category/client/project/title rules as the saved block) for the Mission Control timeline; on completion/stop it saves the session as a time block via the API (optimistically appended in `App.tsx`) using `categoryId: null` when no category is selected. | `components/FocusTimer.tsx` |
| Vertical day timeline | The main day schedule (00:00–24:00 vertical grid). In `plan` mode it lets you drag to create blocks, move/resize blocks, right-click for edit/delete, and pick work vs break; in `review` mode it shows planned blocks as outlines and actual blocks as filled blocks (including the highlighted live timer session while it runs), with a live current-time line. Its block form uses the shared portaled dropdown for work-category selection (with category color dots). Shows project/client tags in block titles and labels. Accepts optional `initialScrollTop` / `onScroll` props so parent pages can restore the previous scroll position after remounting. | `components/VerticalTimeline.tsx` |
| Weekly view | Seven-column week grid (Monday–Sunday) with hour rows, colored blocks per category, a current-time line, and auto-scroll to 8 AM. Block tooltips include project/client tags. | `components/WeeklyView.tsx` |
| Date controller | Previous / next / Today buttons, date picker, and Day / Week toggle. | `components/DateController.tsx` |
| Metrics bar | Two cards: "Commitment Ratio" progress bar (actual vs planned time) and "Adherence Rate" ring (schedule fidelity, missed blocks, unplanned work). | `components/MetricsBar.tsx` |
| Category breakdown | Right-hand "Day Breakdown" panel showing category labels (no icon tiles), time, percentage, and progress bars. | `components/CategoryBreakdown.tsx` |
| Trends page | Minimalist, green-accented productivity dashboard sized to fill the viewport height and width: Focus / Breaks tabs, week/month period navigation, and a responsive 2-row, 6-card grid (consistency ring, cumulative time line chart, highlights, total-time ring, daily time bar chart with average line, and session statistics) with rings and charts scaling to fit. Fetches actual blocks for the selected range from `/api/blocks`; Guest Mode uses in-memory blocks. | `components/TrendsView.tsx` |
| Trends heatmap | GitHub-style 365-day calendar heatmap of productive minutes built from filtered history. No longer used by `TrendsView`; kept as an unused component. | `components/Heatmap.tsx` |
| Projects page | Sidebar page to add, rename, re-link to a client (via the shared dropdown), and delete projects; lists each project's client and shows soft-delete confirmations. | `components/ProjectsPage.tsx` |
| Clients page | Sidebar page to add, rename, and delete clients; shows active project counts and warns that historical sessions keep the deleted name/id. | `components/ClientsPage.tsx` |
| Developer backend console | Dev-mode-only page with "Generate Data" (seed sample blocks/categories) and "Reset Database" buttons, each behind a confirmation modal. | `components/BackendTest.tsx` |
| Settings page | Settings card with the Developer Mode toggle (persisted in `localStorage` as `flowstate_dev_mode`, disabled for guests) and a disabled "Privacy Mode" placeholder. | `components/SettingsPage.tsx` |
| Account page | Change password form, delete-account flow with confirmation, and sign-out button; guests see an "Exit Guest Mode" panel instead. | `components/AccountPage.tsx` |
| Connection warning | Toast shown when the backend cannot be reached. | `components/ConnectionWarning.tsx` |
| Legacy horizontal timeline | Older demo timeline component; no longer imported by `App.tsx` (kept for reference). | `components/Timeline.tsx` |
| Mini widget UI | Standalone HTML/CSS/JS page loaded in the Electron widget window. Shows the current timer ring, time, status and work hours metrics, a draggable body with a clickable menu button, a category list, and a dropdown menu that sends start/stop/timer commands over IPC. If the cursor hovers over the widget for 1 second (tracked via the main process `widget-hover` signal so it works over the draggable body), the widget fades out leaving only the hamburger menu button; leaving the widget restores it. Hover-hiding is suppressed while the widget window is being dragged (`will-move`/`moved`). | `electron/widget.html` |

### Static assets, styling & build config

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| Notification sounds | WAV files played by `SoundManager` (`bubble.wav`, `chime.wav`, `keyboard_click.wav`; an unused `keyboard_click.mp3` also exists). URLs are resolved relative to `import.meta.env.BASE_URL` (`sounds/...`) so they work both on the Vite dev server and under Electron's `file://` production loading; copied to `dist/sounds` on build. | `public/sounds/` |
| App icon | Window icon used by Electron. | `public/icon.png` |
| Favicon | Browser favicon referenced by `index.html`. | `favicon.svg` |
| Bundled fonts | Bebas Neue Pro `.otf` files (the UI currently loads Inter/Bebas Neue from Google Fonts instead). | `public/font/` |
| Global styles / Tailwind entry | Imports Tailwind v4 (`@import "tailwindcss"`) and loads the JS theme via `@config "./tailwind.config.js"`, plus dark base styles, thin `.custom-scrollbar` styling for dropdowns/panels, the `.category-add-form` entrance animation, and Electron drag-region helpers (`.app-drag-region`, `.drag-none`). | `index.css` |
| Tailwind theme | Custom colors (`background`, `card`, `border`, `accent.focus/meeting/break/other`) and font families (`Inter`, `Bebas Neue`), loaded through `@config`. | `tailwind.config.js` |
| PostCSS config | Tailwind v4 PostCSS plugin (`@tailwindcss/postcss`) + autoprefixer. | `postcss.config.js` |
| Vite config | React plugin, `base: './'` for Electron file loading, dev server on port 3000 with `/api` proxied to `http://127.0.0.1:3006`. Watcher ignores `*.sqlite*` and `logs/` so database writes and dev logs do not trigger full page reloads that reset React state. | `vite.config.ts` |
| Vite client types | Reference to `vite/client` so TypeScript 7 recognizes CSS and other Vite side-effect imports. | `vite-env.d.ts` |
| TypeScript config | Strict TS config, `noEmit`, `react-jsx`, includes project and `server`. | `tsconfig.json` |
| Project description | App name/description metadata. | `metadata.json` |

---

## 4. Data & Storage

| Component / Feature | What it does (plain English) | File path |
|---|---|---|
| Backend API server | Express server on port 3006. Defines Sequelize models (`User`, `Category`, `Client`, `Project`, `TimeBlock`), bcrypt password hashing, JWT auth stored in an httpOnly `token` cookie (invalid/expired tokens and unknown users return 401), and all `/api/*` routes. Tries MySQL when `DB_DIALECT=mysql`, falls back to SQLite automatically, then syncs models. Seeds default categories for new users. Clients/projects are soft-deleted (`isDeleted`) so history still resolves names; creating a name that matches a deleted row revives that row and reuses its id. | `server/index.ts` |
| SQLite database | Local database file used by Sequelize (`storage: 'database.sqlite'`, resolved relative to the server's working directory, normally the project root). Holds users, categories, clients, projects, and time blocks. Gitignored so local user data is never committed; Sequelize creates/alters it automatically on startup. | `database.sqlite` (local, ignored) |
| SQLite template | Empty SQLite database with all current tables and zero rows, kept in version control as a clean starting template. Copy it to `database.sqlite` for a fresh local database (or let Sequelize create one). | `database.template.sqlite` |
| MySQL schema reference | SQL DDL for the MySQL database `flowstate` (`Users`, `Categories`, `Clients`, `Projects`, `TimeBlocks` tables, including soft-delete flags and `TimeBlocks.clientId` / `projectId`). Sequelize `sync` creates/alters tables automatically; keep this in sync as documentation/reference. | `schema.sql` |
| Environment config | Backend DB settings (`DB_DIALECT`, `DB_USER`, `DB_PASS`, `DB_NAME`, `DB_HOST`, `DB_PORT`) loaded by `dotenv/config`. When MySQL is unreachable the server uses SQLite. | `.env` |
| Electron timer snapshot | JSON file written by the main process containing timer status, duration, remaining time, total/daily focus stats, active/cached categories, and the active client/project (plus client/project caches) so selections survive restarts. Stored at `app.getPath('userData')/user-data.json`. | `electron/main.js` (runtime file outside repo) |
| Dev launcher log | Appended console output (server, Vite, Electron) from launches via the hidden dev launcher. Created automatically on first launch; `logs/` is gitignored. | `logs/dev.log` (runtime file) |
| Browser localStorage | UI preferences: `flowstate_muted` (sound mute flag) and `flowstate_dev_mode` (developer mode flag). Auth session itself is an httpOnly cookie set by the server, not localStorage. | `utils/SoundManager.ts`, `App.tsx` |
| .gitignore | Ignores `node_modules`, `dist`, logs, local SQLite database files (`database.sqlite` plus journal/WAL files), and editor files. Note: `.env` is not currently ignored. | `.gitignore` |
| README | Minimal AI Studio run instructions (`npm install`, `npm run dev`). | `README.md` |

**API routes (all under `/api`)**

- `GET /health`
- `POST /auth/login`, `POST /auth/register`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `DELETE /auth/account`
- `GET/POST /categories`, `PUT/DELETE /categories/:id`
- `GET/POST /clients`, `PUT/DELETE /clients/:id` (delete is soft; unlinks active projects)
- `GET/POST /projects`, `PUT/DELETE /projects/:id` (delete is soft; optional `clientId`)
- `GET/POST /blocks`, `PUT/DELETE /blocks/:id`, `GET /history` — `blocks` and `history` accept optional `clientId` / `projectId` filters (an id, or `none` for unassigned)
- `POST /reset`, `POST /seed` (dev/test tools; seed creates sample client/project and tags sample blocks)

All data routes are authenticated and scoped to the logged-in `userId`.

---

## 5. How Data Flows

```text
                         ┌────────────────────────────────────────────┐
                         │            Electron Main Process            │
                         │               electron/main.js              │
                         │                                            │
                         │  Timer engine (single source of truth)      │
                         │  Window + widget window management          │
                         │  JSON persistence -> userData/user-data.json│
                         └───────▲──────────────────────┬─────────────┘
                                 │ IPC                  │ IPC
                    timer-command│                      │ timer-update
                    widget-command│                     │ timer-complete
                    window-control│                     │
                         ┌───────┴──────────────────────▼─────────────┐
                         │               Preload bridge                │
                         │        electron/preload.js (window.electron)│
                         └───────▲──────────────────────┬─────────────┘
                                 │                      │
              ┌──────────────────┴───────┐   ┌──────────▼───────────────┐
              │   Main React UI (Renderer)│   │  Mini Widget (Renderer)  │
              │   index.html -> index.tsx │   │  electron/widget.html    │
              │   App.tsx + components/*  │   │  plain HTML/CSS/JS       │
              │   context/AuthContext.tsx │   └──────────────────────────┘
              │   utils/SoundManager.ts   │
              └──────────────┬────────────┘
                             │ fetch /api/*  (Vite proxy in dev,
                             │ direct /api in prod)
                             ▼
              ┌──────────────────────────────────────────┐
              │        Express API server (port 3006)     │
              │            server/index.ts                │
              │   auth (JWT cookie) + categories +        │
              │   time blocks + history + seed/reset      │
              └──────────────────────┬───────────────────┘
                                     │ Sequelize
                         ┌───────────┴────────────┐
                         ▼                        ▼
              ┌───────────────────┐      ┌──────────────────┐
              │ MySQL "flowstate" │ or   │ SQLite fallback  │
              │ (if configured &  │ ───▶ │ database.sqlite  │
              │  reachable)       │      │ (project root)   │
              └───────────────────┘      └──────────────────┘
```

### Typical flows

1. **Start a focus session:** `FocusTimer` plays the click sound and sends `timer-command` → preload → `electron/main.js` starts counting. Each tick is broadcast as `timer-update` back to the React window and the widget. Clicking the "+ 5 min" button (visible while a focus timer is running) sends `EXTEND`, which adds five minutes to the current focus session's remaining and total time. Selecting a client/project sends `SET_CLIENT` / `SET_PROJECT` and syncs lists with `SYNC_CLIENTS` / `SYNC_PROJECTS`; the main process persists the active tags in `user-data.json` and restores them on launch. While the timer runs, each tick updates a live preview block in the Mission Control timeline for both Focus and Break sessions. On completion/stop, `timer-complete` makes `FocusTimer` play the chime and `POST /api/blocks` saves the session with its category/client/project (`categoryId` is stored as `NULL` when the "Default" uncategorized option is active); `App.tsx` optimistically appends the saved block and refreshes its data.
2. **Plan a day:** In `App.tsx`, Plan page edits go to `VerticalTimeline`, which calls `handleAddBlock` / `handleUpdateBlock` / `handleDeleteBlock`; `App.tsx` updates state optimistically and calls `services/api.ts` → Express → Sequelize → database, rolling back on error.
3. **Login:** `LoginPage` → `AuthContext` → `services/api.ts` → `/api/auth/login`. The server sets an httpOnly JWT cookie valid for 30 days; later requests include it automatically, so login persists for a month. On startup the dev `electron` script waits for both Vite and the backend health endpoint, and `AuthContext` retries transient `/auth/me` failures, so a slow backend start does not appear as a logout. Invalid/expired tokens return 401.
4. **Guest mode:** `AuthContext.loginAsGuest()` sets a local fake user. No network calls are made; blocks, clients, projects, and history live only in React state until the page reloads.
5. **Widget interaction:** The widget receives `timer-update` via preload, renders the ring/time/metrics, and sends `widget-command` / `widget-resize` back to the main process. The widget UI is intentionally unchanged for client/project support and simply ignores the extra `activeClient` / `activeProject` payload fields.
6. **Manage clients/projects:** Projects/Clients sidebar pages call `services/api.ts` → `/api/projects` / `/api/clients` CRUD routes. Deletes are soft so historical `TimeBlocks` still resolve names, and re-creating a deleted name revives the same id. The Trends page fetches actual blocks for the selected week/month range via `GET /api/blocks` (or uses in-memory blocks in Guest Mode) and derives all charts and statistics locally.
