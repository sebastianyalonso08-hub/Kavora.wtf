const OPEN = 1;
const GAME_ID = /^game-[a-z0-9-]{1,110}$/i;
const DEFAULT_GAME = 'main';
const STATES = new Set(['idle', 'walk', 'jump', 'fall', 'transition', 'dead']);
const ANIMATIONS = new Set(['idle', 'walk', 'jump', 'fall', 'transition']);
const MAX_COORD = 250;
const MAX_SPEED = 70;
const MAX_PACKET = 16 * 1024;
const STALE_AFTER_MS = 15000;

const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const vector3 = value => Array.isArray(value) && value.length === 3 && value.every(v => Number.isFinite(Number(v)));
const cleanText = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

function normalizeGameId(value) {
  const id = cleanText(value, 120);
  return id === DEFAULT_GAME || GAME_ID.test(id) ? id : DEFAULT_GAME;
}

function publicState(player) {
  return {
    id: player.userId,
    username: player.username,
    model: 'r6',
    position: [...player.position],
    yaw: player.yaw,
    state: player.state,
    animation: player.animation,
    animationTime: player.animationTime,
    grounded: player.grounded,
    moving: player.moving,
    velocity: [...player.velocity],
    health: player.health,
    bodyColors: { ...player.bodyColors },
    hair: player.hair,
    faceAccessory: player.faceAccessory,
    accessory: player.faceAccessory || player.hair,
    face: player.face,
    shirt: player.shirt,
    pants: player.pants,
    stateSequence: player.sequence,
    updatedAt: player.updatedAt
  };
}

export class GameSessionServer {
  constructor() {
    this.rooms = new Map(); // gameId -> Map<accountId, player>
    this.bySocket = new WeakMap();
    this.activeUsers = new Set();
  }

  count(gameId) {
    return this.rooms.get(normalizeGameId(gameId))?.size || 0;
  }

  refreshActiveUser(userId) {
    const active = [...this.rooms.values()].some(room => room.has(userId));
    if (active) this.activeUsers.add(userId);
    else this.activeUsers.delete(userId);
  }

  send(ws, message) {
    if (ws?.readyState === OPEN) ws.send(JSON.stringify(message));
  }

  room(gameId) {
    let room = this.rooms.get(gameId);
    if (!room) this.rooms.set(gameId, room = new Map());
    return room;
  }

  broadcast(gameId, message, exceptUserId = null) {
    const room = this.rooms.get(gameId);
    if (!room) return;
    const payload = JSON.stringify(message);
    for (const [userId, player] of room) {
      if (userId === exceptUserId || player.ws.readyState !== OPEN) continue;
      player.ws.send(payload);
    }
  }

  async loadAvatar(userId, env) {
    if (!env?.DB) return {};
    try {
      const row = await env.DB.prepare(`
        SELECT face_id, hair_id, face_accessory_id, shirt_id, pants_id, body_colors
        FROM avatar_loadouts WHERE user_id = ? LIMIT 1
      `).bind(userId).first();
      if (!row) return {};
      let bodyColors = {};
      try { bodyColors = JSON.parse(row.body_colors || '{}'); } catch {}
      return {
        face: row.face_id || null,
        hair: row.hair_id || null,
        faceAccessory: row.face_accessory_id || null,
        shirt: row.shirt_id || null,
        pants: row.pants_id || null,
        bodyColors: bodyColors && typeof bodyColors === 'object' && !Array.isArray(bodyColors) ? bodyColors : {}
      };
    } catch (error) {
      console.warn('Game session: could not load saved avatar:', error.message);
      return {};
    }
  }

  async handleMessage(ws, raw, env) {
    if (Buffer.byteLength(raw) > MAX_PACKET) return;
    let input;
    try { input = JSON.parse(String(raw)); } catch { return; }
    if (!input || typeof input !== 'object') return;

    let player = this.bySocket.get(ws);
    if (input.type === 'join') {
      if (player) return; // a socket can join exactly one room once
      const account = ws.kavoraAccount;
      if (!account?.user_id) return this.send(ws, { type: 'error', reason: 'Authentication required' });
      const gameId = normalizeGameId(input.gameId);
      const room = this.room(gameId);
      const userId = account.user_id;
      const previous = room.get(userId);
      if (previous && previous.ws !== ws) {
        previous.replaced = true;
        this.send(previous.ws, { type: 'replaced', reason: 'This account joined this game in another tab.' });
        try { previous.ws.close(4001, 'Session replaced'); } catch { previous.ws.terminate?.(); }
      }

      const avatar = await this.loadAvatar(userId, env);
      // Recheck after the async read so an old/slow join cannot overwrite a newer socket.
      const current = room.get(userId);
      if (current && current.ws !== ws && !current.replaced) {
        this.send(ws, { type: 'error', reason: 'A newer game session is already active.' });
        ws.close(4001, 'Newer session active');
        return;
      }
      player = {
        ws, userId, username: cleanText(account.username, 20) || 'Player', gameId,
        position: [0, 4, 0], yaw: 0, state: 'idle', animation: 'idle', animationTime: 0,
        grounded: true, moving: false, velocity: [0, 0, 0], health: 100,
        sequence: -1, updatedAt: Date.now(), lastPacketAt: 0, hasPosition: false,
        ...avatar
      };
      room.set(userId, player);
      this.bySocket.set(ws, player);
      this.refreshActiveUser(userId);
      this.send(ws, {
        type: 'welcome', id: userId, gameId,
        players: [...room.values()].filter(item => item.userId !== userId).map(publicState)
      });
      this.broadcast(gameId, { type: 'join', gameId, player: publicState(player) }, userId);
      return;
    }

    if (!player || this.bySocket.get(ws) !== player) return;
    if (input.type === 'state') {
      const now = Date.now();
      if (now - player.lastPacketAt < 20) return; // cap each client at 50 packets/sec
      player.lastPacketAt = now;
      if (!vector3(input.position)) return;
      const sequence = Math.floor(number(input.sequence, -1));
      if (sequence <= player.sequence) return;
      const next = input.position.map(value => clamp(number(value), -MAX_COORD, MAX_COORD));
      if (player.hasPosition) {
        const elapsed = clamp((now - player.updatedAt) / 1000, 0.02, 0.5);
        const distance = Math.hypot(next[0] - player.position[0], next[1] - player.position[1], next[2] - player.position[2]);
        if (distance > MAX_SPEED * elapsed + 3) return;
      }
      player.position = next;
      player.yaw = number(input.yaw, player.yaw);
      player.state = STATES.has(input.state) ? input.state : 'idle';
      player.animation = ANIMATIONS.has(input.animation) ? input.animation : 'idle';
      player.animationTime = clamp(number(input.animationTime), 0, 120);
      player.grounded = Boolean(input.grounded);
      player.moving = Boolean(input.moving);
      player.health = clamp(number(input.health, player.health), 0, 100);
      if (vector3(input.velocity)) player.velocity = input.velocity.map(value => clamp(number(value), -100, 100));
      player.sequence = sequence;
      player.updatedAt = now;
      player.hasPosition = true;
      return;
    }

    if (input.type === 'chat') {
      const text = cleanText(input.text, 200);
      if (!text) return;
      this.broadcast(player.gameId, {
        type: 'chat', gameId: player.gameId, from: player.userId,
        username: player.username, text, sentAt: Date.now()
      });
    }
  }

  handleClose(ws) {
    const player = this.bySocket.get(ws);
    if (!player) return;
    this.bySocket.delete(ws);
    const room = this.rooms.get(player.gameId);
    // A stale close from a replaced socket must never remove the new session.
    if (!room || room.get(player.userId) !== player) return;
    room.delete(player.userId);
    this.refreshActiveUser(player.userId);
    this.broadcast(player.gameId, { type: 'left', gameId: player.gameId, id: player.userId });
    if (room.size === 0) this.rooms.delete(player.gameId);
  }

  tick() {
    const now = Date.now();
    for (const [gameId, room] of this.rooms) {
      for (const [userId, player] of room) {
        if (player.ws.readyState !== OPEN || now - player.updatedAt > STALE_AFTER_MS) {
          if (room.get(userId) === player) {
            room.delete(userId);
            this.refreshActiveUser(userId);
            this.broadcast(gameId, { type: 'left', gameId, id: userId });
            this.send(player.ws, { type: 'left', gameId, id: userId });
            try { player.ws.close(4000, 'Game session timed out'); } catch { player.ws.terminate?.(); }
          }
        }
      }
      if (room.size === 0) {
        this.rooms.delete(gameId);
        continue;
      }
      // Send each client only the other players. The local avatar is already
      // rendered by app.js, so sending the same account back as a remote player
      // can create a second copy of the user's own character.
      for (const player of room.values()) {
        if (player.ws.readyState !== OPEN) continue;
        const message = JSON.stringify({
          type: 'snapshot', gameId, timestamp: now,
          players: [...room.values()]
            .filter(other => other.userId !== player.userId)
            .map(publicState)
        });
        player.ws.send(message);
      }
    }
  }
}
