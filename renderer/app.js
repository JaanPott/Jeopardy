'use strict';

/* ======================================================================
   Helpers
   ====================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : String(kid));
  }
  return e;
}

const fmt = (n) => (n < 0 ? '−' + Math.abs(n) : String(n));
const toInt = (v, fallback = 0) => {
  const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

/** Shrinks an element's font size until its content fits inside it. */
function fitText(el, maxPx, minPx = 8) {
  const overflows = () => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  let lo = minPx, hi = Math.max(minPx, Math.floor(maxPx));
  el.style.fontSize = hi + 'px';
  if (!overflows()) return;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    el.style.fontSize = mid + 'px';
    if (overflows()) hi = mid; else lo = mid;
  }
  el.style.fontSize = lo + 'px';
}

/* ======================================================================
   Data
   ====================================================================== */
const newClue = (question = '', answer = '', dailyDouble = false) =>
  ({ id: uid(), question, answer, dailyDouble, qMedia: null, aMedia: null, second: newSecond() });

/** The follow-up question of a Topeltpanus, shown after the first one's answer. */
function newSecond() { return { question: '', answer: '', qMedia: null, aMedia: null }; }

/* ---------- Media (images / videos) ---------- */
let MEDIA_BASE = '';
const SAFE_MEDIA = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

/** Validates a stored media reference; `renamed` maps file names changed during import. */
function normalizeMedia(m, renamed = {}) {
  if (m && m.type === 'youtube') {
    if (!YT_ID.test(String(m.videoId))) return null;
    const t = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
    return { type: 'youtube', videoId: m.videoId, start: t(m.start), end: t(m.end), title: String(m.title || ''), audioOnly: !!m.audioOnly };
  }
  if (!m || typeof m !== 'object' || !['image', 'video'].includes(m.type)) return null;
  const file = renamed[m.file] || m.file;
  if (typeof file !== 'string' || !SAFE_MEDIA.test(file)) return null;
  const out = { type: m.type, file, name: String(m.name || file) };
  if (m.type === 'video') out.audioOnly = !!m.audioOnly;
  if (m.type === 'image') out.crop = normalizeCrop(m.crop);
  return out;
}

/** Part of a picture shown during the question: x, y, w, h as fractions of the picture, ar = picture width / height. */
function normalizeCrop(c) {
  if (!c || typeof c !== 'object') return null;
  const [x, y, cw, ch, ar] = [c.x, c.y, c.w, c.h, c.ar].map(Number);
  if (![x, y, cw, ch, ar].every(Number.isFinite) || ar <= 0) return null;
  if (x < 0 || y < 0 || cw < 0.02 || ch < 0.02 || x + cw > 1.001 || y + ch > 1.001) return null;
  return { x, y, w: cw, h: ch, ar };
}

/** The chosen part of a picture, kept at its own shape. */
function croppedImg(m, missing) {
  const c = m.crop;
  const pct = (v) => (v * 100).toFixed(4) + '%';
  return h('div', { class: 'crop-view', style: `--ar:${((c.w * c.ar) / c.h).toFixed(5)}` },
    h('img', {
      src: mediaUrl(m), alt: '', draggable: false, onerror: missing,
      style: `width:${pct(1 / c.w)};height:${pct(1 / c.h)};left:${pct(-c.x / c.w)};top:${pct(-c.y / c.h)}`
    }));
}

/** On the answer screen a partly shown question picture is revealed whole (unless the answer has its own media). */
const answerMedia = (qMedia, aMedia) =>
  aMedia || (qMedia && qMedia.type === 'image' && qMedia.crop ? { ...qMedia, crop: null, reveal: true } : null);

const mediaUrl = (m) => MEDIA_BASE + encodeURIComponent(m.file);

/* ---------- YouTube links (played with YouTube's own player, never downloaded) ---------- */
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** Reads "83", "83s", "1m23s", "1:23" or "1:02:03" as seconds. Empty → null, nonsense → NaN. */
function parseTime(t) {
  t = String(t == null ? '' : t).trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  if (/^\d+(:[0-5]?\d){1,2}$/.test(t)) return t.split(':').reduce((a, p) => a * 60 + parseInt(p, 10), 0);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return NaN;
}

function fmtTime(sec) {
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

/** Accepts youtube.com/watch, youtu.be, /shorts/, /embed/, /live/ links (or a bare video id). */
function parseYouTube(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (YT_ID.test(s)) return { videoId: s, start: null };
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  if (!id || !YT_ID.test(id)) return null;
  const t = parseTime(u.searchParams.get('t') || u.searchParams.get('start'));
  return { videoId: id, start: Number.isFinite(t) ? t : null };
}

const ytThumb = (m) => `https://i.ytimg.com/vi/${m.videoId}/mqdefault.jpg`;
const ytRange = (m) => m.start == null && m.end == null
  ? 'Kogu video'
  : `${fmtTime(m.start || 0)} – ${m.end == null ? 'lõpuni' : fmtTime(m.end)}`;

const YT_ERRORS = {
  2: 'YouTube\'i link on vigane.',
  5: 'Seda YouTube\'i videot ei saa siin mängida.',
  100: 'See YouTube\'i video on eemaldatud või privaatne.',
  101: 'Video omanik ei luba seda väljaspool YouTube\'i mängida.',
  150: 'Video omanik ei luba seda väljaspool YouTube\'i mängida.',
  153: 'YouTube\'i mängija ei käivitunud.'
};

/**
 * Covers a playing video so only its sound is heard (for "guess the sound" clues).
 * `ctl` = { toggle(), replay() }. Returns the cover with setState('playing' | 'paused' | 'ended').
 */
function audioCover(ctl) {
  const playBtn = h('button', { type: 'button', class: 'ac-btn', onclick: () => ctl.toggle() }, '⏸ Paus');
  const cover = h('div', { class: 'audio-cover playing' },
    h('div', { class: 'ac-bars' }, h('i'), h('i'), h('i'), h('i'), h('i')),
    h('div', { class: 'ac-label' }, 'Kuula!'),
    h('div', { class: 'ac-btns' },
      playBtn,
      h('button', { type: 'button', class: 'ac-btn', onclick: () => ctl.replay() }, '↺ Kuula uuesti')));
  cover.setState = (st) => {
    cover.classList.toggle('playing', st === 'playing');
    playBtn.textContent = st === 'playing' ? '⏸ Paus' : '▶ Mängi';
  };
  return cover;
}

/** YouTube's player in an iframe, with our own message if the video can't play. */
function youtubePlayer(m) {
  const params = new URLSearchParams({
    autoplay: '1', rel: '0', playsinline: '1', iv_load_policy: '3', modestbranding: '1',
    enablejsapi: '1', origin: location.origin
  });
  if (m.start != null) params.set('start', m.start);
  if (m.end != null) params.set('end', m.end);
  const frame = h('iframe', {
    src: `https://www.youtube-nocookie.com/embed/${m.videoId}?${params}`,
    allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture',
    referrerPolicy: 'strict-origin-when-cross-origin',
    title: m.title || 'YouTube'
  });
  const msg = h('div', { class: 'yt-msg hidden' });
  const wrap = h('div', { class: 'yt-frame' + (m.audioOnly ? ' audio-only' : '') }, frame);
  const showError = (text) => { msg.textContent = text; msg.classList.remove('hidden'); };
  if (!navigator.onLine) showError('Internetiühendus puudub – YouTube\'i videot ei saa mängida.');

  // Audio only: the player keeps running underneath, we drive it through YouTube's iframe API.
  let ytState = -1; // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
  const cmd = (func, args = []) =>
    frame.contentWindow && frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  const replay = () => { cmd('seekTo', [m.start || 0, true]); cmd('playVideo'); };
  const cover = m.audioOnly && audioCover({
    toggle: () => (ytState === 1 || ytState === 3 ? cmd('pauseVideo') : ytState === 0 ? replay() : cmd('playVideo')),
    replay
  });
  if (cover) wrap.append(cover);
  wrap.append(msg);

  // Ask the player to report events (errors, play state) back to us.
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow) return;
    let data;
    try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!data) return;
    if (data.event === 'onError') showError(YT_ERRORS[data.info] || 'YouTube\'i video mängimine ebaõnnestus.');
    let st = null;
    if (data.event === 'onStateChange' && typeof data.info === 'number') st = data.info;
    if (data.event === 'infoDelivery' && data.info && typeof data.info.playerState === 'number') st = data.info.playerState;
    if (st != null && st !== ytState) {
      ytState = st;
      if (cover) cover.setState(st === 1 || st === 3 ? 'playing' : st === 0 ? 'ended' : 'paused');
    }
  };
  window.addEventListener('message', onMessage);
  frame.addEventListener('load', () => {
    frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'kv', channel: 'widget' }), '*');
  });
  // Stop listening once the clue screen is closed.
  const obs = new MutationObserver(() => {
    if (!wrap.isConnected) { window.removeEventListener('message', onMessage); obs.disconnect(); }
  });
  requestAnimationFrame(() => obs.observe(document.body, { childList: true, subtree: true }));
  return wrap;
}

/** A video file played as sound only: the picture is covered, our buttons control it. */
function videoAudioOnly(m, missing) {
  const video = h('video', { src: mediaUrl(m), autoplay: true, playsInline: true, preload: 'auto', onerror: missing });
  const cover = audioCover({
    toggle: () => (video.paused ? video.play() : video.pause()),
    replay: () => { video.currentTime = 0; video.play(); }
  });
  video.addEventListener('play', () => cover.setState('playing'));
  video.addEventListener('pause', () => cover.setState(video.ended ? 'ended' : 'paused'));
  return h('div', { class: 'yt-frame audio-only' }, video, cover);
}

function collectMedia(board) {
  const out = [];
  const add = (m) => { if (m && m.file) out.push(m.file); }; // YouTube links have no file
  board.categories.forEach((c) => c.clues.forEach((q) => {
    [q, q.second].forEach((p) => { add(p.qMedia); add(p.aMedia); });
  }));
  add(board.final.qMedia);
  add(board.final.aMedia);
  return [...new Set(out)];
}

const hasQuestion = (q) => !!(q.question.trim() || q.qMedia);
/** A Topeltpanus without a filled-in second question plays as a single question. */
const hasSecond = (clue) => clue.dailyDouble && hasQuestion(clue.second);

/** <img> or <video> for a media reference. `play` = shown on the game screen (autoplay + sound). */
function mediaEl(m, play) {
  const missing = (e) => e.target.replaceWith(h('div', { class: 'media-missing' }, 'Meediafail puudub'));
  if (!play && m.audioOnly) return h('div', { class: 'audio-thumb' }, '🔊');
  if (m.type === 'youtube') {
    if (play) return youtubePlayer(m);
    return h('div', { class: 'yt-thumb' },
      h('img', { src: ytThumb(m), alt: '', draggable: false, onerror: (e) => e.target.remove() }),
      h('span', { class: 'yt-badge' }, '▶'));
  }
  if (m.type === 'video') {
    if (play && m.audioOnly) return videoAudioOnly(m, missing);
    return h('video', {
      src: mediaUrl(m), controls: true, autoplay: !!play, muted: !play, playsInline: true,
      preload: play ? 'auto' : 'metadata', onerror: missing
    });
  }
  if (m.crop) return croppedImg(m, missing);
  return h('img', { src: mediaUrl(m), alt: '', draggable: false, onerror: missing, class: m.reveal ? 'reveal' : null });
}

const SAMPLE = {
  rowValues: [200, 400, 600, 800, 1000],
  categories: [
    ['Eesti', [
      ['Eesti pealinn', 'Tallinn'],
      ['Eesti suurim saar', 'Saaremaa'],
      ['Aasta, mil kuulutati välja Eesti Vabariik', '1918'],
      ['Eesti kõrgeim tipp', 'Suur Munamägi'],
      ['Eesti esimene president pärast taasiseseisvumist', 'Lennart Meri']
    ]],
    ['Geograafia', [
      ['Maailma suurim ookean', 'Vaikne ookean'],
      ['Riik, mille pealinn on Canberra', 'Austraalia'],
      ['Euroopa pikim jõgi', 'Volga'],
      ['Maailma kõrgeim mägi', 'Mount Everest (Džomolungma)'],
      ['Aafrika riik, mille pealinn on Nairobi', 'Keenia']
    ]],
    ['Teadus', [
      ['Päikesele kõige lähemal asuv planeet', 'Merkuur'],
      ['Aine, mille keemiline valem on H₂O', 'Vesi'],
      ['Keemiline element tähisega Fe', 'Raud'],
      ['Teadlane, kes lõi relatiivsusteooria', 'Albert Einstein'],
      ['Inimkeha suurim organ', 'Nahk']
    ]],
    ['Sport', [
      ['Mitu rõngast on olümpialipul?', '5'],
      ['Mitu mängijat on jalgpallimeeskonnal korraga väljakul?', '11'],
      ['Linn, kus peeti 2024. aasta suveolümpiamängud', 'Pariis'],
      ['Spordiala, milles Ott Tänak tuli 2019. aastal maailmameistriks', 'Ralli'],
      ['Eesti maadleja, kes võitis 1936. aasta Berliini olümpiamängudel kaks kuldmedalit', 'Kristjan Palusalu']
    ]],
    ['Kirjandus', [
      ['Romaani „Kevade“ autor', 'Oskar Luts'],
      ['Eesti rahvuseepos', '„Kalevipoeg“'],
      ['Viieköitelise romaani „Tõde ja õigus“ autor', 'A. H. Tammsaare'],
      ['Shakespeare’i näidend Taani printsist', '„Hamlet“'],
      ['Eesti rahvuseepose koostaja', 'Friedrich Reinhold Kreutzwald']
    ]]
  ],
  dailyDoubles: [[2, 2]],
  final: {
    category: 'Maailma pealinnad',
    question: 'Selle riigi pealinn on Ulaanbaatar',
    answer: 'Mongoolia'
  }
};

function sampleBoard() {
  return {
    rowValues: [...SAMPLE.rowValues],
    categories: SAMPLE.categories.map(([name, clues], ci) => ({
      id: uid(),
      name,
      clues: clues.map(([q, a], ri) =>
        newClue(q, a, SAMPLE.dailyDoubles.some(([c, r]) => c === ci && r === ri)))
    })),
    final: { ...SAMPLE.final, qMedia: null, aMedia: null }
  };
}

const defaultTeams = () => [1, 2, 3].map((n) => ({ id: uid(), name: `Võistkond ${n}`, score: 0 }));

/** Makes any loaded/imported board safe to use (ids present, every column has one clue per row). */
function normalizeBoard(b, renamed = {}) {
  b = b && typeof b === 'object' ? b : {};
  const rowValues = Array.isArray(b.rowValues) ? b.rowValues.map((v) => toInt(v)) : [];
  const texts = (q) => ({
    question: String((q && q.question) || ''),
    answer: String((q && q.answer) || ''),
    qMedia: normalizeMedia(q && q.qMedia, renamed),
    aMedia: normalizeMedia(q && q.aMedia, renamed)
  });
  const categories = (Array.isArray(b.categories) ? b.categories : []).map((c) => {
    const clues = (Array.isArray(c && c.clues) ? c.clues : []).slice(0, rowValues.length).map((q) => ({
      id: (q && q.id) || uid(),
      ...texts(q),
      dailyDouble: !!(q && q.dailyDouble),
      second: texts(q && q.second)
    }));
    while (clues.length < rowValues.length) clues.push(newClue());
    return { id: (c && c.id) || uid(), name: String((c && c.name) || ''), clues };
  });
  const f = b.final || {};
  return {
    rowValues,
    categories,
    final: {
      category: String(f.category || ''),
      question: String(f.question || ''),
      answer: String(f.answer || ''),
      qMedia: normalizeMedia(f.qMedia, renamed),
      aMedia: normalizeMedia(f.aMedia, renamed)
    }
  };
}

function normalizePlay(p) {
  p = p && typeof p === 'object' ? p : {};
  return {
    teams: Array.isArray(p.teams)
      ? p.teams.map((t) => ({ id: t.id || uid(), name: String(t.name || ''), score: toInt(t.score) }))
      : defaultTeams(),
    used: p.used && typeof p.used === 'object' ? p.used : {},
    lastValue: toInt(p.lastValue)
  };
}

let state = null;
let saveTimer = null;
let dirty = false;

function persist() {
  dirty = true;
  setSaveStatus('Salvestan…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await window.kv.save(state);
      dirty = false;
      setSaveStatus('Salvestatud ✓');
    } catch {
      setSaveStatus('Salvestamine ebaõnnestus!');
    }
  }, 300);
}

function setSaveStatus(text) {
  const s = $('#save-status');
  if (s) s.textContent = text;
}

window.addEventListener('beforeunload', () => {
  if (dirty) window.kv.saveSync(state);
});

/* ======================================================================
   View switching / top bar
   ====================================================================== */
let currentView = 'play';

function showView(view) {
  currentView = view;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  $('#view-play').classList.toggle('hidden', view !== 'play');
  $('#view-admin').classList.toggle('hidden', view !== 'admin');
  $('#play-actions').classList.toggle('hidden', view !== 'play');
  $('#admin-actions').classList.toggle('hidden', view !== 'admin');
  if (view === 'play') {
    closeOverlay(false);
    renderBoard();
    renderTeams();
  } else {
    closeOverlay(false);
    renderAdmin();
  }
}

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

$('#btn-fullscreen').addEventListener('click', () => window.kv.toggleFullscreen());
window.kv.onFullscreen((on) => {
  document.body.classList.toggle('is-fullscreen', on);
  $('#btn-fullscreen').textContent = on ? 'Välju täisekraanist' : 'Täisekraan';
  requestAnimationFrame(refit);
});

$('#btn-new-game').addEventListener('click', () => {
  if (!confirm('Alustada uut mängu?\n\nKõik küsimused avatakse uuesti ja võistkondade punktid nullitakse.')) return;
  state.play.used = {};
  state.play.lastValue = 0;
  state.play.teams.forEach((t) => (t.score = 0));
  persist();
  renderBoard();
  renderTeams();
});

$('#btn-final').addEventListener('click', () => {
  const f = state.board.final;
  if (!f.question.trim() && !f.qMedia) {
    alert('Finaalvoor on seadistamata. Lisa finaalküsimus admini vaates.');
    return;
  }
  openFinal();
});

$('#btn-export').addEventListener('click', async () => {
  setSaveStatus('Ekspordin…');
  const res = await window.kv.exportBoard(state.board, collectMedia(state.board));
  if (res && res.error) alert('Eksportimine ebaõnnestus.');
  setSaveStatus(res === true ? 'Mäng eksporditud ✓' : '');
});

$('#btn-import').addEventListener('click', async () => {
  const data = await window.kv.importBoard();
  if (!data) return;
  const raw = (data && data.board) || {};
  const board = raw.board || raw; // accept both a board file and a full save file
  if (data.error || !Array.isArray(board.categories) || !Array.isArray(board.rowValues)) {
    alert('Faili ei õnnestunud lugeda. Vali KuldVillakust eksporditud .kvmang (või .json) fail.');
    return;
  }
  if (!confirm('Importida mäng? Praegune laud asendatakse imporditud lauaga.')) return;
  state.board = normalizeBoard(board, data.renamed || {});
  state.play.used = {};
  state.play.lastValue = 0;
  persist();
  renderAdmin();
  setSaveStatus('Mäng imporditud ✓');
});

/* ======================================================================
   Play view: board
   ====================================================================== */
function renderBoard() {
  const b = state.board;
  const board = $('#board');
  board.innerHTML = '';
  const n = b.categories.length;
  const m = b.rowValues.length;
  if (!n || !m) {
    board.style.gridTemplateColumns = '1fr';
    board.style.gridTemplateRows = '1fr';
    board.append(h('div', { class: 'board-empty' }, 'Laud on tühi. Lisa kategooriad ja küsimused admini vaates.'));
    return;
  }
  board.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
  board.style.gridTemplateRows = `minmax(0, 1.25fr) repeat(${m}, minmax(0, 1fr))`;

  b.categories.forEach((c) => board.append(h('div', { class: 'cell cat' }, h('span', {}, c.name))));

  for (let ri = 0; ri < m; ri++) {
    b.categories.forEach((cat, ci) => {
      const clue = cat.clues[ri];
      const used = !!state.play.used[clue.id];
      const empty = !hasQuestion(clue);
      const tile = h('div', {
        class: 'cell tile' + (used ? ' used' : '') + (empty ? ' empty' : ''),
        title: used ? 'Paremklõps avab küsimuse uuesti' : ''
      }, used ? null : h('span', { class: 'value' }, fmt(b.rowValues[ri])));
      tile.addEventListener('click', () => { if (!used) openClue(ci, ri, tile); });
      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!used) return;
        delete state.play.used[clue.id];
        persist();
        renderBoard();
      });
      board.append(tile);
    });
  }
  requestAnimationFrame(fitCategories);
}

function fitCategories() {
  document.querySelectorAll('#board .cell.cat').forEach((c) => fitText(c, c.clientHeight * 0.3, 8));
}

/* ======================================================================
   Play view: clue overlay
   ====================================================================== */
// cur = null | { kind: 'clue', ci, ri, value, stage: 'dd'|'question'|'answer'|'question2'|'answer2' }
//            | { kind: 'final', stage: 'intro'|'question'|'answer', wagers: {teamId: n} }
let cur = null;

function setLastValue(v) {
  state.play.lastValue = v;
  persist();
  renderTeams();
}

function openClue(ci, ri, tile) {
  const clue = state.board.categories[ci].clues[ri];
  const value = state.board.rowValues[ri];
  cur = { kind: 'clue', ci, ri, value, stage: clue.dailyDouble ? 'dd' : 'question' };
  setLastValue(value);
  showOverlay(tile);
}

function openFinal() {
  cur = { kind: 'final', stage: 'intro', wagers: {} };
  showOverlay(null);
  renderTeams();
}

function showOverlay(fromEl) {
  const ov = $('#overlay');
  ov.classList.remove('hidden');
  ov.style.transition = 'none';
  if (fromEl) {
    // Zoom the clue out of the tile that was clicked, like on TV.
    const wrap = $('#board-wrap').getBoundingClientRect();
    const r = fromEl.getBoundingClientRect();
    ov.style.opacity = '1';
    ov.style.transform =
      `translate(${r.left - wrap.left}px, ${r.top - wrap.top}px) scale(${r.width / wrap.width}, ${r.height / wrap.height})`;
  } else {
    ov.style.transform = 'none';
    ov.style.opacity = '0';
  }
  renderOverlay();
  void ov.offsetWidth; // flush styles so the transition runs
  ov.style.transition = 'transform 480ms cubic-bezier(.25,.8,.3,1), opacity 400ms ease';
  ov.style.transform = 'none';
  ov.style.opacity = '1';
}

function closeOverlay(markUsed) {
  if (cur && cur.kind === 'clue' && markUsed) {
    const clue = state.board.categories[cur.ci] && state.board.categories[cur.ci].clues[cur.ri];
    if (clue) state.play.used[clue.id] = true;
    persist();
  }
  const wasFinal = cur && cur.kind === 'final';
  cur = null;
  $('#overlay').classList.add('hidden');
  $('#overlay-content').innerHTML = '';
  if (currentView === 'play') {
    if (markUsed) renderBoard();
    if (wasFinal) renderTeams();
  }
}

function advance() {
  if (!cur) return;
  if (cur.kind === 'clue') {
    const clue = state.board.categories[cur.ci].clues[cur.ri];
    if (cur.stage === 'question') cur.stage = 'answer';
    else if (cur.stage === 'answer' && hasSecond(clue)) cur.stage = 'question2';
    else if (cur.stage === 'question2') cur.stage = 'answer2';
    else if (cur.stage === 'answer' || cur.stage === 'answer2') return closeOverlay(true);
    else return; // the Daily Double screen advances with its own button
  } else {
    if (cur.stage === 'intro') cur.stage = 'question';
    else if (cur.stage === 'question') cur.stage = 'answer';
    else return closeOverlay(false);
  }
  renderOverlay();
}

$('#overlay').addEventListener('click', (e) => {
  if (e.target.closest('input, button, video, .yt-frame, .wager-form')) return;
  advance();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'F11') {
    e.preventDefault();
    window.kv.toggleFullscreen();
    return;
  }
  if (!cur || currentView !== 'play' || $('#buzzer').open) return;
  const typing = e.target.matches && e.target.matches('input, textarea');
  if (e.key === 'Escape') {
    if (typing) e.target.blur();
    // Closing after the answer was shown counts as played; before that it is a misclick.
    closeOverlay(cur.kind === 'clue' && ['answer', 'question2', 'answer2'].includes(cur.stage));
  } else if (!typing && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight')) {
    e.preventDefault();
    // Don't let Space/Enter also "press" a team button that still has focus.
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
    advance();
  }
});

function renderOverlay() {
  const box = $('#overlay-content');
  box.innerHTML = '';
  if (!cur) return;

  if (cur.kind === 'clue') {
    const cat = state.board.categories[cur.ci];
    const clue = cat.clues[cur.ri];
    const onSecond = cur.stage === 'question2' || cur.stage === 'answer2';
    box.append(h('div', { class: 'clue-meta' },
      cat.name, '  ·  ', h('span', { class: 'meta-value' }, fmt(cur.value)), onSecond ? '  ·  2. küsimus' : null));

    if (cur.stage === 'dd') {
      const input = h('input', { type: 'number', min: 0, step: 100, value: cur.value });
      const go = () => {
        cur.value = Math.max(0, toInt(input.value, cur.value));
        setLastValue(cur.value);
        cur.stage = 'question';
        renderOverlay();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } });
      box.append(
        h('div', { class: 'dd-splash' },
          h('div', { class: 'dd-title' }, 'TOPELT', h('br'), 'PANUS'),
          h('div', { class: 'wager-form' },
            h('label', {}, 'PANUS'),
            input,
            h('button', { class: 'big-btn', onclick: go }, 'Näita küsimust')))
      );
      setTimeout(() => input.focus(), 750);
      return;
    }

    const part = onSecond ? clue.second : clue;
    if (cur.stage === 'question' || cur.stage === 'question2') {
      box.append(...clueBody(part.question, part.qMedia, 'Küsimus on lisamata.', ''));
      box.append(h('div', { class: 'hint' }, 'Kliki, et näha vastust'));
    } else {
      box.append(...answerBody(part.question, part.answer, answerMedia(part.qMedia, part.aMedia)));
      box.append(h('div', { class: 'hint' }, !onSecond && hasSecond(clue)
        ? 'Kliki, et näha teist küsimust · Esc viib mängulauale'
        : 'Kliki, et naasta mängulauale'));
    }
  } else {
    const f = state.board.final;
    if (cur.stage === 'intro') {
      box.append(
        h('div', { class: 'final-title' }, 'FINAALVOOR'),
        h('div', { class: 'final-cat' }, f.category || ''),
        h('div', { class: 'hint' }, 'Võistkonnad teevad oma panused · Kliki, et näha küsimust'));
    } else if (cur.stage === 'question') {
      box.append(h('div', { class: 'clue-meta' }, 'Finaalvoor  ·  ', f.category));
      box.append(...clueBody(f.question, f.qMedia, 'Küsimus on lisamata.', ''));
      box.append(h('div', { class: 'hint' }, 'Kliki, et näha vastust'));
    } else {
      box.append(h('div', { class: 'clue-meta' }, 'Finaalvoor  ·  ', f.category));
      box.append(...answerBody(f.question, f.answer, answerMedia(f.qMedia, f.aMedia)));
      box.append(h('div', { class: 'hint' }, 'Kliki, et sulgeda finaalvoor'));
    }
  }
  fitOverlayText();
}

/** Picture/video (if any) with the text under it. Text alone fills the screen like on TV. */
function clueBody(text, media, emptyText, extraClass) {
  const out = [];
  if (media) out.push(h('div', { class: 'media-wrap' }, mediaEl(media, true)));
  if (text.trim() || !media) {
    out.push(h('div', { class: 'clue-text' + (media ? ' with-media' : '') + (extraClass ? ' ' + extraClass : '') },
      text.trim() || emptyText));
  }
  return out;
}

function answerBody(question, answer, media) {
  return [
    question.trim() ? h('div', { class: 'clue-small' }, question) : null,
    h('div', { class: 'answer-label' }, 'VASTUS'),
    ...clueBody(answer, media, 'Vastus on lisamata.', 'answer')
  ].filter(Boolean);
}

function fitOverlayText() {
  const ov = $('#overlay');
  const t = $('#overlay .clue-text');
  if (t) fitText(t, ov.clientHeight * (t.classList.contains('with-media') ? 0.075 : 0.115), 12);
}

/* ======================================================================
   Play view: teams
   ====================================================================== */
function renderTeams() {
  const wrap = $('#teams');
  wrap.innerHTML = '';
  const final = !!(cur && cur.kind === 'final');
  const v = state.play.lastValue;

  wrap.append(h('div', { class: 'current-value' },
    h('div', { class: 'cv-label' }, final ? 'Finaalvoor' : 'Küsimuse väärtus'),
    final ? h('div', { class: 'cv-num small' }, 'Panused') : h('div', { class: 'cv-num' }, fmt(v))));

  state.play.teams.forEach((team) => wrap.append(teamCard(team, final, v)));

  wrap.append(h('button', {
    class: 'add-team',
    title: 'Lisa võistkond',
    onclick: () => {
      state.play.teams.push({ id: uid(), name: `Võistkond ${state.play.teams.length + 1}`, score: 0 });
      persist();
      renderTeams();
    }
  }, h('span', { class: 'plus-big' }, '+'), 'Lisa võistkond'));
  window.kv.buzzer.setTeams(state.play.teams.map(({ id, name }) => ({ id, name })));
  renderBuzzOrder();
}

function changeScore(team, delta) {
  team.score += delta;
  persist();
  renderTeams();
  const s = document.querySelector(`.team[data-id="${team.id}"] .score, .team[data-id="${team.id}"] .wscore`);
  if (s) s.classList.add('bump');
}

function teamCard(team, final, v) {
  const card = h('div', { class: 'team', 'data-id': team.id });

  card.append(h('button', {
    class: 'remove',
    title: 'Eemalda võistkond',
    onclick: () => {
      if (!confirm(`Eemaldada võistkond „${team.name}“?`)) return;
      state.play.teams = state.play.teams.filter((t) => t !== team);
      persist();
      renderTeams();
    }
  }, '✕'));

  if (final) {
    const wager = cur.wagers[team.id];
    const input = h('input', {
      type: 'number', min: 0, step: 100, placeholder: 'Panus',
      value: wager == null ? '' : wager,
      oninput: () => { cur.wagers[team.id] = Math.max(0, toInt(input.value)); }
    });
    const amount = () => Math.max(0, toInt(cur.wagers[team.id]));
    card.append(
      h('button', { class: 'pm minus', title: 'Vale vastus: lahuta panus', onclick: () => changeScore(team, -amount()) },
        h('span', { class: 'sym' }, '✗')),
      h('div', { class: 'wager' },
        h('div', { class: 'wscore' + (team.score < 0 ? ' neg' : '') }, fmt(team.score)),
        input),
      h('button', { class: 'pm plus', title: 'Õige vastus: lisa panus', onclick: () => changeScore(team, amount()) },
        h('span', { class: 'sym' }, '✓')));
  } else {
    const score = h('div', {
      class: 'score' + (team.score < 0 ? ' neg' : ''),
      title: 'Topeltklõps punktide käsitsi muutmiseks'
    }, fmt(team.score));
    score.addEventListener('dblclick', () => editInline(score, String(team.score), 'number', (val) => {
      team.score = toInt(val, team.score);
      persist();
      renderTeams();
    }));
    card.append(
      h('button', { class: 'pm minus', disabled: !v, title: `Lahuta ${v}`, onclick: () => changeScore(team, -v) },
        h('span', { class: 'sym' }, '−'), v ? String(v) : ''),
      score,
      h('button', { class: 'pm plus', disabled: !v, title: `Lisa ${v}`, onclick: () => changeScore(team, v) },
        h('span', { class: 'sym' }, '+'), v ? String(v) : ''));
  }

  const name = h('div', { class: 'name', title: 'Kliki nime muutmiseks' }, team.name || '—');
  name.addEventListener('click', () => editInline(name, team.name, 'text', (val) => {
    team.name = val.trim() || team.name;
    persist();
    renderTeams();
  }));
  card.append(h('div', { class: 'buzz-place' }), name);
  return card;
}

/* ---------- Phone buzzers ---------- */
let buzz = { status: 'off', order: [], phones: 0 };
const PLACES = ['Esimene', 'Teine', 'Kolmas', 'Neljas', 'Viies', 'Kuues', 'Seitsmes', 'Kaheksas'];

/** Shows above each team's name whether it buzzed first, second… Changes the cards in place so typing isn't interrupted. */
function renderBuzzOrder() {
  const on = buzz.status === 'ready';
  $('#teams').classList.toggle('buzz-on', on);
  $('#buzz-corner').classList.toggle('hidden', !on);
  document.querySelectorAll('#teams .team').forEach((card) => {
    const place = on ? buzz.order.indexOf(card.dataset.id) : -1;
    card.classList.toggle('buzz-first', place === 0);
    const el = $('.buzz-place', card);
    el.className = 'buzz-place' + (place >= 0 ? ' p' + (place + 1) : '');
    el.textContent = place < 0 ? '' : PLACES[place] || place + 1 + '.';
  });
}

const BUZZ_ERRORS = {
  offline: 'Internetiühendus puudub. Buzzer vajab internetti.',
  busy: 'Cloudflare lubab praegu liiga vähe uusi ühendusi. Proovi mõne minuti pärast uuesti.',
  timeout: 'Cloudflare ei vastanud õigel ajal. Proovi uuesti.',
  closed: 'Ühendus Cloudflare\'iga katkes. Käivita uuesti ja lase mängijatel uus QR-kood skannida.',
  checksum: 'Allalaaditud fail ei olnud õige ja see kustutati. Proovi uuesti.',
  download: 'Cloudflare\'i programmi allalaadimine ebaõnnestus. Proovi uuesti.',
  platform: 'Selle arvuti jaoks ei saa Cloudflare\'i programmi automaatselt alla laadida. Paigalda cloudflared ise.',
  run: 'Cloudflare\'i programmi ei õnnestunud käivitada.'
};

async function startBuzzer() {
  const res = await window.kv.buzzer.start();
  if (!res.needsDownload) return;
  if (confirm('Buzzer vajab Cloudflare\'i programmi „cloudflared“, mida selles arvutis veel ei ole.\n\nKas laadida see alla? (20–60 MB, github.com/cloudflare, ainult üks kord)')) {
    window.kv.buzzer.start({ allowDownload: true });
  }
}

function renderBuzzerDialog() {
  const closeBtn = h('button', { type: 'button', onclick: () => $('#buzzer').close() }, 'Sulge aken');
  const startBtn = (label) => h('button', { type: 'button', class: 'primary', onclick: startBuzzer }, label);
  const stopBtn = (label) => h('button', { type: 'button', onclick: () => window.kv.buzzer.stop() }, label);
  const view = {
    off: () => [
      h('p', { class: 'help' }, 'Mängijad skannivad QR-koodi, valivad oma võistkonna ja vajutavad telefonis nuppu. ',
        'Selleks avatakse Cloudflare\'i kaudu ajutine veebiaadress. Selle kaudu on nähtav ainult buzzer, mitte küsimused ega vastused.'),
      h('div', { class: 'ed-buttons' }, startBtn('Käivita buzzer'), h('span', { class: 'spacer' }), closeBtn)],
    download: () => [
      h('p', {}, `Laadin alla Cloudflare'i programmi… ${buzz.progress || 0}%`),
      h('div', { class: 'ed-buttons' }, stopBtn('Katkesta'))],
    starting: () => [
      h('p', {}, 'Loon ühendust… See võtab kuni pool minutit.'),
      h('div', { class: 'ed-buttons' }, stopBtn('Katkesta'))],
    ready: () => [
      h('img', { class: 'buzz-qr', src: buzz.qr, alt: 'QR-kood' }),
      h('div', { class: 'buzz-url' }, buzz.url.replace('https://', '')),
      h('p', { class: 'buzz-phones' }, 'Ühendatud telefone: ', h('b', {}, String(buzz.phones))),
      h('div', { class: 'ed-buttons' }, stopBtn('Lõpeta buzzer'), h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'primary', onclick: () => $('#buzzer').close() }, 'Valmis'))],
    error: () => [
      h('p', { class: 'buzz-err' }, BUZZ_ERRORS[buzz.error] || 'Buzzeri käivitamine ebaõnnestus. Proovi uuesti.'),
      h('div', { class: 'ed-buttons' }, startBtn('Proovi uuesti'), h('span', { class: 'spacer' }), closeBtn)]
  }[buzz.status];
  $('#buzzer-body').replaceChildren(...view());
}

window.kv.buzzer.onState((s) => {
  const before = buzz.status;
  buzz = s;
  $('#btn-buzzer').classList.toggle('on', s.status === 'ready');
  renderBuzzOrder();
  const count = $('#buzzer .buzz-phones b');
  if (s.status === 'ready' && before === 'ready' && count) count.textContent = String(s.phones);
  else renderBuzzerDialog();
  // The tunnel died in the middle of a game: the host has to know, the phones can't.
  if (s.status === 'error' && before === 'ready' && !$('#buzzer').open) $('#buzzer').showModal();
});
$('#btn-buzzer').addEventListener('click', () => { renderBuzzerDialog(); $('#buzzer').showModal(); });
$('#buzz-reset').addEventListener('click', (e) => { e.currentTarget.blur(); window.kv.buzzer.reset(); });

/** Replaces an element's content with an input; commits on Enter/blur, cancels on Escape. */
function editInline(el, value, type, commit) {
  if (el.querySelector('input')) return;
  const input = h('input', { type, value });
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save) commit(input.value);
    else renderTeams();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  el.textContent = '';
  el.append(input);
  input.focus();
  input.select();
}

/* ======================================================================
   Admin view
   ====================================================================== */
function renderAdmin() {
  const root = $('#view-admin');
  const scrollTop = root.scrollTop, scrollLeft = (root.querySelector('.grid-scroll') || {}).scrollLeft || 0;
  root.innerHTML = '';
  const b = state.board;
  const n = b.categories.length, m = b.rowValues.length;
  const filled = b.categories.reduce((s, c) => s + c.clues.filter(hasQuestion).length, 0);

  root.append(
    h('div', { class: 'admin-head' },
      h('h2', {}, 'Mängulaua seadistamine'),
      h('button', { class: 'abtn primary', onclick: addCategory }, '+ Lisa kategooria'),
      h('button', { class: 'abtn primary', onclick: addRow }, '+ Lisa rida'),
      h('button', { class: 'abtn danger', onclick: clearBoard }, 'Tühjenda laud'),
      h('button', { class: 'abtn', onclick: restoreSample }, 'Taasta näidismäng'),
      h('span', { class: 'stats' }, `${n} kategooriat × ${m} rida · ${filled}/${n * m} küsimust täidetud`)),
    h('p', { class: 'help' },
      'Kliki ruudul, et muuta küsimust ja vastust. Ruudu nurgas olevad ▲ ▼ liigutavad ainult seda küsimust, vasakul olevad terve rea. ',
      'Kategooria nime muutmiseks kirjuta selle lahtrisse. ',
      'Muudatused salvestuvad automaatselt.'));

  const grid = h('div', { class: 'agrid' });
  grid.style.gridTemplateColumns = `110px repeat(${n}, minmax(170px, 1fr))`;

  grid.append(h('div', { class: 'corner' }, 'Punktid'));
  b.categories.forEach((cat, ci) => {
    const ta = h('textarea', { value: cat.name, placeholder: 'Kategooria nimi', spellcheck: false });
    ta.addEventListener('input', () => { cat.name = ta.value; persist(); });
    grid.append(h('div', { class: 'acat' },
      ta,
      h('div', { class: 'ctrl' },
        h('button', { class: 'mini', title: 'Liiguta vasakule', disabled: ci === 0, onclick: () => moveCategory(ci, -1) }, '◀'),
        h('button', { class: 'mini', title: 'Liiguta paremale', disabled: ci === n - 1, onclick: () => moveCategory(ci, 1) }, '▶'),
        h('button', { class: 'mini del', title: 'Kustuta kategooria', onclick: () => deleteCategory(ci) }, '✕ Kustuta'))));
  });

  for (let ri = 0; ri < m; ri++) {
    const valInput = h('input', { type: 'number', step: 100, value: b.rowValues[ri], title: 'Rea punktiväärtus' });
    valInput.addEventListener('change', () => {
      b.rowValues[ri] = toInt(valInput.value, b.rowValues[ri]);
      persist();
      renderAdmin();
    });
    grid.append(h('div', { class: 'arow' },
      valInput,
      h('div', { class: 'ctrl', style: 'display:flex;gap:4px' },
        h('button', { class: 'mini', title: 'Liiguta tervet rida üles', disabled: ri === 0, onclick: () => moveRow(ri, -1) }, '▲'),
        h('button', { class: 'mini', title: 'Liiguta tervet rida alla', disabled: ri === m - 1, onclick: () => moveRow(ri, 1) }, '▼'),
        h('button', { class: 'mini del', title: 'Kustuta rida', onclick: () => deleteRow(ri) }, '✕'))));

    b.categories.forEach((cat, ci) => {
      const clue = cat.clues[ri];
      const empty = !hasQuestion(clue);
      const chip = (label, m) => m ? h('span', { class: 'chip' }, label + (m.audioOnly ? 'heli' : m.crop ? 'pildi osa' : { video: 'video', youtube: 'YouTube' }[m.type] || 'pilt')) : null;
      const cell = h('button', { class: 'acell' + (empty ? ' empty' : ''), onclick: () => openEditor(ci, ri) },
        h('div', { class: 'aval-row' },
          h('span', { class: 'aval' }, fmt(b.rowValues[ri])),
          chip('K: ', clue.qMedia),
          chip('V: ', clue.aMedia)),
        h('div', { class: 'aq' }, empty ? 'tühi – kliki lisamiseks' : (clue.question || '(ainult meedia)')),
        clue.answer.trim() ? h('div', { class: 'aa' }, 'Vastus: ' + clue.answer) : null,
        clue.dailyDouble
          ? h('span', { class: 'badge', title: hasSecond(clue) ? 'Kaks küsimust' : 'Teine küsimus on lisamata' },
            hasSecond(clue) ? 'Topeltpanus ×2' : 'Topeltpanus')
          : null);
      // Move just this clue within its category (the row buttons move the whole row).
      grid.append(h('div', { class: 'acell-wrap' },
        cell,
        h('div', { class: 'cell-move' },
          h('button', { class: 'mini', title: 'Liiguta see küsimus üles', disabled: ri === 0, onclick: () => moveClue(ci, ri, -1) }, '▲'),
          h('button', { class: 'mini', title: 'Liiguta see küsimus alla', disabled: ri === m - 1, onclick: () => moveClue(ci, ri, 1) }, '▼'))));
    });
  }

  const gridScroll = h('div', { class: 'grid-scroll', style: 'overflow-x:auto' }, grid);
  root.append(gridScroll);

  const f = b.final;
  const field = (label, key, multiline, placeholder) => {
    const input = multiline
      ? h('textarea', { rows: 2, value: f[key], placeholder })
      : h('input', { type: 'text', value: f[key], placeholder });
    input.addEventListener('input', () => { f[key] = input.value; persist(); });
    return h('label', { class: 'field' }, label, input);
  };
  root.append(h('div', { class: 'final-box' },
    h('h3', {}, 'FINAALVOOR'),
    h('div', { class: 'help', style: 'margin:0' },
      'Viimane küsimus, mille puhul iga võistkond teeb oma panuse. Mängus avaneb see nupuga „Finaalvoor“.'),
    field('Kategooria', 'category', false, 'nt Maailma pealinnad'),
    field('Küsimus', 'question', true, 'Finaalküsimuse tekst'),
    mediaSlot(() => f.qMedia, (m) => { f.qMedia = m; persist(); }, { crop: true }),
    field('Vastus', 'answer', false, 'Õige vastus'),
    mediaSlot(() => f.aMedia, (m) => { f.aMedia = m; persist(); })));

  root.scrollTop = scrollTop;
  gridScroll.scrollLeft = scrollLeft;
}

function addCategory() {
  state.board.categories.push({
    id: uid(),
    name: 'Uus kategooria',
    clues: state.board.rowValues.map(() => newClue())
  });
  persist();
  renderAdmin();
  const tas = document.querySelectorAll('#view-admin .acat textarea');
  const last = tas[tas.length - 1];
  if (last) { last.scrollIntoView({ block: 'nearest', inline: 'end' }); last.focus(); last.select(); }
}

function addRow() {
  const rv = state.board.rowValues;
  const last = rv[rv.length - 1];
  const step = rv.length >= 2 ? rv[rv.length - 1] - rv[rv.length - 2] : 200;
  rv.push(rv.length ? last + (step > 0 ? step : 200) : 200);
  state.board.categories.forEach((c) => c.clues.push(newClue()));
  persist();
  renderAdmin();
}

function hasContent(clues) {
  return clues.some((clue) => [clue, clue.second].some((q) => q.question.trim() || q.answer.trim() || q.qMedia || q.aMedia));
}

function deleteCategory(ci) {
  const cat = state.board.categories[ci];
  if (hasContent(cat.clues) && !confirm(`Kustutada kategooria „${cat.name || 'nimetu'}“ koos kõigi selle küsimustega?`)) return;
  state.board.categories.splice(ci, 1);
  persist();
  renderAdmin();
}

function deleteRow(ri) {
  const clues = state.board.categories.map((c) => c.clues[ri]);
  if (hasContent(clues) && !confirm(`Kustutada rida ${fmt(state.board.rowValues[ri])} koos kõigi selle küsimustega?`)) return;
  state.board.rowValues.splice(ri, 1);
  state.board.categories.forEach((c) => c.clues.splice(ri, 1));
  persist();
  renderAdmin();
}

function moveCategory(ci, dir) {
  const cats = state.board.categories;
  const j = ci + dir;
  if (j < 0 || j >= cats.length) return;
  [cats[ci], cats[j]] = [cats[j], cats[ci]];
  persist();
  renderAdmin();
}

// Moves a row's questions up/down; the point values stay in place (top row stays cheapest).
/** Swaps one clue with its neighbour in the same category; it takes on that row's value. */
function moveClue(ci, ri, dir) {
  const clues = state.board.categories[ci].clues;
  const j = ri + dir;
  if (j < 0 || j >= clues.length) return;
  [clues[ri], clues[j]] = [clues[j], clues[ri]];
  persist();
  renderAdmin();
}

function moveRow(ri, dir) {
  const j = ri + dir;
  if (j < 0 || j >= state.board.rowValues.length) return;
  state.board.categories.forEach((c) => { [c.clues[ri], c.clues[j]] = [c.clues[j], c.clues[ri]]; });
  persist();
  renderAdmin();
}

function clearBoard() {
  if (!confirm('Tühjendada kõik küsimused, vastused ja kategooriate nimed? Laua suurus jääb samaks.')) return;
  state.board.categories.forEach((c) => {
    c.name = '';
    c.clues = c.clues.map(() => newClue());
  });
  state.board.final = { category: '', question: '', answer: '' };
  state.play.used = {};
  persist();
  renderAdmin();
}

function restoreSample() {
  if (!confirm('Asendada praegune laud näidismänguga? Praegused küsimused kustutatakse.')) return;
  state.board = sampleBoard();
  state.play.used = {};
  persist();
  renderAdmin();
}

/* ---------- Clue editor dialog ---------- */
const editor = $('#editor');
let edPos = null; // { ci, ri }

function openEditor(ci, ri) {
  edPos = { ci, ri };
  loadEditor();
  if (!editor.open) editor.showModal();
  $('#ed-q').focus();
}

/**
 * A box for attaching one image, video or YouTube link: click to pick a file, drag one onto it,
 * or paste a YouTube link. getMedia/setMedia read and write the reference in the board.
 */
function mediaSlot(getMedia, setMedia, opts = {}) {
  const slot = h('div', { class: 'media-slot' });
  let ytForm = null; // null = closed, otherwise { url, start, end } prefill
  let cropForm = null; // null = closed, otherwise the box being edited { x, y, w, h }

  const accept = (res) => {
    if (!res) return;
    if (res.error) {
      alert('Seda faili ei saa kasutada.\n\nToetatud on pildid (PNG, JPG, GIF, WEBP, SVG …) ja videod (MP4, WEBM, MOV …).');
      return;
    }
    setMedia({ type: res.type, file: res.file, name: res.name });
    render();
  };
  const pick = async () => accept(await window.kv.pickMedia());
  const openYt = (prefill) => { ytForm = prefill || { url: '', start: '', end: '' }; render(); };

  function renderYtForm() {
    const url = h('input', { type: 'text', class: 'yt-url', value: ytForm.url, placeholder: 'https://www.youtube.com/watch?v=…', spellcheck: false });
    const start = h('input', { type: 'text', class: 'yt-time', value: ytForm.start, placeholder: '0:00' });
    const end = h('input', { type: 'text', class: 'yt-time', value: ytForm.end, placeholder: 'lõpuni' });
    const status = h('div', { class: 'yt-status' });
    const addBtn = h('button', { type: 'button', class: 'mini primary' }, 'Lisa');
    const fail = (text) => { status.textContent = text; status.className = 'yt-status err'; addBtn.disabled = false; };

    // Pasting a link that contains a time (…&t=83) fills in the start time.
    url.addEventListener('input', () => {
      const p = parseYouTube(url.value);
      if (p && p.start != null && !start.value.trim()) start.value = fmtTime(p.start);
    });

    const submit = async () => {
      const p = parseYouTube(url.value);
      if (!p) return fail('See ei tundu olevat YouTube\'i link.');
      const st = parseTime(start.value), en = parseTime(end.value);
      if (Number.isNaN(st) || Number.isNaN(en)) return fail('Aja kuju on vale. Kasuta nt 1:23 või 83.');
      if (st != null && en != null && en <= st) return fail('Lõpuaeg peab olema hilisem kui algusaeg.');
      addBtn.disabled = true;
      status.textContent = 'Kontrollin videot…';
      status.className = 'yt-status';
      const info = await window.kv.youtubeInfo(p.videoId);
      if (!info.ok && info.reason === 'embed') return fail('Video omanik ei luba seda väljaspool YouTube\'i mängida. Vali mõni teine video.');
      if (!info.ok && (info.reason === 'notfound' || info.reason === 'invalid')) return fail('Sellist videot ei leitud (eemaldatud või privaatne?).');
      if (!info.ok) alert('Videot ei saanud kontrollida (internetiühendus puudub?). Link lisatakse siiski.');
      const prev = getMedia();
      setMedia({ type: 'youtube', videoId: p.videoId, start: st, end: en, title: info.title || 'YouTube\'i video', audioOnly: !!(prev && prev.audioOnly) });
      ytForm = null;
      render();
    };
    addBtn.addEventListener('click', submit);
    [url, start, end].forEach((i) => i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    }));

    slot.append(h('div', { class: 'yt-form' },
      h('div', { class: 'ms-kind' }, 'YouTube\'i link'),
      url,
      h('div', { class: 'yt-row' },
        h('label', {}, 'Algus', start),
        h('label', {}, 'Lõpp', end),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'mini', onclick: () => { ytForm = null; render(); } }, 'Tühista'),
        addBtn),
      status,
      h('div', { class: 'ms-hint' }, 'Video mängib YouTube\'ist, seega on mängu ajal vaja internetiühendust.')));
    setTimeout(() => url.focus(), 0);
  }

  // Video or sound only (sound only hides the picture on the game screen).
  const modeSwitch = (m) => {
    const opt = (label, audioOnly) => h('button', {
      type: 'button', class: 'ms-opt' + (!!m.audioOnly === audioOnly ? ' on' : ''),
      onclick: () => { setMedia({ ...m, audioOnly }); render(); }
    }, label);
    return h('div', { class: 'ms-mode', title: 'Ainult heli: mängus on pilt peidetud, kuulda on vaid heli' },
      opt('▶ Video', false), opt('🔊 Ainult heli', true));
  };

  // Whole picture, or only a part of it during the question (the answer shows it whole).
  const cropSwitch = (m) => {
    const opt = (label, part) => h('button', {
      type: 'button', class: 'ms-opt' + (!!m.crop === part ? ' on' : ''),
      onclick: () => {
        if (part) { cropForm = m.crop ? { ...m.crop } : { x: 0.3, y: 0.3, w: 0.4, h: 0.4 }; }
        else { setMedia({ ...m, crop: null }); cropForm = null; }
        render();
      }
    }, label);
    return h('div', { class: 'ms-mode', title: 'Ainult osa: küsimuse ajal näidatakse valitud osa, vastuse ajal tervet pilti' },
      opt('Terve pilt', false), opt('✂ Ainult osa', true));
  };

  function renderCropForm(m) {
    let c = { ...cropForm };
    const MIN = 0.04;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const img = h('img', { src: mediaUrl(m), alt: '', draggable: false });
    const box = h('div', { class: 'crop-box' },
      ...['nw', 'ne', 'sw', 'se'].map((k) => h('span', { class: 'crop-h ' + k, 'data-corner': k })));
    const stage = h('div', { class: 'crop-stage' }, img, box);
    const draw = () => {
      Object.assign(box.style, { left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' });
    };
    draw();

    // Drag inside the box to move it, drag a corner to resize, drag elsewhere to draw a new box.
    let drag = null;
    const pt = (e) => {
      const r = stage.getBoundingClientRect();
      return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
    };
    const span = (a, b) => {
      // Rectangle between a fixed corner `a` and the pointer `b`, at least MIN in size.
      let x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      if (x2 - x1 < MIN) { if (b.x < a.x) x1 = Math.max(0, a.x - MIN); else x2 = Math.min(1, a.x + MIN); x1 = Math.min(x1, x2 - MIN); }
      if (y2 - y1 < MIN) { if (b.y < a.y) y1 = Math.max(0, a.y - MIN); else y2 = Math.min(1, a.y + MIN); y1 = Math.min(y1, y2 - MIN); }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    stage.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const p = pt(e);
      const corner = e.target.dataset && e.target.dataset.corner;
      if (corner) {
        // The opposite corner stays where it is.
        drag = { mode: 'span', anchor: { x: corner[1] === 'w' ? c.x + c.w : c.x, y: corner[0] === 'n' ? c.y + c.h : c.y } };
      } else if (e.target === box) {
        drag = { mode: 'move', from: p, start: { ...c } };
      } else {
        drag = { mode: 'span', anchor: p };
        c = span(p, p);
        draw();
      }
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = pt(e);
      if (drag.mode === 'move') {
        c.x = clamp(drag.start.x + p.x - drag.from.x, 0, 1 - c.w);
        c.y = clamp(drag.start.y + p.y - drag.from.y, 0, 1 - c.h);
      } else {
        c = span(drag.anchor, p);
      }
      draw();
    });
    const end = () => { drag = null; };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);

    const saveBtn = h('button', {
      type: 'button', class: 'mini primary',
      onclick: () => {
        if (!img.naturalWidth) return;
        setMedia({ ...m, crop: normalizeCrop({ ...c, ar: img.naturalWidth / img.naturalHeight }) });
        cropForm = null;
        render();
      }
    }, 'Salvesta');
    img.addEventListener('error', () => { saveBtn.disabled = true; });

    slot.append(h('div', { class: 'crop-form' },
      h('div', { class: 'ms-kind' }, 'Vali, mis osa pildist küsimuse ajal näidata'),
      stage,
      h('div', { class: 'ms-hint' }, 'Lohista kasti, et seda liigutada, ja nurki, et muuta suurust. Uue kasti saad joonistada pildi peale lohistades. Vastuse ajal näidatakse tervet pilti.'),
      h('div', { class: 'yt-row' },
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'mini', onclick: () => { cropForm = null; render(); } }, 'Tühista'),
        saveBtn)));
  }

  function render() {
    slot.innerHTML = '';
    const m = getMedia();
    if (cropForm && !(m && m.type === 'image')) cropForm = null;
    slot.classList.toggle('has-media', !!m && !ytForm && !cropForm);
    if (ytForm) return renderYtForm();
    if (cropForm) return renderCropForm(m);
    if (m && m.type === 'youtube') {
      const link = `https://www.youtube.com/watch?v=${m.videoId}`;
      slot.append(
        h('div', { class: 'ms-preview' }, mediaEl(m, false)),
        h('div', { class: 'ms-info' },
          h('div', { class: 'ms-kind' }, 'YouTube · ' + ytRange(m)),
          h('div', { class: 'ms-name', title: m.title }, m.title || link),
          modeSwitch(m),
          h('div', { class: 'ms-btns' },
            h('button', {
              type: 'button', class: 'mini',
              onclick: () => openYt({ url: link, start: m.start == null ? '' : fmtTime(m.start), end: m.end == null ? '' : fmtTime(m.end) })
            }, 'Muuda'),
            h('button', { type: 'button', class: 'mini del', onclick: () => { setMedia(null); render(); } }, 'Eemalda'))));
    } else if (m) {
      slot.append(
        h('div', { class: 'ms-preview' }, mediaEl(m, false)),
        h('div', { class: 'ms-info' },
          h('div', { class: 'ms-kind' }, m.type === 'video' ? 'Video' : 'Pilt'),
          h('div', { class: 'ms-name', title: m.name }, m.name),
          m.type === 'video' ? modeSwitch(m) : null,
          m.type === 'image' && opts.crop ? cropSwitch(m) : null,
          h('div', { class: 'ms-btns' },
            m.type === 'image' && opts.crop && m.crop
              ? h('button', { type: 'button', class: 'mini', onclick: () => { cropForm = { ...m.crop }; render(); } }, 'Muuda osa')
              : null,
            h('button', { type: 'button', class: 'mini', onclick: pick }, 'Asenda'),
            h('button', { type: 'button', class: 'mini del', onclick: () => { setMedia(null); render(); } }, 'Eemalda'))));
    } else {
      slot.append(h('div', { class: 'ms-empty' },
        h('button', { type: 'button', class: 'ms-add', onclick: pick },
          '+ Lisa pilt või video', h('span', { class: 'ms-hint' }, 'või lohista fail siia')),
        h('button', { type: 'button', class: 'ms-add ms-yt', onclick: () => openYt() },
          h('span', { class: 'yt-icon' }, '▶'), 'YouTube\'i link', h('span', { class: 'ms-hint' }, 'kleebi video aadress'))));
    }
  }

  slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('drag'); });
  slot.addEventListener('dragleave', () => slot.classList.remove('drag'));
  slot.addEventListener('drop', async (e) => {
    e.preventDefault();
    slot.classList.remove('drag');
    const file = e.dataTransfer.files[0];
    if (file) return accept(await window.kv.addMediaFile(file));
    // A link dragged from the browser's address bar or a YouTube page.
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const p = parseYouTube((text || '').split('\n')[0]);
    if (p) openYt({ url: text.split('\n')[0].trim(), start: p.start == null ? '' : fmtTime(p.start), end: '' });
  });
  slot.refresh = () => { ytForm = null; cropForm = null; render(); };
  render();
  return slot;
}

// Without this, dropping a file anywhere else would make the window navigate to it.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

const edQSlot = mediaSlot(() => edPos && edClue().qMedia, (m) => { edClue().qMedia = m; persist(); }, { crop: true });
const edASlot = mediaSlot(() => edPos && edClue().aMedia, (m) => { edClue().aMedia = m; persist(); });
$('#ed-q').closest('label').after(edQSlot);
$('#ed-a').closest('label').after(edASlot);
const edQ2Slot = mediaSlot(() => edPos && edClue().second.qMedia, (m) => { edClue().second.qMedia = m; persist(); }, { crop: true });
const edA2Slot = mediaSlot(() => edPos && edClue().second.aMedia, (m) => { edClue().second.aMedia = m; persist(); });
$('#ed-q2').closest('label').after(edQ2Slot);
$('#ed-a2').closest('label').after(edA2Slot);

function loadEditor() {
  const { ci, ri } = edPos;
  const cat = state.board.categories[ci];
  const clue = cat.clues[ri];
  const title = $('#ed-title');
  title.textContent = '';
  title.append((cat.name || 'Nimetu kategooria').toUpperCase() + ' · ', h('span', { class: 'val' }, fmt(state.board.rowValues[ri])));
  $('#ed-q').value = clue.question;
  $('#ed-a').value = clue.answer;
  $('#ed-dd').checked = clue.dailyDouble;
  $('#ed-second').classList.toggle('hidden', !clue.dailyDouble);
  $('#ed-q2').value = clue.second.question;
  $('#ed-a2').value = clue.second.answer;
  [edQSlot, edASlot, edQ2Slot, edA2Slot].forEach((s) => s.refresh());
  const cells = state.board.categories.length * state.board.rowValues.length;
  const idx = ci * state.board.rowValues.length + ri;
  $('#ed-prev').disabled = idx === 0;
  $('#ed-next').disabled = idx >= cells - 1;
}

const edClue = () => state.board.categories[edPos.ci].clues[edPos.ri];
$('#ed-q').addEventListener('input', (e) => { edClue().question = e.target.value; persist(); });
$('#ed-a').addEventListener('input', (e) => { edClue().answer = e.target.value; persist(); });
$('#ed-q2').addEventListener('input', (e) => { edClue().second.question = e.target.value; persist(); });
$('#ed-a2').addEventListener('input', (e) => { edClue().second.answer = e.target.value; persist(); });
// Unticking only hides the second question; its text comes back if the box is ticked again.
$('#ed-dd').addEventListener('change', (e) => {
  edClue().dailyDouble = e.target.checked;
  persist();
  $('#ed-second').classList.toggle('hidden', !e.target.checked);
  if (e.target.checked) {
    $('#ed-second').scrollIntoView({ block: 'nearest' });
    $('#ed-q2').focus();
  }
});

// Walks down a category, then on to the top of the next one.
function stepEditor(dir) {
  const m = state.board.rowValues.length;
  const idx = edPos.ci * m + edPos.ri + dir;
  if (idx < 0 || idx >= state.board.categories.length * m) return;
  edPos = { ci: Math.floor(idx / m), ri: idx % m };
  loadEditor();
  $('#ed-q').focus();
}
$('#ed-prev').addEventListener('click', () => stepEditor(-1));
$('#ed-next').addEventListener('click', () => stepEditor(1));
editor.addEventListener('close', () => { edPos = null; renderAdmin(); });

/* ======================================================================
   Start
   ====================================================================== */
function refit() {
  if (currentView !== 'play') return;
  fitCategories();
  fitOverlayText();
}
window.addEventListener('resize', () => requestAnimationFrame(refit));

async function init() {
  const saved = await window.kv.load();
  state = {
    board: saved && saved.board ? normalizeBoard(saved.board) : sampleBoard(),
    play: normalizePlay(saved && saved.play)
  };
  MEDIA_BASE = await window.kv.mediaBase();
  if (!saved) persist();
  else window.kv.mediaGC(collectMedia(state.board)); // drop files no question uses anymore
  await document.fonts.ready;
  showView('play');
}

init();
