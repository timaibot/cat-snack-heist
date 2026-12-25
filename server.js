'use strict';
// 一個程式做兩件事：送出遊戲網頁、轉送房間裡每位玩家的狀態。
// 房間只存在記憶體，沒有資料庫；所以只能開一台（多台之間房間不互通）。
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const MAX_ROOMS = 300, MAX_PEERS = 12, MAX_SOCKETS = 1000;
const MAX_BYTES = 8192;                          // 單則訊息上限
const RATE = 45, BURST = 90;                     // 每位玩家每秒訊息數
const GRACE = +process.env.GRACE_MS || 20000;    // 斷線後保留座位的時間
const PING = 15000;

const FILES = {};
for (const [url, file, type] of [['/', 'index.html', 'text/html'], ['/net.js', 'net.js', 'text/javascript']])
  FILES[url] = { type: type + '; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'public', file)) };

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  const f = FILES[url === '/index.html' ? '/' : url];
  if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('找不到頁面'); }
  res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(req.method === 'HEAD' ? undefined : f.body);
});

const rooms = new Map();   // 房號 -> Map(玩家 id -> {id,key,ws,p,timer})
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES });

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  let ok = req.url === '/ws' && wss.clients.size < MAX_SOCKETS;
  try { ok = ok && new URL(req.headers.origin).host === req.headers.host; } catch { ok = false; }   // 只接受自己網頁來的連線
  if (!ok) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
});

const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };
function cast(room, from, o, droppable) {
  const s = JSON.stringify(o);
  for (const q of room.values()) {
    if (q.id === from || !q.ws) continue;
    if (droppable && q.ws.bufferedAmount > 65536) continue;   // 網路太慢的人先略過舊狀態
    send(q.ws, s);
  }
}
function drop(name, room, me) {
  if (room.get(me.id) !== me) return;
  clearTimeout(me.timer); room.delete(me.id); cast(room, me.id, { t: 'bye', id: me.id });
  if (!room.size) rooms.delete(name);
}

wss.on('connection', ws => {
  let name = '', room = null, me = null, tokens = BURST, at = Date.now();
  const hello = setTimeout(() => ws.close(), 10000);
  const refuse = code => { send(ws, { t: 'no', code }); ws.close(); };
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => {});

  ws.on('message', (buf, binary) => {
    const now = Date.now(); tokens = Math.min(BURST, tokens + (now - at) / 1000 * RATE); at = now;
    if (tokens < 1) return; tokens--;
    let d; try { d = binary ? null : JSON.parse(buf); } catch { return; }
    if (!d || typeof d !== 'object') return;

    if (!me) {
      if (d.t !== 'join') return;
      const { room: r, id, key, mode } = d;
      if (typeof r !== 'string' || !/^cat-[a-z0-9]{4}$/.test(r) || !/^[a-z0-9]{12}$/.test(String(id)) || !/^[a-z0-9]{24}$/.test(String(key))) return refuse('bad');
      const found = rooms.get(r), old = found && found.get(id);
      if (mode === 'resume' ? !old || old.key !== key : old) return refuse('gone');
      if (mode === 'make' && found) return refuse('exists');
      if (mode !== 'make' && !found) return refuse('missing');
      if (mode === 'make' && rooms.size >= MAX_ROOMS) return refuse('busy');
      if (!old && found && found.size >= MAX_PEERS) return refuse('full');
      clearTimeout(hello); name = r; room = found || new Map(); rooms.set(r, room);
      if (old) { me = old; clearTimeout(me.timer); const z = me.ws; me.ws = ws; if (z) z.terminate(); }
      else { me = { id, key, ws, p: {}, timer: 0 }; room.set(id, me); }
      send(ws, { t: 'hi', peers: [...room.values()].filter(q => q !== me).map(q => [q.id, q.p]) });
      return;
    }
    if (me.ws !== ws) return;
    if (d.t === 'p' && d.p && typeof d.p === 'object' && !Array.isArray(d.p)) { me.p = d.p; cast(room, me.id, { t: 'p', id: me.id, p: me.p }, true); }
    else if (d.t === 'bye') { drop(name, room, me); ws.close(); }
  });

  ws.on('close', () => {
    clearTimeout(hello);
    if (!me || me.ws !== ws) return;
    me.ws = null; me.timer = setTimeout(drop, GRACE, name, room, me);
  });
});

setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, PING).unref();
process.on('SIGTERM', () => { for (const ws of wss.clients) ws.close(1001); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
if (require.main === module) server.listen(PORT, () => console.log('貓咪偷零食：http://localhost:' + PORT));
module.exports = { server, rooms };
