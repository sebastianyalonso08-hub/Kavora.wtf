#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kavora-mp-'));
let child;
let base = '';
const sockets = [];
const output = '';
function assert(ok, message) { if (!ok) throw new Error(message); }
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
async function waitHealthy() {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('KAVORA did not become healthy.');
}
async function account(username) {
  const response = await fetch(`${base}/api/auth/register`, {
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({ username, password:'Kavora-Test-Password-42' })
  });
  const data = await response.json();
  assert(response.ok && data.token, `Account registration failed: ${data.error || response.status}`);
  return data;
}
function connect(token) {
  return new Promise((resolve,reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${new URL(base).port}/multiplayer?token=${encodeURIComponent(token)}`);
    sockets.push(ws);
    const timer = setTimeout(() => reject(new Error('WebSocket connection timed out.')), 5000);
    ws.once('error', error => { clearTimeout(timer); reject(error); });
    ws.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (message.type === 'welcome' && message.gameId == null) {
        clearTimeout(timer);
        ws.removeAllListeners('message');
        resolve(ws);
      }
    });
  });
}
function waitMessage(ws, predicate, label) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), 6000);
    const handler = raw => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(msg)) return;
      clearTimeout(timer); ws.off('message',handler); resolve(msg);
    };
    ws.on('message',handler);
  });
}
async function main() {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath,['render-server.mjs'],{
    cwd:root, env:{...process.env,PORT:String(port),DATA_DIR:dataDir,HOST:'127.0.0.1'}, stdio:['ignore','pipe','pipe']
  });
  await waitHealthy();
  const suffix = Date.now().toString(36).slice(-6);
  const [a,b] = await Promise.all([account(`mpa${suffix}`),account(`mpb${suffix}`)]);
  // Accounts must be searchable even before the other player has launched a game.
  const friendSearch = await fetch(`${base}/api/friends/search?username=${encodeURIComponent(b.user.username.toUpperCase())}`, {
    headers: { authorization: `Bearer ${a.token}` }, cache: 'no-store'
  });
  const friendSearchData = await friendSearch.json();
  assert(friendSearch.ok && friendSearchData.user?.id === b.user.id,
    `Friend search should find registered account ${b.user.username}.`);
  const friendRequest = await fetch(`${base}/api/friends/requests`, {
    method: 'POST',
    headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ recipientId: b.user.id, gameId: 'main' })
  });
  const friendRequestData = await friendRequest.json();
  assert(friendRequest.ok && friendRequestData.ok,
    `Friend request should work for an account that has not played yet: ${friendRequestData.error || friendRequest.status}`);
  // Exercise the same authenticated purchase and ownership-verification flow
  // used by the catalog UI, using a free catalog item so no test balance is needed.
  const purchase = await fetch(`${base}/api/catalog/purchase`, {
    method: 'POST',
    headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: 'true-blue-hair' })
  });
  const purchaseData = await purchase.json();
  assert(purchase.ok && purchaseData.owned && purchaseData.verified,
    `Catalog purchase should complete and verify ownership: ${purchaseData.error || purchase.status}`);
  const ownership = await fetch(`${base}/api/catalog/true-blue-hair`, {
    headers: { authorization: `Bearer ${a.token}` }, cache: 'no-store'
  });
  const ownershipData = await ownership.json();
  assert(ownership.ok && ownershipData.owned && ownershipData.verified,
    'Catalog ownership should remain saved after the purchase response.');
  const [wa,wb] = await Promise.all([connect(a.token),connect(b.token)]);
  const welcomeA = waitMessage(wa,m=>m.type==='welcome' && m.gameId==='main','player A welcome');
  wa.send(JSON.stringify({type:'state',gameId:'main',playerKey:'0123456789abcdef',sequence:1,position:[0,0,0],yaw:0,state:'idle',animation:'idle'}));
  const aJoin = await welcomeA;
  assert(aJoin.players.length===0,'First player should be alone.');
  const joinedOnA = waitMessage(wa,m=>m.type==='join' && m.player?.username===b.user.username,'player B join');
  const welcomeB = waitMessage(wb,m=>m.type==='welcome' && m.gameId==='main','player B welcome');
  wb.send(JSON.stringify({type:'state',gameId:'main',playerKey:'abcdef0123456789',sequence:1,position:[2,0,0],yaw:0,state:'walk',animation:'walk'}));
  const bJoin = await welcomeB;
  assert(bJoin.players.some(p=>p.username===a.user.username),'Second player should receive the first player.');
  await joinedOnA;
  const chatA = waitMessage(wa,m=>m.type==='chat' && m.text==='KAVORA multiplayer test','chat at A');
  const chatB = waitMessage(wb,m=>m.type==='chat' && m.text==='KAVORA multiplayer test','chat at B');
  wb.send(JSON.stringify({type:'chat',text:'KAVORA multiplayer test'}));
  await Promise.all([chatA,chatB]);
  const liveMovement = waitMessage(wa, m => m.type === 'snapshot' &&
    m.players?.some(p => p.id === bJoin.id && Math.abs(p.position[0] - 2.5) < 0.001), 'immediate player movement');
  wb.send(JSON.stringify({type:'state',gameId:'main',playerKey:'abcdef0123456789',sequence:2,position:[2.5,0,0],yaw:0,state:'walk',animation:'walk'}));
  await liveMovement;
  // Simulate a reconnect race: the same browser tab opens a replacement
  // socket before the previous socket's close callback has completed.
  const wc = await connect(b.token);
  wc.send(JSON.stringify({type:'state',gameId:'main',playerKey:'abcdef0123456789',sequence:1,position:[2.6,0,0],yaw:0,state:'walk',animation:'walk'}));
  const deduped = await waitMessage(wa, m => m.type === 'snapshot' &&
    m.players?.filter(p => p.playerKey === 'abcdef0123456789').length === 1,
    'single player record after reconnect');
  assert(deduped.players.filter(p => p.playerKey === 'abcdef0123456789').length === 1,
    'A reconnect must not publish duplicate player records for the same tab.');
  console.log('PASS: KAVORA account registration and signed WebSocket sessions.');
  console.log('PASS: authenticated catalog purchase and persistent ownership verification.');
  console.log('PASS: registered-account friend search and requests (no prior play required).');
  console.log('PASS: shared room snapshots, real-time movement relay, player join and chat.');
  console.log('PASS: reconnect deduplication by stable browser-session key.');
}
main().catch(error=>{ console.error('FAIL:',error.message); process.exitCode=1; }).finally(async()=>{
  for(const ws of sockets){try{ws.terminate();}catch{}}
  if(child && child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>{const t=setTimeout(resolve,1500);child.once('exit',()=>{clearTimeout(t);resolve();});});}
  try{fs.rmSync(dataDir,{recursive:true,force:true});}catch{}
});
