# AGENTS.md

Guidance for AI coding agents working on **Flow** (Electron + React/Vite/TypeScript + Express/Sequelize). Read `ARCHITECTURE.md` first for the file-by-file map.

## Commands

Run from the project root.

| Task | Command |
|---|---|
| Install dependencies | `npm install` |
| Run everything (server + Vite + Electron) | `npm run dev` |
| Run in browser only (server + Vite, no Electron) | `npm run dev:web` |
| Backend only (Express + `tsx --watch`, port 3006) | `npm run server` |
| Frontend only (Vite dev server, port 3000) | `npm run client` |
| Electron only (waits for port 3000, dev mode) | `npm run electron` |
| Typecheck | `npx tsc --noEmit` |
| Production build (typecheck + Vite bundle to `dist/`) | `npm run build` |

- **Testing:** there is no automated test runner, no `test` script, and no test files. Verify changes with `npx tsc --noEmit`, `npm run build`, and manual checks in `npm run dev` (logged-in user and Guest Mode; Electron and browser-only where relevant).
- `npm run build` only produces the Vite bundle (`dist/`) — there is no Electron installer/packaging step configured.
- Dev URLs: React `http://localhost:3000`; API `http://127.0.0.1:3006/api` proxied by Vite. In dev Electron loads `http://localhost:3000`; otherwise it loads `dist/index.html`.

## Coding conventions

### General
- TypeScript strict mode; React 18 function components with hooks. No class components (except the `SoundManager` singleton utility).
- Named exports for components/utilities (`export const Foo: React.FC<Props> = ...`). `App.tsx` is the only default export. Shared types live in `types.ts`.
- Styling is Tailwind utility classes inline. Use theme tokens from `tailwind.config.js` (`bg-background`, `bg-card`, `border-border`, `text-accent-focus`, `accent-meeting`, `accent-break`, `accent-other`) and existing dark palette hexes (`#0f1117`, `#1a1d24`, `#2a2d36`) rather than inventing new colors. Fonts: `font-display` (Bebas Neue) for headings, `font-sans` (Inter) for body.
- Icons come from `lucide-react`. Do not add UI/state/routing libraries without a strong reason: there is no router (page is a string in `App.tsx` state), no Redux/Zustand, and auth is React context (`context/AuthContext.tsx`).
- Directory layout: `components/` UI, `context/` React contexts, `services/` API client, `utils/` pure helpers/singletons, `electron/` main process + preload + widget HTML, `server/` Express backend, `public/` static assets.

### Data & dates
- All HTTP calls go through `services/api.ts` (`fetchWithTimeout`, `/api` prefix, `credentials: 'include'`). Add new endpoints there rather than calling `fetch` in components. A 401 throws `UNAUTHORIZED`.
- Categories use `type: 'focus' | 'meeting' | 'break' | 'other'`. Time blocks are `TimeBlock` objects (`id`, `title`, `app`, `date`, `startTime`, `endTime` in `HH:MM`, `durationMinutes`, `type`, `categoryId`, optional `clientId` / `projectId`, `isPlanned`). Breaks are generally excluded from productivity metrics (`utils/analytics.ts`).
- Clients and Projects are per-user, optionally linked (`Project.clientId`), and soft-deleted (`isDeleted`) so historical sessions keep their ids/names. Creating a name that matches a deleted row revives that row (same id); deleting a client unlinks its active projects, and historical blocks are never rewritten. Guest mode keeps client/project CRUD and tag selections in React/session state only.
- Dates are stored as local `YYYY-MM-DD` strings. Convert using the `getTimezoneOffset()` pattern already used in `App.tsx`, `FocusTimer.tsx`, `Heatmap.tsx`, and `server/index.ts` — do not use plain `toISOString()` on local dates.
- Guest mode (`user.isGuest`) must bypass backend persistence and keep changes in React state. Guard any new feature that calls the API or modifies persistent data.
- Dev-only features (Test page, seed/reset, dev timer shortcut) must stay hidden unless `isDevMode` is true and the user is not a guest.

### Electron / IPC
- `electron/main.js` is the single source of truth for the timer. Never duplicate countdown logic in React; send `timer-command` and render `timer-update` / `timer-complete`.
- Always guard IPC usage with `if ((window as any).electron)` so the app still works in browser-only dev (`npm run dev:web`).
- Preload whitelists channels. If you add a channel, update `validChannels` in `electron/preload.js` and clean up listeners via `removeListener`.
- The widget (`electron/widget.html`) is plain HTML/CSS/JS (no React/bundler) and receives the same `timer-update` payload as the main window.
- Main-process persistence is JSON at `app.getPath('userData')/user-data.json`; keep new timers state serializable (no functions/handles).

### Backend & storage
- Backend is `server/index.ts` (Express + Sequelize, port 3006). Models and routes live there; all data queries must be scoped to `req.user.id` (JWT from the `token` cookie verified by `verifyToken`).
- Default config is MySQL (`DB_DIALECT=mysql`) with automatic fallback to SQLite (`DB_STORAGE || 'database.sqlite'` in the server working directory, normally project root). Keep `schema.sql` aligned when models change.
- `.env` is loaded via `dotenv/config`. Do not commit real secrets; treat `.env` as sensitive. `.env` is currently not listed in `.gitignore`.
- `database.sqlite` holds local user data and is gitignored (along with journal/WAL files). Keep the empty-schema `database.template.sqlite` up to date when models change; copy it to `database.sqlite` for a fresh local database, or let Sequelize create it on startup.
- Sound assets live in `public/sounds/` and are referenced by `utils/SoundManager.ts` via `/sounds/...` (Vite serves `public/` at root and copies it to `dist/`). Because Vite uses `base: './'` for Electron, prefer `import.meta.env.BASE_URL` if touching asset URLs.

### Code style
- Match surrounding style: 2-space indent in most TS/TSX, 4-space in parts of `App.tsx`/`server/index.ts`; single quotes; semicolons; section headers like `// --- SECTION ---`.
- Keep optimistic UI updates paired with rollback on failure (see `App.tsx` block handlers).
- Prefer small, pure helpers for calculations and put them in `utils/` (see `utils/analytics.ts`).

## Required documentation maintenance

**Whenever you add, remove, rename, move, or materially change a file, feature, IPC channel, API route, or storage mechanism, update `ARCHITECTURE.md` in the same change.** Keep its component tables and the data-flow diagram accurate and beginner-friendly.
