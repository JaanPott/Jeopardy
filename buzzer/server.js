'use strict';
/* Phone buzzers.
   A second, separate little web server that serves ONLY the buzzer page, plus a Cloudflare
   "quick tunnel" that gives it a public https address. The game itself (questions, answers,
   media) runs on a different port and is never reachable through the tunnel. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
const qrcode = require('qrcode-generator');
const { findCloudflared, downloadCloudflared, openTunnel } = require('./tunnel');

const PAGE = path.join(__dirname, 'phone.html');
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'"
};
const MAX_PHONES = 200;

function qrDataUrl(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 8, margin: 32, scalable: true });
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

/**
 * `onChange(state)` is called whenever something the game screen shows has changed.
 * state = { status: 'off'|'download'|'starting'|'ready'|'error', url, qr, error, progress, phones, order: [teamId…] }
 */
function createBuzzer({ dataDir, fetch, onChange }) {
  let teams = [];
  let order = []; // team ids in the order they buzzed
  let round = 1; // goes up on every reset, so a press sent before the reset can't count after it
  let info = { status: 'off', url: null, qr: null, error: null, progress: null };
  let server = null, wss = null, tunnel = null, heartbeat = null;
  let run = 0; // identifies the current start(), so a stopped one can't come back to life

  const phones = () => (wss ? [...wss.clients].filter((c) => c.readyState === WebSocket.OPEN).length : 0);
  const state = () => ({ ...info, phones: phones(), order: [...order] });
  const changed = () => onChange(state());
  const phoneState = () => JSON.stringify({ t: 'state', teams, order, round });
  const broadcast = () => {
    if (!wss) return;
    const msg = phoneState();
    for (const c of wss.clients) if (c.readyState === WebSocket.OPEN) c.send(msg);
  };

  function onMessage(ws, raw) {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hi') return ws.send(phoneState());
    if (m.t !== 'buzz') return;
    // Only the team's first press counts, whichever of its phones it came from.
    if (m.round === round && teams.some((t) => t.id === m.team) && !order.includes(m.team)) {
      order.push(m.team);
      broadcast();
      changed();
    } else ws.send(phoneState());
  }

  /** Starts the local server; resolves to its port. */
  function listen() {
    server = http.createServer((req, res) => {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method !== 'GET' || pathname !== '/') { res.writeHead(404); return res.end(); }
      fs.readFile(PAGE, (err, buf) => {
        if (err) { res.writeHead(500); return res.end(); }
        res.writeHead(200, PAGE_HEADERS);
        res.end(buf);
      });
    });
    wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 });
    wss.on('error', () => {});
    wss.on('connection', (ws) => {
      if (wss.clients.size > MAX_PHONES) return ws.close(1013);
      ws.alive = true;
      ws.on('error', () => {});
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (raw) => onMessage(ws, raw));
      ws.on('close', changed);
      ws.send(phoneState());
      changed();
    });
    // Keeps idle connections open through the tunnel and drops phones that have gone away.
    heartbeat = setInterval(() => {
      for (const c of wss.clients) {
        if (!c.alive) { c.terminate(); continue; }
        c.alive = false;
        c.ping();
      }
    }, 25000);
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
  }

  function shutdown() {
    run++;
    clearInterval(heartbeat);
    if (tunnel) tunnel.close();
    if (wss) { for (const c of wss.clients) c.terminate(); wss.close(); }
    if (server) server.close();
    server = wss = tunnel = heartbeat = null;
    order = [];
    round++;
  }

  const fail = (error) => {
    shutdown();
    info = { status: 'error', url: null, qr: null, error, progress: null };
    changed();
  };

  /** `allowDownload` = the user agreed to fetch cloudflared. Without it: { needsDownload: true }. */
  async function start({ allowDownload = false } = {}) {
    if (['download', 'starting', 'ready'].includes(info.status)) return {};
    let bin = findCloudflared(dataDir);
    if (!bin && !allowDownload) return { needsDownload: true };
    shutdown();
    const mine = run;
    const set = (patch) => { if (mine === run) { info = { ...info, ...patch }; changed(); } };
    try {
      if (!bin) {
        set({ status: 'download', error: null, progress: 0 });
        bin = await downloadCloudflared(dataDir, fetch, (progress) => set({ progress }));
        if (mine !== run) return {};
      }
      set({ status: 'starting', error: null, progress: null });
      const port = await listen();
      if (mine !== run) return {};
      const t = openTunnel({ bin, port, dataDir, fetch, onExit: () => { if (mine === run) fail('closed'); } });
      tunnel = t;
      const url = await t.ready;
      set({ status: 'ready', url, qr: qrDataUrl(url) });
    } catch (e) {
      if (mine === run) fail(e.code || 'failed');
    }
    return {};
  }

  return {
    start,
    state,
    stop() {
      shutdown();
      info = { status: 'off', url: null, qr: null, error: null, progress: null };
      changed();
    },
    reset() {
      order = [];
      round++;
      broadcast();
      changed();
    },
    setTeams(list) {
      const next = (Array.isArray(list) ? list : []).map((t) => ({ id: String(t.id), name: String(t.name || '') }));
      if (JSON.stringify(next) === JSON.stringify(teams)) return;
      teams = next;
      const kept = order.filter((id) => teams.some((t) => t.id === id));
      const removed = kept.length !== order.length;
      order = kept;
      broadcast();
      if (removed) changed();
    }
  };
}

module.exports = { createBuzzer };
