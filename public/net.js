// 房間連線：斷線會自動用同一個座位重連。
{
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('');
const url = () => location.origin.replace(/^http/, 'ws') + '/ws';

function join(name, make) {
  return new Promise((ok, no) => {
    const id = rnd(12), key = rnd(24), peers = new Map(), lost = new Set();
    let ws, open = false, joined = false, dead = false, since = 0, timer = 0;
    const self = p => peers.set(id, { peer: id, sameTab: true, kind: 'viewer', presence: p });
    const put = (i, p) => peers.set(i, { peer: i, sameTab: false, kind: 'viewer', presence: p && typeof p === 'object' ? p : {} });
    self({});
    const end = code => {
      if (dead) return; dead = true; clearTimeout(timer); removeEventListener('pagehide', bye); try { ws.close(); } catch {}
      if (joined) for (const f of lost) f({ code }); else no({ code });
    };
    const bye = () => { if (open) ws.send('{"t":"bye"}'); };
    const flush = () => { if (open && ws.bufferedAmount < 65536) ws.send(JSON.stringify({ t: 'p', p: peers.get(id).presence })); };
    const room = {
      peers: () => [...peers.values()], connected: () => open,
      onPeers: (_f, e) => { lost.add(e); return () => lost.delete(e); },
      presence: async patch => { const p = { ...peers.get(id).presence, ...patch }; for (const k in p) if (p[k] === null) delete p[k]; self(p); flush(); },
      leave: async () => { if (dead) return; bye(); dead = true; clearTimeout(timer); removeEventListener('pagehide', bye); try { ws.close(); } catch {} },
    };
    function dial() {
      if (dead) return;
      const s = ws = new WebSocket(url());
      const slow = setTimeout(() => s.close(), 8000);
      s.onopen = () => s.send(JSON.stringify({ t: 'join', room: name, id, key, mode: joined ? 'resume' : make ? 'make' : 'join' }));
      s.onmessage = e => {
        if (s !== ws || dead) return;
        const d = JSON.parse(e.data);
        if (d.t === 'hi') {
          clearTimeout(slow); const me = peers.get(id).presence; peers.clear(); self(me); for (const [i, p] of d.peers) put(i, p);
          open = true; since = 0;
          if (!joined) { joined = true; ok(room); } else flush();
        } else if (d.t === 'p') put(d.id, d.p);
        else if (d.t === 'bye') peers.delete(d.id);
        else if (d.t === 'no') end(d.code);
      };
      s.onclose = () => {
        clearTimeout(slow); if (s !== ws || dead) return; open = false;
        if (!joined) return end('offline');
        since = since || Date.now();
        if (Date.now() - since > 25000) return end('offline');
        timer = setTimeout(dial, 700);
      };
    }
    addEventListener('pagehide', bye);
    dial();
  });
}
window.CAT_NET = { connected: () => true, join };
}
