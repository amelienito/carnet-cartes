'use strict';
/* =====================================================================
   CARNET · affichage et actions
   Au centre, la feuille « Maintenant » : une seule tâche à la fois.
   À gauche les étapes, à droite les cartes, dessous les œuvres.
   Tout ce qui peut se remplir seul se remplit seul : la tâche suivante,
   le journal, la définition des images.
   ===================================================================== */

const ui = { tab: 'now', open: undefined, panel: null, showOut: false, addStep: false, entering: false, pending: false };

/* ---------- Outils d'affichage ---------- */
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nb = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const safeUrl = (u) => (/^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : '');
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const isTyping = () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = () => matchMedia('(max-width: 759px)').matches;
const dateOf = (d) => new Date(d + 'T12:00');
function fmtDay(d) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d === todayStr()) return 'Aujourd’hui';
  if (d === dayStr(y)) return 'Hier';
  const o = { weekday: 'long', day: 'numeric', month: 'long' };
  if (dateOf(d).getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
  return cap(dateOf(d).toLocaleDateString('fr-FR', o));
}
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  now: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  list: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 6h1.5M4 12h1.5M4 18h1.5"/>',
  image: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m20.5 15.5-4.5-4.5L6 20"/>',
  cards: '<rect x="8" y="3.5" width="11.5" height="16" rx="2"/><path d="M5 6.5v12a2 2 0 0 0 2 2h8"/>',
};
const I = (n, s = 20) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
const kbd = (k) => (matchMedia('(hover: hover) and (pointer: fine)').matches ? `<kbd>${k}</kbd>` : '');

/* =====================================================================
   CALCULS
   ===================================================================== */

/* Toutes les tâches, dans l'ordre : les sous-tâches, ou l'étape elle-même si elle n'en a pas */
const tasksOf = (s) => (s.subs.length
  ? s.subs.map((x) => ({ ref: `${s.id}:${x.id}`, step: s, sub: x, t: x.t, done: x.done || s.done, go: x.go }))
  : [{ ref: s.id, step: s, sub: null, t: s.t, done: s.done, go: '' }]);
const allTasks = () => sortO(state.steps).flatMap(tasksOf);
function plan() {
  const all = allTasks(); const todo = all.filter((x) => !x.done);
  const cur = todo.find((x) => x.ref === state.next.ref) || todo[0] || null;
  const i = todo.indexOf(cur);
  return { all, todo, cur, after: cur ? [...todo.slice(i + 1), ...todo.slice(0, i)] : [], done: all.length - todo.length };
}
const stepDone = (s) => tasksOf(s).every((x) => x.done);

function setDone(ref, v) {
  const [sid, xid] = ref.split(':');
  const s = find('steps', sid); if (!s) return;
  const subs = s.subs.map((x) => ({ ...x, done: x.id === xid ? v : x.done || s.done }));
  const done = xid ? subs.every((x) => x.done) : v;
  const t = xid ? (subs.find((x) => x.id === xid) || {}).t : s.t;
  patch('steps', sid, { subs, done, doneAt: done ? now() : 0 });
  if (v) {
    if (!state.journal.some((j) => j.ref === ref)) addItem('journal', { d: todayStr(), t, ref });
    if (state.next.ref === ref) setNext('');
  } else state.journal.filter((j) => j.ref === ref).forEach((j) => removeItem('journal', j.id));
}

/* Œuvres */
const works = () => sortO(state.persos);
const inPlay = () => { const w = works(); return [...w.filter((p) => p.status === 'retenu'), ...w.filter((p) => p.status === 'candidat')]; };
const toSort = () => works().filter((p) => p.status === 'candidat');
/* Dimensions de l'original. Une image enregistrée sans ses dimensions est lue telle quelle, si elle n'a pas été réduite. */
function dims(p) {
  if (p.w && p.h) return { w: p.w, h: p.h };
  const n = Pics.size.get(p.img);
  return n && Math.max(n.w, n.h) < 1400 ? n : null;
}
function fit(p) {
  if (!p.img) return 'none';
  const d = dims(p);
  if (!d) return p.hq ? 'ok' : 'unknown';
  return d.w >= NEED.w && d.h >= NEED.h ? 'ok' : 'small';
}
const tooSmall = () => inPlay().filter((p) => fit(p) === 'small' || fit(p) === 'none');

/* Cartes : un seul nom par rôle ; le reste attend en réserve */
const nameOf = (rid) => state.names.find((n) => n.role === rid && n.kept);
const reserve = () => sortO(state.names).filter((n) => !(n.role && n.kept));
const cardName = (r) => { const n = nameOf(r.id); return n ? n.t : ''; };
const cardWorks = (rid) => inPlay().filter((p) => p.role === rid);

/* Raccourcis proposés par la tâche en cours */
const GO = {
  add: { label: 'Ajouter des images', info: () => plural(works().length, 'œuvre dans le carnet', 'œuvres dans le carnet'), run: () => pickFiles() },
  sort: {
    label: 'Commencer le tri', ready: () => toSort().length > 0,
    info: () => (toSort().length ? plural(toSort().length, 'œuvre à décider', 'œuvres à décider') : 'Toutes les œuvres sont triées'), run: () => ACT.sort(),
  },
  small: {
    label: 'Voir lesquelles', ready: () => tooSmall().length > 0,
    info: () => (tooSmall().length ? plural(tooSmall().length, 'image trop petite ou manquante', 'images trop petites ou manquantes') : 'Toutes les images sont assez grandes'),
    run: () => { const l = tooSmall(); if (l.length) openPanel({ type: 'work', id: l[0].id, list: l.map((p) => p.id) }); },
  },
  names: {
    label: 'Choisir les noms', ready: () => state.roles.some((r) => !nameOf(r.id)),
    info: () => `${plural(state.roles.filter((r) => nameOf(r.id)).length, 'carte nommée', 'cartes nommées')} sur ${state.roles.length}`,
    run: () => { const r = sortO(state.roles).find((x) => !nameOf(x.id)); if (r) openPanel({ type: 'card', id: r.id }); },
  },
  assign: {
    label: 'Associer les œuvres', ready: () => state.roles.some((r) => !cardWorks(r.id).length),
    info: () => `${plural(state.roles.filter((r) => cardWorks(r.id).length).length, 'carte a son œuvre', 'cartes ont leur œuvre')} sur ${state.roles.length}`,
    run: () => { const r = sortO(state.roles).find((x) => !cardWorks(x.id).length); if (r) openPanel({ type: 'card', id: r.id }); },
  },
  rules: { label: 'Ouvrir les règles', info: () => '', run: () => openPanel({ type: 'rules' }) },
};

/* =====================================================================
   ENREGISTRER
   ===================================================================== */
function commit(render = true) {
  state.fresh = false;
  saveLocal();
  Sync.schedule();
  if (render) renderApp();
}
const refocus = (sel) => { const el = $(sel); if (el) el.focus({ preventScroll: true }); };

/* =====================================================================
   PAGE
   ===================================================================== */
function renderAll() {
  if (isTyping()) { ui.pending = true; return; }
  ui.pending = false;
  renderApp(); renderPanel();
}
function renderApp() {
  const title = state.title.t || 'Carnet';
  document.title = title;
  document.body.dataset.tab = ui.tab;
  const y = window.scrollY;
  $('#app').innerHTML = `${viewTop(title)}
    <main>
      <div class="board">${viewSteps()}${viewNow()}${viewCards()}</div>
      ${viewWorks()}
    </main>
    ${viewTabs()}`;
  ui.entering = false;
  hydratePics($('#app'));
  if (window.scrollY !== y) window.scrollTo(0, y);
}

function viewTop(title) {
  const d = new Date(); const p = plan(); const pct = p.all.length ? Math.round((p.done / p.all.length) * 100) : 0;
  return `<header class="top">
    <h1>${esc(title)}</h1>
    <p class="date"><b>${cap(d.toLocaleDateString('fr-FR', { weekday: 'long' }))}</b> ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</p>
    ${p.all.length ? `<p class="prog"><span class="bar"><i style="width:${pct}%"></i></span><span>${p.done} sur ${p.all.length}<span class="wide"> tâches faites</span></span></p>` : ''}
    <span class="grow"></span>
    <span id="syncwrap">${viewSync()}</span>
    <button class="tb" data-act="settings" aria-label="Réglages">${I('sliders')}<span class="lbl">Réglages</span></button>
  </header>`;
}
const SYNC = {
  off: ['Sur cet appareil', 'Rien n’est en ligne : connecte le carnet dans Réglages'],
  pending: ['Enregistrement', 'Envoi en cours'], saving: ['Enregistrement', 'Envoi en cours'],
  ok: ['Enregistré', 'Tout est enregistré dans ton dépôt privé'],
  offline: ['Hors ligne', 'Gardé sur l’appareil, envoyé au retour du réseau'],
  error: ['Synchro en panne', 'Ouvre Réglages pour voir le problème'],
};
function viewSync() {
  const v = SYNC[Sync.status] || SYNC.off;
  return `<button class="tb sync s-${Sync.status}" data-act="settings" title="${esc(Sync.msg || v[1])}" aria-label="${esc(v[0])}"><i></i><span class="lbl">${v[0]}</span></button>`;
}
function syncText() {
  const c = Sync.cfg; const last = c && c.lastOk ? new Date(c.lastOk).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  return `${(SYNC[Sync.status] || SYNC.off)[0]}${Sync.msg ? `. ${Sync.msg}` : ''}.${last ? ` Dernier envoi le ${last}.` : ''}`;
}
function renderSyncState() {
  const w = $('#syncwrap'); if (w) w.innerHTML = viewSync();
  const st = $('#sync-st'); if (st) st.textContent = syncText();
}
const TABS = [['now', 'Maintenant', 'now'], ['steps', 'Étapes', 'list'], ['works', 'Œuvres', 'image'], ['cards', 'Cartes', 'cards']];
const viewTabs = () => `<nav class="tabs" aria-label="Sections">${TABS.map(([id, l, ic]) => `<button data-act="tab" data-tab="${id}"${ui.tab === id ? ' aria-current="page"' : ''}>${I(ic, 23)}<span>${l}</span></button>`).join('')}</nav>`;

/* ---------- La feuille du centre ---------- */
function viewNow() {
  const p = plan(); const steps = sortO(state.steps);
  let body;
  if (p.cur) {
    const c = p.cur; const g = GO[c.go];
    const goFirst = g && (!g.ready || g.ready());
    const info = g ? g.info() : '';
    body = `<div class="now-b${ui.entering && !calm() ? ' enter' : ''}">
      <p class="now-t">${esc(c.t)}</p>
      ${c.sub || info ? `<p class="now-i">${[c.sub ? esc(c.step.t) : '', info].filter(Boolean).join('<br>')}</p>` : ''}
      <div class="now-a">
        ${goFirst ? `<button class="btn main" data-act="go" data-go="${c.go}">${g.label}</button>` : ''}
        <button class="btn${goFirst ? '' : ' main'}" data-act="done-now" data-ref="${c.ref}">C’est fait</button>
      </div>
      ${p.after.length ? `<div class="after"><h3>Ensuite</h3><ul>${p.after.slice(0, 2).map((x) => `<li><button data-act="pick" data-ref="${x.ref}" title="Faire ça maintenant">${esc(x.t)}</button></li>`).join('')}</ul></div>` : ''}
    </div>`;
  } else if (p.all.length) {
    body = '<div class="now-b"><p class="now-t">Toutes les tâches sont faites.</p><p class="now-i">Il ne reste qu’à jouer.</p></div>';
  } else {
    body = '<div class="now-b"><p class="now-t">Rien à faire pour l’instant.</p><p class="now-i">Ajoute une première étape : elle s’affichera ici.</p><div class="now-a"><button class="btn main" data-act="step-new">Ajouter une étape</button></div></div>';
  }
  return `<section class="now" aria-label="Maintenant">
    <header><h2>Maintenant</h2>${p.cur ? `<span>Étape ${steps.indexOf(p.cur.step) + 1} sur ${steps.length}</span>` : ''}</header>
    ${body}
    ${viewRhythm()}
  </section>`;
}
/* Quatre semaines, un trait par jour : plein quand il s'est passé quelque chose */
function viewRhythm() {
  const worked = new Set(state.journal.map((j) => j.d)); const days = [];
  for (let i = 27; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(dayStr(d)); }
  const n = days.filter((d) => worked.has(d)).length;
  return `<div class="rhythm"><div class="ticks" aria-hidden="true">${days.map((d) => `<i class="${worked.has(d) ? 'on' : ''}" title="${esc(fmtDay(d))}"></i>`).join('')}</div>
    <footer><p>${n ? plural(n, 'jour', 'jours') : 'Aucun jour'} en 4 semaines</p><button class="lnk" data-act="journal">Journal</button><button class="lnk" data-act="rules">Règles du jeu</button></footer></div>`;
}

/* ---------- Étapes ---------- */
function viewSteps() {
  const steps = sortO(state.steps); const { cur } = plan();
  const openId = ui.open === undefined ? (cur && cur.step.id) : ui.open;
  const n = steps.filter(stepDone).length;
  return `<section class="half steps" aria-label="Étapes">
    <header><h2>Étapes</h2><p>${!steps.length ? 'Aucune étape' : n ? `${plural(n, 'terminée', 'terminées')} sur ${steps.length}` : `${steps.length} à faire`}</p></header>
    <ol>${steps.map((s) => stepRow(s, cur, openId === s.id)).join('')}</ol>
    ${ui.addStep ? '<form class="add" data-form="step"><input class="field" name="t" placeholder="Nom de l’étape" autocomplete="off" enterkeyhint="done" aria-label="Nom de l’étape"><button class="btn">Ajouter</button></form>'
      : `<button class="lnk plus" data-act="step-new">${I('plus', 17)}Ajouter une étape</button>`}
  </section>`;
}
function stepRow(s, cur, open) {
  const ts = tasksOf(s); const d = ts.filter((x) => x.done).length; const ok = d === ts.length; const isCur = cur && cur.step.id === s.id;
  return `<li class="step${ok ? ' ok' : ''}${isCur ? ' cur' : ''}">
    <div class="step-h">
      <button class="step-t" data-act="step-open" data-id="${s.id}" aria-expanded="${open}"><span>${esc(s.t)}</span>
      <span class="cells" role="img" aria-label="${d} sur ${ts.length}">${ts.map((x) => `<i class="${x.done ? 'on' : ''}${cur && x.ref === cur.ref ? ' n' : ''}"></i>`).join('')}</span></button>
    </div>
    ${open ? `<ul class="subs">${ts.map((x) => `<li class="${x.done ? 'ok' : ''}${cur && x.ref === cur.ref ? ' cur' : ''}">
      <button class="box${x.done ? ' on' : ''}" data-act="check" data-ref="${x.ref}" role="checkbox" aria-checked="${x.done}" aria-label="${esc(x.t)}"></button>
      ${x.done ? `<span>${esc(x.t)}</span>` : `<button data-act="pick" data-ref="${x.ref}" title="Faire ça maintenant">${esc(x.t)}</button>`}</li>`).join('')}
      <li class="mod"><button class="lnk plus" data-act="step-edit" data-id="${s.id}">${I('pen', 16)}Modifier cette étape</button></li></ul>` : ''}
  </li>`;
}

/* ---------- Cartes ---------- */
const pic = (p) => {
  const d = dims(p) || Pics.size.get(p.img); const u = Pics.urls.get(p.img);
  return `<img class="${u ? 'ready' : ''}" data-pic="${esc(p.img)}" alt=""${u ? ` src="${u}"` : ''}${d ? ` width="${d.w}" height="${d.h}"` : ''} draggable="false">`;
};
function viewCards() {
  const roles = sortO(state.roles); const n = roles.filter((r) => nameOf(r.id)).length; const res = reserve();
  return `<section class="half cards" aria-label="Cartes">
    <header><h2>Cartes</h2><p>${n ? `${plural(n, 'nommée', 'nommées')} sur ${roles.length}` : `${roles.length} à nommer`}</p></header>
    <ul>${roles.map((r) => {
      const nm = cardName(r); const ws = cardWorks(r.id).filter((p) => p.img);
      return `<li><button data-act="card" data-id="${r.id}"><span class="c-l">${esc(r.label)}</span><span class="c-n${nm ? '' : ' none'}">${nm ? esc(nm) : 'À nommer'}</span><span class="c-w">${ws.slice(0, 3).map(pic).join('')}</span></button></li>`;
    }).join('')}</ul>
    <button class="lnk res" data-act="reserve">${res.length ? plural(res.length, 'nom en réserve', 'noms en réserve') : 'Ajouter des noms'}</button>
  </section>`;
}

/* ---------- Œuvres ---------- */
function fitText(p) {
  const f = fit(p);
  if (f === 'none') return 'Image à ajouter';
  if (f === 'small') return 'Trop petite pour l’impression';
  if (f === 'unknown') return 'Définition inconnue';
  return 'Prête à imprimer';
}
function workFig(p) {
  const d = dims(p) || Pics.size.get(p.img); const f = fit(p);
  const r = p.role && find('roles', p.role); const card = r ? cardName(r) || r.label : '';
  /* Une image trop petite s'affiche à sa vraie taille : ça se voit d'un coup d'œil */
  const st = d ? `--r:${(d.w / d.h).toFixed(4)};--nh:${Math.min(d.h, 1400)}px` : '--r:.74;--nh:999px';
  return `<li class="work st-${p.status}" style="${st}"><button data-act="work" data-id="${p.id}">
    <span class="frame${p.img ? '' : ' empty'}">${p.img ? pic(p) : I('image', 26)}</span>
    <span class="cartel"><b>${esc(p.name || 'Sans nom')}</b>${p.artist ? `<span>${esc(p.artist)}</span>` : ''}${card ? `<span>${esc(card)}</span>` : ''}${f === 'ok' ? '' : `<span class="warn">${{ none: 'Image à ajouter', small: 'Trop petite', unknown: 'Taille inconnue' }[f]}</span>`}</span></button></li>`;
}
function viewWorks() {
  const play = inPlay(); const kept = play.filter((p) => p.status === 'retenu').length; const todo = play.length - kept;
  const out = works().filter((p) => p.status === 'ecarte');
  const sum = [kept && plural(kept, 'gardée', 'gardées'), todo && `${todo} à décider`].filter(Boolean).join(', ');
  return `<section class="works" aria-label="Œuvres">
    <header><h2>Œuvres</h2><p>${sum || 'Aucune œuvre pour l’instant'}</p><span class="grow"></span>
      ${todo ? '<button class="btn" data-act="sort">Trier</button>' : ''}<button class="btn" data-act="add-files">${I('plus', 18)}Ajouter<span class="wide">des images</span></button></header>
    ${play.length || (ui.showOut && out.length) ? `<ul class="wall">${play.map(workFig).join('')}${ui.showOut ? out.map(workFig).join('') : ''}</ul>`
      : '<p class="empty">Glisse tes images n’importe où sur la page, toutes d’un coup si tu veux. Leur nom et leur définition se remplissent seuls.</p>'}
    ${out.length ? `<button class="lnk" data-act="toggle-out">${ui.showOut ? 'Masquer' : 'Voir'} ${out.length > 1 ? `les ${out.length} œuvres écartées` : 'l’œuvre écartée'}</button>` : ''}
  </section>`;
}

/* =====================================================================
   PANNEAUX
   ===================================================================== */
let opener = null; let toastT = null; let undoFn = null;
function openPanel(p) {
  if (!ui.panel) { const a = document.activeElement; opener = a && a.dataset && a.dataset.act ? `[data-act="${a.dataset.act}"]${a.dataset.id ? `[data-id="${a.dataset.id}"]` : ''}` : null; }
  clearTimeout(toastT); $('#toast-root').innerHTML = ''; undoFn = null;
  ui.panel = p; renderPanel();
  const root = $('#panel-root');
  const f = $('[data-autofocus]', root);
  if (f && matchMedia('(pointer: fine)').matches) f.focus(); else { const d = $('[role="dialog"]', root); if (d) d.focus({ preventScroll: true }); }
}
function closePanel() {
  const a = document.activeElement; if (a && a.blur) a.blur();
  const s = ui.panel; if (!s) return;
  if (s.type === 'work') { const p = find('persos', s.id); if (p && !p.name.trim() && !p.img) { removeItem('persos', p.id); commit(false); } }
  if (s.type === 'name') { const n = find('names', s.id); if (n && !n.t.trim()) { removeItem('names', n.id); commit(false); } }
  if (s.type === 'card') { const r = find('roles', s.id); if (r && !r.label.trim()) { patch('roles', r.id, { label: 'Carte' }); commit(false); } }
  ui.panel = null; renderPanel(); renderApp();
  if (opener) refocus(opener);
}
function renderPanel() {
  const root = $('#panel-root'); const s = ui.panel; const app = $('#app');
  const html = s && PANELS[s.type] ? PANELS[s.type](s) : null;
  if (!html) { ui.panel = null; root.innerHTML = ''; document.body.classList.remove('locked'); app.inert = false; return; }
  const kind = s.type === 'work' ? 'viewer' : s.type === 'welcome' ? 'center' : 'side';
  const again = root.firstElementChild && root.firstElementChild.dataset.type === s.type;
  const scr = again && $('.scroll', root) ? $('.scroll', root).scrollTop : 0;
  root.innerHTML = `<div class="veil ${kind}${again || calm() ? '' : ' open'}" data-type="${s.type}"><div class="${kind}-p scroll" role="dialog" aria-modal="true" tabindex="-1" aria-label="${esc(LABELS[s.type] || '')}">${html}</div></div>`;
  document.body.classList.add('locked'); app.inert = true;
  if (scr) $('.scroll', root).scrollTop = scr;
  hydratePics(root);
}
const LABELS = { journal: 'Journal', rules: 'Règles du jeu', settings: 'Réglages', step: 'Étape', card: 'Carte', name: 'Nom', reserve: 'Noms en réserve', work: 'Œuvre', welcome: 'Connexion' };
const head = (t) => `<header class="p-h"><h2>${esc(t)}</h2><button class="ib" data-act="close" aria-label="Fermer">${I('x', 22)}</button></header>`;
const fld = (id, label, attrs, val, ph = '') => `<label class="lab" for="${id}">${label}</label><input class="field" id="${id}" ${attrs} value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off">`;

function connectForm(s) {
  return `<label class="lab" for="tk">Jeton GitHub, ou lien de connexion</label>
    <input class="field" id="tk" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" value="${esc(s.token || '')}">
    ${s.err ? `<p class="err" role="alert">${esc(s.err)}</p>` : ''}
    <div class="p-a"><button class="btn main" data-act="connect"${s.busy ? ' disabled' : ''}>${s.busy ? 'Connexion…' : 'Connecter'}</button>${s.type === 'welcome' ? '<button class="btn quiet" data-act="close">Continuer sans synchro</button>' : ''}</div>
    <details><summary>Compte et dépôt</summary>
      ${fld('ow', 'Compte', '', DEFAULT_OWNER)}${fld('rp', 'Dépôt privé', '', DEFAULT_REPO)}</details>`;
}

const PANELS = {
  welcome: (s) => `<h2>Retrouver ton carnet</h2><p class="txt">Colle ton jeton GitHub ou ton lien de connexion. Tes données arrivent de ton dépôt privé.</p>${connectForm(s)}`,

  journal: () => {
    const list = [...state.journal].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.o - a.o)); const days = [];
    for (const e of list) { const g = days[days.length - 1]; if (g && g.d === e.d) g.l.push(e); else days.push({ d: e.d, l: [e] }); }
    return `${head('Journal')}<p class="txt">Il se remplit seul quand tu coches une tâche.</p>
      <form class="add" data-form="log"><input class="field" name="t" placeholder="Ajouter une ligne" autocomplete="off" enterkeyhint="done" aria-label="Ajouter une ligne au journal"><button class="btn">Noter</button></form>
      ${days.map((g) => `<section class="day"><h3>${fmtDay(g.d)}</h3><ul>${g.l.map((e) => `<li><span>${esc(e.t)}</span><button class="ib" data-act="log-del" data-id="${e.id}" aria-label="Supprimer cette ligne">${I('x', 17)}</button></li>`).join('')}</ul></section>`).join('')}`;
  },

  rules: () => `${head('Règles du jeu')}<p class="txt">Ta version simplifiée. Elle s’enregistre pendant que tu écris.</p>
    <textarea class="field tall" data-live="notes" data-autofocus aria-label="Règles du jeu" placeholder="Nombre de joueurs, cartes en main, ce qui se passe quand on accuse quelqu’un de mentir…">${esc(state.notes.t)}</textarea>`,

  step: (s) => {
    const x = find('steps', s.id); if (!x) return null;
    return `${head('Modifier l’étape')}
      ${fld('sp-t', 'Nom', 'data-live="step"', x.t)}
      <h3 class="lab">Tâches</h3>
      <ul class="edit">${x.subs.map((y, i) => `<li><input class="field" data-live="sub" data-sub="${y.id}" value="${esc(y.t)}" aria-label="Tâche ${i + 1}" autocomplete="off">
        <button class="ib" data-act="sub-up" data-sub="${y.id}" aria-label="Monter"${i ? '' : ' disabled'}>${I('up', 18)}</button>
        <button class="ib" data-act="sub-del" data-sub="${y.id}" aria-label="Supprimer">${I('x', 18)}</button></li>`).join('')}</ul>
      <form class="add" data-form="sub"><input class="field" name="t" placeholder="Nouvelle tâche" autocomplete="off" enterkeyhint="done" aria-label="Nouvelle tâche"><button class="btn">Ajouter</button></form>
      <div class="p-f"><button class="btn quiet" data-act="step-move" data-dir="-1">Avancer l’étape</button><button class="btn quiet" data-act="step-move" data-dir="1">Reculer</button><span class="grow"></span><button class="btn quiet danger" data-act="step-del">Supprimer</button></div>`;
  },

  card: (s) => {
    const r = find('roles', s.id); if (!r) return null;
    const nm = nameOf(r.id); const res = reserve(); const roles = sortO(state.roles); const i = roles.indexOf(r);
    const ws = inPlay().filter((p) => p.img);
    return `${head(r.label || 'Nouvelle carte')}
      <h3 class="lab">Son nouveau nom</h3>
      <div class="chips">${nm ? `<button class="chip on" data-act="card-name" data-id="${nm.id}" aria-pressed="true">${esc(nm.t)}</button>` : ''}${res.map((x) => `<button class="chip" data-act="card-name" data-id="${x.id}" aria-pressed="false">${esc(x.t)}</button>`).join('')}</div>
      <form class="add" data-form="card-name"><input class="field" name="t" placeholder="Un autre nom" autocomplete="off" enterkeyhint="done" aria-label="Un autre nom"><button class="btn">Choisir</button></form>
      <h3 class="lab">${ws.length ? 'Ses œuvres' : 'Aucune œuvre à associer pour l’instant'}</h3>
      <div class="picks">${ws.map((p) => `<button data-act="card-work" data-id="${p.id}" class="${p.role === r.id ? 'on' : ''}" aria-pressed="${p.role === r.id}" aria-label="${esc(p.name)}" title="${esc(p.name)}">${pic(p)}</button>`).join('')}</div>
      <div class="p-a wide-a">${roles[i + 1] ? `<button class="btn main" data-act="card" data-id="${roles[i + 1].id}">Suivante : ${esc(roles[i + 1].label)}</button>` : '<button class="btn main" data-act="close">Terminé</button>'}</div>
      <details><summary>Modifier cette carte</summary>${fld('rl-l', 'Ce qu’elle remplace', 'data-live="role"', r.label)}
        <div class="p-f"><button class="btn quiet" data-act="role-new">Ajouter une autre carte</button><span class="grow"></span><button class="btn quiet danger" data-act="role-del">Supprimer</button></div></details>`;
  },

  reserve: () => {
    const res = reserve();
    return `${head('Noms en réserve')}<p class="txt">${res.length ? 'Clique sur un nom pour le donner à une carte ou le changer.' : 'Tous tes noms sont posés sur une carte.'}</p>
      <div class="chips top-gap">${res.map((x) => `<button class="chip" data-act="name" data-id="${x.id}">${esc(x.t)}</button>`).join('')}</div>
      <form class="add" data-form="name"><input class="field" name="t" placeholder="Nouveau nom" autocomplete="off" enterkeyhint="done" aria-label="Nouveau nom" data-autofocus><button class="btn">Ajouter</button></form>`;
  },

  name: (s) => {
    const n = find('names', s.id); if (!n) return null;
    return `${head('Nom en réserve')}
      ${fld('nm-t', 'Nom', 'data-live="name"', n.t)}
      <h3 class="lab">Le donner à une carte</h3>
      <div class="chips">${sortO(state.roles).map((r) => `<button class="chip" data-act="name-role" data-role="${r.id}">${esc(r.label)}${nameOf(r.id) ? ` <small>(${esc(cardName(r))})</small>` : ''}</button>`).join('')}</div>
      <div class="p-f"><button class="btn" data-act="reserve">Garder en réserve</button><span class="grow"></span><button class="btn quiet danger" data-act="name-del">Supprimer</button></div>`;
  },

  work: (s) => {
    const p = find('persos', s.id); if (!p) return null;
    const list = s.list.filter((id) => find('persos', id)); const i = list.indexOf(p.id); const d = dims(p); const f = fit(p); const href = safeUrl(p.link);
    return `<div class="v-stage"${d && d.h < 700 ? ` style="--vw:${d.w * 2}px"` : ''}>${p.img ? pic(p) : `<button class="v-none" data-act="replace">${I('image', 30)}Ajouter l’image</button>`}
        ${list.length > 1 ? `<button class="v-go l" data-act="v-go" data-d="-1" aria-label="Œuvre précédente"${i > 0 ? '' : ' disabled'}>${I('left', 26)}</button><button class="v-go r" data-act="v-go" data-d="1" aria-label="Œuvre suivante"${i < list.length - 1 ? '' : ' disabled'}>${I('right', 26)}</button>` : ''}</div>
      <aside class="v-side">
        <header class="p-h"><p>${list.length > 1 ? `${i + 1} sur ${list.length}` : ''}</p><button class="ib" data-act="close" aria-label="Fermer">${I('x', 22)}</button></header>
        <input class="v-name" data-live="work" data-k="name" value="${esc(p.name)}" placeholder="Nom du perso" aria-label="Nom du perso" autocomplete="off">
        ${p.title || p.artist ? `<p class="v-src">${p.title ? `<i>${esc(p.title)}</i>` : ''}${p.title && p.artist ? '<br>' : ''}${esc(p.artist)}</p>` : ''}
        <p class="v-fit ${f === 'ok' ? '' : 'warn'}">${fitText(p)}${d ? `<span>${nb(d.w)} × ${nb(d.h)} px${f === 'small' ? `, il en faut ${nb(NEED.w)} × ${nb(NEED.h)}` : ''}</span>` : ''}</p>
        <div class="decide" role="group" aria-label="Décision"><button data-act="decide" data-v="retenu" aria-pressed="${p.status === 'retenu'}">Garder${kbd('G')}</button><button data-act="decide" data-v="ecarte" aria-pressed="${p.status === 'ecarte'}">Écarter${kbd('E')}</button></div>
        <label class="lab" for="v-role">Carte</label>
        <select class="field" id="v-role" data-live="work-role"><option value="">Pas encore choisie</option>${sortO(state.roles).map((r) => `<option value="${r.id}"${p.role === r.id ? ' selected' : ''}>${esc(cardName(r) ? `${cardName(r)} (${r.label})` : r.label)}</option>`).join('')}</select>
        <details${s.more ? ' open' : ''}><summary>Source et notes</summary>
          ${fld('v-t', 'Titre de l’œuvre', 'data-live="work" data-k="title"', p.title)}
          ${fld('v-a', 'Artiste', 'data-live="work" data-k="artist"', p.artist)}
          ${fld('v-l', 'Lien', 'type="url" data-live="work" data-k="link"', p.link, 'https://')}
          ${href ? `<a class="lnk" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien</a>` : ''}
          <label class="lab" for="v-n">Notes</label><textarea class="field" id="v-n" data-live="work" data-k="note" placeholder="Recadrage, détail à garder…">${esc(p.note)}</textarea>
          <label class="lab" for="v-dp">Domaine public</label>
          <select class="field" id="v-dp" data-live="work-dp">${[['oui', 'Oui'], ['non', 'Non'], ['?', 'À vérifier']].map(([v, l]) => `<option value="${v}"${p.dp === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
        </details>
        <div class="p-f"><button class="btn quiet" data-act="replace">${p.img ? 'Remplacer l’image' : 'Ajouter l’image'}</button><span class="grow"></span><button class="btn quiet danger" data-act="work-del">Supprimer</button></div>
      </aside>`;
  },

  settings: (s) => {
    const c = Sync.cfg;
    return `${head('Réglages')}
      <section><h3>Synchro</h3>${Sync.enabled() ? `
        <p class="txt">Relié à <b>${esc(c.owner)}/${esc(c.repo)}</b>. <span id="sync-st">${esc(syncText())}</span></p>
        <div class="p-a"><button class="btn" data-act="copy-link">Copier le lien de connexion</button><button class="btn quiet" data-act="sync-now">Synchroniser</button></div>
        ${s.link ? `<input class="field" readonly value="${esc(Link.make())}" aria-label="Lien de connexion" data-autofocus>` : ''}
        <p class="txt">Ouvre ce lien sur ton iPhone ou ton iPad pour les connecter. Il contient ton jeton : garde-le pour toi.</p>
        <button class="lnk" data-act="disconnect">Déconnecter cet appareil</button>` : `<p class="txt">Le carnet n’est que sur cet appareil.</p>${connectForm(s)}`}</section>
      <section><h3>Projet</h3>${fld('st-t', 'Titre', 'data-live="title"', state.title.t, 'Carnet')}</section>
      <section><h3>Sauvegarde</h3><div class="p-a"><button class="btn" data-act="export">Exporter</button><label class="btn file">Importer<input type="file" accept="application/json,.json" data-live="import"></label></div></section>
      <section><button class="lnk danger" data-act="wipe">Effacer les données de cet appareil</button></section>`;
  },
};

/* ---------- Message, avec retour en arrière ---------- */
function toast(msg, undo) {
  const root = $('#toast-root'); clearTimeout(toastT); undoFn = undo || null;
  root.innerHTML = `<div class="toast" role="status"><span>${esc(msg)}</span>${undo ? '<button data-act="undo">Annuler</button>' : ''}</div>`;
  toastT = setTimeout(() => { root.innerHTML = ''; undoFn = null; }, undo ? 6500 : 3000);
}
function del(c, id, msg, after) {
  const it = find(c, id); if (!it) return; const copy = clone(it);
  removeItem(c, id); commit(false); if (after) after();
  toast(msg, () => { restoreItem(c, copy); commit(false); renderApp(); renderPanel(); });
}

/* =====================================================================
   IMAGES : glisser, coller ou choisir, une ou cinquante
   ===================================================================== */
const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function nameFrom(fn) {
  const s = fn.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\-+.]+/g, ' ').replace(/\b\d{2,5}\s*[x×]\s*\d{2,5}\b/gi, ' ')
    .replace(/\b(hq|hd|copie|copy|final|scaled|large|full|img|image)\b/gi, ' ').replace(/\b\d{3,}(px)?\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return s ? cap(s) : 'Sans nom';
}
/* Un fichier qui porte le nom d'une œuvre remplace son image trop petite, au lieu de créer un doublon */
function matchWork(fn, w, h) {
  const f = ` ${slug(fn)} `;
  return works().find((p) => {
    if (fit(p) === 'ok') return false;
    const d = dims(p); if (d && d.w * d.h >= w * h) return false;
    const a = slug(p.name); const b = slug(p.title);
    return (a.length >= 4 && f.includes(` ${a} `)) || (b.length >= 6 && f.includes(` ${b} `));
  });
}
let fileTarget = null;
function pickFiles(target) { fileTarget = target || null; const el = $('#files'); el.multiple = !target; el.value = ''; el.click(); }
async function addFiles(files, target) {
  const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|avif|heic|tiff?)$/i.test(f.name));
  if (!list.length) { toast('Aucune image dans ce que tu as déposé'); return; }
  if (list.length > 2) toast(`Lecture de ${list.length} images…`);
  const added = []; const replaced = []; let bad = 0;
  for (const f of list) {
    try {
      const { key, w, h } = await Pics.fromFile(f);
      const p = target || matchWork(f.name, w, h);
      if (p) { replaced.push(clone(find('persos', p.id))); patch('persos', p.id, { img: key, w, h, hq: w >= NEED.w && h >= NEED.h }); }
      else added.push(addItem('persos', { name: nameFrom(f.name), title: '', artist: '', link: '', img: key, w, h, role: '', status: 'candidat', hq: w >= NEED.w && h >= NEED.h, dp: '?', note: '' }).id);
    } catch (e) { bad++; }
  }
  commit(false); renderApp(); renderPanel(); Sync.pushPics();
  const parts = [];
  if (added.length) parts.push(plural(added.length, 'œuvre ajoutée', 'œuvres ajoutées'));
  if (replaced.length) parts.push(replaced.length > 1 ? `${replaced.length} images remplacées` : `image de « ${replaced[0].name || 'Sans nom'} » remplacée`);
  if (bad) parts.push(plural(bad, 'fichier illisible (enregistre-le en JPG ou PNG)', 'fichiers illisibles (enregistre-les en JPG ou PNG)'));
  const undo = added.length || replaced.length ? () => {
    added.forEach((id) => removeItem('persos', id)); replaced.forEach((c) => patch('persos', c.id, { img: c.img, w: c.w, h: c.h, hq: c.hq }));
    commit(false); renderApp(); renderPanel();
  } : null;
  toast(cap(parts.join(', ')), undo);
}

/* =====================================================================
   ACTIONS
   ===================================================================== */
function moveIn(c, id, dir) {
  const list = sortO(state[c]); const i = list.findIndex((x) => x.id === id); const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((x, k) => { if (x.o !== k + 1) patch(c, x.id, { o: k + 1 }); });
}
function giveName(rid, nid) {
  state.names.filter((x) => x.role === rid && x.id !== nid).forEach((x) => patch('names', x.id, { role: '', kept: false }));
  patch('names', nid, { role: rid, kept: true });
}
function complete(ref) {
  const t = allTasks().find((x) => x.ref === ref); if (!t) return;
  setDone(ref, true); ui.open = undefined; ui.entering = true; commit();
  toast('Fait, et noté dans le journal', () => { setDone(ref, false); setNext(ref); commit(); });
}
async function doConnect(cfg) {
  const s = ui.panel || {}; s.busy = true; s.err = ''; renderPanel();
  const err = await Sync.connect(cfg, async () => (state.fresh || localIsEmpty() ? 'remote' : 'keep'));
  if (err) { if (ui.panel) { ui.panel.busy = false; ui.panel.err = err; renderPanel(); } return; }
  Link.pin(); ui.panel = null; renderPanel(); renderApp(); toast('Appareil connecté');
}

const ACT = {
  close: () => closePanel(),
  undo: () => { const f = undoFn; $('#toast-root').innerHTML = ''; undoFn = null; if (f) f(); },
  tab: (el) => { ui.tab = el.dataset.tab; renderApp(); window.scrollTo(0, 0); refocus(`.tabs [data-tab="${ui.tab}"]`); },
  settings: () => openPanel({ type: 'settings' }), journal: () => openPanel({ type: 'journal' }), rules: () => openPanel({ type: 'rules' }),

  go: (el) => { const g = GO[el.dataset.go]; if (g) g.run(); },
  'done-now': (el) => {
    const b = $('.now-b'); const ref = el.dataset.ref;
    if (!b || calm()) { complete(ref); return; }
    el.disabled = true; b.classList.add('leave'); setTimeout(() => complete(ref), 230);
  },
  pick: (el) => { setNext(el.dataset.ref); ui.open = undefined; ui.entering = true; if (isPhone()) { ui.tab = 'now'; window.scrollTo(0, 0); } commit(); },

  check: (el) => {
    const ref = el.dataset.ref; const t = allTasks().find((x) => x.ref === ref); if (!t) return;
    ui.open = t.step.id;
    setDone(ref, !t.done); commit(); refocus(`.box[data-ref="${ref}"]`);
  },
  'step-open': (el) => {
    const id = el.dataset.id; const { cur } = plan(); const open = ui.open === undefined ? (cur && cur.step.id) : ui.open;
    ui.open = open === id ? null : id; renderApp(); refocus(`.step-t[data-id="${id}"]`);
  },
  'step-new': () => { ui.addStep = true; if (isPhone()) ui.tab = 'steps'; renderApp(); refocus('form[data-form="step"] input'); },
  'step-edit': (el) => openPanel({ type: 'step', id: el.dataset.id }),
  'step-move': (el) => { moveIn('steps', ui.panel.id, +el.dataset.dir); commit(); renderPanel(); toast('Étape déplacée'); },
  'step-del': () => { const id = ui.panel.id; ui.panel = null; ui.open = undefined; del('steps', id, 'Étape supprimée', () => { renderPanel(); renderApp(); }); },
  'sub-up': (el) => {
    const s = find('steps', ui.panel.id); const l = [...s.subs]; const i = l.findIndex((x) => x.id === el.dataset.sub); if (i < 1) return;
    [l[i - 1], l[i]] = [l[i], l[i - 1]]; patch('steps', s.id, { subs: l }); commit(); renderPanel();
  },
  'sub-del': (el) => {
    const s = find('steps', ui.panel.id); const old = clone(s.subs);
    patch('steps', s.id, { subs: s.subs.filter((x) => x.id !== el.dataset.sub) }); commit(); renderPanel();
    toast('Tâche supprimée', () => { patch('steps', s.id, { subs: old }); commit(); renderPanel(); });
  },

  card: (el) => openPanel({ type: 'card', id: el.dataset.id }),
  'card-name': (el) => {
    const n = find('names', el.dataset.id); if (!n) return; const rid = ui.panel.id;
    if (n.role === rid && n.kept) patch('names', n.id, { role: '', kept: false }); else giveName(rid, n.id);
    commit(); renderPanel();
  },
  'card-work': (el) => { const p = find('persos', el.dataset.id); if (!p) return; patch('persos', p.id, { role: p.role === ui.panel.id ? '' : ui.panel.id }); commit(); renderPanel(); },
  'role-new': () => { const r = addItem('roles', { label: 'Nouvelle carte', hint: '' }); commit(); openPanel({ type: 'card', id: r.id }); toast('Carte ajoutée : renomme-la dans « Modifier cette carte »'); },
  'role-del': () => {
    const id = ui.panel.id; state.names.filter((x) => x.role === id).forEach((x) => patch('names', x.id, { role: '', kept: false }));
    state.persos.filter((x) => x.role === id).forEach((x) => patch('persos', x.id, { role: '' }));
    ui.panel = null; del('roles', id, 'Carte supprimée, son nom retourne en réserve', () => { renderPanel(); renderApp(); });
  },
  name: (el) => openPanel({ type: 'name', id: el.dataset.id }),
  reserve: () => openPanel({ type: 'reserve' }),
  'name-role': (el) => { const n = find('names', ui.panel.id); if (!n || !n.t.trim()) { toast('Écris d’abord le nom'); return; } giveName(el.dataset.role, n.id); commit(); openPanel({ type: 'card', id: el.dataset.role }); },
  'name-del': () => { del('names', ui.panel.id, 'Nom supprimé', () => { renderApp(); openPanel({ type: 'reserve' }); }); },

  'add-files': () => pickFiles(),
  sort: () => { const l = toSort().map((p) => p.id); if (l.length) openPanel({ type: 'work', id: l[0], list: l, sorting: true }); },
  'toggle-out': () => { ui.showOut = !ui.showOut; renderApp(); refocus('[data-act="toggle-out"]'); },
  work: (el) => { const l = [...inPlay(), ...(ui.showOut ? works().filter((p) => p.status === 'ecarte') : [])].map((p) => p.id); openPanel({ type: 'work', id: el.dataset.id, list: l }); },
  'v-go': (el) => {
    const s = ui.panel; const l = s.list.filter((id) => find('persos', id)); const to = l[l.indexOf(s.id) + (+el.dataset.d)]; if (!to) return;
    const d = $('.v-side details'); s.more = !!(d && d.open); s.id = to; renderPanel(); refocus(`.v-go.${+el.dataset.d > 0 ? 'r' : 'l'}`);
  },
  decide: (el) => {
    const s = ui.panel; const p = find('persos', s.id); const v = el.dataset.v; if (!p) return;
    patch('persos', p.id, { status: p.status === v ? 'candidat' : v }); commit(false);
    if (s.sorting) {
      const l = s.list.filter((id) => (find('persos', id) || {}).status === 'candidat'); const i = s.list.indexOf(p.id);
      const to = l.find((id) => s.list.indexOf(id) > i) || l[0];
      if (!to) { closePanel(); toast('Toutes les œuvres sont triées'); return; }
      s.id = to;
    }
    renderPanel(); refocus(`.decide [data-v="${v}"]`);
  },
  replace: () => pickFiles(find('persos', ui.panel.id)),
  'work-del': () => { const id = ui.panel.id; ui.panel = null; del('persos', id, 'Œuvre supprimée', () => { renderPanel(); renderApp(); }); },

  'log-del': (el) => del('journal', el.dataset.id, 'Ligne supprimée', () => { renderPanel(); renderApp(); }),

  connect: () => {
    const raw = ($('#tk') || {}).value || ''; ui.panel.token = raw;
    const cfg = Link.parse(raw);
    if (!cfg) { ui.panel.err = 'Ce n’est pas un jeton GitHub : il commence par github_pat_.'; renderPanel(); return; }
    if (!/connecter=/.test(raw)) { const o = $('#ow').value.trim(); const r = $('#rp').value.trim(); if (o) cfg.owner = o; if (r) cfg.repo = r; }
    doConnect(cfg);
  },
  'sync-now': async () => { await Sync.refresh(true); await Sync.flush(); toast(Sync.status === 'ok' ? 'Tout est à jour' : (SYNC[Sync.status] || SYNC.off)[0]); renderPanel(); },
  'copy-link': async () => { try { await navigator.clipboard.writeText(Link.make()); toast('Lien copié'); } catch (e) { ui.panel.link = true; renderPanel(); } },
  disconnect: () => { if (!confirm('Déconnecter cet appareil ? Tes données restent ici et dans ton dépôt privé.')) return; Link.unpin(); Sync.disconnect(); renderPanel(); renderApp(); },
  export: () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = `carnet-${todayStr()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  wipe: () => {
    if (!confirm('Effacer les données de cet appareil ? Ce qui est dans ton dépôt privé n’est pas touché.')) return;
    Sync.disconnect(); clearTimeout(Backup.timer); ui.wiped = true;
    try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_DIRTY); indexedDB.deleteDatabase('carnet'); } catch (e) { /* rien */ }
    location.replace(location.pathname);
  },
};

const FORM = {
  step: (t) => { addItem('steps', { t, done: false, doneAt: 0, subs: [] }); ui.addStep = false; commit(); refocus('[data-act="step-new"]'); },
  sub: (t) => { const s = find('steps', ui.panel.id); patch('steps', s.id, { subs: [...s.subs.map((x) => ({ ...x, done: x.done || s.done })), { id: uid(), t, done: false, go: '' }], done: false, doneAt: 0 }); commit(); renderPanel(); refocus('form[data-form="sub"] input'); },
  log: (t) => { addItem('journal', { d: todayStr(), t }); commit(); renderPanel(); refocus('form[data-form="log"] input'); },
  name: (t) => { if (!state.names.some((x) => slug(x.t) === slug(t))) addItem('names', { t, role: '', kept: false }); commit(); renderPanel(); refocus('form[data-form="name"] input'); },
  'card-name': (t) => { const n = state.names.find((x) => slug(x.t) === slug(t)) || addItem('names', { t, role: '', kept: false }); giveName(ui.panel.id, n.id); commit(); renderPanel(); },
};
/* Champs enregistrés pendant qu'on écrit */
const lazy = debounce(() => commit(false), 350);
const LIVE = {
  notes: (el) => { setText('notes', el.value); lazy(); },
  title: (el) => { setText('title', el.value.trim()); lazy(); },
  step: (el) => { if (el.value.trim()) { patch('steps', ui.panel.id, { t: el.value.trim() }); lazy(); } },
  sub: (el) => { const s = find('steps', ui.panel.id); const v = el.value.trim(); if (s && v) { patch('steps', s.id, { subs: s.subs.map((x) => (x.id === el.dataset.sub ? { ...x, t: v } : x)) }); lazy(); } },
  role: (el) => { patch('roles', ui.panel.id, { label: el.value.trim() }); lazy(); },
  name: (el) => { patch('names', ui.panel.id, { t: el.value }); lazy(); },
  work: (el) => { patch('persos', ui.panel.id, { [el.dataset.k]: el.value }); lazy(); },
};
const PICKED = {
  'work-role': (el) => { patch('persos', ui.panel.id, { role: el.value }); commit(false); },
  'work-dp': (el) => { patch('persos', ui.panel.id, { dp: el.value }); commit(false); },
  import: (el) => {
    const f = el.files && el.files[0]; if (!f) return;
    f.text().then((t) => { replaceState(mergeStates(state, normalize(JSON.parse(t)))); commit(); toast('Sauvegarde fusionnée avec ton carnet'); }).catch(() => toast('Ce fichier n’est pas une sauvegarde du carnet'));
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) { const f = ACT[el.dataset.act]; if (f) { e.preventDefault(); f(el); } return; }
  if (e.target.classList.contains('veil') && ui.panel && ui.panel.type !== 'welcome') closePanel();
});
document.addEventListener('submit', (e) => { const f = e.target.closest('form[data-form]'); if (!f) return; e.preventDefault(); const t = f.elements.t.value.trim(); if (t) FORM[f.dataset.form](t); });
document.addEventListener('input', (e) => { const f = LIVE[e.target.dataset.live]; if (f) f(e.target); });
document.addEventListener('change', (e) => {
  if (e.target.id === 'files') { addFiles(e.target.files, fileTarget); return; }
  const f = PICKED[e.target.dataset.live]; if (f) f(e.target);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (ui.panel && ui.panel.type !== 'welcome') closePanel(); else if (ui.addStep) { ui.addStep = false; renderApp(); } return; }
  if (e.key === 'Enter' && e.target.id === 'tk') { ACT.connect(); return; }
  if (!ui.panel || ui.panel.type !== 'work' || isTyping() || e.metaKey || e.ctrlKey || e.altKey) return;
  const hit = { ArrowLeft: '.v-go.l', ArrowRight: '.v-go.r', g: '.decide [data-v="retenu"]', e: '.decide [data-v="ecarte"]' }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  const b = hit && $(hit); if (b && !b.disabled) { e.preventDefault(); ACT[b.dataset.act](b); }
});
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pending && !isTyping()) renderAll(); }, 0));

/* Glisser-déposer sur toute la page, et coller */
let dragN = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragN++; document.body.classList.add('dropping'); } });
document.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragN <= 0) { dragN = 0; document.body.classList.remove('dropping'); } });
document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return; e.preventDefault(); dragN = 0; document.body.classList.remove('dropping');
  addFiles(e.dataTransfer.files, ui.panel && ui.panel.type === 'work' && e.dataTransfer.files.length === 1 ? find('persos', ui.panel.id) : null);
});
document.addEventListener('paste', (e) => { const f = e.clipboardData && [...e.clipboardData.files]; if (f && f.length) { e.preventDefault(); addFiles(f); } });

/* =====================================================================
   DÉMARRAGE
   ===================================================================== */
(function boot() {
  let had = false;
  try { const raw = localStorage.getItem(LS_KEY); if (raw) { state = normalize(JSON.parse(raw)); had = true; } } catch (e) { console.warn('Lecture locale impossible', e); }
  if (!state) state = freshState();
  Sync.load();
  const linkCfg = location.hash.includes('connecter=') ? Link.parse(location.hash) : null;
  if (location.hash.includes('connecter=')) history.replaceState(null, '', location.pathname + location.search);
  renderApp();

  /* Si le stockage principal a été vidé, on reprend la copie de secours */
  const rescue = had ? Promise.resolve() : IDB.get('state').then((j) => {
    if (!j || localStorage.getItem(LS_KEY)) return;
    try { const s = normalize(JSON.parse(j)); if (!s.fresh) { replaceState(s); toast('Ton carnet a été retrouvé sur cet appareil'); } } catch (e) { /* rien */ }
  }).catch(() => {});
  if (linkCfg && !(Sync.enabled() && Sync.cfg.token === linkCfg.token)) { openPanel({ type: 'welcome', busy: true }); rescue.then(() => doConnect(linkCfg)); }
  else if (!had && !Sync.enabled()) rescue.then(() => { if (state.fresh && !ui.panel) openPanel({ type: 'welcome' }); });
  Link.pin();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  Sync.start();

  /* Les dimensions se lisent au chargement des images : on met les légendes à jour quand elles arrivent */
  let seen = 0;
  setInterval(() => { if (Pics.size.size !== seen && !Pics.busy.size) { seen = Pics.size.size; if (!isTyping() && !document.querySelector('.leave')) renderApp(); } }, 400);

  /* Nouvelle version du site : elle s'installe seule au retour sur la page */
  const V = ((document.querySelector('script[src*="app.js"]') || {}).src || '').split('v=')[1] || '';
  async function checkUpdate() {
    if (!V || !navigator.onLine) return;
    try {
      const t = await fetch('index.html?u=' + now(), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''));
      const m = t.match(/app\.js\?v=([\w.-]+)/);
      if (m && m[1] !== V && sessionStorage.getItem('carnet.upd') !== m[1] && !ui.panel && !isTyping()) { sessionStorage.setItem('carnet.upd', m[1]); saveLocal(); location.replace(location.pathname + '?v=' + encodeURIComponent(m[1])); }
    } catch (e) { /* hors ligne */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { if (!isTyping() && !ui.panel) renderApp(); Sync.refresh(); checkUpdate(); return; }
    const a = document.activeElement; if (a && a.blur) a.blur();
    if (!ui.wiped) saveLocal();
    if (Sync.dirty) Sync.flush();
  });
  window.addEventListener('focus', () => Sync.refresh());
  window.addEventListener('online', () => { if (Sync.dirty) Sync.flush(); else Sync.refresh(); });
  window.addEventListener('pagehide', () => { if (!ui.wiped) saveLocal(); });
  setInterval(() => { if (document.visibilityState === 'visible' && Sync.enabled() && !Sync.dirty && !isTyping() && !ui.panel) Sync.refresh(); }, 30000);
})();
