// Question editor. Edits stay in this browser as a draft until "Publish", which commits scenarios.json to GitHub.
import { CATEGORIES, HEAT, cleanScenarios } from './logic.js';
import { esc } from './art.js';

const REPO = 'matthewakram/red-flag-or-nah', FILE = 'scenarios.json', API = 'https://api.github.com/repos/' + REPO;
const $ = q => document.querySelector(q), store = localStorage;
const read = (k, d) => { try { return JSON.parse(store.getItem(k)) ?? d; } catch { return d; } };
let base = [], draft = [], filter = '', cat = '', editing = null, busy = false, setup = false;
let fresh = { text: '', cat: 'dating', heat: 2 };
const same = (a, b) => a.text === b.text && a.cat === b.cat && a.heat === b.heat;
const added = () => draft.filter(d => !base.some(b => same(b, d))), removed = () => base.filter(b => !draft.some(d => same(b, d)));
const save = () => (added().length || removed().length ? store.setItem('rf_draft', JSON.stringify({ add: added(), del: removed() })) : store.removeItem('rf_draft'));
const apply = (list, ch) => [...ch.add.filter(a => !list.some(l => same(l, a))), ...list.filter(l => !ch.del.some(d => same(d, l)))];
const dump = l => '[\n' + l.map(s => '  ' + JSON.stringify({ text: s.text, cat: s.cat, heat: s.heat })).join(',\n') + '\n]\n';

async function gh(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + store.getItem('rf_token') } });
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'GitHub rejected that key. It may have expired.' : r.status === 403 || r.status === 404 ? "That key can't edit this game. Check it has Contents: Read and write on red-flag-or-nah." : `GitHub said no (${r.status}). Try again.`), { status: r.status });
  return r.json();
}
const latest = async () => { const f = await gh(`/contents/${FILE}?ref=main`); return { sha: f.sha, list: cleanScenarios(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g, '')), c => c.charCodeAt(0))))) }; };

async function load() {
  try { base = store.getItem('rf_token') ? (await latest()).list : null; } catch (e) { toast(e.message); base = null; }
  if (!base) base = cleanScenarios(await (await fetch(FILE + '?t=' + Date.now(), { cache: 'no-store' })).json());
  draft = apply(base, read('rf_draft', { add: [], del: [] }));
  page();
}
async function publish() {
  if (!store.getItem('rf_token')) { setup = true; page(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  busy = true; bar();
  const ch = { add: added(), del: removed() };
  try {
    for (let attempt = 0; ; attempt++) {
      // Re-apply our changes to whatever is live now, so two people editing never erase each other.
      const now = await latest(), next = apply(now.list, ch);
      try {
        await gh('/contents/' + FILE, { method: 'PUT', body: JSON.stringify({ message: `Questions: ${ch.add.length} added, ${ch.del.length} removed`, sha: now.sha, branch: 'main', content: btoa(Array.from(new TextEncoder().encode(dump(next)), c => String.fromCharCode(c)).join('')) }) });
        base = next; draft = [...next]; break;
      } catch (e) { if (e.status !== 409 || attempt > 1) throw e; }
    }
    save(); toast('Published. New games get it in about a minute.');
  } catch (e) { toast(e.message); if (e.status) setup = true; }
  busy = false; page();
}

const fields = s => `<textarea data-f="text" maxlength="180" aria-label="Scenario" placeholder="They still share a Netflix account with their ex…">${esc(s.text)}</textarea>
  <div class="meta"><select data-f="cat" aria-label="Category">${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}" ${k === s.cat ? 'selected' : ''}>${v}</option>`).join('')}</select>
  <div class="seg" role="group" aria-label="Heat">${[1, 2, 3].map(h => `<button type="button" data-h="${h}" aria-pressed="${h === s.heat}">${HEAT[h]}</button>`).join('')}</div></div>`;

function page() {
  $('#app').innerHTML = `<section><div class="top"><a class="link" href="./">Back to the game</a><button class="link" id="key">${store.getItem('rf_token') ? 'Change key' : 'Set up publishing'}</button></div>
    <h1>The questions</h1>
    ${setup ? `<form class="card panel" id="tok"><h3>Set up publishing, once</h3><ol class="steps">
      <li><a target="_blank" rel="noopener" href="https://github.com/settings/personal-access-tokens/new?name=Red+Flag+questions&description=Edit+questions+in+Red+Flag+or+Nah&expires_in=365&contents=write">Create a key on GitHub</a>. Contents permission is already filled in.</li>
      <li>Under Repository access, choose Only select repositories, then red-flag-or-nah.</li><li>Generate it and paste it here. It stays on this device.</li></ol>
      <input class="tok" type="password" autocomplete="off" placeholder="github_pat_…" aria-label="GitHub key"><div class="two"><button type="button" class="btn del" id="notok">Not now</button><button class="btn ink">Save key</button></div></form>` : ''}
    <form class="card panel" id="add">${fields(fresh)}<button class="btn ink">Add question</button></form>
    <input class="search" type="search" placeholder="Search questions" aria-label="Search questions" value="${esc(filter)}">
    <div class="meta"><span class="count"></span><select id="cat" aria-label="Show category"><option value="">All categories</option>${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}" ${k === cat ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <ul class="qs"></ul></section><div class="dock"><button class="btn big" id="pub"></button></div>`;
  bind($('#add'), fresh);
  $('#add').onsubmit = e => { e.preventDefault(); const t = fresh.text.trim(); if (!t) return $('#add textarea').focus();
    if (draft.some(d => d.text === t)) return toast('That one is already in there.');
    draft.unshift({ ...fresh, text: t }); fresh = { ...fresh, text: '' }; save(); page(); toast('Added. Publish when you are done.'); };
  $('.search').oninput = e => { filter = e.target.value; rows(); };
  $('#cat').onchange = e => { cat = e.target.value; rows(); };
  $('#key').onclick = () => { setup = !setup; page(); };
  if (setup) { $('#notok').onclick = () => { setup = false; page(); };
    $('#tok').onsubmit = async e => { e.preventDefault(); const t = $('.tok').value.trim(); if (!t) return; const old = store.getItem('rf_token'); store.setItem('rf_token', t);
      try { const r = await gh(''); if (!r.permissions?.push) throw new Error("That key can't edit this game. Check it has Contents: Read and write."); setup = false; toast('Key saved.'); page(); }
      catch (x) { old ? store.setItem('rf_token', old) : store.removeItem('rf_token'); toast(x.message); } }; }
  $('#pub').onclick = publish; rows(); bar();
}
function bind(root, obj) {
  root.querySelector('textarea').oninput = e => { obj.text = e.target.value; };
  root.querySelector('select').onchange = e => { obj.cat = e.target.value; };
  root.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { obj.heat = +b.dataset.h; root.querySelectorAll('[data-h]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
}
function rows() {
  const f = filter.toLowerCase(), l = draft.filter(d => (!cat || d.cat === cat) && d.text.toLowerCase().includes(f)), nw = new Set(added());
  $('.count').textContent = l.length === draft.length ? `${l.length} questions` : `${l.length} of ${draft.length} questions`;
  $('.qs').innerHTML = l.map(d => { const i = draft.indexOf(d); return editing === d ? `<li class="card panel" data-edit="${i}">${fields(d)}<div class="two"><button class="btn del">Delete</button><button class="btn ink">Done</button></div></li>`
    : `<li class="${nw.has(d) ? 'new' : ''}"><button data-i="${i}">${esc(d.text)}<small>${CATEGORIES[d.cat]}, ${HEAT[d.heat].toLowerCase()}${nw.has(d) ? ', not published yet' : ''}</small></button></li>`; }).join('') || '<li>Nothing matches. Try another search.</li>';
  document.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { editing = draft[b.dataset.i]; rows(); });
  const e = $('[data-edit]'); if (!e) return;
  const i = +e.dataset.edit, tmp = { ...draft[i] }; bind(e, tmp);
  e.querySelector('.ink').onclick = () => { const t = tmp.text.trim(); if (!t) return toast('A question needs some words.'); if (draft.some((d, k) => k !== i && d.text === t)) return toast('That one is already in there.'); draft[i] = { ...tmp, text: t }; editing = null; save(); rows(); bar(); };
  e.querySelector('.del').onclick = () => { const [gone] = draft.splice(i, 1); editing = null; save(); rows(); bar(); toast('Deleted.', 'Undo', () => { draft.splice(i, 0, gone); save(); rows(); bar(); }); };
}
function bar() {
  const n = new Set([...added(), ...removed()].map(s => s.text)).size, b = $('#pub');
  $('.dock').hidden = !n && !busy; b.disabled = busy; b.textContent = busy ? 'Publishing…' : `Publish ${n} change${n === 1 ? '' : 's'}`;
}
function toast(msg, action, fn) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) { const b = document.createElement('button'); b.className = 'link'; b.style.cssText = 'pointer-events:auto;min-height:32px'; b.textContent = action; b.onclick = () => { fn(); t.remove(); }; t.append(b); }
  $('#toasts').replaceChildren(t); setTimeout(() => t.remove(), action ? 6000 : 3800);
}
load().catch(() => { $('#app').innerHTML = "<section><h1>Couldn't load the questions</h1><p>Check your connection and reload.</p></section>"; });
