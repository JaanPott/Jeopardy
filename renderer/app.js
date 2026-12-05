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
  ({ id: uid(), question, answer, dailyDouble });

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
    final: { ...SAMPLE.final }
  };
}

const defaultTeams = () => [1, 2, 3].map((n) => ({ id: uid(), name: `Võistkond ${n}`, score: 0 }));

/** Makes any loaded/imported board safe to use (ids present, every column has one clue per row). */
function normalizeBoard(b) {
  b = b && typeof b === 'object' ? b : {};
  const rowValues = Array.isArray(b.rowValues) ? b.rowValues.map((v) => toInt(v)) : [];
  const categories = (Array.isArray(b.categories) ? b.categories : []).map((c) => {
    const clues = (Array.isArray(c && c.clues) ? c.clues : []).slice(0, rowValues.length).map((q) => ({
      id: (q && q.id) || uid(),
      question: String((q && q.question) || ''),
      answer: String((q && q.answer) || ''),
      dailyDouble: !!(q && q.dailyDouble)
    }));
    while (clues.length < rowValues.length) clues.push(newClue());
    return { id: (c && c.id) || uid(), name: String((c && c.name) || ''), clues };
  });
  const f = b.final || {};
  return {
    rowValues,
    categories,
    final: { category: String(f.category || ''), question: String(f.question || ''), answer: String(f.answer || '') }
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
  if (!f.question.trim()) {
    alert('Finaalvoor on seadistamata. Lisa finaalküsimus admini vaates.');
    return;
  }
  openFinal();
});

$('#btn-export').addEventListener('click', async () => {
  const ok = await window.kv.exportBoard(state.board);
  if (ok) setSaveStatus('Mäng eksporditud ✓');
});

$('#btn-import').addEventListener('click', async () => {
  const data = await window.kv.importBoard();
  if (!data) return;
  const board = data.board || data; // accept both a board file and a full save file
  if (data.error || !Array.isArray(board.categories) || !Array.isArray(board.rowValues)) {
    alert('Faili ei õnnestunud lugeda. Vali KuldVillakust eksporditud .json fail.');
    return;
  }
  if (!confirm('Importida mäng? Praegune laud asendatakse imporditud lauaga.')) return;
  state.board = normalizeBoard(board);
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
      const empty = !clue.question.trim();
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
// cur = null | { kind: 'clue', ci, ri, value, stage: 'dd'|'question'|'answer' }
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
    if (cur.stage === 'question') cur.stage = 'answer';
    else if (cur.stage === 'answer') return closeOverlay(true);
    else return; // the Daily Double screen advances with its own button
  } else {
    if (cur.stage === 'intro') cur.stage = 'question';
    else if (cur.stage === 'question') cur.stage = 'answer';
    else return closeOverlay(false);
  }
  renderOverlay();
}

$('#overlay').addEventListener('click', (e) => {
  if (e.target.closest('input, button, .wager-form')) return;
  advance();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'F11') {
    e.preventDefault();
    window.kv.toggleFullscreen();
    return;
  }
  if (!cur || currentView !== 'play') return;
  const typing = e.target.matches && e.target.matches('input, textarea');
  if (e.key === 'Escape') {
    if (typing) e.target.blur();
    // Closing after the answer was shown counts as played; before that it is a misclick.
    closeOverlay(cur.kind === 'clue' && cur.stage === 'answer');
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
    box.append(h('div', { class: 'clue-meta' },
      cat.name, '  ·  ', h('span', { class: 'meta-value' }, fmt(cur.value))));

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

    if (cur.stage === 'question') {
      box.append(h('div', { class: 'clue-text' }, clue.question.trim() || 'Küsimus on lisamata.'));
      box.append(h('div', { class: 'hint' }, 'Kliki, et näha vastust'));
    } else {
      box.append(h('div', { class: 'clue-small' }, clue.question));
      box.append(h('div', { class: 'answer-label' }, 'VASTUS'));
      box.append(h('div', { class: 'clue-text answer' }, clue.answer.trim() || 'Vastus on lisamata.'));
      box.append(h('div', { class: 'hint' }, 'Kliki, et naasta mängulauale'));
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
      box.append(h('div', { class: 'clue-text' }, f.question));
      box.append(h('div', { class: 'hint' }, 'Kliki, et näha vastust'));
    } else {
      box.append(h('div', { class: 'clue-meta' }, 'Finaalvoor  ·  ', f.category));
      box.append(h('div', { class: 'clue-small' }, f.question));
      box.append(h('div', { class: 'answer-label' }, 'VASTUS'));
      box.append(h('div', { class: 'clue-text answer' }, f.answer.trim() || 'Vastus on lisamata.'));
      box.append(h('div', { class: 'hint' }, 'Kliki, et sulgeda finaalvoor'));
    }
  }
  fitOverlayText();
}

function fitOverlayText() {
  const ov = $('#overlay');
  const t = $('#overlay .clue-text');
  if (t) fitText(t, ov.clientHeight * 0.115, 12);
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
  card.append(name);
  return card;
}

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
  const filled = b.categories.reduce((s, c) => s + c.clues.filter((q) => q.question.trim()).length, 0);

  root.append(
    h('div', { class: 'admin-head' },
      h('h2', {}, 'Mängulaua seadistamine'),
      h('button', { class: 'abtn primary', onclick: addCategory }, '+ Lisa kategooria'),
      h('button', { class: 'abtn primary', onclick: addRow }, '+ Lisa rida'),
      h('button', { class: 'abtn danger', onclick: clearBoard }, 'Tühjenda laud'),
      h('button', { class: 'abtn', onclick: restoreSample }, 'Taasta näidismäng'),
      h('span', { class: 'stats' }, `${n} kategooriat × ${m} rida · ${filled}/${n * m} küsimust täidetud`)),
    h('p', { class: 'help' },
      'Kliki ruudul, et muuta küsimust ja vastust. Kategooria nime muutmiseks kirjuta selle lahtrisse. ',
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
        h('button', { class: 'mini', title: 'Liiguta üles', disabled: ri === 0, onclick: () => moveRow(ri, -1) }, '▲'),
        h('button', { class: 'mini', title: 'Liiguta alla', disabled: ri === m - 1, onclick: () => moveRow(ri, 1) }, '▼'),
        h('button', { class: 'mini del', title: 'Kustuta rida', onclick: () => deleteRow(ri) }, '✕'))));

    b.categories.forEach((cat, ci) => {
      const clue = cat.clues[ri];
      const empty = !clue.question.trim();
      grid.append(h('button', { class: 'acell' + (empty ? ' empty' : ''), onclick: () => openEditor(ci, ri) },
        h('div', { class: 'aval' }, fmt(b.rowValues[ri])),
        h('div', { class: 'aq' }, empty ? 'tühi – kliki lisamiseks' : clue.question),
        clue.answer.trim() ? h('div', { class: 'aa' }, 'Vastus: ' + clue.answer) : null,
        clue.dailyDouble ? h('span', { class: 'badge' }, 'Topeltpanus') : null));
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
    field('Vastus', 'answer', false, 'Õige vastus')));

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
  return clues.some((q) => q.question.trim() || q.answer.trim());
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
  const cells = state.board.categories.length * state.board.rowValues.length;
  const idx = ci * state.board.rowValues.length + ri;
  $('#ed-prev').disabled = idx === 0;
  $('#ed-next').disabled = idx >= cells - 1;
}

const edClue = () => state.board.categories[edPos.ci].clues[edPos.ri];
$('#ed-q').addEventListener('input', (e) => { edClue().question = e.target.value; persist(); });
$('#ed-a').addEventListener('input', (e) => { edClue().answer = e.target.value; persist(); });
$('#ed-dd').addEventListener('change', (e) => { edClue().dailyDouble = e.target.checked; persist(); });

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
  if (!saved) persist();
  await document.fonts.ready;
  showView('play');
}

init();
