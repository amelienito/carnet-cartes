'use strict';
/* =====================================================================
   CARNET · affichage et actions
   Des planches de travail, comme dans Illustrator :
   01 Prochaine action · 02 Ce qu'il reste à faire · 03 Bestiaire
   04 Banc des noms · 05 Journal d'atelier · 06 Règles maison
   ===================================================================== */

const ui = { open: new Set(), filter: 'tous', sheet: null, allLog: false, pending: false };

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function fmtDay(d) {
  const [y, m, dd] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, dd);
  const yest = new Date(); yest.setDate(yest.getDate() - 1);
  if (d === todayStr()) return 'Aujourd’hui';
  if (d === dayStr(yest)) return 'Hier';
  return `${WEEKDAYS[dt.getDay()]} ${dd} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`;
}
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const safeUrl = (u) => (/^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : '');
const isTyping = () => { const a = document.activeElement; return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const SYNC_LABEL = { off: 'Sur cet appareil', pending: 'À envoyer', saving: 'Envoi…', ok: 'En ligne', offline: 'Hors ligne', error: 'Erreur de synchro' };
const X_MARK = '<svg class="xmark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/></svg>';
const RING = '<svg class="ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><ellipse cx="50" cy="20" rx="48" ry="18"/></svg>';

/* ---------- Enregistrer ---------- */
function commit(render = true) {
  state.fresh = false;
  saveLocal();
  Sync.schedule();
  if (render) renderApp();
}
function refocus(sel) { const el = $(sel); if (el) el.focus({ preventScroll: true }); }

/* ---------- Rendu ---------- */
function renderAll() {
  if (isTyping()) { ui.pending = true; return; }
  ui.pending = false;
  renderApp();
  renderSheet();
}

function renderApp() {
  const title = state.title.t || 'Carnet';
  document.title = title;
  $('#app').innerHTML = `
    ${viewTop(title)}
    <main class="wrap">
      <section class="board-wrap hero-wrap">
        <div class="ab-label">00 - Couverture</div>
        <div class="board hero"><h1 class="title">${esc(title)}</h1><p class="sub">carnet d’atelier</p></div>
      </section>
      <div class="duo">${boardNext()}${boardTodo()}</div>
      ${boardBestiaire()}
      ${boardNoms()}
      <div class="duo">${boardJournal()}${boardRegles()}</div>
      <p class="foot">Tout est enregistré sur cet appareil${Sync.enabled() ? ' et dans ton dépôt privé' : ''}.</p>
    </main>`;
  hydratePics($('#app'));
  fitTitle();
}

/* Le titre de couverture tient toujours sur la planche */
function fitTitle() {
  const el = $('.title'); if (!el) return;
  el.style.fontSize = '';
  let fs = parseFloat(getComputedStyle(el).fontSize); let guard = 0;
  while (el.scrollWidth > el.clientWidth + 1 && fs > 28 && guard++ < 80) { fs -= 2; el.style.fontSize = fs + 'px'; }
  /* Les noms entourés ne se coupent jamais au milieu d'un mot */
  $$('.kept-n').forEach((k) => {
    k.style.fontSize = '';
    let f = parseFloat(getComputedStyle(k).fontSize); let g = 0;
    while (k.scrollWidth > k.clientWidth + 1 && f > 10 && g++ < 40) { f -= 1; k.style.fontSize = f + 'px'; }
  });
}

function viewTop(title) {
  return `<header class="top"><div class="top-in">
    <a class="brand" href="#top">${esc(title)}</a>
    <nav class="jump" aria-label="Planches">
      <a href="#b-action">Action</a><a href="#b-todo">À faire</a><a href="#b-bestiaire">Bestiaire</a><a href="#b-noms">Noms</a><a href="#b-journal">Journal</a><a href="#b-regles">Règles</a>
    </nav>
    <button type="button" id="syncpill" class="pill s-${Sync.status}" data-act="settings">${SYNC_LABEL[Sync.status] || ''}</button>
    <button type="button" class="gear" data-act="settings" aria-label="Réglages"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8.1-2.6.1-.9-.1-.9 2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.6-.9L15.8 3h-4l-.4 2.6c-.6.2-1.1.5-1.6.9l-2.4-1-2 3.4 2 1.6-.1.9.1.9-2 1.6 2 3.4 2.4-1c.5.4 1 .7 1.6.9l.4 2.6h4l.4-2.6c.6-.2 1.1-.5 1.6-.9l2.4 1 2-3.4-2-1.6Z"/></svg></button>
  </div></header>`;
}

const board = (id, num, label, inner, extra = '') => `
  <section class="board-wrap" id="b-${id}">
    <div class="ab-label">${num} - ${label}${extra ? ` <span>${extra}</span>` : ''}</div>
    <div class="board">${inner}</div>
  </section>`;

/* 01 · Prochaine action */
function boardNext() {
  const t = state.next.t;
  const days = [...new Set(state.journal.map((j) => j.d))].sort();
  const last = days[days.length - 1];
  const meta = days.length ? `${plural(days.length, 'séance notée', 'séances notées')} · dernière : ${fmtDay(last).toLowerCase()}` : 'Aucune séance notée pour l’instant';
  return board('action', '01', 'Prochaine action', `
    <h2 class="h green">Prochaine action :</h2>
    ${t ? `<p class="next-t">${esc(t)}</p>` : '<p class="next-t empty">Rien de prévu. Écris la prochaine petite chose à faire.</p>'}
    <p class="meta">${meta}</p>
    <div class="row">
      <button type="button" class="btn red" data-act="seance">Clore la séance</button>
      <button type="button" class="btn ghost" data-act="edit-next">${t ? 'Modifier' : 'Écrire'}</button>
    </div>`);
}

/* 02 · Ce qu'il reste à faire */
function boardTodo() {
  const steps = sortO(state.steps);
  const done = steps.filter((s) => s.done).length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const items = steps.map((s) => {
    const open = ui.open.has(s.id);
    const sd = s.subs.filter((x) => x.done).length;
    return `<li class="step${s.done ? ' done' : ''}${open ? ' open' : ''}">
      <div class="step-row">
        <button type="button" class="cb${s.done ? ' on' : ''}" data-act="step-done" data-id="${s.id}" aria-label="${s.done ? 'Décocher' : 'Cocher'} : ${esc(s.t)}"></button>
        <button type="button" class="step-t" data-act="step-open" data-id="${s.id}" aria-expanded="${open}"><span class="dash">- </span>${esc(s.t)}${s.subs.length ? `<span class="subc">${sd}/${s.subs.length}</span>` : ''}</button>
      </div>
      ${open ? stepPanel(s) : ''}
    </li>`;
  }).join('');
  return board('todo', '02', 'Ce qu’il reste à faire', `
    <div class="b-head"><h2 class="h green">Ce qu’il reste à faire :</h2>${steps.length ? `<span class="count">${done}/${steps.length}</span>` : ''}</div>
    ${steps.length ? `<div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ''}
    <ul class="steps">${items}</ul>
    <form class="add" data-form="add-step"><input class="field" name="t" placeholder="Ajouter une étape…" autocomplete="off" enterkeyhint="done"><button class="btn ghost sm">Ajouter</button></form>`);
}
function stepPanel(s) {
  return `<div class="panel">
    <label class="lab" for="st-${s.id}">Intitulé</label>
    <input class="field" id="st-${s.id}" data-field="step-t" data-id="${s.id}" value="${esc(s.t)}" autocomplete="off">
    ${s.subs.length ? `<ul class="subs">${s.subs.map((x) => `<li class="${x.done ? 'done' : ''}">
      <button type="button" class="cb sm${x.done ? ' on' : ''}" data-act="sub-done" data-id="${s.id}" data-sub="${x.id}" aria-label="${x.done ? 'Décocher' : 'Cocher'} : ${esc(x.t)}"></button>
      <span>${esc(x.t)}</span>
      <button type="button" class="x" data-act="sub-del" data-id="${s.id}" data-sub="${x.id}" aria-label="Supprimer : ${esc(x.t)}">×</button></li>`).join('')}</ul>` : ''}
    <form class="add" data-form="add-sub" data-id="${s.id}"><input class="field" name="t" placeholder="Ajouter une sous-tâche…" autocomplete="off" enterkeyhint="done"><button class="btn ghost sm">+</button></form>
    <div class="row small">
      <button type="button" class="lnk" data-act="step-move" data-id="${s.id}" data-dir="-1">Monter</button>
      <button type="button" class="lnk" data-act="step-move" data-id="${s.id}" data-dir="1">Descendre</button>
      <button type="button" class="lnk danger" data-act="step-del" data-id="${s.id}">Supprimer l’étape</button>
    </div>
  </div>`;
}

/* 03 · Bestiaire */
function persoCard(p) {
  const rn = p.role ? roleName(p.role) : '';
  return `<button type="button" class="beast st-${p.status}" data-act="perso" data-id="${p.id}">
    <span class="mat"><span class="pic"${p.img ? ` data-pic="${p.img}"` : ''}>${p.img ? '' : `<b>${esc((p.name || '?').charAt(0))}</b>`}</span>${p.status === 'ecarte' ? X_MARK : ''}</span>
    <em class="bn">${esc(p.name || 'Sans nom')}</em>
    <span class="tags">${rn ? `<i>${esc(rn)}</i>` : ''}${p.status === 'retenu' ? '<i class="g">retenu</i>' : ''}${p.hq ? '<i>HQ</i>' : ''}</span>
  </button>`;
}
function boardBestiaire() {
  const all = sortO(state.persos);
  const n = (st) => all.filter((p) => p.status === st).length;
  const f = ui.filter;
  const list = f === 'tous' ? all : all.filter((p) => p.status === f);
  const seg = [['tous', 'Tous', all.length], ['retenu', 'Retenus', n('retenu')], ['candidat', 'Candidats', n('candidat')], ['ecarte', 'Écartés', n('ecarte')]]
    .map(([v, l, c]) => `<button type="button" class="${f === v ? 'on' : ''}" data-act="filter" data-f="${v}" aria-pressed="${f === v}">${l} <b>${c}</b></button>`).join('');
  return board('bestiaire', '03', 'Persos', `
    <div class="b-head"><h2 class="h red">Bestiaire</h2><div class="seg" role="group" aria-label="Filtrer">${seg}</div></div>
    <div class="beasts">
      ${list.map(persoCard).join('')}
      ${f === 'tous' || f === 'candidat' ? '<button type="button" class="beast add" data-act="perso-new"><span class="mat"><span class="plus">+</span></span><em class="bn">Nouveau perso</em></button>' : ''}
    </div>
    ${!list.length && f !== 'tous' && f !== 'candidat' ? '<p class="meta">Personne ici pour l’instant.</p>' : ''}`);
}

/* 04 · Banc des noms */
const chip = (nm) => `<button type="button" class="chip" data-act="name" data-id="${nm.id}">${esc(nm.t || '…')}</button>`;
function boardNoms() {
  const names = sortO(state.names);
  const reserve = names.filter((x) => !x.role);
  const roles = sortO(state.roles).map((r) => {
    const kept = names.find((x) => x.role === r.id && x.kept);
    const cands = names.filter((x) => x.role === r.id && !x.kept);
    return `<div class="role">
      <div class="role-h"><span class="role-l">${esc(r.label)}</span><button type="button" class="dots" data-act="role" data-id="${r.id}" aria-label="Modifier le rôle ${esc(r.label)}">•••</button></div>
      ${r.hint ? `<p class="role-hint">${esc(r.hint)}</p>` : ''}
      <div class="kept">${kept ? `<button type="button" class="kept-n" data-act="name" data-id="${kept.id}"><span>${esc(kept.t)}</span>${RING}</button>` : '<span class="kept-empty">—</span>'}</div>
      ${cands.length ? `<div class="chips">${cands.map(chip).join('')}</div>` : ''}
    </div>`;
  }).join('');
  return board('noms', '04', 'Banc des noms', `
    <div class="b-head"><h2 class="h red">Banc des noms</h2></div>
    <p class="hint">Pose tes candidats sur un rôle, puis entoure celui que tu gardes. Rien n’est définitif.</p>
    <div class="reserve">
      <span class="lab">Réserve</span>
      ${reserve.length ? `<div class="chips">${reserve.map(chip).join('')}</div>` : '<p class="meta">Vide : tous tes noms sont posés.</p>'}
      <form class="add" data-form="add-name"><input class="field" name="t" placeholder="Nouveau nom…" autocomplete="off" enterkeyhint="done"><button class="btn ghost sm">Ajouter</button></form>
    </div>
    <div class="roles">${roles}<button type="button" class="role add" data-act="role-new">+ Ajouter un rôle</button></div>`);
}

/* 05 · Journal d'atelier */
function boardJournal() {
  const entries = [...state.journal].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.o - a.o));
  const shown = ui.allLog ? entries : entries.slice(0, 10);
  const byDay = [];
  for (const e of shown) { const g = byDay[byDay.length - 1]; if (g && g.d === e.d) g.list.push(e); else byDay.push({ d: e.d, list: [e] }); }
  return board('journal', '05', 'Journal d’atelier', `
    <div class="b-head"><h2 class="h green">Journal d’atelier</h2>${entries.length ? `<span class="count">${entries.length}</span>` : ''}</div>
    <form class="add" data-form="add-log"><input class="field" name="t" placeholder="Ce que j’ai fait aujourd’hui…" autocomplete="off" enterkeyhint="done"><button class="btn ghost sm">Noter</button></form>
    <div class="days">${byDay.map((g) => `<div class="day"><span class="d">${fmtDay(g.d)}</span><ul>${g.list.map((e) => `<li><em>${esc(e.t)}</em><button type="button" class="x" data-act="log-del" data-id="${e.id}" aria-label="Supprimer cette ligne">×</button></li>`).join('')}</ul></div>`).join('')}</div>
    ${entries.length > 10 ? `<button type="button" class="lnk" data-act="log-all">${ui.allLog ? 'Voir moins' : `Tout afficher (${entries.length})`}</button>` : ''}`);
}

/* 06 · Règles maison */
function boardRegles() {
  return board('regles', '06', 'Règles maison', `
    <div class="b-head"><h2 class="h red">Règles maison</h2></div>
    <p class="hint">Ta version simplifiée des règles, et tout ce qui te passe par la tête.</p>
    <textarea class="field notes" data-field="notes" aria-label="Règles maison et notes" placeholder="Ex. : 2 à 4 joueurs. Chacun reçoit 5 cartes…">${esc(state.notes.t)}</textarea>`);
}

/* ---------- Feuilles (fenêtres) ---------- */
function openSheet(s) {
  ui.sheet = s;
  renderSheet();
  const first = $('#sheet-root [data-autofocus]');
  if (first && matchMedia('(pointer: fine)').matches) first.focus();
}
function closeSheet() {
  const s = ui.sheet;
  if (s && s.type === 'perso') { const p = find('persos', s.id); if (p && !p.name.trim() && !p.title.trim() && !p.img && !p.artist.trim()) { removeItem('persos', p.id); commit(false); } }
  if (s && s.type === 'name') { const n = find('names', s.id); if (n && !n.t.trim()) { removeItem('names', n.id); commit(false); } }
  ui.sheet = null;
  renderSheet();
  renderApp();
}
function renderSheet() {
  const root = $('#sheet-root');
  const s = ui.sheet;
  if (!s) { root.innerHTML = ''; document.body.classList.remove('locked'); return; }
  const view = SHEETS[s.type];
  const html = view ? view(s) : '';
  if (html === null) { ui.sheet = null; root.innerHTML = ''; document.body.classList.remove('locked'); return; }
  root.innerHTML = `<div class="sheet-bg"><div class="sheet" role="dialog" aria-modal="true">
    ${s.type === 'welcome' && !Sync.enabled() ? '' : '<button type="button" class="sh-x" data-act="close" aria-label="Fermer">×</button>'}${html}</div></div>`;
  document.body.classList.add('locked');
  hydratePics(root);
}

function connectForm(s) {
  return `<label class="lab" for="tk">Jeton d’accès (ou lien de connexion)</label>
    <input class="field" id="tk" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" value="${esc(s.token || '')}">
    <details class="adv"><summary>Compte et dépôt</summary>
      <label class="lab" for="ow">Compte</label><input class="field" id="ow" value="${esc(DEFAULT_OWNER)}" autocomplete="off">
      <label class="lab" for="rp">Dépôt privé</label><input class="field" id="rp" value="${esc(DEFAULT_REPO)}" autocomplete="off">
    </details>
    <div class="row"><button type="button" class="btn red" data-act="connect"${s.busy ? ' disabled' : ''}>${s.busy ? 'Connexion…' : 'Connecter'}</button></div>
    ${s.err ? `<p class="err">${esc(s.err)}</p>` : ''}`;
}

const SHEETS = {
  welcome: (s) => `<div class="sh-label">00 - Bienvenue</div>
    <h3 class="sh-t">Carnet</h3>
    <p class="p">Pour retrouver ton carnet, connecte cet appareil avec ton jeton GitHub, ou ouvre ton lien de connexion.</p>
    ${connectForm(s)}
    <div class="row end"><button type="button" class="lnk" data-act="close">Continuer sans synchro</button></div>`,

  seance: () => `<div class="sh-label">01 - Prochaine action</div>
    <h3 class="sh-t">Clore la séance</h3>
    <label class="lab" for="se-done">Ce que j’ai fait</label>
    <textarea class="field" id="se-done" data-autofocus placeholder="Une ligne suffit"></textarea>
    <label class="lab" for="se-next">La prochaine fois, je commence par</label>
    <textarea class="field" id="se-next" placeholder="La prochaine petite chose à faire">${esc(state.next.t)}</textarea>
    <div class="row end"><button type="button" class="btn ghost" data-act="close">Annuler</button><button type="button" class="btn red" data-act="seance-save">Noter la séance</button></div>`,

  next: () => `<div class="sh-label">01 - Prochaine action</div>
    <h3 class="sh-t">Prochaine action</h3>
    <label class="lab" for="nx">Une seule chose, petite et concrète</label>
    <textarea class="field" id="nx" data-autofocus>${esc(state.next.t)}</textarea>
    <div class="row end"><button type="button" class="btn ghost" data-act="close">Annuler</button><button type="button" class="btn red" data-act="next-save">Enregistrer</button></div>`,

  perso: (s) => {
    const p = find('persos', s.id);
    if (!p) return null;
    const roles = sortO(state.roles);
    const href = safeUrl(p.link);
    return `<div class="sh-label">03 - Bestiaire</div>
    <div class="pgrid">
      <div class="pcol">
        <span class="mat big${p.status === 'ecarte' ? ' is-x' : ''}"><span class="pic"${p.img ? ` data-pic="${p.img}"` : ''}>${p.img ? '' : `<b>${esc((p.name || '?').charAt(0))}</b>`}</span>${p.status === 'ecarte' ? X_MARK : ''}</span>
        <label class="btn ghost sm file">${p.img ? 'Changer l’image' : 'Ajouter une image'}<input type="file" accept="image/*" data-field="perso-img"></label>
      </div>
      <div class="pcol">
        <label class="lab" for="pf-name">Nom du perso</label>
        <input class="field serif" id="pf-name" data-field="perso-f" data-k="name" value="${esc(p.name)}" placeholder="Un nom court" autocomplete="off"${s.isNew ? ' data-autofocus' : ''}>
        <label class="lab" for="pf-title">Titre de l’œuvre</label>
        <input class="field" id="pf-title" data-field="perso-f" data-k="title" value="${esc(p.title)}" autocomplete="off">
        <label class="lab" for="pf-artist">Artiste</label>
        <input class="field" id="pf-artist" data-field="perso-f" data-k="artist" value="${esc(p.artist)}" autocomplete="off">
        <label class="lab" for="pf-link">Lien pour la retrouver</label>
        <div class="linkrow"><input class="field" id="pf-link" type="url" data-field="perso-f" data-k="link" value="${esc(p.link)}" placeholder="https://…" autocomplete="off">${href ? `<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>` : ''}</div>
      </div>
    </div>
    <label class="lab" for="pf-role">Rôle dans le jeu</label>
    <select class="field" id="pf-role" data-field="perso-role">
      <option value="">— Pas encore</option>
      ${roles.map((r) => { const k = keptName(r.id); return `<option value="${r.id}"${p.role === r.id ? ' selected' : ''}>${esc(k && k.t ? `${k.t} (${r.label})` : r.label)}</option>`; }).join('')}
    </select>
    <span class="lab">Statut</span>
    <div class="opts">${STATUSES.map(([v, l]) => `<button type="button" class="opt${p.status === v ? ' on' : ''}" data-act="perso-set" data-k="status" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="two">
      <div><span class="lab">Image HQ récupérée</span><div class="opts"><button type="button" class="opt${p.hq ? ' on' : ''}" data-act="perso-set" data-k="hq" data-v="1">Oui</button><button type="button" class="opt${!p.hq ? ' on' : ''}" data-act="perso-set" data-k="hq" data-v="0">Pas encore</button></div></div>
      <div><span class="lab">Domaine public</span><div class="opts">${DP_CHOICES.map(([v, l]) => `<button type="button" class="opt${p.dp === v ? ' on' : ''}" data-act="perso-set" data-k="dp" data-v="${v}">${l}</button>`).join('')}</div></div>
    </div>
    <label class="lab" for="pf-note">Note</label>
    <textarea class="field" id="pf-note" data-field="perso-f" data-k="note" placeholder="Recadrage, idée de carte, détail à garder…">${esc(p.note)}</textarea>
    <div class="row end"><button type="button" class="lnk danger" data-act="perso-del">Supprimer ce perso</button><button type="button" class="btn red" data-act="close">OK</button></div>`;
  },

  name: (s) => {
    const n = find('names', s.id);
    if (!n) return null;
    const roles = sortO(state.roles);
    const r = n.role ? roleById(n.role) : null;
    return `<div class="sh-label">04 - Banc des noms</div>
    <label class="lab" for="nm-t">Nom</label>
    <input class="field serif" id="nm-t" data-field="name-t" value="${esc(n.t)}" autocomplete="off"${s.isNew ? ' data-autofocus' : ''}>
    <span class="lab">Le poser sur</span>
    <div class="opts">${roles.map((x) => `<button type="button" class="opt${n.role === x.id ? ' on' : ''}" data-act="name-role" data-role="${x.id}">${esc(x.label)}</button>`).join('')}
      <button type="button" class="opt${!n.role ? ' on' : ''}" data-act="name-role" data-role="">Réserve</button></div>
    ${r ? `<div class="row keeprow"><button type="button" class="btn ${n.kept ? 'ghost' : 'blue'}" data-act="name-keep">${n.kept ? 'Ne plus l’entourer' : `L’entourer : je le garde pour ${esc(r.label)}`}</button></div>` : ''}
    <div class="row end"><button type="button" class="lnk danger" data-act="name-del">Supprimer ce nom</button><button type="button" class="btn red" data-act="close">OK</button></div>`;
  },

  role: (s) => {
    const r = find('roles', s.id);
    if (!r) return null;
    return `<div class="sh-label">04 - Banc des noms</div>
    <h3 class="sh-t">Rôle</h3>
    <label class="lab" for="rl-l">Nom du rôle</label>
    <input class="field" id="rl-l" data-field="role-f" data-k="label" value="${esc(r.label)}" autocomplete="off"${s.isNew ? ' data-autofocus' : ''}>
    <label class="lab" for="rl-h">À quoi il sert</label>
    <input class="field" id="rl-h" data-field="role-f" data-k="hint" value="${esc(r.hint)}" autocomplete="off">
    <div class="row">
      <button type="button" class="lnk" data-act="role-move" data-dir="-1">Avancer</button>
      <button type="button" class="lnk" data-act="role-move" data-dir="1">Reculer</button>
    </div>
    <div class="row end"><button type="button" class="lnk danger" data-act="role-del">Supprimer ce rôle</button><button type="button" class="btn red" data-act="close">OK</button></div>`;
  },

  settings: (s) => {
    const c = Sync.cfg;
    const last = c && c.lastOk ? new Date(c.lastOk).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    return `<div class="sh-label">Réglages</div>
    <h3 class="sh-t">Réglages</h3>
    <section class="set">
      <h4>Synchro en ligne</h4>
      ${Sync.enabled() ? `
        <p class="p">Relié au dépôt privé <b>${esc(c.owner)}/${esc(c.repo)}</b>.</p>
        <p class="p small" id="sync-st">${esc(SYNC_LABEL[Sync.status] || '')}${Sync.msg ? ' : ' + esc(Sync.msg) : ''}${last ? ` · dernier envoi réussi le ${esc(last)}` : ''}</p>
        <div class="row"><button type="button" class="btn ghost sm" data-act="sync-now">Synchroniser maintenant</button><button type="button" class="btn ghost sm" data-act="copy-link">Copier le lien de connexion</button></div>
        ${s.showLink ? `<input class="field" readonly value="${esc(Link.make())}" onclick="this.select()">` : ''}
        <p class="p small">Ouvre ce lien sur ton iPhone ou ton iPad : l’appareil se connecte tout seul. Garde-le pour toi, il contient ton jeton.</p>
        <div class="row"><button type="button" class="lnk danger" data-act="disconnect">Déconnecter cet appareil</button></div>` : `
        <p class="p">Ton carnet n’est que sur cet appareil. Colle ton jeton pour le retrouver partout.</p>
        ${connectForm(s)}`}
    </section>
    <section class="set">
      <h4>Projet</h4>
      <label class="lab" for="set-title">Titre</label>
      <input class="field" id="set-title" data-field="title" value="${esc(state.title.t)}" placeholder="Carnet" autocomplete="off">
    </section>
    <section class="set">
      <h4>Sauvegarde</h4>
      <div class="row"><button type="button" class="btn ghost sm" data-act="export">Exporter un fichier</button><label class="btn ghost sm file">Importer un fichier<input type="file" accept="application/json,.json" data-field="import"></label></div>
    </section>
    <section class="set">
      <h4>Cet appareil</h4>
      <button type="button" class="lnk danger" data-act="wipe">Effacer les données de cet appareil</button>
    </section>`;
  },
};

function renderSyncState() {
  const el = $('#syncpill');
  if (el) { el.className = `pill s-${Sync.status}`; el.textContent = SYNC_LABEL[Sync.status] || ''; }
  const st = $('#sync-st');
  if (st) st.textContent = (SYNC_LABEL[Sync.status] || '') + (Sync.msg ? ' : ' + Sync.msg : '');
}

/* ---------- Petit message ---------- */
function toast(msg) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 2600);
}

/* ---------- Actions ---------- */
function moveIn(c, id, dir) {
  const list = sortO(state[c]);
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return false;
  list.forEach((x, k) => { if (x.o !== k + 1) patch(c, x.id, { o: k + 1 }); });
  const a = list[i], b = list[j];
  const oa = a.o;
  patch(c, a.id, { o: b.o }); patch(c, b.id, { o: oa });
  return true;
}
async function doConnect(cfg) {
  const s = ui.sheet || {};
  s.busy = true; s.err = ''; renderSheet();
  const err = await Sync.connect(cfg, async () => (state.fresh || localIsEmpty() ? 'remote' : 'keep'));
  if (err) { if (ui.sheet) { ui.sheet.busy = false; ui.sheet.err = err; renderSheet(); } return false; }
  Link.pin();
  ui.sheet = null; renderSheet(); renderApp();
  toast('Appareil connecté ✓');
  return true;
}

const ACT = {
  close: () => closeSheet(),
  settings: () => openSheet({ type: 'settings' }),
  seance: () => openSheet({ type: 'seance' }),
  'edit-next': () => openSheet({ type: 'next' }),
  'seance-save': () => {
    const d = $('#se-done').value.trim(); const n = $('#se-next').value.trim();
    if (d) addItem('journal', { d: todayStr(), t: d });
    if (n !== state.next.t) setText('next', n);
    commit(); ui.sheet = null; renderSheet();
    toast(d ? 'Séance notée. À la prochaine.' : 'Prochaine action enregistrée.');
  },
  'next-save': () => { setText('next', $('#nx').value.trim()); commit(); ui.sheet = null; renderSheet(); },

  'step-done': (el) => {
    const s = find('steps', el.dataset.id); if (!s) return;
    patch('steps', s.id, { done: !s.done, doneAt: s.done ? 0 : now() });
    commit();
    if (s.done && state.steps.every((x) => x.done)) toast('Tout est coché. Chapeau.');
  },
  'step-open': (el) => { const id = el.dataset.id; if (ui.open.has(id)) ui.open.delete(id); else ui.open.add(id); renderApp(); },
  'sub-done': (el) => {
    const s = find('steps', el.dataset.id); if (!s) return;
    patch('steps', s.id, { subs: s.subs.map((x) => (x.id === el.dataset.sub ? { ...x, done: !x.done } : x)) }); commit();
  },
  'sub-del': (el) => {
    const s = find('steps', el.dataset.id); if (!s) return;
    patch('steps', s.id, { subs: s.subs.filter((x) => x.id !== el.dataset.sub) }); commit();
  },
  'step-move': (el) => { if (moveIn('steps', el.dataset.id, +el.dataset.dir)) commit(); },
  'step-del': (el) => {
    const s = find('steps', el.dataset.id); if (!s) return;
    if (!confirm(`Supprimer l’étape « ${s.t} » ?`)) return;
    ui.open.delete(s.id); removeItem('steps', s.id); commit();
  },

  filter: (el) => { ui.filter = el.dataset.f; renderApp(); },
  perso: (el) => openSheet({ type: 'perso', id: el.dataset.id }),
  'perso-new': () => {
    const p = addItem('persos', { name: '', title: '', artist: '', link: '', img: '', role: '', status: 'candidat', hq: false, dp: '?', note: '' });
    commit(false); openSheet({ type: 'perso', id: p.id, isNew: true });
  },
  'perso-set': (el) => {
    const k = el.dataset.k; let v = el.dataset.v;
    if (k === 'hq') v = v === '1';
    patch('persos', ui.sheet.id, { [k]: v }); commit(false); renderSheet();
  },
  'perso-del': () => {
    const p = find('persos', ui.sheet.id); if (!p) return;
    if (!confirm(`Supprimer « ${p.name || 'ce perso'} » du bestiaire ?`)) return;
    removeItem('persos', p.id); commit(false); ui.sheet = null; renderSheet(); renderApp();
  },

  name: (el) => openSheet({ type: 'name', id: el.dataset.id }),
  'name-role': (el) => { patch('names', ui.sheet.id, { role: el.dataset.role, kept: false }); commit(false); renderSheet(); },
  'name-keep': () => {
    const n = find('names', ui.sheet.id); if (!n || !n.role) return;
    if (n.kept) patch('names', n.id, { kept: false });
    else {
      state.names.filter((x) => x.role === n.role && x.kept && x.id !== n.id).forEach((x) => patch('names', x.id, { kept: false }));
      patch('names', n.id, { kept: true });
    }
    commit(false); closeSheet();
  },
  'name-del': () => {
    const n = find('names', ui.sheet.id); if (!n) return;
    if (n.t.trim() && !confirm(`Supprimer « ${n.t} » ?`)) return;
    removeItem('names', n.id); commit(false); ui.sheet = null; renderSheet(); renderApp();
  },

  role: (el) => openSheet({ type: 'role', id: el.dataset.id }),
  'role-new': () => { const r = addItem('roles', { label: 'Nouveau rôle', hint: '' }); commit(false); openSheet({ type: 'role', id: r.id, isNew: true }); },
  'role-move': (el) => { if (moveIn('roles', ui.sheet.id, +el.dataset.dir)) { commit(false); renderApp(); } },
  'role-del': () => {
    const r = find('roles', ui.sheet.id); if (!r) return;
    if (!confirm(`Supprimer le rôle « ${r.label} » ? Ses noms retournent dans la réserve.`)) return;
    state.names.filter((x) => x.role === r.id).forEach((x) => patch('names', x.id, { role: '', kept: false }));
    state.persos.filter((x) => x.role === r.id).forEach((x) => patch('persos', x.id, { role: '' }));
    removeItem('roles', r.id); commit(false); ui.sheet = null; renderSheet(); renderApp();
  },

  'log-del': (el) => {
    const e = find('journal', el.dataset.id); if (!e) return;
    if (!confirm('Supprimer cette ligne du journal ?')) return;
    removeItem('journal', e.id); commit();
  },
  'log-all': () => { ui.allLog = !ui.allLog; renderApp(); },

  connect: () => {
    const raw = ($('#tk') || {}).value || '';
    if (ui.sheet) ui.sheet.token = raw;
    const cfg = Link.parse(raw);
    if (!cfg) { ui.sheet.err = 'Ce n’est pas un jeton GitHub : il commence par github_pat_.'; renderSheet(); return; }
    if (!/connecter=/.test(raw)) {
      const ow = ($('#ow') || {}).value; const rp = ($('#rp') || {}).value;
      if (ow && ow.trim()) cfg.owner = ow.trim();
      if (rp && rp.trim()) cfg.repo = rp.trim();
    }
    doConnect(cfg);
  },
  'sync-now': async () => { await Sync.refresh(true); await Sync.flush(); toast(Sync.status === 'ok' ? 'À jour ✓' : SYNC_LABEL[Sync.status]); renderSheet(); },
  'copy-link': async () => {
    try { await navigator.clipboard.writeText(Link.make()); toast('Lien copié. Garde-le pour toi.'); } catch (e) { ui.sheet.showLink = true; renderSheet(); }
  },
  disconnect: () => {
    if (!confirm('Déconnecter cet appareil ? Tes données restent ici et dans le dépôt privé.')) return;
    Link.unpin(); Sync.disconnect(); renderSheet(); renderApp();
  },
  export: () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `carnet-${todayStr()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  wipe: () => {
    if (!confirm('Effacer toutes les données de cet appareil ? Ce qui est dans le dépôt privé n’est pas touché.')) return;
    Sync.disconnect();
    try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_DIRTY); } catch (e) { /* rien */ }
    try { indexedDB.deleteDatabase('carnet'); } catch (e) { /* rien */ }
    location.replace(location.pathname);
  },
};

const FORM = {
  'add-step': (f) => { const t = f.elements.t.value.trim(); if (!t) return; addItem('steps', { t, done: false, doneAt: 0, subs: [] }); commit(); refocus('form[data-form="add-step"] input'); },
  'add-sub': (f) => {
    const s = find('steps', f.dataset.id); const t = f.elements.t.value.trim(); if (!t || !s) return;
    patch('steps', s.id, { subs: [...s.subs, { id: uid(), t, done: false }] }); commit();
    refocus(`form[data-form="add-sub"][data-id="${s.id}"] input`);
  },
  'add-name': (f) => { const t = f.elements.t.value.trim(); if (!t) return; addItem('names', { t, role: '', kept: false }); commit(); refocus('form[data-form="add-name"] input'); },
  'add-log': (f) => { const t = f.elements.t.value.trim(); if (!t) return; addItem('journal', { d: todayStr(), t }); commit(); refocus('form[data-form="add-log"] input'); },
};

const saveNotes = debounce((v) => { if (v !== state.notes.t) { setText('notes', v); commit(false); } }, 500);
const FIELD = {
  'step-t': (el) => { const t = el.value.trim(); if (t && find('steps', el.dataset.id)) { patch('steps', el.dataset.id, { t }); commit(); } },
  title: (el) => { setText('title', el.value.trim()); commit(); },
  notes: (el) => { if (el.value !== state.notes.t) { setText('notes', el.value); commit(false); } },
  'perso-role': (el) => { patch('persos', ui.sheet.id, { role: el.value }); commit(false); },
  'perso-img': async (el) => {
    const file = el.files && el.files[0]; if (!file || !ui.sheet) return;
    const id = ui.sheet.id;
    try { const key = await Pics.fromFile(file); patch('persos', id, { img: key }); commit(false); renderSheet(); Sync.pushPics(); } catch (e) { toast('Cette image n’a pas pu être lue'); }
  },
  import: (el) => {
    const file = el.files && el.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = normalize(JSON.parse(String(r.result)));
        if (!confirm('Fusionner ce fichier avec ton carnet ? Rien n’est supprimé, le plus récent gagne.')) return;
        replaceState(mergeStates(state, data)); commit(); toast('Fichier importé ✓');
      } catch (e) { toast('Ce fichier n’est pas une sauvegarde du carnet'); }
    };
    r.readAsText(file);
  },
};
const LIVE = {
  notes: (el) => saveNotes(el.value),
  'perso-f': (el) => { if (!ui.sheet) return; patch('persos', ui.sheet.id, { [el.dataset.k]: el.value }); commit(false); },
  'name-t': (el) => { if (!ui.sheet) return; patch('names', ui.sheet.id, { t: el.value }); commit(false); },
  'role-f': (el) => { if (!ui.sheet) return; patch('roles', ui.sheet.id, { [el.dataset.k]: el.value }); commit(false); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.classList && e.target.classList.contains('sheet-bg') && !(ui.sheet && ui.sheet.type === 'welcome' && !Sync.enabled())) closeSheet(); return; }
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const fn = FORM[f.dataset.form]; if (fn) fn(f);
});
document.addEventListener('change', (e) => { const el = e.target.closest('[data-field]'); if (el && FIELD[el.dataset.field]) FIELD[el.dataset.field](el); });
document.addEventListener('input', (e) => { const el = e.target.closest('[data-field]'); if (el && LIVE[el.dataset.field]) LIVE[el.dataset.field](el); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.sheet) { closeSheet(); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ui.sheet) {
    if (ui.sheet.type === 'seance') ACT['seance-save'](); else if (ui.sheet.type === 'next') ACT['next-save']();
  }
});
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pending && !isTyping()) renderAll(); }, 0));

/* ---------- Démarrage ---------- */
(function boot() {
  let had = false;
  try { const raw = localStorage.getItem(LS_KEY); if (raw) { state = normalize(JSON.parse(raw)); had = true; } } catch (e) { console.warn('Lecture locale impossible', e); }
  if (!state) state = freshState();
  Sync.load();

  const linkCfg = location.hash.includes('connecter=') ? Link.parse(location.hash) : null;
  if (location.hash.includes('connecter=')) history.replaceState(null, '', location.pathname + location.search);

  renderApp();

  /* Filet de sécurité : si le stockage principal a été vidé, on reprend la copie de secours */
  const rescue = had ? Promise.resolve() : IDB.get('state').then((j) => {
    if (!j || localStorage.getItem(LS_KEY)) return;
    try { const s = normalize(JSON.parse(j)); if (!s.fresh) { replaceState(s); toast('Ton carnet a été retrouvé sur cet appareil ✓'); } } catch (e) { /* rien */ }
  }).catch(() => {});

  if (linkCfg && !(Sync.enabled() && Sync.cfg.token === linkCfg.token)) {
    openSheet({ type: 'welcome', busy: true });
    rescue.then(() => doConnect(linkCfg));
  } else if (!had && !Sync.enabled()) {
    rescue.then(() => { if (state.fresh && !ui.sheet) openSheet({ type: 'welcome' }); });
  }
  Link.pin();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  Sync.start();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle);
  window.addEventListener('resize', debounce(fitTitle, 150));

  const wake = () => { if (document.visibilityState === 'visible') Sync.refresh(); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      const a = document.activeElement; if (a && a.blur) a.blur();
      saveLocal(); if (Sync.dirty) Sync.flush();
    } else wake();
  });
  window.addEventListener('focus', wake);
  window.addEventListener('online', () => { if (Sync.dirty) Sync.flush(); else Sync.refresh(); });
  window.addEventListener('pagehide', () => saveLocal());
  setInterval(() => {
    if (document.visibilityState !== 'visible' || !Sync.enabled() || Sync.dirty || isTyping() || ui.sheet) return;
    Sync.refresh();
  }, 30 * 1000);
})();
