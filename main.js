const { app, BrowserWindow, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { createBuzzer } = require('./buzzer/server');

// Set by the test harness to render without a visible window.
const HEADLESS = !!process.env.KV_HEADLESS;

const DATA_FILE = () => path.join(app.getPath('userData'), 'kuldvillak.json');
const MEDIA_DIR = () => path.join(app.getPath('userData'), 'media');

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'];
const VIDEO_EXT = ['mp4', 'webm', 'ogv', 'ogg', 'mov', 'm4v', 'mkv'];
const SAFE_NAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

let win;
let ORIGIN = ''; // http://localhost:<port>, set once the local server is up

/* ---------- Local server ----------
   The app is served over http://localhost instead of file:// because YouTube's
   player refuses to run inside pages that have no web origin ("Error 153").
   The address must be "localhost": for some videos YouTube claims the owner forbids
   embedding ("Error 150") when the page's address is a bare IP like 127.0.0.1.
   It only listens on this computer and only serves the app's own files and media. */
const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', txt: 'text/plain; charset=utf-8', woff2: 'font/woff2',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', ogg: 'video/ogg',
  mov: 'video/quicktime', mkv: 'video/x-matroska'
};
const mimeOf = (p) => MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream';

function sendMedia(req, res, file) {
  let size;
  try { size = fs.statSync(file).size; } catch { res.writeHead(404); return res.end(); }
  const headers = { 'Content-Type': mimeOf(file), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    // Byte ranges let videos seek and start quickly.
    let start = m[1] ? parseInt(m[1], 10) : size - parseInt(m[2], 10);
    let end = m[1] && m[2] ? parseInt(m[2], 10) : size - 1;
    start = Math.max(0, start); end = Math.min(end, size - 1);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(file).pipe(res);
}

function startServer() {
  const RENDERER = path.join(__dirname, 'renderer');
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
    if (pathname.startsWith('/media/')) {
      const name = pathname.slice('/media/'.length);
      if (!SAFE_NAME.test(name)) { res.writeHead(404); return res.end(); }
      return sendMedia(req, res, path.join(MEDIA_DIR(), name));
    }
    const file = path.normalize(path.join(RENDERER, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(RENDERER + path.sep)) { res.writeHead(404); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': mimeOf(file), 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function createWindow() {
  win = new BrowserWindow({
    width: HEADLESS ? 1600 : 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: !HEADLESS,
    backgroundColor: '#000000',
    title: 'KuldVillak',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      offscreen: HEADLESS
    }
  });
  win.setMenu(null);
  if (!HEADLESS) win.maximize();
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen-changed', true));
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen-changed', false));
  // Links such as "Watch on YouTube" open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN + '/')) e.preventDefault();
  });
  win.loadURL(ORIGIN + '/index.html');
}

/* ---------- Saved game ---------- */
ipcMain.handle('data:load', () => {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE(), 'utf8'));
  } catch {
    return null;
  }
});

ipcMain.handle('data:save', (_e, data) => {
  const file = DATA_FILE();
  const tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return true;
});

// Synchronous save used when the window is closing, so no edits are lost.
ipcMain.on('data:save-sync', (e, data) => {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE()), { recursive: true });
    fs.writeFileSync(DATA_FILE(), JSON.stringify(data, null, 2), 'utf8');
    e.returnValue = true;
  } catch {
    e.returnValue = false;
  }
});

/* ---------- Media (images / videos) ---------- */
function mediaType(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

const newMediaName = (ext) => crypto.randomBytes(8).toString('hex') + '.' + ext.toLowerCase();

/** Copies a picked file into the app's media folder and returns its reference. */
async function addMedia(srcPath) {
  const type = mediaType(srcPath);
  if (!type) return { error: 'type' };
  fs.mkdirSync(MEDIA_DIR(), { recursive: true });
  const file = newMediaName(path.extname(srcPath).slice(1));
  await fs.promises.copyFile(srcPath, path.join(MEDIA_DIR(), file));
  return { type, file, name: path.basename(srcPath) };
}

ipcMain.handle('media:base', () => ORIGIN + '/media/');

/** Looks a YouTube video up (title, and whether its owner allows playing it outside YouTube). */
ipcMain.handle('youtube:info', async (_e, videoId) => {
  if (!/^[A-Za-z0-9_-]{11}$/.test(String(videoId))) return { ok: false, reason: 'invalid' };
  const url = 'https://www.youtube.com/oembed?format=json&url=' +
    encodeURIComponent('https://www.youtube.com/watch?v=' + videoId);
  try {
    const res = await net.fetch(url);
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'embed' };
    if (!res.ok) return { ok: false, reason: 'notfound' };
    const data = await res.json();
    return { ok: true, title: String(data.title || '') };
  } catch {
    return { ok: false, reason: 'offline' };
  }
});

ipcMain.handle('media:pick', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Vali pilt või video',
    properties: ['openFile'],
    filters: [
      { name: 'Pildid ja videod', extensions: [...IMAGE_EXT, ...VIDEO_EXT] },
      { name: 'Pildid', extensions: IMAGE_EXT },
      { name: 'Videod', extensions: VIDEO_EXT }
    ]
  });
  if (canceled || !filePaths.length) return null;
  return addMedia(filePaths[0]);
});

ipcMain.handle('media:add-path', (_e, srcPath) => {
  if (typeof srcPath !== 'string' || !fs.existsSync(srcPath)) return { error: 'missing' };
  return addMedia(srcPath);
});

/** Deletes media files that no saved question refers to anymore. */
ipcMain.handle('media:gc', (_e, keep) => {
  const keepSet = new Set(Array.isArray(keep) ? keep : []);
  let removed = 0;
  try {
    for (const f of fs.readdirSync(MEDIA_DIR())) {
      if (!keepSet.has(f)) {
        fs.rmSync(path.join(MEDIA_DIR(), f), { force: true });
        removed++;
      }
    }
  } catch { /* no media folder yet */ }
  return removed;
});

/* ---------- Export / import (.kvmang = zip with board.json + media/) ---------- */
function exportGame(filePath, board, mediaFiles) {
  const zip = new AdmZip();
  zip.addFile('board.json', Buffer.from(JSON.stringify(board, null, 2), 'utf8'));
  for (const f of mediaFiles || []) {
    if (!SAFE_NAME.test(f)) continue;
    const p = path.join(MEDIA_DIR(), f);
    if (fs.existsSync(p)) zip.addLocalFile(p, 'media/');
  }
  zip.writeZip(filePath);
  return true;
}

/** Reads a .kvmang (or an older plain .json board). Media get fresh names so they never clash. */
function importGame(filePath) {
  if (filePath.toLowerCase().endsWith('.json')) {
    return { board: JSON.parse(fs.readFileSync(filePath, 'utf8')), renamed: {} };
  }
  const zip = new AdmZip(filePath);
  const boardEntry = zip.getEntry('board.json');
  if (!boardEntry) throw new Error('board.json missing');
  const board = JSON.parse(boardEntry.getData().toString('utf8'));
  const renamed = {};
  fs.mkdirSync(MEDIA_DIR(), { recursive: true });
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory || !entry.entryName.startsWith('media/')) continue;
    const name = entry.entryName.slice('media/'.length);
    if (!SAFE_NAME.test(name) || !mediaType(name)) continue;
    const fresh = newMediaName(path.extname(name).slice(1));
    fs.writeFileSync(path.join(MEDIA_DIR(), fresh), entry.getData());
    renamed[name] = fresh;
  }
  return { board, renamed };
}

ipcMain.handle('data:export', async (_e, board, mediaFiles) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Ekspordi mäng',
    defaultPath: 'kuldvillak-mang.kvmang',
    filters: [{ name: 'KuldVillaku mäng', extensions: ['kvmang'] }]
  });
  if (canceled || !filePath) return false;
  try {
    return exportGame(filePath, board, mediaFiles);
  } catch {
    return { error: true };
  }
});

ipcMain.handle('data:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Impordi mäng',
    properties: ['openFile'],
    filters: [{ name: 'KuldVillaku mäng', extensions: ['kvmang', 'json'] }]
  });
  if (canceled || !filePaths.length) return null;
  try {
    return importGame(filePaths[0]);
  } catch {
    return { error: true };
  }
});

/* ---------- Phone buzzers ---------- */
let buzzer = null;
const getBuzzer = () => buzzer || (buzzer = createBuzzer({
  dataDir: app.getPath('userData'),
  fetch: (...a) => net.fetch(...a),
  onChange: (state) => { if (win && !win.isDestroyed()) win.webContents.send('buzzer:state', state); }
}));
ipcMain.handle('buzzer:start', (_e, opts) => getBuzzer().start({ allowDownload: !!(opts && opts.allowDownload) }));
ipcMain.handle('buzzer:stop', () => getBuzzer().stop());
ipcMain.handle('buzzer:reset', () => getBuzzer().reset());
ipcMain.handle('buzzer:teams', (_e, teams) => getBuzzer().setTeams(teams));
app.on('will-quit', () => { if (buzzer) buzzer.stop(); });

ipcMain.handle('window:fullscreen', () => {
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});

app.whenReady().then(async () => {
  ORIGIN = 'http://localhost:' + (await startServer());
  createWindow();
});
app.on('window-all-closed', () => app.quit());

module.exports = { exportGame, importGame, getWindow: () => win };
