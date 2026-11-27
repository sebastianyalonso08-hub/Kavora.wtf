import assert from 'node:assert/strict';
import { GameSessionServer } from '../game-session-server.mjs';

class FakeSocket {
  constructor(userId, username) {
    this.readyState = 1;
    this.kavoraAccount = { user_id: userId, username };
    this.messages = [];
  }
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close(code = 1000, reason = '') { this.closeCode = code; this.closeReason = reason; this.readyState = 3; }
  last(type) { return [...this.messages].reverse().find(message => message.type === type); }
}

const sessions = new GameSessionServer();
const env = { DB: { prepare() { return { bind() { return this; }, async first() { return null; } }; } } };
const accountA = { user_id: 'account-a', username: 'Alpha' };
const accountB = { user_id: 'account-b', username: 'Bravo' };
const a1 = new FakeSocket(accountA.user_id, accountA.username);
const b1 = new FakeSocket(accountB.user_id, accountB.username);

await sessions.handleMessage(a1, JSON.stringify({ type: 'join', gameId: 'main' }), env);
await sessions.handleMessage(b1, JSON.stringify({ type: 'join', gameId: 'main' }), env);
assert.equal(sessions.count('main'), 2);
assert.equal(sessions.activeUsers.size, 2);
assert.equal(a1.last('welcome').players.length, 0);
assert.equal(b1.last('welcome').players.length, 1);

await sessions.handleMessage(a1, JSON.stringify({
  type: 'state', sequence: 1, position: [1, 4, 2], yaw: 0.4,
  state: 'walk', animation: 'walk', animationTime: 0.5,
  grounded: true, moving: true, velocity: [0, 0, -4], health: 100
}), env);
await sessions.handleMessage(b1, JSON.stringify({
  type: 'state', sequence: 1, position: [8, 4, 3], yaw: 1.2,
  state: 'jump', animation: 'jump', animationTime: 0.2,
  grounded: false, moving: true, velocity: [0, 9, 0], health: 100
}), env);
sessions.tick();
const snapshot = a1.last('snapshot');
const bravo = snapshot.players.find(player => player.id === accountB.user_id);
assert.deepEqual(bravo.position, [8, 4, 3]);
assert.equal(bravo.animation, 'jump');
assert.equal(snapshot.players.filter(player => player.id === accountB.user_id).length, 1);

const a2 = new FakeSocket(accountA.user_id, accountA.username);
await sessions.handleMessage(a2, JSON.stringify({ type: 'join', gameId: 'main' }), env);
assert.equal(a1.last('replaced').type, 'replaced');
sessions.handleClose(a1); // stale close from the old tab must not remove the replacement
assert.equal(sessions.count('main'), 2);
assert.equal(sessions.activeUsers.size, 2);
sessions.tick();
const afterReplacement = b1.last('snapshot');
assert.equal(afterReplacement.players.filter(player => player.id === accountA.user_id).length, 1);

await sessions.handleMessage(a2, JSON.stringify({ type: 'chat', text: 'fresh room test' }), env);
assert.equal(b1.last('chat').text, 'fresh room test');

sessions.handleClose(a2);
assert.equal(sessions.count('main'), 1);
assert.equal(sessions.activeUsers.size, 1);
sessions.handleClose(b1);
assert.equal(sessions.count('main'), 0);
assert.equal(sessions.activeUsers.size, 0);

console.log('PASS: one authoritative avatar per account per game.');
console.log('PASS: movement positions and R6 animation states are broadcast in room snapshots.');
console.log('PASS: replacing a tab cannot let the old socket delete the new player.');
console.log('PASS: chat relay, active-game reward presence and room cleanup.');
