/*
 * OoT Route Trainer — all of the app's behaviour lives in this one file.
 * It is a plain ES module with no build step and no dependencies: edit, save, reload.
 *
 * CONTENTS (search for the "// ----------" headings)
 *   helpers & storage ............ $, esc, store (localStorage wrapper)
 *   route model .................. norm(), flatten(), pickup counting
 *   timer ........................ start / pause, saveState()
 *   maps ......................... built-in map list, user-added maps (IndexedDB), automatic map choice
 *   route library ................ several routes, each with its own progress / timer / PB
 *   reference maps ............... extra pictures (Big Poes, carpenters) shown under the map
 *   rendering .................... render() draws the step list, top bar and map
 *   splits ....................... recording splits, personal best, sum of best
 *   actions ...................... moving through steps / areas / sections, keyboard
 *   Markdown import / export ..... parseMarkdown(), toMarkdown()  (format: docs/route-format.md)
 *   library UI ................... the "Your routes" page
 *   ROUTE EDITOR ................. the visual editor ("Edit route")
 *   full-screen map (M) .......... the map overlay
 *   start-up ..................... loads routes/oot26-glitchless-100.md and draws the page
 *
 * DATA SHAPES
 *   route   = { title, sections: [ { era, title, gs, hp, steps: [ step ] } ] }
 *   step    = { h: html text, note?, map?, split?, ref?, gs?: '+1', hp?: '+0.25' }
 *             `map` applies from this step until the next step that has one.
 *   flat    = every step of the current route in one array (built by flatten()),
 *             each entry also knows its section index (si), running GS/HP totals, split key…
 *   S       = per-route progress: { cur, t0, paused, assign, run, pb, cmp, gold }
 *
 * STORAGE (all in the visitor's own browser, keys prefixed "ootrt.")
 *   lib, curRoute, r.<id> (a saved route), s.<id> (its progress), view, before, after, theme
 *   User-added map images live in IndexedDB ("ootrt" database, "maps" store).
 */

// ---------- helpers & storage ----------

// The route that ships with the site. Edit that Markdown file to change it.
const BUILTIN_ROUTE_FILE = 'routes/oot26-glitchless-100.md';

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('ootrt.' + k);
      return v == null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('ootrt.' + k, JSON.stringify(v));
    } catch (e) {}
  },
};
// ---------- route model ----------

// Old-style section headings like "Deku Tree (0GS 3HP)" are still understood.
const LEG = /\s*\(\s*([\d.]+)\s*GS\s*([\d.]+)\s*HP\s*\)/i;
function norm(r) {
  r.sections.forEach((s) => {
    s.steps = s.steps.map((x) => (typeof x === 'string' ? { h: x } : x));
    const m = s.title.match(LEG);
    if (m) {
      s.gs = s.gs ?? m[1];
      s.hp = s.hp ?? m[2];
      s.title = s.title.replace(LEG, '').trim();
    }
  });
  return r;
}
let BUILTIN = null; // the built-in route, loaded from routes/ at start-up (see the end of this file)
let route = null;
let flat = [];
function applyCount(v, t) {
  v = String(v).trim();
  const n = parseFloat(v);
  if (isNaN(n)) return v;
  return /^[+-]/.test(v) ? Math.round((t + n) * 100) / 100 : n;
}
function flatten() {
  flat = [];
  if (!route) return;
  const seen = {};
  let G = 0,
    H = 3;
  route.sections.forEach((s, si) => {
    if (s.gs != null && s.gs !== '' && !isNaN(parseFloat(s.gs))) G = parseFloat(s.gs);
    if (s.hp != null && s.hp !== '' && !isNaN(parseFloat(s.hp))) H = parseFloat(s.hp);
    s.steps.forEach((x, i) => {
      let key = '';
      if (x.split) {
        seen[x.split] = (seen[x.split] || 0) + 1;
        key = x.split + (seen[x.split] > 1 ? ' #' + seen[x.split] : '');
      }
      const gB = G,
        hB = H;
      if (x.gs) G = applyCount(x.gs, G);
      if (x.hp) H = applyCount(x.hp, H);
      flat.push({
        si,
        i,
        h: x.h,
        map: x.map || '',
        ref: x.ref || '',
        note: x.note || '',
        split: x.split || '',
        skey: key,
        gsTag: !!x.gs,
        hpTag: !!x.hp,
        gB,
        hB,
        gA: G,
        hA: H,
      });
    });
  });
}
flatten();
let cur = 0,
  routeId = 'builtin',
  S = null;
let before = store.get('before', 2),
  after = store.get('after', 6);
$('before').value = before;
$('after').value = after;

// ---------- timer ----------
let t0 = null,
  paused = null;
function elapsed() {
  if (t0 == null) return 0;
  return (paused ?? Date.now()) - t0;
}
function fmt(ms) {
  const s = Math.floor(ms / 1000),
    h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60,
    ss = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
}
function timerUI() {
  $('clock').textContent = fmt(elapsed());
  const fin = cur >= flat.length && t0 != null;
  const st = t0 == null ? 'idle' : paused != null ? 'paused' : 'running';
  $('timerBox').className = 'timer ' + st;
  $('tstate').textContent = fin
    ? 'Run finished'
    : st === 'idle'
      ? 'Not started'
      : st === 'paused'
        ? 'Paused'
        : 'Running';
  $('bTimer').textContent = fin
    ? 'Finished'
    : st === 'running'
      ? 'Pause (T)'
      : st === 'paused'
        ? 'Resume (T)'
        : 'Start timer (T)';
  $('bTimer').disabled = fin;
}
const clockTick = setInterval(() => {
  if (S) timerUI();
}, 250);
function saveState() {
  if (!S) return;
  S.cur = cur;
  S.t0 = t0;
  S.paused = paused;
  store.set('s.' + routeId, S);
}
function startTimer() {
  if (t0 == null) {
    t0 = Date.now();
    paused = null;
    S.cmp = S.pb ? JSON.parse(JSON.stringify(S.pb)) : null;
    saveState();
  }
}
function toggleTimer() {
  if (cur >= flat.length && t0 != null && paused != null) {
    toast('Run finished — reset to start again');
    return;
  }
  if (t0 == null) {
    if (cur >= flat.length) {
      toast('Run finished — reset to start again');
      return;
    }
    startTimer();
    toast('Timer started');
    renderSplits();
    return;
  }
  if (paused == null) {
    paused = Date.now();
  } else {
    t0 += Date.now() - paused;
    paused = null;
  }
  saveState();
  toast(paused == null ? 'Timer running' : 'Timer paused');
}

// ---------- maps (IndexedDB) ----------
let db = null,
  maps = {},
  urls = {};
let assign = {};
function openDB() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('ootrt', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('maps');
      r.onsuccess = () => {
        db = r.result;
        res();
      };
      r.onerror = () => res();
    } catch (e) {
      res();
    }
  });
}
function loadMaps() {
  return new Promise((res) => {
    if (!db) return res();
    try {
      const tx = db.transaction('maps');
      const st = tx.objectStore('maps');
      const q = st.openCursor();
      q.onsuccess = () => {
        const c = q.result;
        if (c) {
          maps[c.key] = c.value;
          c.continue();
        } else res();
      };
      q.onerror = () => res();
    } catch (e) {
      res();
    }
  });
}
const BUILTIN_MAPS = [
  'Bottom of the Well B1',
  'Bottom of the Well B2',
  'Castle Town Market',
  'Death Mountain Crater',
  'Death Mountain Trail',
  'Deku Tree 1F',
  'Deku Tree 2F',
  'Deku Tree 3F',
  'Deku Tree B1',
  'Deku Tree B2',
  'Desert Colossus',
  'Dodongos Cavern 1F',
  'Dodongos Cavern 2F',
  'Fire Temple 1F',
  'Fire Temple 2F',
  'Fire Temple 3F',
  'Fire Temple 4F',
  'Fire Temple 5F',
  'Forest Temple 1F',
  'Forest Temple 2F',
  'Forest Temple 3F',
  'Forest Temple B1',
  'Forest Temple B2',
  'Ganons Castle',
  'Gerudo Fortress',
  'Gerudo Valley',
  'Goron City',
  'Graveyard',
  'Haunted Wasteland',
  'Hyrule Castle',
  'Hyrule Field',
  'Ice Cavern 1F',
  'Jabu Jabus Belly 1F',
  'Jabu Jabus Belly 2F',
  'Jabu Jabus Belly B1',
  'Kakariko Village (adult)',
  'Kakariko Village (child)',
  'Kokiri Forest',
  'Lake Hylia',
  'Lon Lon Ranch',
  'Lost Woods',
  'Sacred Forest Meadow',
  'Shadow Temple B1',
  'Shadow Temple B2',
  'Shadow Temple B3',
  'Shadow Temple B4',
  'Spirit Temple 1F',
  'Spirit Temple 2F',
  'Spirit Temple 3F',
  'Spirit Temple 4F',
  'Temple of Time',
  'Water Temple 1F',
  'Water Temple 2F',
  'Water Temple 3F',
  'Water Temple B1',
  'Zoras Domain',
  'Zoras Fountain (adult)',
  'Zoras Fountain (child)',
  'Zoras River (adult)',
  'Zoras River (child)',
];
// ---------- route library ----------
let lib = store.get('lib', null);
if (!lib) {
  lib = [];
  const old = store.get('route', null);
  const oldState = {
    cur: store.get('cur', 0),
    t0: store.get('t0', null),
    paused: store.get('paused', null),
    assign: store.get('assign', {}),
  };
  if (old) {
    const id = 'r' + Date.now().toString(36);
    lib.push({ id, title: old.title || 'My route' });
    store.set('r.' + id, old);
    store.set('s.' + id, oldState);
    store.set('curRoute', id);
  } else store.set('s.builtin', oldState);
  store.set('lib', lib);
}
function isPristine(r) {
  if (!r || !r.sections) return false;
  const st = r.sections.reduce((a, s) => a.concat(s.steps), []);
  return (
    r.sections.length === 1 &&
    (r.sections[0].title || '') === 'First section' &&
    st.length <= 1 &&
    st.every((x) => !x.h && !x.map && !x.split && !x.note) &&
    ['New route', ''].includes(r.title || '')
  );
}
{
  const keep = store.get('curRoute', 'builtin');
  const before = lib.length;
  lib = lib.filter((x) => {
    if (x.id !== keep && isPristine(store.get('r.' + x.id, null))) {
      try {
        localStorage.removeItem('ootrt.r.' + x.id);
        localStorage.removeItem('ootrt.s.' + x.id);
      } catch (e) {}
      return false;
    }
    return true;
  });
  if (lib.length !== before) store.set('lib', lib);
}
function libAll() {
  return [{ id: 'builtin', title: BUILTIN.title + ' (built-in)' }, ...lib];
}
function newState() {
  return { cur: 0, t0: null, paused: null, assign: {}, run: {}, pb: null, cmp: null, gold: {} };
}
function loadRoute(id, silent) {
  if (S) saveState();
  if (route && routeId !== 'builtin' && id !== routeId && isPristine(route)) {
    const old = routeId;
    lib = lib.filter((x) => x.id !== old);
    store.set('lib', lib);
    try {
      localStorage.removeItem('ootrt.r.' + old);
      localStorage.removeItem('ootrt.s.' + old);
    } catch (e) {}
    setTimeout(() => toast('Empty route discarded'), 50);
  }
  let r = id === 'builtin' ? BUILTIN : store.get('r.' + id, null);
  if (!r) {
    id = 'builtin';
    r = BUILTIN;
  }
  routeId = id;
  route = norm(r);
  flatten();
  store.set('curRoute', id);
  S = Object.assign(newState(), store.get('s.' + id, {}));
  cur = Math.min(S.cur || 0, flat.length);
  t0 = S.t0 ?? null;
  paused = S.paused ?? null;
  assign = S.assign || {};
  S.assign = assign;
  lastList = '';
  if (!silent) {
    render();
    showRoute();
  }
}
function saveRouteData() {
  if (routeId !== 'builtin') store.set('r.' + routeId, route);
}

function urlFor(name) {
  if (maps[name]) {
    if (!urls[name]) urls[name] = URL.createObjectURL(maps[name]);
    return urls[name];
  }
  return (
    'maps/' +
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') +
    '.jpg'
  );
}
function allMapNames() {
  return [...new Set([...BUILTIN_MAPS, ...Object.keys(maps)])].sort();
}
function saveMap(name, blob) {
  maps[name] = blob;
  if (!db) return;
  try {
    db.transaction('maps', 'readwrite').objectStore('maps').put(blob, name);
  } catch (e) {}
}
function secKey(si) {
  return route.sections[si].title;
}
const AREAS = [
  ['Kokiri Forest', /kokiri|\bmido|saria|link.s house|know.it.all/i],
  ['Lost Woods', /lost woods|skull kid|\bLW\b/i],
  ['Sacred Forest Meadow', /meadow|\bSFM\b/i],
  ['Hyrule Field', /hyrule field|\bHF\b/i],
  ['Lon Lon Ranch', /lon lon|\bLLR\b|talon|\bingo\b|ranch/i],
  [
    'Castle Town Market',
    /market|castle town|bombchu bowling|shooting gallery|mask shop|happy mask|bazaar|back alley/i,
  ],
  ['Hyrule Castle', /hyrule castle|castle courtyard|castle moat|\bHC\b/i],
  ['Temple of Time', /temple of time|\bToT\b|master sword|pedestal/i],
  ['Kakariko Village', /\bkak\b|kakariko|cucco|windmill|skulltula house|potion shop/i, 1],
  ['Graveyard', /graveyard|damp[eé]/i],
  ['Death Mountain Trail', /death mountain trail|\bDMT\b|biggoron/i],
  ['Goron City', /goron city|\bGC\b|darunia|hot rodder|link the goron|goron shop/i],
  ['Death Mountain Crater', /crater|\bDMC\b/i],
  ['Zoras River', /zora.?s? river|\bZR\b|\bfrogs?\b/i, 1],
  ['Zoras Domain', /zora.?s? domain|\bZD\b|king zora/i],
  ['Zoras Fountain', /zora.?s? fountain|\bZF\b/i, 1],
  ['Lake Hylia', /lake hylia|\bLH\b|\blake\b|lakeside|\blab\b|fishing/i],
  ['Gerudo Valley', /gerudo valley|\bGV\b|carpenter.?s tent/i],
  ['Gerudo Fortress', /fortress|\bGF\b|horseback archery|\bHBA\b/i],
  ['Haunted Wasteland', /wasteland/i],
  ['Desert Colossus', /colossus/i],
];
const DUNGEONS = [
  [/^deku tree/i, 'Deku Tree', '3F 2F 1F B1 B2'],
  [/^dodongo/i, 'Dodongos Cavern', '2F 1F'],
  [/^jabu/i, 'Jabu Jabus Belly', '2F 1F B1'],
  [/^bottom of the well/i, 'Bottom of the Well', 'B1 B2'],
  [/^ice cavern/i, 'Ice Cavern', '1F'],
  [/^forest temple/i, 'Forest Temple', '3F 2F 1F B1 B2'],
  [/^fire temple/i, 'Fire Temple', '5F 4F 3F 2F 1F'],
  [/^water temple/i, 'Water Temple', '3F 2F 1F B1'],
  [/^shadow temple/i, 'Shadow Temple', 'B1 B2 B3 B4'],
  [/^spirit temple/i, 'Spirit Temple', '4F 3F 2F 1F'],
  [/^(ganondorf|ganon)/i, 'Ganons Castle', ''],
  [/^thieves/i, 'Gerudo Fortress', ''],
];
const plain = (h) => h.replace(/<[^>]+>/g, ' ');
function hasMap(n) {
  return allMapNames().find((k) => k.toLowerCase() === n.toLowerCase());
}
function isBuiltinRoute() {
  return (
    route === BUILTIN ||
    (route.title === BUILTIN.title &&
      flat.length === BUILTIN.sections.reduce((a, s) => a + s.steps.length, 0))
  );
}
function autoMaps() {
  const st = curStep(),
    sec = route.sections[st.si];
  if (flat.some((x) => x.map)) {
    let e = null;
    for (let k = Math.min(cur, flat.length - 1); k >= 0; k--)
      if (flat[k].map) {
        e = [k, flat[k].map];
        break;
      }
    if (e && e[1].toLowerCase() === 'none') return { why: '', list: [] };
    if (e) {
      const m = e[1].match(/^(.*) ([0-9B]\d?F?|B\d)$/);
      const d = m && DUNGEONS.find((x) => x[1] === m[1]);
      if (d && d[2]) {
        const list = d[2].split(' ').map((f) => d[1] + ' ' + f);
        return { why: 'dungeon', list, pick: Math.max(0, list.indexOf(e[1])), key: e[1] };
      }
      return { why: 'route', list: [e[1]], pick: 0, key: e[1] };
    }
  }
  const d = DUNGEONS.find((x) => x[0].test(sec.title));
  if (d) return { why: 'dungeon', list: d[2] ? d[2].split(' ').map((f) => d[1] + ' ' + f) : [d[1]] };
  for (let k = Math.min(cur, flat.length - 1); k >= 0; k--) {
    const t = plain(flat[k].h);
    let hit = null,
      pos = -1;
    for (const a of AREAS) {
      const m = t.match(a[1]);
      if (m && m.index >= pos) {
        hit = a;
        pos = m.index;
      }
    }
    if (hit) {
      const era = /ADULT/i.test(route.sections[flat[k].si].era || '') ? 'adult' : 'child';
      const n = hit[2] ? hit[0] + ' (' + era + ')' : hit[0];
      return {
        why: 'step ' + (flat[k].i + 1) + ' of ' + route.sections[flat[k].si].title.replace(/\s*\(.*$/, ''),
        list: [n],
      };
    }
  }
  return { why: '', list: [] };
}
var floorIdx = 0,
  lastList = '';
function addFiles(files) {
  const si = curStep().si;
  let first = null;
  [...files]
    .filter((f) => f.type.startsWith('image/'))
    .forEach((f) => {
      const n = f.name.replace(/\.[^.]+$/, '');
      saveMap(n, f);
      first = first || n;
    });
  const n = [...files].filter((f) => f.type.startsWith('image/')).length;
  if (n) toast(n + (n > 1 ? ' maps added' : ' map added'));
  render();
}

// ---------- reference maps from the route doc ----------
const REFIMG = { poe: 'images/ref-big-poes.webp', gerudo: 'images/ref-carpenters.webp' };
const REFS = [
  {
    id: 'big-poes',
    name: 'Big Poe locations (numbered)',
    img: REFIMG.poe,
    re: /big poe|numbered poes|\bpoes? \d|sell poes/i,
  },
  {
    id: 'carpenters',
    name: 'Gerudo Fortress carpenters',
    img: REFIMG.gerudo,
    re: /carpenter \d|gerudo card/i,
  },
];
function renderRefs(lo, hi) {
  const txt = flat
    .slice(lo, hi)
    .map((s) => s.h.replace(/<[^>]+>/g, ' '))
    .join('\n');
  const tagged = flat.some((x) => x.ref);
  const win = flat.slice(lo, hi);
  const hits = tagged
    ? REFS.filter((r) =>
        win.some((x) =>
          x.ref
            .split(',')
            .map((v) => v.trim().toLowerCase())
            .includes(r.id)
        )
      )
    : REFS.filter((r) => r.re.test(txt));
  $('refs').innerHTML = hits
    .map(
      (r) =>
        '<figure><img alt="' +
        esc(r.name) +
        '" src="' +
        r.img +
        '"><figcaption>' +
        esc(r.name) +
        '</figcaption></figure>'
    )
    .join('');
}
$('floors').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) {
    floorIdx = +b.dataset.i;
    b.blur();
    renderMap(curStep().si);
  }
});
$('mapbox').addEventListener('click', (e) => {
  const f = e.target.closest('.fl');
  if (f) {
    floorIdx = +f.dataset.i;
    renderMap(curStep().si);
  }
});
function floorStep(d) {
  const n = $('mapbox').querySelectorAll('.fl').length;
  if (n > 1) {
    floorIdx = (floorIdx + d + n) % n;
    renderMap(curStep().si);
  }
}
$('refs').addEventListener('click', (e) => {
  if (e.target.tagName === 'IMG') $('refs').classList.toggle('big');
});

// ---------- rendering ----------
function curStep() {
  return flat[Math.min(cur, flat.length - 1)];
}
function eraClass(e) {
  return /ADULT/i.test(e) ? 'adult' : 'child';
}
/**
 * The step list scrolls inside its own box when the page is fitted to the screen.
 * In grouped modes, put the top of the current group at the top of the box;
 * in Steps mode, only scroll if the current step is out of sight.
 * (Moves the list's own scroll position, never the page's.)
 */
function keepCurrentInView(list, grouped) {
  if (list.scrollHeight <= list.clientHeight) return;
  const target = list.querySelector(grouped ? '.grp.first' : 'li.cur') || list.querySelector('li.cur');
  if (!target) return;
  const box = list.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  if (grouped) list.scrollTop += r.top - box.top;
  else if (r.top < box.top) list.scrollTop += r.top - box.top;
  else if (r.bottom > box.bottom) list.scrollTop += Math.min(r.bottom - box.bottom, r.top - box.top);
}

function render() {
  const total = flat.length;
  $('tot').textContent = total;
  $('pos').textContent = Math.min(cur + 1, total);
  $('prog').style.width = (total ? (cur / total) * 100 : 0) + '%';
  const st = curStep();
  if (!st) return;
  const sec = route.sections[st.si];
  $('rtitle').textContent = 'Route trainer';
  $('rname').textContent = route.title || 'Route';
  const era = $('era');
  era.textContent = sec.era ? sec.era[0] + sec.era.slice(1).toLowerCase() : '—';
  era.className = 'chip ' + eraClass(sec.era || '');
  {
    const f = cur >= total ? flat[total - 1] : flat[cur];
    const g = cur >= total ? f.gA : f.gB,
      hh = cur >= total ? f.hA : f.hB;
    $('gshp').innerHTML =
      'You have<img class="ico" src="icons/gs.png" alt="Gold Skulltulas"><b>' +
      g +
      '</b><img class="ico" src="icons/hp.png" alt="Hearts"><b>' +
      hh +
      '</b>';
  }
  $('stitle').textContent = cur >= total ? 'Run complete' : sec.title;
  const G = viewMode !== 'steps';
  const gs = G ? grpStart(cur) : cur,
    ge = G ? grpEnd(cur) : cur + 1;
  const lo = G ? Math.max(0, gs - Math.min(before, 2)) : Math.max(0, cur - before),
    hi = G ? Math.min(total, ge + 2) : Math.min(total, cur + after + 1);
  let html = '',
    lastSi = -1;
  for (let k = lo; k < hi; k++) {
    const s = flat[k];
    if ((s.si !== lastSi && k !== lo) || (k === lo && s.si !== st.si)) {
      html += '<li class="divider">' + esc(route.sections[s.si].title) + gsHp(route.sections[s.si]) + '</li>';
    }
    lastSi = s.si;
    const cls =
      k < cur
        ? 'done'
        : G
          ? k < ge
            ? 'grp' + (k === gs ? ' first' : '') + (k === ge - 1 ? ' last' : '')
            : 'next'
          : k === cur
            ? 'cur'
            : '';
    html +=
      '<li class="' +
      cls +
      '"><span class="n">' +
      (s.i + 1) +
      '</span><span>' +
      s.h +
      pickChips(s) +
      (s.note ? '<span class="note">' + s.note + '</span>' : '') +
      '</span></li>';
  }
  if (cur >= total)
    html +=
      '<li class="cur"><span class="n">★</span><span>Route finished in ' +
      fmt(elapsed()) +
      '. Press ← or Backspace to go back, or Reset run to go again.</span></li>';
  $('steps').innerHTML = html;
  $('steps').classList.toggle('scroll', viewMode === 'sections');
  keepCurrentInView($('steps'), G);
  document
    .querySelectorAll('.vmode button')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vm === viewMode)));
  const gl = viewMode === 'areas' ? 'Area' : 'Section';
  $('bBack').textContent = G ? '← ' + gl : '← Step';
  $('bDone').textContent = G ? gl + ' →' : 'Step →';
  $('bDone').hidden = viewMode === 'sections';
  $('bBack').hidden = viewMode === 'sections';
  {
    const w = {
      steps: ['next section + split', 'previous section'],
      areas: ['next area + splits', 'previous area'],
      sections: ['next section + split', 'previous section'],
    }[viewMode];
    $('kNext').innerHTML =
      '<kbd>Space</kbd>' + (G ? '/<kbd>→</kbd>' : '') + ' ' + w[0] + (G ? '' : ' · <kbd>→</kbd> next step');
    $('kPrev').innerHTML =
      '<kbd>Backspace</kbd>' +
      (G ? '/<kbd>←</kbd>' : '') +
      ' ' +
      w[1] +
      (G ? '' : ' · <kbd>←</kbd> previous step');
  }
  timerUI();
  renderMap(st.si);
  renderRefs(lo, hi);
  renderSplits();
  renderLib();
  saveState();
}
function pickVal(st) {
  if (!st.gs && !st.hp) return '';
  if (st.gs === '+1' && !st.hp) return 'gs';
  if (st.hp === '+0.25' && !st.gs) return 'poh';
  if (st.hp === '+1' && !st.gs) return 'hc';
  return 'custom';
}
function pickOpts(st) {
  const v = pickVal(st);
  return [
    ['', 'No pickup'],
    ['gs', 'Gold Skulltula token (+1)'],
    ['poh', 'Piece of Heart (+¼)'],
    ['hc', 'Heart Container (+1)'],
  ]
    .concat(
      v === 'custom'
        ? [['custom', 'Custom: ' + (st.gs ? 'GS ' + st.gs + ' ' : '') + (st.hp ? 'HP ' + st.hp : '')]]
        : []
    )
    .map(
      (o) => '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>'
    )
    .join('');
}
function pickChips(f) {
  let h = '';
  if (f.gsTag) h += '<span class="pick"><img src="icons/gs.png" alt="Gold Skulltulas">' + f.gA + '</span>';
  if (f.hpTag) h += '<span class="pick"><img src="icons/hp.png" alt="Hearts">' + f.hA + '</span>';
  return h;
}
function gsHp(sec) {
  let h = '';
  if (sec.gs != null && sec.gs !== '')
    h += '<img class="ico" src="icons/gs.png" alt="Gold Skulltulas"><b>' + esc(sec.gs) + '</b>';
  if (sec.hp != null && sec.hp !== '')
    h += '<img class="ico" src="icons/hp.png" alt="Hearts"><b>' + esc(sec.hp) + '</b>';
  return h;
}
// ---------- splits ----------
function splitList() {
  return flat.map((f, k) => (f.split ? { k, key: f.skey, name: f.split } : null)).filter(Boolean);
}
function dfmt(ms) {
  const sg = ms < 0 ? '−' : '+';
  ms = Math.abs(ms);
  const s = ms / 1000;
  return sg + (s < 60 ? s.toFixed(1) : fmt(ms));
}
function recordSplit(k) {
  const f = flat[k];
  if (!f || !f.split || t0 == null || paused != null) return;
  const t = elapsed();
  S.run[f.skey] = t;
  const L = splitList();
  const i = L.findIndex((x) => x.k === k);
  const prev = i === 0 ? 0 : (S.run[L[i - 1].key] ?? null);
  if (prev != null) {
    const seg = t - prev;
    if (S.gold[f.skey] == null || seg < S.gold[f.skey]) {
      S.gold[f.skey] = seg;
      f.goldNow = true;
    }
  }
}
function finishRun() {
  if (t0 == null) return;
  const total = elapsed();
  paused = Date.now();
  const L = splitList(),
    all = L.every((x) => S.run[x.key] != null);
  if (all && (!S.pb || total < S.pb.total)) {
    S.pb = { total, splits: { ...S.run }, date: new Date().toISOString().slice(0, 10) };
    toast('New personal best! ' + fmt(total));
  } else toast('Run finished: ' + fmt(total));
  saveState();
}
function renderSplits() {
  const box = $('splitsBox');
  const L = splitList();
  if (!L.length) {
    box.innerHTML =
      '<p class="small">No splits in this route yet. Open Edit route and tick “Split” on the steps where you want a time.</p>';
    return;
  }
  const nextI = L.findIndex((x) => x.k >= cur);
  const ni = nextI < 0 ? L.length : nextI;
  const lo = Math.max(0, ni - 3),
    hi = Math.min(L.length, lo + 10);
  const pb = S.pb,
    cmp = (t0 != null ? S.cmp : S.pb) || null;
  let rows = '';
  for (let i = lo; i < hi; i++) {
    const x = L[i],
      t = S.run[x.key],
      p = cmp && cmp.splits[x.key];
    let d = '',
      cls = '';
    if (t != null && p != null) {
      cls = t <= p ? 'ahead' : 'behind';
      d = dfmt(t - p);
    }
    const prevRun = i === 0 ? 0 : (S.run[L[i - 1].key] ?? null);
    if (t != null && prevRun != null && S.gold[x.key] != null && Math.abs(t - prevRun - S.gold[x.key]) < 1)
      cls = 'gold';
    const isNow = i === ni;
    if (isNow && t == null && t0 != null && p != null) {
      const live = elapsed() - p;
      d = dfmt(live);
      cls = live <= 0 ? 'ahead' : 'behind';
    }
    rows +=
      '<tr class="' +
      (isNow ? 'now' : t != null ? 'past' : '') +
      '"><td>' +
      esc(x.name) +
      '</td><td class="' +
      cls +
      '" data-live="' +
      (isNow && t == null ? 1 : 0) +
      '">' +
      d +
      '</td><td>' +
      (t != null ? fmt(t) : p != null ? fmt(p) : '—') +
      '</td></tr>';
  }
  const sob = L.every((x) => S.gold[x.key] != null) ? L.reduce((a, x) => a + S.gold[x.key], 0) : null;
  box.innerHTML =
    '<h3>Splits <span class="small">' +
    ni +
    ' / ' +
    L.length +
    '</span></h3>' +
    '<table class="sp"><tbody>' +
    rows +
    '</tbody><tfoot><tr><td title="' +
    (pb ? esc(pb.date || '') : '') +
    '">Personal best</td><td></td><td>' +
    (pb ? fmt(pb.total) : '—') +
    '</td></tr>' +
    '<tr><td>Sum of best</td><td></td><td>' +
    (sob != null ? fmt(sob) : '—') +
    '</td></tr>' +
    '<tr><td colspan="3" style="text-align:right"><button id="bClearPB" style="min-height:32px;font-size:13px">Clear PB</button></td></tr></tfoot></table>';
  $('bClearPB').onclick = (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) {
      S.pb = null;
      S.gold = {};
      saveState();
      renderSplits();
      toast('PB cleared');
      return;
    }
    b.dataset.armed = 1;
    b.textContent = 'Click again to clear';
    setTimeout(() => {
      if (b.isConnected) {
        delete b.dataset.armed;
        b.textContent = 'Clear PB';
      }
    }, 2500);
  };
}
setInterval(() => {
  const c = document.querySelector('#splitsBox [data-live="1"]');
  if (!c || t0 == null || paused != null) return;
  const L = splitList(),
    x = L.find((x) => x.k >= cur);
  const p = S.cmp && x && S.cmp.splits[x.key];
  if (p == null) return;
  const live = elapsed() - p;
  c.textContent = dfmt(live);
  c.className = live <= 0 ? 'ahead' : 'behind';
}, 500);
function renderMap(si) {
  const key = secKey(si),
    name = assign[key];
  const names = allMapNames();
  const up = Object.keys(maps).length;
  $('mapcount').textContent = up ? up + ' of your own maps added' : '';
  $('mapsel').innerHTML =
    '<option value="">Automatic</option>' +
    names
      .map(
        (n) => '<option' + (n === name ? ' selected' : '') + ' value="' + esc(n) + '">' + esc(n) + '</option>'
      )
      .join('');
  let list, label;
  let pick = 0,
    mk = '';
  if (name && hasMap(name)) {
    list = [name];
    label = 'Chosen for this section';
    mk = 'manual:' + name;
  } else {
    const a = autoMaps();
    list = a.list.map(hasMap).filter(Boolean);
    pick = a.pick || 0;
    mk = a.key || list.join('|');
    label = list.length
      ? a.why === 'dungeon'
        ? 'Floor'
        : a.why === 'route'
          ? 'Map'
          : 'Auto, from ' + a.why
      : '';
  }
  if (mk !== lastList) {
    lastList = mk;
    floorIdx = pick;
  }
  floorIdx = Math.min(floorIdx, Math.max(0, list.length - 1));
  $('floors').innerHTML =
    list.length > 1
      ? '<span class="lbl">All floors, top to bottom. Current floor: <b>' +
        esc(list[floorIdx].replace(/^.* (?=[0-9B]\w$)/, '')) +
        '</b></span>'
      : list.length
        ? '<span class="lbl">' + esc(label) + ': ' + esc(list[0]) + '</span>'
        : '';
  const box = $('mapbox');
  curMap = { list, idx: floorIdx };
  if (ovOn) renderOverlay();
  box.classList.toggle('multi', list.length > 1);
  box.style.setProperty('--cols', list.length > 4 ? 3 : 2);
  if (list.length > 1) {
    box.innerHTML = list
      .map(
        (n, i) =>
          '<figure class="fl' +
          (i === floorIdx ? ' on' : '') +
          '" data-i="' +
          i +
          '"><img alt="Map: ' +
          esc(n) +
          '" src="' +
          urlFor(n) +
          '"><figcaption>' +
          esc(n.replace(/^.* (?=[0-9B]\w$)/, '')) +
          (i === floorIdx ? ' · you are here' : '') +
          '</figcaption></figure>'
      )
      .join('');
  } else if (list.length) {
    const n = list[floorIdx];
    box.innerHTML = '<img alt="Map: ' + esc(n) + '" src="' + urlFor(n) + '">';
  } else
    box.innerHTML =
      '<div class="empty"><div class="big" style="font-size:24px;color:var(--ink)">' +
      'No map for this step' +
      '</div><p>Pick one from the list below to use it for this section.</p></div>';
}

// ---------- actions ----------
function go(n) {
  cur = Math.max(0, Math.min(flat.length, n));
  render();
}
function done() {
  if (cur >= flat.length) return;
  recordSplit(cur);
  const last = cur === flat.length - 1;
  cur++;
  if (last) finishRun();
  render();
}
function back() {
  if (cur <= 0) return;
  const k = cur - 1;
  if (flat[k] && flat[k].skey && S.run[flat[k].skey] != null) delete S.run[flat[k].skey];
  if (cur >= flat.length && t0 != null && paused != null) paused = null;
  go(k);
}
var viewMode = store.get('view', 'areas'),
  grpCache = null;
function groupStarts() {
  if (grpCache && grpCache.f === flat && grpCache.m === viewMode) return grpCache.a;
  const a = [];
  let eff = null,
    n = 0;
  flat.forEach((f, k) => {
    const nb = k === 0 || f.si !== flat[k - 1].si;
    let brk = viewMode === 'steps' || nb;
    if (!brk && viewMode === 'areas') {
      if ((f.map && f.map !== eff) || n >= 12) brk = true;
    }
    if (nb) eff = null;
    if (f.map) eff = f.map;
    if (brk) {
      a.push(k);
      n = 0;
    }
    n++;
  });
  grpCache = { f: flat, m: viewMode, a };
  return a;
}
function grpStart(k) {
  const a = groupStarts();
  let lo = 0,
    hi = a.length - 1;
  if (k >= flat.length) return flat.length;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (a[m] <= k) lo = m;
    else hi = m - 1;
  }
  return a[lo];
}
function grpEnd(k) {
  const a = groupStarts();
  if (k >= flat.length) return flat.length;
  const i = a.indexOf(grpStart(k));
  return i + 1 < a.length ? a[i + 1] : flat.length;
}
function nextGroup() {
  if (cur >= flat.length) return;
  const e = grpEnd(cur);
  for (let k = cur; k < e; k++) recordSplit(k);
  const fin = e >= flat.length;
  cur = e;
  if (fin) finishRun();
  render();
}
function prevGroup() {
  if (!flat.length) return;
  if (cur >= flat.length) {
    if (t0 != null && paused != null) paused = null;
    go(grpStart(flat.length - 1));
    return;
  }
  const s0 = grpStart(cur);
  go(cur > s0 ? s0 : grpStart(Math.max(0, s0 - 1)));
}
function setView(m) {
  viewMode = m;
  store.set('view', m);
  grpCache = null;
  if (m !== 'steps' && cur < flat.length) cur = grpStart(cur);
  render();
  toast({ steps: 'Step by step', areas: 'Grouped by area / floor', sections: 'Whole sections' }[m]);
}
document.querySelectorAll('.vmode button').forEach(
  (b) =>
    (b.onclick = () => {
      b.blur();
      setView(b.dataset.vm);
    })
);
function nextSec() {
  if (cur >= flat.length) return;
  const si = flat[cur].si;
  let k = cur;
  while (k < flat.length && flat[k].si === si) {
    recordSplit(k);
    k++;
  }
  const fin = k >= flat.length;
  cur = k;
  if (fin) finishRun();
  render();
}
function prevSec() {
  if (!flat.length) return;
  const startOf = (si) => flat.findIndex((s) => s.si === si);
  if (cur >= flat.length) {
    if (t0 != null && paused != null) paused = null;
    go(startOf(flat[flat.length - 1].si));
    return;
  }
  go(startOf(Math.max(0, flat[cur].si - 1)));
}
let tt;
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), 1400);
}

const tap = (f) => (e) => {
  e.currentTarget.blur();
  f();
};
function syncTheme() {
  const d = document.documentElement.dataset.theme !== 'light';
  $('themeLbl').textContent = d ? 'Dark' : 'Light';
  $('bTheme').setAttribute('aria-pressed', String(d));
  $('bTheme').setAttribute(
    'aria-label',
    d ? 'Dark mode on. Switch to light mode' : 'Light mode on. Switch to dark mode'
  );
}
$('bTheme').onclick = (e) => {
  e.currentTarget.blur();
  const n = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = n;
  try {
    localStorage.setItem('ootrt.theme', n);
  } catch (err) {}
  syncTheme();
};
syncTheme();
$('bDone').onclick = tap(() => (viewMode === 'steps' ? done() : nextGroup()));
$('bTimer').onclick = tap(() => {
  toggleTimer();
  timerUI();
});
$('bBack').onclick = tap(() => (viewMode === 'steps' ? back() : prevGroup()));
$('bNextS').onclick = tap(nextSec);
$('bPrevS').onclick = tap(prevSec);
$('bAddMap').onclick = () => $('mapfile').click();
$('mapfile').onchange = (e) => addFiles(e.target.files);
$('mapsel').onchange = (e) => {
  const k = secKey(curStep().si);
  if (e.target.value) assign[k] = e.target.value;
  else delete assign[k];
  saveState();
  render();
};
const mb = $('mapbox');
['dragover', 'dragenter'].forEach((ev) =>
  mb.addEventListener(ev, (e) => {
    e.preventDefault();
    mb.style.borderColor = 'var(--hot)';
  })
);
mb.addEventListener('dragleave', () => (mb.style.borderColor = ''));
mb.addEventListener('drop', (e) => {
  e.preventDefault();
  mb.style.borderColor = '';
  addFiles(e.dataTransfer.files);
});
$('before').onchange = (e) => {
  before = Math.max(0, Math.min(10, +e.target.value || 0));
  store.set('before', before);
  render();
};
$('after').onchange = (e) => {
  after = Math.max(2, Math.min(20, +e.target.value || 6));
  store.set('after', after);
  render();
};
let armed = false,
  armT;
$('bReset').onclick = (e) => {
  const b = e.currentTarget;
  if (!armed) {
    armed = true;
    b.textContent = 'Click again to reset';
    b.classList.add('pri');
    armT = setTimeout(() => {
      armed = false;
      b.textContent = 'Reset run';
      b.classList.remove('pri');
    }, 2500);
    return;
  }
  clearTimeout(armT);
  armed = false;
  b.textContent = 'Reset run';
  b.classList.remove('pri');
  b.blur();
  t0 = null;
  paused = null;
  S.run = {};
  S.cmp = null;
  $('clock').textContent = fmt(0);
  go(0);
  toast('Run reset — press T to start the timer');
};

function parseText(txt) {
  const secs = [];
  let era = '';
  txt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((l) => {
      if (/\(\s*[\d.]+ ?GS\b/i.test(l)) {
        secs.push({ era, title: l, steps: [] });
        return;
      }
      if (l.length < 20 && l === l.toUpperCase() && /[A-Z]/.test(l)) {
        era = l;
        return;
      }
      if (!secs.length) return; // skip preamble before first section
      secs[secs.length - 1].steps.push(esc(l).replace(/(\[[^\]]+\])/g, '<span class="bottle">$1</span>'));
    });
  return secs.filter((s) => s.steps.length);
}
// ---------- Markdown import / export ----------
function lev(a, b) {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const d = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    let p = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = t;
    }
  }
  return d[b.length];
}
function resolveMap(n) {
  if (n.toLowerCase() === 'none') return { name: 'none' };
  const ex = hasMap(n);
  if (ex) return { name: ex };
  let best = null,
    bd = 99;
  for (const m of allMapNames()) {
    const d = lev(n, m);
    if (d < bd) {
      bd = d;
      best = m;
    }
  }
  return bd <= Math.max(2, Math.floor(n.length / 6))
    ? { name: best, fixed: true }
    : { name: n, unknown: true, suggest: bd <= Math.ceil(n.length / 2) ? best : '' };
}
function mdInline(t) {
  let h = esc(t);
  h = h.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>'
  );
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/==(.+?)==/g, '<span class="todo">$1</span>');
  h = h
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/(^|\W)_(?!\s)([^_]+?)_(?!\w)/g, '$1<i>$2</i>');
  h = h.replace(/\[([^\]<]+)\](?!\()/g, '<span class="bottle">[$1]</span>');
  return h;
}
const TAG = /\(\s*(map|ref|split|gs|hp)\s*(?::\s*(?:"([^"]*)"|'([^']*)'|([^)]*?)))?\s*\)/gi;
function takeTags(line) {
  const tags = {};
  line = line
    .replace(TAG, (m, k, a, b, c) => {
      const v = (a ?? b ?? c ?? '').trim();
      k = k.toLowerCase();
      tags[k] = tags[k] ? tags[k] + ',' + v : v;
      return '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { line, tags };
}
function parseMarkdown(txt) {
  const out = { title: 'Imported route', sections: [] },
    rep = { fixed: [], unknown: [], maps: 0 };
  let era = '',
    inC = false,
    last = null,
    lineNo = 0;
  const useMap = (v, where) => {
    const r = resolveMap(v);
    if (r.fixed) rep.fixed.push([v, r.name, where]);
    if (r.unknown) rep.unknown.push([v, r.suggest, where]);
    rep.maps++;
    return r.name;
  };
  for (let raw of txt.split(/\r?\n/)) {
    lineNo++;
    let l = raw.trim();
    if (inC) {
      if (l.includes('-->')) inC = false;
      continue;
    }
    if (l.startsWith('<!--')) {
      if (!l.includes('-->')) inC = true;
      continue;
    }
    if (!l) continue;
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      const { line, tags } = takeTags(h[2]);
      if (lvl === 1) {
        out.title = line;
        continue;
      }
      if (lvl === 2 && tags.gs == null && tags.hp == null && !LEG.test(line)) {
        era = line;
        continue;
      }
      const sec = { era, title: line, steps: [] };
      if (tags.gs != null) sec.gs = tags.gs;
      if (tags.hp != null) sec.hp = tags.hp;
      if (tags.map) sec.map = useMap(tags.map, 'section “' + line + '”');
      out.sections.push(sec);
      last = null;
      continue;
    }
    if (!out.sections.length) continue;
    const sec = out.sections[out.sections.length - 1];
    if (l.startsWith('>')) {
      if (last) {
        const n = mdInline(l.replace(/^>\s?/, ''));
        last.note = last.note ? last.note + '<br>' + n : n;
      }
      continue;
    }
    const b = l.match(/^(?:[*+-]|\d+[.)])\s+(.*)$/);
    const body = b ? b[1] : l;
    const { line, tags } = takeTags(body);
    if (!line && !tags.map) continue;
    if (tags.split != null) {
      const v = tags.split.split(',')[0].trim();
      var sp = v || sec.title.replace(LEG, '').trim();
    } else var sp = '';
    const st = { h: mdInline(line) };
    const where = 'line ' + lineNo;
    if (tags.map) st.map = useMap(tags.map, where);
    if (tags.ref) st.ref = tags.ref.toLowerCase();
    if (sp) st.split = sp;
    if (tags.gs) st.gs = tags.gs.split(',')[0].trim();
    if (tags.hp) st.hp = tags.hp.split(',')[0].trim();
    if (!sec.steps.length && sec.map && !st.map) st.map = sec.map;
    sec.steps.push(st);
    last = st;
  }
  out.sections.forEach((s) => delete s.map);
  out.sections = out.sections.filter((s) => s.steps.length);
  norm(out);
  return { route: out, rep };
}
function htmlToMd(h) {
  const t = document.createElement('template');
  t.innerHTML = h;
  const walk = (n) =>
    [...n.childNodes]
      .map((c) => {
        if (c.nodeType === 3) return c.textContent;
        if (c.nodeType !== 1) return '';
        const inner = walk(c),
          tag = c.tagName,
          trim = (x) => {
            const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
            return m[2] ? m[1] + x(m[2]) + m[3] : inner;
          };
        if (tag === 'A') return '[' + inner + '](' + c.getAttribute('href') + ')';
        if (tag === 'B' || tag === 'STRONG') return trim((x) => '**' + x + '**');
        if (tag === 'I' || tag === 'EM') return trim((x) => '*' + x + '*');
        if (tag === 'BR') return ' ';
        if (c.classList.contains('todo')) return trim((x) => '==' + x + '==');
        if (c.classList.contains('hl')) return /^\s*\*\*/.test(inner) ? inner : trim((x) => '**' + x + '**');
        return inner;
      })
      .join('');
  return walk(t.content)
    .replace(/\*\*\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function q(v) {
  return '"' + v.replace(/"/g, "'") + '"';
}
function toMarkdown(every) {
  const L = [
    '# ' + (route.title || 'Route'),
    '',
    '<!-- OoT Route Trainer format. Steps: "* text". Sections: ### Name (GS:12) (HP:5.25). Tags: (map:"Area or Dungeon 2F") (map:none) (ref:"big-poes") (split:"Name"). Notes: "  > text". -->',
  ];
  let era = null,
    lastMap = '',
    k = 0;
  route.sections.forEach((sec) => {
    if (sec.era !== era) {
      era = sec.era;
      if (era) L.push('', '## ' + era);
    }
    L.push(
      '',
      '### ' +
        sec.title +
        (sec.gs != null && sec.gs !== '' ? ' (GS:' + sec.gs + ')' : '') +
        (sec.hp != null && sec.hp !== '' ? ' (HP:' + sec.hp + ')' : '')
    );
    sec.steps.forEach((st) => {
      const f = flat[k++];
      let mapNow = st.map || lastMap;
      if (!st.map && route === BUILTIN && false) mapNow = lastMap;
      let tags = '';
      if (st.map && (every || st.map !== lastMap))
        tags += ' (map:' + (st.map.toLowerCase() === 'none' ? 'none' : q(st.map)) + ')';
      else if (every && mapNow) tags += ' (map:' + q(mapNow) + ')';
      if (st.map) lastMap = st.map;
      const refs =
        st.ref ||
        REFS.filter((r) => r.re.test(plain(st.h)))
          .map((r) => r.id)
          .join(',');
      if (refs) refs.split(',').forEach((r) => (tags += ' (ref:' + q(r) + ')'));
      if (st.gs) tags += ' (gs:' + st.gs + ')';
      if (st.hp) tags += ' (hp:' + st.hp + ')';
      if (st.split) tags += st.split === sec.title ? ' (split)' : ' (split:' + q(st.split) + ')';
      L.push('* ' + htmlToMd(st.h) + tags);
      if (st.note) L.push('  > ' + htmlToMd(st.note));
    });
  });
  return L.join('\n') + '\n';
}
function stats(r) {
  const n = r.sections.reduce((a, s) => a + s.steps.length, 0),
    m = r.sections.reduce((a, s) => a + s.steps.filter((x) => x.map).length, 0),
    sp = r.sections.reduce((a, s) => a + s.steps.filter((x) => x.split).length, 0);
  return r.sections.length + ' sections · ' + n + ' steps · ' + m + ' map tags · ' + sp + ' splits';
}
function showRoute() {
  $('rname').textContent = route.title || 'Route';
  $('rstats').textContent = stats(route);
}
$('mapnames').textContent = allMapNames().join(', ');
$('bExport').onclick = (e) => {
  e.currentTarget.blur();
  $('paste').value = toMarkdown($('everyMap').checked);
  $('report').innerHTML =
    'Exported ' + esc(stats(route)) + '. Copy it, or select all and paste it into a .md file.';
};
$('bCopy').onclick = async (e) => {
  e.currentTarget.blur();
  if (!$('paste').value) $('paste').value = toMarkdown($('everyMap').checked);
  try {
    await navigator.clipboard.writeText($('paste').value);
    toast('Copied');
  } catch (err) {
    $('paste').select();
    toast('Press Ctrl+C to copy');
  }
};
$('bOpen').onclick = () => $('mdfile').click();
$('mdfile').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $('paste').value = await f.text();
  e.target.value = '';
  toast('File loaded — press Import from box');
};
function doImport(asNew) {
  const txt = $('paste').value;
  let { route: r, rep } = parseMarkdown(txt);
  let mode = 'Markdown';
  if (!r.sections.length) {
    const secs = parseText(txt);
    if (secs.length) {
      r = {
        title: 'Pasted route',
        sections: secs.map((s) => ({ ...s, steps: s.steps.map((h) => ({ h })) })),
      };
      mode = 'plain text (no map tags)';
    }
  }
  if (!r.sections.length) {
    $('report').innerHTML =
      '<b class="bad">Nothing imported.</b> Sections need a heading like “### Deku Tree (GS:0) (HP:3)” and steps like “* Climb vines”.';
    return;
  }
  norm(r);
  let same = false,
    msg;
  if (asNew || routeId === 'builtin') {
    const id = 'r' + Date.now().toString(36);
    let title = r.title || 'Imported route';
    if (libAll().some((x) => x.title === title)) title += ' (' + new Date().toLocaleDateString() + ')';
    r.title = title;
    lib.push({ id, title });
    store.set('lib', lib);
    store.set('r.' + id, r);
    store.set('s.' + id, newState());
    loadRoute(id);
    msg =
      '<b>Imported as a new route</b> (“' +
      esc(title) +
      '”) from ' +
      mode +
      ': ' +
      esc(stats(route)) +
      '.' +
      (!asNew ? ' The built-in route can’t be replaced, so it was added as a new one.' : '');
  } else {
    same = r.sections.reduce((a, s) => a + s.steps.length, 0) === flat.length;
    const keep = cur;
    const e = lib.find((x) => x.id === routeId);
    if (r.title && r.title !== 'Imported route') {
      e.title = r.title;
    } else r.title = e.title;
    store.set('lib', lib);
    route = r;
    saveRouteData();
    flatten();
    if (!same) {
      S.run = {};
      t0 = null;
      paused = null;
    }
    go(same ? keep : 0);
    showRoute();
    msg =
      '<b>Replaced</b> “' +
      esc(r.title) +
      '” from ' +
      mode +
      ': ' +
      esc(stats(route)) +
      (same ? '. Same number of steps, so your place was kept.' : '. Started from step 1.') +
      ' PBs are matched by split name.';
  }
  if (rep.fixed.length)
    msg +=
      '<br>Fixed ' +
      rep.fixed.length +
      ' map name(s): ' +
      rep.fixed
        .slice(0, 8)
        .map((x) => '“' + esc(x[0]) + '” → “' + esc(x[1]) + '” (' + esc(x[2]) + ')')
        .join('; ') +
      (rep.fixed.length > 8 ? '…' : '');
  if (rep.unknown.length)
    msg +=
      '<br><b class="bad">Unknown map names:</b> ' +
      rep.unknown
        .slice(0, 8)
        .map(
          (x) =>
            '“' + esc(x[0]) + '” (' + esc(x[2]) + (x[1] ? ', did you mean “' + esc(x[1]) + '”?' : '') + ')'
        )
        .join('; ') +
      '. Those steps show no map unless you add an image with that name.';
  $('report').innerHTML = msg;
}
$('bLoad').onclick = (e) => {
  e.currentTarget.blur();
  doImport(true);
};
$('bReplace').onclick = (e) => {
  e.currentTarget.blur();
  doImport(false);
};
// ---------- library UI ----------
let renaming = null;
function renderLib() {
  $('routeSel').innerHTML = libAll()
    .map(
      (x) =>
        '<option value="' +
        esc(x.id) +
        '"' +
        (x.id === routeId ? ' selected' : '') +
        '>' +
        esc(x.title) +
        '</option>'
    )
    .join('');
  $('libTable').innerHTML = libAll()
    .map((x) => {
      const st = store.get('s.' + x.id, {}),
        pb = st.pb ? 'PB ' + fmt(st.pb.total) : 'no PB yet';
      const title =
        renaming === x.id
          ? '<input id="renameIn" value="' + esc(x.title) + '" aria-label="New name">'
          : esc(x.title);
      const b = (a, l) => '<button data-a="' + a + '" data-id="' + esc(x.id) + '">' + l + '</button>';
      return (
        '<tr class="' +
        (x.id === routeId ? 'on' : '') +
        '"><td>' +
        title +
        '<div class="small">' +
        pb +
        '</div></td><td>' +
        (renaming === x.id
          ? b('save', 'Save')
          : (x.id !== routeId ? b('open', 'Open') : '') +
            b('dup', 'Duplicate') +
            (x.id !== 'builtin' ? b('ren', 'Rename') + b('del', 'Delete') : '')) +
        '</td></tr>'
      );
    })
    .join('');
  const ri = $('renameIn');
  if (ri) {
    ri.focus();
    ri.onkeydown = (e) => {
      if (e.key === 'Enter') libAction('save', renaming);
      if (e.key === 'Escape') {
        renaming = null;
        renderLib();
      }
    };
  }
}
function libAction(a, id, btn) {
  if (a === 'open') {
    loadRoute(id);
    if (edOn) {
      undo = [];
      renderEd();
    }
    if (viewOn) {
      closeViews();
      render();
    }
    toast('Route opened');
  } else if (a === 'dup') {
    const src = id === 'builtin' ? BUILTIN : store.get('r.' + id, null);
    if (!src) return;
    const nid = 'r' + Date.now().toString(36);
    const t =
      libAll()
        .find((x) => x.id === id)
        .title.replace(/ \(built-in\)$/, '') + ' (copy)';
    const copy = JSON.parse(JSON.stringify(src));
    copy.title = t;
    lib.push({ id: nid, title: t });
    store.set('lib', lib);
    store.set('r.' + nid, copy);
    store.set('s.' + nid, newState());
    renderLib();
    toast('Copy made — open it to edit');
  } else if (a === 'ren') {
    renaming = id;
    renderLib();
  } else if (a === 'save') {
    const v = ($('renameIn').value || '').trim();
    const e = lib.find((x) => x.id === id);
    if (v && e) {
      e.title = v;
      store.set('lib', lib);
      const r = store.get('r.' + id, null);
      if (r) {
        r.title = v;
        store.set('r.' + id, r);
      }
      if (id === routeId) {
        route.title = v;
        showRoute();
      }
    }
    renaming = null;
    renderLib();
  } else if (a === 'del') {
    if (!btn.dataset.armed) {
      btn.dataset.armed = 1;
      btn.textContent = 'Click again to delete';
      setTimeout(() => {
        if (btn.isConnected) {
          delete btn.dataset.armed;
          btn.textContent = 'Delete';
        }
      }, 2500);
      return;
    }
    removeRoute(id);
    toast('Route deleted');
  }
}
function removeRoute(id) {
  lib = lib.filter((x) => x.id !== id);
  store.set('lib', lib);
  try {
    localStorage.removeItem('ootrt.r.' + id);
    localStorage.removeItem('ootrt.s.' + id);
  } catch (e) {}
  if (id === routeId) {
    route = null;
    S = null;
    if (edOn) {
      edOn = false;
      $('editor').hidden = true;
      document.querySelector('.main').hidden = false;
      setPressed(null);
    }
    loadRoute('builtin');
  } else renderLib();
}
$('libTable').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]');
  if (b) libAction(b.dataset.a, b.dataset.id, b);
});
$('routeSel').onchange = (e) => {
  loadRoute(e.target.value);
  if (edOn) {
    undo = [];
    edSec = 0;
    renderEd();
  }
  e.target.blur();
};

// ================= ROUTE EDITOR =================
let edOn = false,
  edSec = 0,
  undo = [],
  saveT = null,
  pendingSnap = null;
const edRO = () => routeId === 'builtin';
function snap() {
  undo.push(JSON.stringify(route));
  if (undo.length > 60) undo.shift();
}
function edCommit(structural) {
  if (edRO()) return;
  $('edSave').textContent = 'Saving…';
  clearTimeout(saveT);
  saveT = setTimeout(
    () => {
      const e = lib.find((x) => x.id === routeId);
      if (e) {
        e.title = route.title || 'Untitled route';
        store.set('lib', lib);
      }
      saveRouteData();
      flatten();
      cur = Math.min(cur, flat.length);
      saveState();
      renderLib();
      $('edSave').textContent = 'Saved ✓';
    },
    structural ? 0 : 400
  );
}
function effMapBefore(si, i) {
  let m = '';
  for (let a = 0; a <= si; a++) {
    const st = route.sections[a].steps;
    const end = a === si ? i : st.length;
    for (let b = 0; b < end; b++) if (st[b].map) m = st[b].map;
  }
  return m;
}
function mdOf(h) {
  return h ? htmlToMd(h) : '';
}
function edOpen() {
  if (!edOn) {
    edOn = true;
    undo = [];
    closeViews(true);
    $('editor').hidden = false;
    document.querySelector('.main').hidden = true;
    setPressed('bEdit');
    $('mapList').innerHTML = ['none', ...allMapNames()]
      .map((n) => '<option value="' + esc(n) + '">')
      .join('');
    edSec = Math.min(curStep() ? curStep().si : 0, route.sections.length - 1);
    renderEd();
    window.scrollTo(0, 0);
  }
}
function edClose() {
  if (!edOn) return;
  clearTimeout(saveT);
  if (!edRO() && isPristine(route)) {
    removeRoute(routeId);
    toast('Empty route discarded');
    return;
  }
  if (!edRO()) {
    const e = lib.find((x) => x.id === routeId);
    if (e) {
      e.title = route.title || 'Untitled route';
      store.set('lib', lib);
    }
    saveRouteData();
  }
  edOn = false;
  $('editor').hidden = true;
  document.querySelector('.main').hidden = false;
  setPressed(null);
  flatten();
  cur = Math.min(cur, Math.max(0, flat.length));
  lastList = '';
  render();
  showRoute();
}
function secCountHint() {
  flatten();
  const f = flat.find((x) => x.si === edSec);
  if (!f) return '';
  const sec = route.sections[edSec];
  const pg = edSec > 0 ? (flat.filter((x) => x.si < edSec).pop() || {}).gA : null,
    ph = edSec > 0 ? (flat.filter((x) => x.si < edSec).pop() || {}).hA : null;
  const mism =
    pg != null &&
    ((sec.gs != null && sec.gs !== '' && parseFloat(sec.gs) !== pg) ||
      (sec.hp != null && sec.hp !== '' && parseFloat(sec.hp) !== ph));
  return pg == null
    ? ''
    : '<p class="edtip" style="margin-top:0">Counting the pickups before this section gives <img class="ico" src="icons/gs.png" alt="GS">' +
        pg +
        ' <img class="ico" src="icons/hp.png" alt="HP">' +
        ph +
        (mism
          ? ' — <b style="color:var(--hot)">doesn’t match the numbers above</b> (a pickup may be untagged)'
          : ' ✓') +
        '</p>';
}
function renderSecs() {
  let h = '',
    era = null;
  route.sections.forEach((sec, si) => {
    if (sec.era !== era) {
      era = sec.era;
      h += '<li class="era">' + esc(era || 'No era') + '</li>';
    }
    h +=
      '<li><button class="sec' +
      (si === edSec ? ' on' : '') +
      '" data-si="' +
      si +
      '"><span>' +
      esc(sec.title || 'Untitled section') +
      '</span><span class="cnt">' +
      sec.steps.length +
      ' steps' +
      (sec.steps.some((x) => x.split) ? ' · ⏱' : '') +
      '</span></button></li>';
  });
  $('edSecs').innerHTML = h;
}
function renderEd(focus) {
  const ro = edRO();
  edSec = Math.max(0, Math.min(edSec, route.sections.length - 1));
  $('edDel').hidden = ro;
  $('edDel').textContent = 'Delete route';
  delete $('edDel').dataset.armed;
  $('edTitle').value = route.title || '';
  $('edTitle').disabled = ro;
  $('edUndo').disabled = ro || !undo.length;
  $('edAddSec').disabled = ro;
  $('edRO').innerHTML = ro
    ? '<div class="ro"><span>The built-in route is read-only. Make a copy to change it — your copy keeps working exactly like this one.</span><button class="pri" id="edCopy">Make an editable copy</button></div>'
    : '';
  if (ro)
    $('edCopy').onclick = () => {
      libAction('dup', 'builtin');
      const nid = lib[lib.length - 1].id;
      loadRoute(nid, true);
      lastList = '';
      showRoute();
      renderLib();
      renderEd();
      toast('Editing your copy');
    };
  $('eraList').innerHTML = [...new Set(route.sections.map((s) => s.era).filter(Boolean))]
    .map((e) => '<option value="' + esc(e) + '">')
    .join('');
  renderSecs();
  const sec = route.sections[edSec];
  if (!sec) {
    $('edMain').innerHTML = '';
    return;
  }
  const dis = ro ? ' disabled' : '';
  let m =
    '<div class="secform">' +
    '<label>Era<input type="text" list="eraList" data-sf="era" value="' +
    esc(sec.era || '') +
    '"' +
    dis +
    '></label>' +
    '<label>Section name<input type="text" data-sf="title" value="' +
    esc(sec.title || '') +
    '"' +
    dis +
    '></label>' +
    '<label><span><img class="ico" src="icons/gs.png" alt="">Skulls</span><input type="number" step="1" min="0" data-sf="gs" value="' +
    esc(sec.gs ?? '') +
    '"' +
    dis +
    '></label>' +
    '<label><span><img class="ico" src="icons/hp.png" alt="">Hearts</span><input type="number" step="0.25" min="0" data-sf="hp" value="' +
    esc(sec.hp ?? '') +
    '"' +
    dis +
    '></label></div>' +
    secCountHint() +
    '<div class="edtools"><button data-sa="up"' +
    dis +
    (edSec === 0 ? ' disabled' : '') +
    '>↑ Move section up</button><button data-sa="down"' +
    dis +
    (edSec === route.sections.length - 1 ? ' disabled' : '') +
    '>↓ Move section down</button><button data-sa="del"' +
    dis +
    '>Delete section</button></div>' +
    '<p class="edtip">Enter adds a step below · Backspace on an empty step removes it · Alt+↑/↓ moves a step · Map is optional: leave it blank to keep the previous map. **bold**, ==to-time== and [links](https://…) work in the text.</p>';
  sec.steps.forEach((st, i) => {
    const inh = effMapBefore(edSec, i),
      eff = st.map || inh;
    const ok = !st.map || !!hasMap(st.map) || st.map.toLowerCase() === 'none';
    const thumb =
      eff && eff.toLowerCase() !== 'none' && hasMap(eff)
        ? '<img alt="" src="' + urlFor(hasMap(eff)) + '">'
        : '';
    m +=
      '<div class="srow" data-i="' +
      i +
      '"><span class="num">' +
      (i + 1) +
      '</span>' +
      '<input type="text" data-f="text" aria-label="Step ' +
      (i + 1) +
      '" value="' +
      esc(mdOf(st.h)) +
      '" placeholder="What to do"' +
      dis +
      '>' +
      '<div class="sub"><input type="text" data-f="note" aria-label="Note" value="' +
      esc(mdOf(st.note)) +
      '" placeholder="Note (optional)"' +
      dis +
      '>' +
      '<label class="spl"><input type="checkbox" data-f="splitOn"' +
      (st.split ? ' checked' : '') +
      dis +
      '><input type="text" data-f="split" aria-label="Split name" value="' +
      esc(st.split || '') +
      '" placeholder="' +
      (st.split ? '' : 'Split') +
      '"' +
      (st.split ? '' : ' hidden') +
      dis +
      '>' +
      (st.split ? '' : '<span>Split</span>') +
      '</label>' +
      '<select class="f" data-f="ref" aria-label="Reference picture"' +
      dis +
      '><option value="">No extra picture</option>' +
      REFS.map(
        (r) =>
          '<option value="' +
          r.id +
          '"' +
          ((st.ref || '').split(',').includes(r.id) ? ' selected' : '') +
          '>' +
          esc(r.name) +
          '</option>'
      ).join('') +
      '</select>' +
      '<select class="f" data-f="pick" aria-label="Pickup"' +
      dis +
      '>' +
      pickOpts(st) +
      '</select></div>' +
      '<div class="mapcell">' +
      thumb +
      '<input type="text" list="mapList" data-f="map" aria-label="Map" class="' +
      (ok ? '' : 'bad') +
      '" value="' +
      esc(st.map || '') +
      '" placeholder="' +
      esc(inh ? 'same: ' + inh : 'Map') +
      '"' +
      dis +
      '></div>' +
      '<div class="acts"><button data-a="up" title="Move up (Alt+↑)" aria-label="Move step up"' +
      dis +
      '>↑</button><button data-a="down" title="Move down (Alt+↓)" aria-label="Move step down"' +
      dis +
      '>↓</button><button data-a="add" title="Add step below" aria-label="Add step below"' +
      dis +
      '>+</button><button data-a="del" title="Delete step" aria-label="Delete step"' +
      dis +
      '>×</button></div></div>';
  });
  m += '<div class="edtools"><button data-sa="addstep"' + dis + '>+ Add step</button></div>';
  $('edMain').innerHTML = m;
  if (focus) {
    const el = document.querySelector(
      '#edMain .srow[data-i="' + focus.i + '"] [data-f="' + (focus.f || 'text') + '"]'
    );
    if (el) {
      el.focus();
      if (focus.end !== false && el.setSelectionRange) {
        const n = el.value.length;
        el.setSelectionRange(n, n);
      }
    }
  } else {
    const b = document.querySelector('#edSecs .sec.on');
    if (b) b.scrollIntoView({ block: 'nearest' });
  }
}
function stepAct(a, i, f) {
  const sec = route.sections[edSec],
    st = sec.steps;
  snap();
  if (a === 'add') {
    st.splice(i + 1, 0, { h: '' });
    renderEd({ i: i + 1 });
  } else if (a === 'del') {
    if (route.sections.reduce((n, s) => n + s.steps.length, 0) <= 1) {
      undo.pop();
      toast('A route needs at least one step');
      return;
    }
    st.splice(i, 1);
    renderEd(st.length ? { i: Math.max(0, i - 1) } : null);
  } else if (a === 'up') {
    if (i > 0) {
      [st[i - 1], st[i]] = [st[i], st[i - 1]];
      renderEd({ i: i - 1, f });
    } else if (edSec > 0) {
      const x = st.shift();
      edSec--;
      route.sections[edSec].steps.push(x);
      renderEd({ i: route.sections[edSec].steps.length - 1, f });
      toast('Moved to previous section');
    } else {
      undo.pop();
      return;
    }
  } else if (a === 'down') {
    if (i < st.length - 1) {
      [st[i + 1], st[i]] = [st[i], st[i + 1]];
      renderEd({ i: i + 1, f });
    } else if (edSec < route.sections.length - 1) {
      const x = st.pop();
      edSec++;
      route.sections[edSec].steps.unshift(x);
      renderEd({ i: 0, f });
      toast('Moved to next section');
    } else {
      undo.pop();
      return;
    }
  }
  edCommit(true);
}
$('edMain').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || edRO()) return;
  if (b.dataset.a) {
    stepAct(b.dataset.a, +b.closest('.srow').dataset.i);
    return;
  }
  const sa = b.dataset.sa;
  if (!sa) return;
  const S2 = route.sections;
  if (sa === 'addstep') {
    snap();
    S2[edSec].steps.push({ h: '' });
    renderEd({ i: S2[edSec].steps.length - 1 });
    edCommit(true);
  } else if (sa === 'up' && edSec > 0) {
    snap();
    [S2[edSec - 1], S2[edSec]] = [S2[edSec], S2[edSec - 1]];
    edSec--;
    renderEd();
    edCommit(true);
  } else if (sa === 'down' && edSec < S2.length - 1) {
    snap();
    [S2[edSec + 1], S2[edSec]] = [S2[edSec], S2[edSec + 1]];
    edSec++;
    renderEd();
    edCommit(true);
  } else if (sa === 'del') {
    if (S2.length <= 1) {
      toast('A route needs at least one section');
      return;
    }
    if (S2[edSec].steps.length && !b.dataset.armed) {
      b.dataset.armed = 1;
      b.textContent = 'Delete ' + S2[edSec].steps.length + ' steps too? Click again';
      setTimeout(() => {
        if (b.isConnected) {
          delete b.dataset.armed;
          b.textContent = 'Delete section';
        }
      }, 3000);
      return;
    }
    snap();
    S2.splice(edSec, 1);
    edSec = Math.max(0, edSec - 1);
    renderEd();
    edCommit(true);
  }
});
$('edMain').addEventListener('focusin', (e) => {
  if (e.target.matches('input[type=text],input[type=number]')) pendingSnap = JSON.stringify(route);
});
$('edMain').addEventListener('input', (e) => {
  if (edRO()) return;
  const t = e.target;
  if (pendingSnap) {
    undo.push(pendingSnap);
    if (undo.length > 60) undo.shift();
    pendingSnap = null;
    $('edUndo').disabled = false;
  }
  const sec = route.sections[edSec];
  if (t.dataset.sf) {
    const k = t.dataset.sf;
    const v = t.value;
    if (k === 'gs' || k === 'hp') {
      if (v === '') delete sec[k];
      else sec[k] = v;
    } else sec[k] = v;
    if (k === 'title') {
      const b = document.querySelector('#edSecs .sec.on span');
      if (b) b.textContent = v || 'Untitled section';
    }
    if (k === 'era') {
      clearTimeout(t._r);
      t._r = setTimeout(() => {
        renderSecs();
        $('eraList').innerHTML = [...new Set(route.sections.map((s) => s.era).filter(Boolean))]
          .map((e) => '<option value="' + esc(e) + '">')
          .join('');
      }, 500);
    }
    edCommit();
    return;
  }
  const row = t.closest('.srow');
  if (!row) return;
  const st = sec.steps[+row.dataset.i];
  const f = t.dataset.f;
  if (f === 'text') st.h = mdInline(t.value);
  else if (f === 'note') {
    if (t.value.trim()) st.note = mdInline(t.value);
    else delete st.note;
  } else if (f === 'map') {
    const v = t.value.trim();
    if (v) {
      const r = hasMap(v) || (v.toLowerCase() === 'none' ? 'none' : null);
      st.map = r || v;
      t.classList.toggle('bad', !r);
    } else {
      delete st.map;
      t.classList.remove('bad');
    }
  } else if (f === 'split') {
    st.split = t.value.trim() || sec.title;
  }
  edCommit();
});
$('edMain').addEventListener('change', (e) => {
  if (edRO()) return;
  const t = e.target,
    row = t.closest('.srow');
  if (!row) return;
  const i = +row.dataset.i,
    st = route.sections[edSec].steps[i];
  if (t.dataset.f === 'splitOn') {
    snap();
    if (t.checked) st.split = route.sections[edSec].title || 'Split';
    else delete st.split;
    renderEd({ i, f: t.checked ? 'split' : 'text' });
    edCommit(true);
  } else if (t.dataset.f === 'pick') {
    snap();
    delete st.gs;
    delete st.hp;
    const v = t.value;
    if (v === 'gs') st.gs = '+1';
    else if (v === 'poh') st.hp = '+0.25';
    else if (v === 'hc') st.hp = '+1';
    edCommit(true);
  } else if (t.dataset.f === 'ref') {
    snap();
    if (t.value) st.ref = t.value;
    else delete st.ref;
    edCommit(true);
  } else if (t.dataset.f === 'map') {
    renderEd({ i, f: 'map' });
    edCommit(true);
  }
});
$('edMain').addEventListener('keydown', (e) => {
  const t = e.target,
    row = t.closest('.srow');
  if (!row || edRO()) return;
  const i = +row.dataset.i;
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    stepAct(e.key === 'ArrowUp' ? 'up' : 'down', i, t.dataset.f);
    return;
  }
  if (t.dataset.f !== 'text') return;
  if (e.key === 'Enter') {
    e.preventDefault();
    stepAct('add', i);
  } else if (e.key === 'Backspace' && t.value === '' && route.sections[edSec].steps.length > 1) {
    e.preventDefault();
    stepAct('del', i);
  } else if (e.key === 'ArrowDown' && !e.altKey) {
    const n = document.querySelector('#edMain .srow[data-i="' + (i + 1) + '"] [data-f="text"]');
    if (n) {
      e.preventDefault();
      n.focus();
    }
  } else if (e.key === 'ArrowUp' && !e.altKey) {
    const n = document.querySelector('#edMain .srow[data-i="' + (i - 1) + '"] [data-f="text"]');
    if (n) {
      e.preventDefault();
      n.focus();
    }
  }
});
$('edSecs').addEventListener('click', (e) => {
  const b = e.target.closest('button.sec');
  if (!b) return;
  edSec = +b.dataset.si;
  renderEd();
  $('edMain').scrollIntoView({ block: 'nearest' });
});
$('edAddSec').onclick = () => {
  if (edRO()) return;
  snap();
  const era = route.sections[edSec] ? route.sections[edSec].era : '';
  route.sections.splice(edSec + 1, 0, { era, title: 'New section', steps: [{ h: '' }] });
  edSec++;
  renderEd();
  const t = document.querySelector('#edMain [data-sf="title"]');
  if (t) {
    t.focus();
    t.select();
  }
  edCommit(true);
};
$('edTitle').addEventListener('focus', () => {
  pendingSnap = JSON.stringify(route);
});
$('edTitle').addEventListener('input', (e) => {
  if (edRO()) return;
  if (pendingSnap) {
    undo.push(pendingSnap);
    pendingSnap = null;
  }
  route.title = e.target.value;
  edCommit();
});
function edUndo() {
  if (!undo.length || edRO()) return;
  route = JSON.parse(undo.pop());
  flatten();
  renderEd();
  edCommit(true);
  toast('Undone');
}
$('edUndo').onclick = edUndo;
$('edDel').onclick = (e) => {
  const b = e.currentTarget;
  if (edRO()) return;
  if (!b.dataset.armed) {
    b.dataset.armed = 1;
    b.textContent = 'Click again to delete “' + (route.title || 'this route') + '”';
    setTimeout(() => {
      if (b.isConnected && b.dataset.armed) {
        delete b.dataset.armed;
        b.textContent = 'Delete route';
      }
    }, 3000);
    return;
  }
  const t = route.title;
  removeRoute(routeId);
  toast('Deleted “' + t + '”');
};
$('edDone').onclick = edClose;
$('bEdit').onclick = (e) => {
  e.currentTarget.blur();
  edOn ? edClose() : edOpen();
};
let viewOn = null;
function setPressed(id) {
  document
    .querySelectorAll('.tabs button')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.id === id || b.dataset.view === id)));
}
function closeViews(keepMain) {
  document.querySelectorAll('.view').forEach((v) => (v.hidden = true));
  if (viewOn && !keepMain) {
    document.querySelector('.main').hidden = false;
    setPressed(null);
  }
  viewOn = null;
}
function openView(id) {
  if (edOn) edClose();
  if (viewOn === id) {
    closeViews();
    return;
  }
  closeViews(true);
  viewOn = id;
  $(id).hidden = false;
  document.querySelector('.main').hidden = true;
  setPressed(id);
  if (id === 'vRoutes') renderLib();
  if (id === 'vIO') showRoute();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs [data-view]').forEach(
  (b) =>
    (b.onclick = () => {
      b.blur();
      openView(b.dataset.view);
    })
);
document.querySelectorAll('.vback').forEach(
  (b) =>
    (b.onclick = () => {
      closeViews();
      render();
    })
);
$('bNewRoute2').onclick = () => $('bNewRoute').click();
$('bGoIO').onclick = () => openView('vIO');
$('bNewRoute').onclick = (e) => {
  if (e.currentTarget.blur) e.currentTarget.blur();
  closeViews(true);
  const id = 'r' + Date.now().toString(36);
  const r = {
    title: 'New route',
    sections: [{ era: 'CHILD 1', title: 'First section', steps: [{ h: '' }] }],
  };
  lib.push({ id, title: r.title });
  store.set('lib', lib);
  store.set('r.' + id, r);
  store.set('s.' + id, newState());
  loadRoute(id);
  if (edOn) {
    undo = [];
    edSec = 0;
    renderEd();
  } else edOpen();
  setPressed('bEdit');
  const t = $('edTitle');
  t.focus();
  t.select();
};
// ---------- full-screen map (M) ----------
var curMap = { list: [], idx: 0 },
  ovOn = false;
function renderOverlay() {
  const o = $('mapOverlay'),
    L = curMap.list;
  if (!L.length) {
    o.querySelector('.ovbody').innerHTML = '<p class="empty">No map for this step</p>';
    return;
  }
  const cols = L.length > 4 ? 3 : L.length > 1 ? 2 : 1;
  o.querySelector('.ovbody').style.setProperty('--cols', cols);
  o.querySelector('.ovbody').innerHTML = L.map(
    (n, i) =>
      '<figure class="ovf' +
      (L.length > 1 && i === curMap.idx ? ' on' : '') +
      '" data-i="' +
      i +
      '"><img alt="Map: ' +
      esc(n) +
      '" src="' +
      urlFor(n) +
      '"><figcaption>' +
      esc(
        L.length > 1 ? n.replace(/^.* (?=[0-9B]\w$)/, '') + (i === curMap.idx ? ' · you are here' : '') : n
      ) +
      '</figcaption></figure>'
  ).join('');
  o.querySelector('.ovtitle').textContent =
    L.length > 1 ? L[0].replace(/ [0-9B]\w$/, '') + ' — all floors' : L[0];
}
function toggleOverlay(force) {
  ovOn = force ?? !ovOn;
  $('mapOverlay').hidden = !ovOn;
  document.body.style.overflow = ovOn ? 'hidden' : '';
  if (ovOn) renderOverlay();
}
$('mapOverlay').addEventListener('click', (e) => {
  const f = e.target.closest('.ovf');
  if (f && curMap.list.length > 1) {
    floorIdx = +f.dataset.i;
    renderMap(curStep().si);
    return;
  }
  if (e.target.closest('.ovclose') || e.target === $('mapOverlay')) toggleOverlay(false);
});
$('mapbox').addEventListener('dblclick', () => toggleOverlay(true));
document.addEventListener('keydown', (e) => {
  if (
    ovOn &&
    (e.key === 'Escape' || e.key === 'm' || e.key === 'M') &&
    !e.target.matches('input,textarea,select')
  ) {
    e.preventDefault();
    toggleOverlay(false);
    e.stopImmediatePropagation();
    return;
  }
  if (viewOn) {
    if (e.key === 'Escape' && !e.target.matches('input,textarea,select')) {
      closeViews();
      render();
    }
    return;
  }
  if (edOn) {
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === 'z' &&
      !e.target.matches('input[type=text],input[type=number]')
    ) {
      e.preventDefault();
      edUndo();
    }
    if (e.key === 'Escape' && !e.target.matches('input')) edClose();
    return;
  }
  if (e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  const G = viewMode !== 'steps';
  if (k === 'v' || k === 'V') {
    setView({ steps: 'areas', areas: 'sections', sections: 'steps' }[viewMode]);
    return;
  }
  if (G && (k === ' ' || k === 'Enter' || k === 'ArrowRight' || k === 'ArrowDown')) {
    e.preventDefault();
    nextGroup();
  } else if (G && (k === 'Backspace' || k === 'ArrowLeft' || k === 'ArrowUp')) {
    e.preventDefault();
    prevGroup();
  } else if (k === ' ' || k === 'PageDown') {
    e.preventDefault();
    nextSec();
  } else if (k === 'Backspace' || k === 'PageUp') {
    e.preventDefault();
    prevSec();
  } else if (k === 'Enter' || k === 'ArrowRight' || k === 'ArrowDown') {
    e.preventDefault();
    done();
  } else if (k === 'ArrowLeft' || k === 'ArrowUp') {
    e.preventDefault();
    back();
  } else if (k === 'm' || k === 'M') {
    toggleOverlay();
  } else if (k === 'f' || k === 'F') {
    $('app').classList.toggle('fs');
  } else if (k === 't' || k === 'T') {
    toggleTimer();
  } else if (k === ']') {
    floorStep(1);
  } else if (k === '[') {
    floorStep(-1);
  }
});

// ---------- start-up ----------
try {
  const res = await fetch(BUILTIN_ROUTE_FILE);
  if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
  BUILTIN = norm(parseMarkdown(await res.text()).route);
} catch (err) {
  document.getElementById('steps').innerHTML =
    '<li class="cur"><span class="n">!</span><span>Could not load the built-in route (' +
    esc(err.message) +
    '). If you opened index.html straight from your disk, run a local web server instead — see README.md.</span></li>';
  throw err;
}
loadRoute(store.get('curRoute', 'builtin'), true);
showRoute();
render();
openDB().then(loadMaps).then(render);
