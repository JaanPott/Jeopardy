const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const AdmZip = require('adm-zip');

// Set by the test harness to render without a visible window.
const HEADLESS = !!process.env.KV_HEADLESS;

const DATA_FILE = () => path.join(app.getPath('userData'), 'kuldvillak.json');
const MEDIA_DIR = () => path.join(app.getPath('userData'), 'media');

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'];
const VIDEO_EXT = ['mp4', 'webm', 'ogv', 'ogg', 'mov', 'm4v', 'mkv'];
const SAFE_NAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

let win;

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
      offscreen: HEADLESS
    }
  });
  win.setMenu(null);
  if (!HEADLESS) win.maximize();
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen-changed', true));
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen-changed', false));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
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

ipcMain.handle('media:base', () => pathToFileURL(MEDIA_DIR()).href + '/');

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

ipcMain.handle('window:fullscreen', () => {
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

module.exports = { exportGame, importGame, getWindow: () => win };
