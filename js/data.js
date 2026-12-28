'use strict';
/* =====================================================================
   CARNET · données
   Structure du carnet, fusion entre appareils, petits outils.
   Aucun contenu ici : tout vit dans le dépôt privé.
   ===================================================================== */

const LS_KEY = 'carnet.data.v1';
const LS_SYNC = 'carnet.sync.v1';
const LS_DIRTY = 'carnet.dirty.v1';
const DEFAULT_OWNER = 'amelienito';
const DEFAULT_REPO = 'carnet-cartes-data';

/* ---------- Petits outils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const now = () => Date.now();
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dayStr();
const str = (v, max = 2000) => String(v ?? '').slice(0, max);
const num = (v) => (Number.isFinite(+v) ? +v : 0);

/* ---------- Les rôles du jeu (cases du banc des noms) ---------- */
const ROLE_DEFAULTS = [
  ['f1', 'Roi', ''], ['f2', 'Dame', ''], ['f3', 'As', ''],
  ['jk', 'Joker', ''], ['dv', 'Devil', ''], ['ch', 'Chaos', ''],
  ['rr', 'Roulette', ''], ['mo', 'Mort', ''], ['bl', 'Blanc', ''],
];
const STATUSES = ['candidat', 'retenu', 'ecarte'];
const DP_CHOICES = ['oui', 'non', '?'];
/* Raccourcis qu'une tâche peut proposer (voir GO dans app.js) */
const GO_IDS = ['add', 'sort', 'small', 'names', 'assign', 'rules'];
/* Carte au format poker, 63 × 88 mm + 3 mm de coupe, à 300 dpi */
const NEED = { w: 820, h: 1110 };
const COLLS = ['steps', 'persos', 'names', 'journal', 'roles'];
const TEXTS = ['title', 'next', 'notes'];

let state = null;

function freshState() {
  return {
    v: 1, fresh: true,
    title: { t: '', u: 0 }, next: { t: '', u: 0, ref: '' }, notes: { t: '', u: 0 },
    steps: [], persos: [], names: [], journal: [],
    roles: ROLE_DEFAULTS.map(([id, label, hint], i) => ({ id, label, hint, o: i + 1, u: 0 })),
    deleted: {},
  };
}

/* ---------- Remise en forme (fichier ancien, abîmé ou incomplet) ---------- */
function normalize(s) {
  s = s && typeof s === 'object' ? s : {};
  const out = { v: 1, fresh: !!s.fresh, deleted: {} };
  for (const k of TEXTS) out[k] = { t: str(s[k] && s[k].t, 20000), u: num(s[k] && s[k].u) };
  out.next.ref = str(s.next && s.next.ref, 90);
  if (s.deleted && typeof s.deleted === 'object') for (const [k, v] of Object.entries(s.deleted)) if (+v) out.deleted[k] = +v;
  const arr = (a) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object' && x.id) : []);
  const base = (x) => ({ id: str(x.id, 40), o: num(x.o), u: num(x.u) });
  out.steps = arr(s.steps).map((x) => ({
    ...base(x), t: str(x.t, 300), done: !!x.done, doneAt: num(x.doneAt),
    subs: (Array.isArray(x.subs) ? x.subs : []).filter((y) => y && y.id).map((y) => ({ id: str(y.id, 40), t: str(y.t, 300), done: !!y.done, go: GO_IDS.includes(y.go) ? y.go : '' })),
  }));
  out.persos = arr(s.persos).map((x) => ({
    ...base(x), name: str(x.name, 80), title: str(x.title, 300), artist: str(x.artist, 200), link: str(x.link, 800),
    img: str(x.img, 60), w: num(x.w), h: num(x.h), role: str(x.role, 40), status: STATUSES.includes(x.status) ? x.status : 'candidat',
    hq: !!x.hq, dp: DP_CHOICES.includes(x.dp) ? x.dp : '?', note: str(x.note, 4000),
  }));
  out.names = arr(s.names).map((x) => ({ ...base(x), t: str(x.t, 80), role: str(x.role, 40), kept: !!x.kept }));
  out.journal = arr(s.journal).map((x) => ({ ...base(x), d: /^\d{4}-\d\d-\d\d$/.test(x.d) ? x.d : todayStr(), t: str(x.t, 2000), ref: str(x.ref, 90) }));
  out.roles = Array.isArray(s.roles)
    ? arr(s.roles).map((x) => ({ ...base(x), label: str(x.label, 60), hint: str(x.hint, 200) }))
    : freshState().roles;
  for (const c of COLLS) out[c] = out[c].filter((it) => !(out.deleted[it.id] && out.deleted[it.id] >= it.u));
  const rids = new Set(out.roles.map((r) => r.id));
  out.names.forEach((n) => { if (n.role && !rids.has(n.role)) { n.role = ''; n.kept = false; } });
  out.persos.forEach((p) => { if (p.role && !rids.has(p.role)) p.role = ''; });
  return out;
}

/* ---------- Fusion de deux versions (deux appareils) ----------
   Élément par élément, le plus récent gagne ; les suppressions sont
   gardées pour qu'un élément supprimé ne revienne pas. */
function mergeStates(a, b) {
  a = normalize(clone(a)); b = normalize(clone(b));
  const out = { v: 1, fresh: false, deleted: {} };
  for (const k of TEXTS) out[k] = a[k].u > b[k].u ? a[k] : b[k];
  for (const src of [a.deleted, b.deleted]) for (const [id, ts] of Object.entries(src)) out.deleted[id] = Math.max(ts, out.deleted[id] || 0);
  for (const c of COLLS) {
    const m = new Map(b[c].map((it) => [it.id, it]));
    for (const it of a[c]) { const q = m.get(it.id); if (!q || it.u > q.u) m.set(it.id, it); }
    out[c] = [...m.values()];
  }
  return normalize(out);
}
const combine = (local, remote) => (local.fresh ? normalize(clone(remote)) : mergeStates(local, remote));
const sameState = (x, y) => JSON.stringify(normalize(clone(x))) === JSON.stringify(normalize(clone(y)));

/* ---------- Lecture ---------- */
const find = (c, id) => state[c].find((x) => x.id === id);
const sortO = (list) => [...list].sort((a, b) => a.o - b.o || a.u - b.u);
const roleById = (id) => state.roles.find((r) => r.id === id);
const keptName = (rid) => state.names.find((n) => n.role === rid && n.kept);
const localIsEmpty = () => !state.steps.length && !state.persos.length && !state.names.length && !state.journal.length && !state.notes.t;

/* ---------- Écriture ---------- */
const nextO = (c) => state[c].reduce((m, x) => Math.max(m, x.o), 0) + 1;
function addItem(c, obj) { const it = { id: uid(), o: nextO(c), u: now(), ...obj }; state[c].push(it); return it; }
function patch(c, id, changes) { const it = find(c, id); if (!it) return null; Object.assign(it, changes); it.u = Math.max(now(), it.u + 1); return it; }
function removeItem(c, id) {
  const it = find(c, id);
  state.deleted[id] = Math.max(now(), it ? it.u + 1 : 0);
  state[c] = state[c].filter((x) => x.id !== id);
}
/* Remet un élément supprimé (bouton Annuler) */
function restoreItem(c, it) { delete state.deleted[it.id]; state[c] = state[c].filter((x) => x.id !== it.id); state[c].push({ ...clone(it), u: now() + 1 }); }
function setNext(ref) { state.next = { t: '', ref: ref || '', u: Math.max(now(), state.next.u + 1) }; }
function setText(k, t) { state[k] = { t: str(t, 20000), u: Math.max(now(), state[k].u + 1) }; }

function saveLocal() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { console.warn('Enregistrement local impossible', e); }
  if (typeof Backup !== 'undefined') Backup.schedule();
}
function replaceState(s) {
  state = normalize(s);
  saveLocal();
  if (typeof renderAll === 'function') renderAll();
}
