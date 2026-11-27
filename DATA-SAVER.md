# KAVORA Data Saver (JSON)

KAVORA now uses its own JSON-backed persistence layer. The app keeps its existing D1-style query interface internally, but the runtime database is in-memory and every committed write is saved to `kavora-data.json` using an atomic temporary-file + rename operation.

## What is saved

- Accounts (user IDs, usernames, password hashes and salts)
- Login sessions (token hashes only)
- Catalog purchases, balances/ledger entries and custom catalog listings
- Avatar loadouts
- Friend requests and notifications
- Published games, play counts and player history
- Other application tables defined in `server.js`
- Uploaded binary assets are stored alongside the JSON snapshot as `blob-*.bin` and `blob-*.type`

Passwords are never stored in plaintext. Session tokens are hashed before storage.

## Render setup required for durable storage

Render Free web services have an ephemeral filesystem and cannot attach persistent disks. A JSON file written by a Free service can disappear after a restart, spin-down or deploy. Durable local JSON files on Render therefore require a paid web-service instance with a persistent disk.

1. Upgrade the KAVORA web service to a plan that supports persistent disks (this changes Render billing; do not do it unless the account owner approves).
2. In the service's **Disks** settings, attach a disk with mount path `/var/data`.
3. Keep the environment variable `DATA_DIR=/var/data/kavora` (already included in `render.yaml`).
4. Redeploy. The server creates `/var/data/kavora/kavora-data.json` automatically.
5. Keep `numInstances: 1`; this file-based store is designed for one server instance and a single local disk.

If the service remains on Free, the Data Saver still works during runtime, but it is not durable across Render restarts or deploys. Do not treat that mode as a safe production backup.

## Local development

By default, data is stored in `./data/kavora-data.json`. To choose another location, set `DATA_DIR` before starting the server.

## Backup

Copy `kavora-data.json` and all `blob-*` files from the mounted data directory while the service is stopped or while using a consistent filesystem snapshot. Keep backups private because account records and password hashes are sensitive.


## Economy and creator rewards

- Catalog creators receive 70% of the listed Robux price for each successful paid sale; the buyer pays the full listed price.
- Game-time rewards grant 1 Robux per second only while the account has an active authenticated KAVORA game-session WebSocket connection.
- Game-time rewards are rate-limited server-side and capped at 3,600 Robux per account per UTC day.
- Credits page is a community credits page; the account balance remains the virtual KAVORA Robux balance.
