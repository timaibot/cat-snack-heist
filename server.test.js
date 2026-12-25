'use strict';
process.env.GRACE_MS = '300';
const test = require('node:test'), assert = require('node:assert'), WebSocket = require('ws');
const { server, rooms } = require('./server');
const wait = ms => new Promise(r => setTimeout(r, ms));
let port;
test.before(() => new Promise(r => server.listen(0, () => { port = server.address().port; r(); })));
test.after(() => { server.close(); setTimeout(() => process.exit(), 100).unref(); });
const K = 'k'.repeat(24), id = c => c.repeat(12);
function client(room, i, mode, key = K, origin = `http://localhost:${port}`) {
  return new Promise((ok, no) => { const w = new WebSocket(`ws://localhost:${port}/ws`, { origin }); w.got = [];
    w.on('open', () => w.send(JSON.stringify({ t: 'join', room, id: i, key, mode })));
    w.on('message', m => { w.got.push(JSON.parse(m)); ok(w); }); w.on('error', no); });
}
const P = (w, p) => w.send(JSON.stringify({ t: 'p', p }));
test('網頁與健康檢查', async () => {
  for (const [u, c] of [['/', 200], ['/net.js', 200], ['/healthz', 200], ['/server.js', 404], ['/../package.json', 404]])
    assert.equal((await fetch(`http://localhost:${port}${u}`)).status, c, u);
});
test('同房互通、不同房隔離、晚到者拿到現況', async () => {
  const a = await client('cat-aaaa', id('a'), 'make'); P(a, { x: 1 }); await wait(30);
  const b = await client('cat-aaaa', id('b'), 'join'), c = await client('cat-cccc', id('c'), 'make');
  assert.deepEqual(b.got[0].peers, [[id('a'), { x: 1 }]]);
  P(b, { x: 2 }); await wait(50);
  assert.deepEqual(a.got.at(-1), { t: 'p', id: id('b'), p: { x: 2 } }); assert.equal(c.got.length, 1);
  b.send('{"t":"bye"}'); await wait(50); assert.equal(a.got.at(-1).t, 'bye');
  a.close(); c.close(); await wait(400); assert.equal(rooms.size, 0);
});
test('斷線重連保留座位，別人不能冒用', async () => {
  const a = await client('cat-dddd', id('a'), 'make'), b = await client('cat-dddd', id('b'), 'join');
  b.terminate(); await wait(50);
  assert.equal((await client('cat-dddd', id('b'), 'resume', 'z'.repeat(24))).got[0].code, 'gone');
  assert.equal((await client('cat-dddd', id('b'), 'resume')).got[0].t, 'hi');
  await wait(400); assert.ok(!a.got.some(m => m.t === 'bye')); assert.equal(rooms.get('cat-dddd').size, 2);
});
test('拒絕錯誤房號、滿房、外站來源、壞資料', async () => {
  assert.equal((await client('cat-zzzz', id('a'), 'join')).got[0].code, 'missing');
  assert.equal((await client('evil', id('a'), 'make')).got[0].code, 'bad');
  await assert.rejects(client('cat-eeee', id('a'), 'make', K, 'https://evil.example'));
  const a = await client('cat-ffff', id('a'), 'make'); a.send('not json'); a.send('null'); P(a, [1]);
  for (let i = 1; i < 12; i++) await client('cat-ffff', id('bcdefghijklm'[i]), 'join');
  assert.equal((await client('cat-ffff', id('z'), 'join')).got[0].code, 'full');
  a.on('error', () => {}); a.send('x'.repeat(9000)); await wait(50); assert.notEqual(a.readyState, 1);
  assert.equal((await fetch(`http://localhost:${port}/healthz`)).status, 200);
});
