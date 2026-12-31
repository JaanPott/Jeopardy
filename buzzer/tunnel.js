'use strict';
/* Runs cloudflared (Cloudflare's own tunnel program) to give a local port a public
   https://….trycloudflare.com address. Needs no Cloudflare account. */
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Downloaded only if the computer doesn't have cloudflared. The version is pinned and every file
// is checked against its SHA-256 before it is ever run. When updating, copy the new "digest" values
// from https://api.github.com/repos/cloudflare/cloudflared/releases/latest
const VERSION = '2026.12.2';
const BASE = `https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/`;
const BUILDS = {
  'linux-x64': { file: 'cloudflared-linux-amd64', size: 40733367, sha256: '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2' },
  'win32-x64': { file: 'cloudflared-windows-amd64.exe', size: 56006800, sha256: '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264' },
  'darwin-x64': { file: 'cloudflared-darwin-amd64.tgz', size: 22082726, sha256: 'f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97' },
  'darwin-arm64': { file: 'cloudflared-darwin-arm64.tgz', size: 20120113, sha256: '9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3' }
};
const EXE = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';

const failure = (code) => Object.assign(new Error(code), { code });
const ownDir = (dataDir) => path.join(dataDir, 'cloudflared', VERSION);

/** cloudflared already on this computer, or the copy we downloaded earlier. */
function findCloudflared(dataDir) {
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    ...(process.platform === 'win32' ? [] : ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin']),
    ownDir(dataDir)
  ];
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, EXE);
    try {
      if (!fs.statSync(file).isFile()) continue;
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch { /* not here */ }
  }
  return null;
}

/** Fetches the pinned build into the app's data folder. `build` and `base` are only passed by tests. */
async function downloadCloudflared(dataDir, fetch, onProgress, build = BUILDS[`${process.platform}-${process.arch}`], base = BASE) {
  if (!build) throw failure('platform');
  const dir = ownDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const part = path.join(dir, 'download.part');
  try {
    let res;
    try { res = await fetch(base + build.file); } catch { throw failure('offline'); }
    if (!res.ok) throw failure('download');
    const hash = crypto.createHash('sha256');
    const out = fs.openSync(part, 'w');
    let got = 0, shown = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        fs.writeSync(out, value);
        got += value.length;
        const pct = Math.min(100, Math.floor((got / build.size) * 100));
        if (pct !== shown) onProgress(shown = pct);
      }
    } catch { throw failure('offline'); } finally { fs.closeSync(out); }
    if (hash.digest('hex') !== build.sha256) throw failure('checksum');

    const exe = path.join(dir, EXE);
    if (build.file.endsWith('.tgz')) {
      await new Promise((resolve, reject) =>
        execFile('tar', ['-xzf', part, '-C', dir, 'cloudflared'], (e) => (e ? reject(failure('download')) : resolve())));
    } else fs.renameSync(part, exe);
    fs.chmodSync(exe, 0o755);
    return exe;
  } finally {
    fs.rmSync(part, { force: true });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Waits until the new address exists in DNS. A phone that looks it up too early remembers "not found" for minutes. */
async function waitForDns(host, fetch, alive) {
  const giveUp = Date.now() + 35000;
  while (Date.now() < giveUp && alive()) {
    try {
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`, {
        headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000)
      });
      const data = await res.json();
      if (Array.isArray(data.Answer) && data.Answer.length) return;
    } catch { /* try again */ }
    await sleep(1000);
  }
}

/** Returns { ready: Promise<url>, close() }. `onExit` is called if the tunnel dies after it was ready. */
function openTunnel({ bin, port, dataDir, fetch, onExit }) {
  // An empty config of our own: quick tunnels don't work if the user has a cloudflared config file.
  const config = path.join(dataDir, 'cloudflared', 'empty.yml');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(config, '');

  const child = spawn(bin, ['tunnel', '--config', config, '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let closed = false, up = false, url = null, log = '';
  const alive = () => !closed && child.exitCode === null && child.signalCode === null;
  const kill = () => { if (alive()) child.kill(); closed = true; process.off('exit', kill); };
  process.on('exit', kill); // never leave the tunnel running after the app has quit

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { kill(); reject(failure('timeout')); }, 60000);
    child.on('error', () => { clearTimeout(timer); kill(); reject(failure('run')); });
    child.on('exit', () => {
      clearTimeout(timer);
      process.off('exit', kill);
      if (closed) return reject(failure('stopped'));
      if (up) return onExit();
      reject(failure(/429|too many requests/i.test(log) ? 'busy' : /dial tcp|no such host|lookup /i.test(log) ? 'offline' : 'failed'));
    });
    let registered = false;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', async (chunk) => {
      if (up || registered) return;
      log = (log + chunk).slice(-20000);
      const m = log.match(/https:\/\/(?!api\.)([a-z0-9-]+\.trycloudflare\.com)/);
      if (!m || !/Registered tunnel connection/.test(log)) return;
      registered = true;
      url = m[0];
      await waitForDns(m[1], fetch, alive);
      if (!alive()) return;
      clearTimeout(timer);
      up = true;
      resolve(url);
    });
  });
  return { ready, close: kill };
}

module.exports = { findCloudflared, downloadCloudflared, openTunnel };
