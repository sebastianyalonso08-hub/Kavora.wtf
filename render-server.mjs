import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import WebSocket, { WebSocketServer } from 'ws';
import worker, { schema } from './server.js';
import { GameSessionServer } from './game-session-server.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 10000);
// Set DATA_DIR to a directory inside Render's attached persistent disk.
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const SNAPSHOT_FILE = path.join(DATA_DIR, 'kavora-data.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

// KAVORA Data Saver: SQL-compatible in-memory engine + durable JSON snapshots.
// The existing application routes continue using their D1-style query interface,
// while every committed write is synchronously persisted to an atomic JSON file.
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON;');
sqlite.exec(schema);
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS kavora_accounts (
    user_id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS kavora_sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS kavora_blobs (
    blob_key TEXT PRIMARY KEY, content_type TEXT NOT NULL, body BLOB NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

function jsonReplacer(_key, value) {
  if (value instanceof Uint8Array) return { $kavoraBinary: Buffer.from(value).toString('base64') };
  if (Buffer.isBuffer(value)) return { $kavoraBinary: value.toString('base64') };
  return value;
}
function jsonReviver(_key, value) {
  if (value && typeof value === 'object' && typeof value.$kavoraBinary === 'string') {
    return Buffer.from(value.$kavoraBinary, 'base64');
  }
  return value;
}
function atomicWrite(filePath, contents) {
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
  const fd = fs.openSync(tempPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, contents);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(tempPath, filePath);
  try {
    const dirFd = fs.openSync(path.dirname(filePath), 'r');
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
  } catch {}
}
function listDataTables() {
  return sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map(row => row.name);
}
function saveDataSnapshot() {
  const tables = {};
  for (const table of listDataTables()) {
    // Table names originate only from sqlite_master created by KAVORA's schema.
    tables[table] = sqlite.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`).all();
  }
  const snapshot = {
    format: 'kavora-json-data-saver',
    version: 1,
    savedAt: new Date().toISOString(),
    tables
  };
  atomicWrite(SNAPSHOT_FILE, JSON.stringify(snapshot, jsonReplacer));
}
function migrateLegacySqlite() {
  const candidates = [...new Set([path.join(DATA_DIR, 'kavora.sqlite'), path.join(ROOT, 'data', 'kavora.sqlite')])];
  const legacyPath = candidates.find(candidate => fs.existsSync(candidate));
  if (!legacyPath) return false;
  const legacy = new DatabaseSync(legacyPath);
  try {
    const oldTables = new Set(legacy.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all().map(row => row.name));
    const knownTables = listDataTables();
    sqlite.exec('PRAGMA foreign_keys = OFF; BEGIN');
    try {
      for (const table of knownTables) {
        if (!oldTables.has(table)) continue;
        const safeTable = table.replaceAll('"', '""');
        for (const row of legacy.prepare(`SELECT * FROM "${safeTable}"`).all()) {
          const columns = Object.keys(row);
          if (!columns.length) continue;
          const quoted = columns.map(column => `"${column.replaceAll('"', '""')}"`).join(',');
          const placeholders = columns.map(() => '?').join(',');
          sqlite.prepare(`INSERT OR REPLACE INTO "${safeTable}" (${quoted}) VALUES (${placeholders})`).run(...columns.map(column => row[column]));
        }
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      try { sqlite.exec('ROLLBACK'); } catch {}
      throw error;
    } finally { sqlite.exec('PRAGMA foreign_keys = ON;'); }
  } finally { legacy.close(); }

  // Preserve legacy uploaded files when the old local data directory is still available.
  const oldDir = path.dirname(legacyPath);
  for (const name of fs.readdirSync(oldDir)) {
    if (!name.startsWith('blobs-')) continue;
    const isType = name.endsWith('.type');
    const key = name.slice(6, isType ? -5 : undefined);
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) continue;
    const destination = path.join(DATA_DIR, isType ? `blob-${key}.type` : `blob-${key}.bin`);
    if (!fs.existsSync(destination)) atomicWrite(destination, fs.readFileSync(path.join(oldDir, name)));
  }
  console.log(`KAVORA Data Saver migrated legacy SQLite data from ${legacyPath}`);
  return true;
}
function loadDataSnapshot() {
  if (!fs.existsSync(SNAPSHOT_FILE)) return false;
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'), jsonReviver);
  if (snapshot?.format !== 'kavora-json-data-saver' || snapshot?.version !== 1 || !snapshot.tables) {
    throw new Error('KAVORA Data Saver: unsupported or invalid JSON snapshot');
  }
  sqlite.exec('PRAGMA foreign_keys = OFF; BEGIN');
  try {
    const knownTables = new Set(listDataTables());
    for (const [table, rows] of Object.entries(snapshot.tables)) {
      if (!knownTables.has(table) || !Array.isArray(rows)) continue;
      for (const row of rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const columns = Object.keys(row);
        if (!columns.length) continue;
        const quoted = columns.map(column => `"${column.replaceAll('"', '""')}"`).join(',');
        const placeholders = columns.map(() => '?').join(',');
        sqlite.prepare(`INSERT OR REPLACE INTO "${table.replaceAll('"', '""')}" (${quoted}) VALUES (${placeholders})`)
          .run(...columns.map(column => row[column]));
      }
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    try { sqlite.exec('ROLLBACK'); } catch {}
    throw error;
  } finally { sqlite.exec('PRAGMA foreign_keys = ON;'); }
  return true;
}
const restored = loadDataSnapshot();
const migrated = !restored && migrateLegacySqlite();
if (!restored) saveDataSnapshot();
console.log(`KAVORA Data Saver ${restored ? 'restored' : migrated ? 'migrated' : 'initialized'} · JSON · ${SNAPSHOT_FILE}`);

function sqliteRun(sql, ...values) {
  const result = sqlite.prepare(sql).run(...values);
  saveDataSnapshot();
  return result;
}
class D1Statement {
  constructor(sql) { this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first(column) {
    const row = sqlite.prepare(this.sql).get(...this.values) || null;
    return column ? (row?.[column] ?? null) : row;
  }
  async all() { return { results: sqlite.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = sqliteRun(this.sql, ...this.values);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
const DB = {
  prepare(sql) { return new D1Statement(sql); },
  async batch(statements) {
    const results = [];
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      for (const statement of statements) {
        const result = sqlite.prepare(statement.sql).run(...statement.values);
        results.push({ success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } });
      }
      sqlite.exec('COMMIT');
      saveDataSnapshot();
      return results;
    } catch (error) {
      try { sqlite.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }
};

const gameSessions = new GameSessionServer();
const activeUsers = gameSessions.activeUsers;
const env = { DB, ACTIVE_USERS: activeUsers, GAME_SESSIONS: gameSessions, BLOB: {
  async put(key, data, options = {}) {
    const safe = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    const bytes = Buffer.from(data);
    const contentType = options.contentType || 'application/octet-stream';
    atomicWrite(path.join(DATA_DIR, `blob-${safe}.bin`), bytes);
    atomicWrite(path.join(DATA_DIR, `blob-${safe}.type`), contentType);
    const base = process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${PORT}`;
    return { url: `${base}/_blob/${encodeURIComponent(safe)}` };
  }
}};

function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function passwordHash(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}
async function accountForToken(token) {
  if (!token || token.length < 32) return null;
  const tokenHash = hashToken(token);
  const row = sqlite.prepare(`
    SELECT a.user_id, a.username FROM kavora_sessions s
    JOIN kavora_accounts a ON a.user_id=s.user_id
    WHERE s.token_hash=? AND datetime(s.expires_at) > datetime('now')
  `).get(tokenHash);
  return row || null;
}
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  sqliteRun(
    `INSERT INTO kavora_sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))`,
    tokenHash, userId
  );
  return token;
}
function publicAccount(account) {
  return { id: account.user_id, username: account.username };
}
async function authRoute(req, res, url) {
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
    res.end(JSON.stringify(data));
  };
  if (req.method === 'GET' && url.pathname === '/api/auth/me') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const account = await accountForToken(token);
    return send(200, { signedIn: !!account, user: account ? publicAccount(account) : null });
  }
  if (req.method === 'POST' && ['/api/auth/register','/api/auth/login','/api/auth/logout'].includes(url.pathname)) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch {}
    if (url.pathname === '/api/auth/logout') {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (token) {
        sqliteRun('DELETE FROM kavora_sessions WHERE token_hash=?', hashToken(token));
      }
      return send(200, { ok: true });
    }
    const username = String(body.username || '').trim();
    const key = username.toLowerCase();
    const password = String(body.password || '');
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return send(400, { error:'El usuario debe tener 3-20 caracteres: letras, números o _.' });
    if (password.length < 8 || password.length > 128) return send(400, { error:'La contraseña debe tener entre 8 y 128 caracteres.' });
    if (url.pathname === '/api/auth/register') {
      const userId = crypto.randomUUID();
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = passwordHash(password, salt);
      try {
        sqliteRun(
          'INSERT INTO kavora_accounts(user_id,username,username_key,password_hash,password_salt) VALUES(?,?,?,?,?)',
          userId, username, key, hash, salt
        );
      } catch (error) {
        if (error.code === '23505' || /UNIQUE constraint/i.test(error.message)) return send(409, { error:'Ese nombre de usuario ya está registrado.' });
        throw error;
      }
      const token = await createSession(userId);
      return send(201, { token, user: { id:userId, username } });
    }
    const account = sqlite.prepare('SELECT * FROM kavora_accounts WHERE username_key=?').get(key);
    if (!account || !crypto.timingSafeEqual(Buffer.from(passwordHash(password, account.password_salt)), Buffer.from(account.password_hash))) {
      return send(401, { error:'Usuario o contraseña incorrectos.' });
    }
    const token = await createSession(account.user_id);
    return send(200, { token, user: publicAccount(account) });
  }
  return send(404, { error:'Not found' });
}

const mime = (file) => ({ '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.obj':'text/plain; charset=utf-8','.mtl':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8','.mesh':'application/octet-stream','.wav':'audio/wav','.mp3':'audio/mpeg','.otf':'font/otf' }[path.extname(file).toLowerCase()] || 'application/octet-stream');

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type':'application/json', 'Cache-Control':'no-store' });
      res.end(JSON.stringify({ ok:true, service:'KAVORA', persistence: 'kavora-json-files' }));
      return;
    }
    if (url.pathname === '/api/profile' && req.method === 'GET') {
      const username = String(url.searchParams.get('username') || '').trim();
      const account = sqlite.prepare('SELECT user_id, username, created_at FROM kavora_accounts WHERE username_key=?').get(username.toLowerCase());
      if (!account) { res.writeHead(404, {'Content-Type':'application/json'}).end(JSON.stringify({error:'Player not found'})); return; }
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const viewer = await accountForToken(token);
      const loadout = sqlite.prepare('SELECT face_id, hair_id, face_accessory_id, hat_id, shirt_id, pants_id, body_colors, updated_at FROM avatar_loadouts WHERE user_id=?').get(account.user_id) || null;
      const games = sqlite.prepare('SELECT id, name, description, thumbnail_url, created_at FROM published_games WHERE user_id=? ORDER BY updated_at DESC LIMIT 12').all(account.user_id);
      const friendRows = sqlite.prepare(`SELECT CASE WHEN user_id=? THEN recipient_user_id ELSE user_id END AS id, CASE WHEN user_id=? THEN recipient_username ELSE sender_username END AS username FROM friend_requests WHERE status='accepted' AND (user_id=? OR recipient_user_id=?) ORDER BY responded_at DESC LIMIT 24`).all(account.user_id, account.user_id, account.user_id, account.user_id);
      let relationship = null;
      if (viewer && viewer.user_id !== account.user_id) relationship = sqlite.prepare(`SELECT status FROM friend_requests WHERE (user_id=? AND recipient_user_id=?) OR (user_id=? AND recipient_user_id=?) ORDER BY id DESC LIMIT 1`).get(viewer.user_id, account.user_id, account.user_id, viewer.user_id)?.status || null;
      const result = {user:{id:account.user_id, username:account.username, createdAt:account.created_at, isSelf:viewer?.user_id===account.user_id, relationship, loadout, games, friends:friendRows}};
      res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result)); return;
    }
    if (url.pathname.startsWith('/api/auth/')) return await authRoute(req, res, url);
    if (url.pathname.startsWith('/_blob/')) {
      const key = path.basename(decodeURIComponent(url.pathname.slice('/_blob/'.length)));
      const file = path.join(DATA_DIR, `blob-${key}.bin`);
      if (!fs.existsSync(file)) { res.writeHead(404).end('Not found'); return; }
      const typeFile = path.join(DATA_DIR, `blob-${key}.type`);
      const contentType = fs.existsSync(typeFile) ? fs.readFileSync(typeFile, 'utf8') : mime(file);
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' });
      fs.createReadStream(file).pipe(res); return;
    }
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const account = await accountForToken(token);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) headers.set(key, value.join(', '));
        else if (value !== undefined) headers.set(key, String(value));
      }
      headers.delete('x-kavora-user-id');
      headers.delete('x-kavora-username');
      if (account) {
        headers.set('x-kavora-user-id', account.user_id);
        headers.set('x-kavora-username', account.username);
      }
      const request = new Request(url, {
        method: req.method,
        headers,
        body: ['GET','HEAD'].includes(req.method) ? undefined : body
      });
      const response = await worker.fetch(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) res.end(Buffer.from(await response.arrayBuffer()));
      else res.end();
      return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const target = path.resolve(ROOT, `.${pathname}`);
    if (!target.startsWith(ROOT + path.sep) && target !== path.join(ROOT, 'index.html')) { res.writeHead(403).end('Forbidden'); return; }
    // Never expose the database, dependencies or server source over HTTP.
    const relative = path.relative(ROOT, target).split(path.sep);
    const BLOCKED_DIRS = new Set(['data', 'node_modules', 'scripts']);
    const BLOCKED_FILES = new Set(['render-server.mjs', 'game-session-server.mjs', 'server.js', 'package.json', 'package-lock.json', 'render.yaml']);
    if (
      relative.some((part) => part.startsWith('.')) ||
      BLOCKED_DIRS.has(relative[0]) ||
      (relative.length === 1 && BLOCKED_FILES.has(relative[0]))
    ) { res.writeHead(404).end('Not found'); return; }
    let fileToServe = target;
    if (!fs.existsSync(fileToServe) || !fs.statSync(fileToServe).isFile()) {
      // The client-side router owns virtual pages such as /games, /catalog and /profile.
      // Never turn missing asset paths into HTML responses.
      if (path.extname(pathname) || pathname.startsWith('/uploads/')) {
        res.writeHead(404).end('Not found'); return;
      }
      fileToServe = path.join(ROOT, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': mime(fileToServe), 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(fileToServe).pipe(res);
  } catch (error) {
    console.error('Request failed:', error);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type':'application/json' });
    res.end(JSON.stringify({ error: 'Internal server error' }));
  }
});

const wss = new WebSocketServer({ noServer:true, maxPayload: 16 * 1024, perMessageDeflate:false });
server.on('upgrade', async (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/multiplayer') { socket.destroy(); return; }
  try {
    const account = await accountForToken(url.searchParams.get('token') || '');
    if (!account) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, account));
  } catch { socket.destroy(); }
});
wss.on('connection', (ws, account) => {
  ws.kavoraAccount = account;
  ws.on('message', raw => {
    gameSessions.handleMessage(ws, raw.toString(), env).catch(error => {
      console.warn('Game session packet rejected:', error.message);
    });
  });
  ws.on('close', () => {
    gameSessions.handleClose(ws);
  });
  ws.on('error', () => {});
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
});
const tick = setInterval(() => gameSessions.tick(), 50);
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
server.listen(PORT, '0.0.0.0', () => console.log(`KAVORA server listening on ${PORT} · KAVORA JSON Data Saver`));
async function shutdown() {
  clearInterval(tick); clearInterval(heartbeat);
  for (const ws of wss.clients) { try { ws.close(1001, 'Server restarting'); } catch {} }
  try { saveDataSnapshot(); } catch (error) { console.error('Final Data Saver snapshot failed:', error); }
  try { sqlite.close(); } catch {}
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
