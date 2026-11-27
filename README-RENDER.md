# KAVORA — Render deployment + JSON Data Saver

KAVORA runs as a Node.js web service with its own account system, JSON-backed data persistence and WebSocket game-session server.

## Included

- KAVORA registration and login (`/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout`).
- Passwords hashed with Node.js `scrypt`; session tokens are random and stored as SHA-256 hashes.
- **KAVORA Data Saver:** application tables are restored into an in-memory query engine and saved to `kavora-data.json` after every committed write, using an atomic file replacement.
- Uploaded binary assets are stored beside the JSON snapshot as `blob-*.bin` with matching `blob-*.type` files.
- Catalog purchases, balances/ledger entries, avatar loadouts, friend requests, notifications, published games, play counts and account records are included in the JSON snapshot.
- New game-session transport at `/multiplayer`, implemented in `game-session-server.mjs` and `kavora-game-session.js`. Each game room has one live player record per authenticated account ID.

## Render deployment

1. Push the contents of this folder to the GitHub repository.
2. Keep `DATA_DIR=/var/data/kavora` configured (already present in `render.yaml`).
3. **Important:** Render Free web services cannot attach persistent disks. For data that survives deploys, restarts and spin-downs, the KAVORA service must use a paid plan that supports persistent disks, with a disk mounted at `/var/data`. This changes Render billing, so the account owner must approve it first.
4. In Render's service **Disks** settings, attach a disk with mount path `/var/data`.
5. Deploy the service. KAVORA creates `/var/data/kavora/kavora-data.json` automatically.
6. Keep one service instance (`numInstances: 1`); this local JSON store is designed for one writer and one attached disk.
7. Open the service URL and sign in.

If you keep the service on Free, the Data Saver still writes JSON while the process is running, but Render can discard those local files when the service restarts, spins down or redeploys. That configuration is not durable.

## Local development

Node.js 22.5+ is required.

```bash
npm install
npm run check
npm start
```

By default, local data is stored in `./data/kavora-data.json`. Set `DATA_DIR` to change the directory.

## Notes

- The JSON snapshot is replaced atomically after each successful write/batch. If a snapshot cannot be written, the request fails rather than silently reporting a saved change.
- Passwords are not stored in plaintext; session tokens are stored only as hashes.
- Uploaded binary assets live alongside the JSON snapshot and must be included in backups.
- Live game-session room state is temporary and is rebuilt when players join after a server restart. It is not account data and is not written to the JSON Data Saver.
- Keep the mounted data directory private and make backups of `kavora-data.json` plus all `blob-*` files.
- Robux top-ups through third-party tip comments remain disabled; KAVORA's internal balance and ledger APIs remain available.

## Catálogo reducido para GitHub

Para reducir el tamaño del directorio `uploads`, esta edición conserva cinco elementos en cada categoría principal del catálogo: **Accessories (5)**, **Clothing (5)** y **Faces (5)**. También se mantienen los recursos de interfaz, Studio, sonidos, rig y las texturas que el código todavía utiliza. Se eliminaron archivos de subida que no tenían referencias en el proyecto.


## GitHub web upload (fewer than 100 files)

The individual files in `uploads/` are bundled into the single `uploads.zip` archive.
Keep `uploads.zip` in the project root. During `npm install`, the `postinstall` script
extracts the assets back into `uploads/`, so the game and Studio continue using the
same asset paths. Do not delete `uploads.zip` from the repository.

The Render startup server imports `WebSocketServer` using the supported named export
from `ws`, fixing the startup crash seen with Node.js 24.

## Changelog (Fix2)

- Desktop browsers now get the desktop layout; the compact mobile shell only applies to phones, tablets and narrow windows.
- The Sign in button lives in the top bar (desktop) and in the More panel (mobile) instead of floating over the menu.
- Catalog: working search button, sort menu and Buy Robux on desktop; overlapping controls fixed on tablets.
- Previous game-network implementation was retired and replaced by a new account-keyed session manager. One account can own only one avatar record per game room; a newer tab replaces its older socket, and a late close from the old socket cannot remove the replacement.
- Studio: new **StarterGui** service with ScreenGui, Frame, ScrollingFrame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, UICorner and UIListLayout (see `gui-runtime.js`). GUIs preview in the viewport, run in Play and in published games. Scripts cannot modify GUI properties yet.
- Studio: renaming objects in the Properties panel no longer produces `[object FocusEvent]`.
- Server: `/data`, `/node_modules`, `/scripts` and server source files are no longer served over HTTP.


## Changelog (Fix3)

- Friend search now looks up registered KAVORA accounts directly, case-insensitively. A user no longer needs to have launched the same game before they can be found or receive a friend request.
- Legacy socket bookkeeping, browser-tab player keys, physics-owner replication and the previous `room` export were removed. The new session manager accepts ordered movement packets, broadcasts authoritative 20 Hz room snapshots, and carries R6 animation state.
- Added integration coverage for free catalog purchase + ownership verification, account-directory friend search and immediate movement replication.
- Account sessions, catalog ownership, Robux ledger, avatar loadouts, social data and published content are persisted automatically by KAVORA JSON Data Saver. There is no separate client-side save bot to run; the server-side data layer performs the saves.

## Changelog (JSON Data Saver)

- Removed the PostgreSQL client and the local on-disk SQLite database dependency from the Render runtime.
- Added KAVORA's JSON snapshot store with atomic writes, automatic restore on startup and a health response identifying `kavora-json-files` persistence.
- All application table writes and multi-statement batches are persisted to `kavora-data.json`; uploaded assets are stored in the same data directory.
- Added best-effort first-start migration from an existing `data/kavora.sqlite` file and its legacy `blobs-*` assets when those files are still present.
- Added `DATA-SAVER.md` with Render persistent-disk setup, local development and backup instructions.

## KAVORA SignUp and Player Profiles update

- The public entry route `/` redirects visitors without a session to `/SignUp`.
- `/SignUp` provides a combined registration/login landing page using `signup-city-bg.png` and `signup-game-preview.png`.
- `/profile?username=<username>` displays the selected account's R6 avatar, published places, and friends.
- `GET /api/profile?username=<username>` serves public profile information from the KAVORA JSON Data Saver's SQLite-compatible in-memory layer; committed changes continue to persist through the existing JSON snapshot.
- The profile avatar preview reads the selected account's saved avatar loadout rather than the viewer's local avatar settings.

Run `npm run check` after editing. The profile page and signup flow should also be tested against a deployed instance with at least two registered accounts before considering the update production-verified.

## Game-session rebuild

- Replaced the previous WebSocket room implementation instead of layering more deduplication patches onto it.
- Server room identity is now `(gameId, authenticated userId)`, not a transient socket ID or client-generated tab key.
- One account produces one remote R6 avatar per game room. A new tab replaces the previous socket; stale close callbacks are identity-checked and cannot delete the replacement.
- Clients send ordered position, yaw, velocity, health and R6 animation-state updates. The server validates and stores the latest state, then publishes 20 Hz snapshots.
- Remote rigs are keyed by account ID and interpolated between received snapshots. Join, leave, chat and reconnect paths use the same session identity.
- Studio Playtest remains local-only and no longer creates a fake network room. Shared physics-owner replication from the old system was removed; each client simulates its local world.
- Run `npm run check` and `npm run test:multiplayer` to validate syntax and the session manager's join, movement, animation, replacement, chat and cleanup behavior. A deployed two-browser visual test is still required for end-to-end confirmation.
