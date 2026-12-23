import { Engine, ROUND_OPTIONS } from './engine.js';
import { rid } from './net.js';
import { flag, mark, face, randomFace, esc } from './art.js';
import { HEAT, CATEGORIES, hash, scenarioId, standings, agreePct, verdict, awards } from './logic.js';

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const app = $('#app'), store = localStorage;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const buzz = p => navigator.vibrate?.(p);

const me = { pid: store.getItem('rf_pid') || rid(10), n: store.getItem('rf_name') || '', a: store.getItem('rf_face') || randomFace() };
store.setItem('rf_pid', me.pid); store.setItem('rf_face', me.a);
const room = (new URLSearchParams(location.search).get('room') || 'main').replace(/[^a-z0-9-]/gi, '').slice(0, 24) || 'main';

const G = new Engine({
  room, me, onEvent, onChange: tick => render(tick),
  loadScenarios: () => fetch('scenarios.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json()),
});
window.__game = G; // handy in the console, used by the browser test

// One tab per browser: a second tab quietly takes over.
if ('BroadcastChannel' in window) {
  const ch = new BroadcastChannel('rf_tab_' + room); ch.postMessage(1);
  ch.onmessage = () => { G.stop(); show('gone', 'moved'); };
}

// ---------- rendering ----------
// A screen is built once by mount(); update() then patches only what changed, so animations never restart.
let editing = false, current = '', screen = null, timers = [];
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
/** innerHTML, but only when it differs. */
function put(sel, html) { const el = typeof sel === 'string' ? $(sel, app) : sel; if (el && el._h !== html) { el._h = html; el.innerHTML = html; } return el; }
const THEME = { join: '#E5231B', lobby: '#E5231B', vote: '#FFC4DA', reveal: '#1D0A10', awards: '#067A47', gone: '#1D0A10' };

function render(isTick) {
  if (G.stopped) return;
  const s = G.state;
  if (!me.n || !G.joined || editing) show('join', 'join');
  else if (!s || s.phase === 'lobby') show('lobby', 'lobby');
  else show(s.phase, s.key);
  screen?.update?.(isTick);
}
function show(name, key) {
  const id = name + key; if (current === id) return;
  const first = !current, prev = document.body.dataset.screen; current = id;
  const swap = () => {
    if (current !== id) return;
    timers.forEach(clearTimeout); timers = [];
    document.body.dataset.screen = name; $('meta[name=theme-color]').content = THEME[name];
    app.innerHTML = ''; scrollTo(0, 0); screen = SCREENS[name](); screen.update?.();
  };
  if (first) return swap();
  screen = null;
  const w = $('#wipe'); w.style.setProperty('--to', THEME[name] === THEME[prev] ? '#1D0A10' : THEME[name]);
  w.classList.remove('go'); void w.offsetWidth; w.classList.add('go');
  setTimeout(swap, 330);
}
/** Shrinks the scenario until it fits the space the controls leave, whatever the phone. */
function fit() {
  const box = $('.scenario'); if (!box) return;
  const p = $('p', box), label = $('small', box); p.style.fontSize = '';
  let size = parseFloat(getComputedStyle(p).fontSize);
  while (size > 15 && p.offsetHeight + label.offsetHeight + 10 > box.clientHeight) p.style.fontSize = --size + 'px';
}
addEventListener('resize', fit); document.fonts?.ready.then(fit);
const secs = () => (G.deadline == null ? null : Math.max(0, Math.ceil((G.deadline - Date.now()) / 1000)));
const names = pids => pids.map(p => (p === me.pid ? 'you' : esc(G.who(p).n)));
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));
const offline = () => (G.online ? '' : '<div class="offline">Connecting…</div>');
const logo = small => `<h1 class="logo ${small ? 'small' : ''}"><span class="l1">Red flag${flag('logo-flag')}</span><span class="l2">or nah?</span></h1>`;

function share(text = "Red Flag or Nah? Get in here, I need to know who I can't trust.") {
  const url = location.origin + location.pathname + (room === 'main' ? '' : '?room=' + room);
  if (navigator.share) navigator.share({ text, url }).catch(() => {});
  else navigator.clipboard.writeText(text + ' ' + url).then(() => toast('Copied. Now paste it at someone.'), () => toast(url));
}

const SCREENS = {
  join() {
    app.innerHTML = `<section class="join">
      <div class="net"></div>${logo()}
      <p class="pitch">Judge the scenario. Guess what your friends will say. Find out who can't be trusted.</p>
      <form class="card">
        <button type="button" class="reroll" aria-label="Change your face">${face(me.a)}<span>Change face</span></button>
        <label for="nm">Your name</label>
        <input id="nm" maxlength="14" autocomplete="nickname" autocapitalize="words" enterkeyhint="go" placeholder="What do they call you?" value="${esc(me.n)}">
        <button class="btn ink big">Get in</button>
      </form><p class="live"></p></section>`;
    $('.reroll').onclick = () => { me.a = randomFace(); store.setItem('rf_face', me.a); $('.reroll .face').outerHTML = face(me.a, 'pop'); buzz(8); };
    $('form').onsubmit = e => {
      e.preventDefault();
      const n = $('#nm').value.trim().replace(/\s+/g, ' ');
      if (!n) { $('#nm').focus(); $('.card').classList.remove('shake'); void app.offsetWidth; $('.card').classList.add('shake'); return; }
      me.n = n; store.setItem('rf_name', n); editing = false; G.join(me); wake();
    };
    return { update() {
      put('.net', offline());
      const o = G.players().filter(p => p.pid !== me.pid);
      put('.live', o.length ? `<span class="stack">${o.slice(0, 5).map(p => face(p.a)).join('')}</span>${plural(o.length, 'person').replace('persons', 'people')} in there right now` : '');
    } };
  },

  lobby() {
    app.innerHTML = `<section class="lobby"><div class="net"></div>${logo(true)}
      <div class="head"><h2></h2><button class="link" data-act="share">Invite people</button></div>
      <ul class="people"></ul>
      <div class="opts card">
        <div class="opt"><span id="o1">Rounds</span><div class="seg" role="group" aria-labelledby="o1">${ROUND_OPTIONS.map(n => `<button data-rounds="${n}">${n}</button>`).join('')}</div></div>
        <div class="opt"><span id="o2">Heat</span><div class="seg" role="group" aria-labelledby="o2">${[1, 2, 3].map(h => `<button data-heat="${h}">${HEAT[h]}</button>`).join('')}</div></div>
      </div>
      <details><summary>How it works</summary><ol><li>Everyone gets the same scenario. Vote red flag or green flag.</li><li>Pick one person and guess how they voted. Get it right for a point.</li><li>Rather not say? Skip. It counts as your vote, but nobody scores off it.</li><li>All votes are revealed at once. Defend yourself.</li></ol></details>
      <a class="link quiet" href="editor.html">Edit the questions</a>
      </section><div class="dock"><button class="btn big" data-act="ready"></button></div>`;
    return { update() {
      put('.net', offline());
      const ps = G.players(), o = G.state?.opts || { rounds: 8, heat: 3 }, rdy = p => (p.pid === me.pid ? G.amReady : G.state && p.rdy === G.state.key);
      put('.head h2', ps.length > 1 ? `${ps.length} suspects here` : 'Just you so far');
      put('.people', ps.map(p => `<li class="${rdy(p) ? 'ready' : ''} ${p.v ? '' : 'away'}"><button ${p.pid === me.pid ? 'data-act="rename"' : `data-poke="${esc(p.pid)}"`}>${face(p.a)}<b>${esc(p.n)}</b><small>${p.pid === me.pid ? (rdy(p) ? 'You, ready' : 'Tap to edit') : rdy(p) ? 'Ready' : p.v ? 'Not ready' : 'Away'}</small></button></li>`).join('')
        + (ps.length < 2 ? '<li class="empty"><button data-act="share"><i>+</i><b>Invite someone</b><small>It takes two</small></button></li>' : ''));
      $$('[data-rounds]').forEach(b => b.setAttribute('aria-pressed', b.dataset.rounds == o.rounds));
      $$('[data-heat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.heat == o.heat));
      const n = secs(), b = $('[data-act=ready]'), wait = ps.filter(p => !rdy(p)).length;
      b.classList.toggle('on', G.amReady); b.disabled = !G.state;
      put(b, !G.state ? 'Setting up…' : n != null && G.state.ready.length > 1 ? (G.amReady ? `Starting in ${n}` : `I'm ready <small>starting in ${n}</small>`)
        : !G.amReady ? "I'm ready" : ps.length < 2 ? 'Ready. Waiting for a second person' : `Ready. Waiting for ${wait} more`);
    } };
  },

  vote() {
    const s = G.state, q = s.scenario;
    let v = null, i = 1, step = 0, t = null, g = null;
    remember(q);
    app.innerHTML = `<section class="vote"><div class="net"></div>
      <header><b>Round ${s.round} <span>of ${s.total}</span></b><span class="clock"></span></header>
      <ul class="dots" aria-label="Who has answered"></ul>
      <article class="scenario ${q.text.length > 125 ? 'long' : q.text.length < 65 ? 'short' : ''}"><small>${CATEGORIES[q.cat] || ''}</small><p>${esc(q.text)}</p></article>
      <div class="act"></div></section>`;
    const RED = ['Red flag', 'Big red flag', 'Run', 'Block them', 'Call the police'], GREEN = ['Green flag', 'Totally fine', 'Honestly iconic', 'Marry them', 'Build a statue'];
    const act = $('.act');
    const pips = n => `<span class="pips">${[1, 2, 3, 4, 5].map(k => `<i class="${k <= n ? 'f' : ''}"></i>`).join('')}</span>`;
    function drawVote() {
      act.className = 'act step0'; act._h = '';
      act.innerHTML = `<div class="tiles"><button class="tile red" data-v="r">${flag()}<b></b><span></span></button><button class="tile green" data-v="g">${flag()}<b></b><span></span></button></div><button class="btn ink big next">Next: read someone's mind</button><button class="link skip">Skip this one</button>`;
      $('.skip', act).onclick = () => { buzz(15); G.lock({ v: 's', i: 1, t: null, g: null }); };
      $$('.tile', act).forEach(b => b.onclick = () => {
        if (v === b.dataset.v) i = Math.min(5, i + 1); else { v = b.dataset.v; i = 1; }
        buzz(10 + i * 8); paint(); const f = $('.flag', b); f.classList.remove('slam'); void b.offsetWidth; f.classList.add('slam');
      });
      $('.next', act).onclick = () => { step = 1; drawGuess(); };
      paint(); fit();
    }
    function paint() {
      $$('.tile', act).forEach(b => {
        const on = b.dataset.v === v, L = b.dataset.v === 'r' ? RED : GREEN;
        b.classList.toggle('on', on); b.classList.toggle('off', !!v && !on); b.setAttribute('aria-pressed', on); b.style.setProperty('--i', on ? i : 1);
        $('b', b).textContent = L[on ? i - 1 : 0]; $('span', b).innerHTML = on ? pips(i) + `<em>${i < 5 ? 'Tap again to mean it more' : 'Maximum conviction'}</em>` : '';
      });
      const nx = $('.next', act); nx.disabled = !v; nx.textContent = v ? "Next: read someone's mind" : 'Pick a flag';
    }
    function drawGuess() {
      act.className = 'act step1'; act._h = '';
      act.innerHTML = `<div class="ghead"><button class="link" data-back>Back</button><h2></h2></div><div class="picker"></div>
        <div class="tiles mini"><button class="tile red" data-g="r">${flag()}<b>Red flag</b></button><button class="tile green" data-g="g">${flag()}<b>Green flag</b></button></div>
        <button class="btn ink big lock">Lock it in</button>`;
      $('[data-back]', act).onclick = () => { step = 0; drawVote(); };
      $$('[data-g]', act).forEach(b => b.onclick = () => { g = b.dataset.g; buzz(12); guess(); });
      $('.lock', act).onclick = () => { buzz([15, 40, 30]); G.lock({ v, i, t, g: t ? g : null }); };
      guess(); fit();
    }
    function guess() {
      const o = G.players().filter(p => p.pid !== me.pid);
      if (o.length === 1) t = o[0].pid; else if (t && !o.some(p => p.pid === t)) t = null;
      put($('.picker', act), o.map(p => `<button data-t="${esc(p.pid)}" aria-pressed="${p.pid === t}">${face(p.a)}<b>${esc(p.n)}</b></button>`).join('') || '<p>Everyone wandered off. Lock in your vote anyway.</p>');
      $$('[data-t]', act).forEach(b => b.onclick = () => { t = b.dataset.t; buzz(8); guess(); });
      put($('.ghead h2', act), t ? `What did ${esc(G.who(t).n)} say?` : 'Whose mind can you read?');
      $$('[data-g]', act).forEach(b => { b.disabled = !t; b.classList.toggle('on', b.dataset.g === g && !!t); b.classList.toggle('off', !!g && !!t && b.dataset.g !== g); b.setAttribute('aria-pressed', b.dataset.g === g); });
      const L = $('.lock', act); L.disabled = !!o.length && !(t && g); L.textContent = !o.length || (t && g) ? 'Lock it in' : t ? 'Make your guess' : 'Pick a person';
    }
    function drawLocked() {
      act.className = 'act step2'; const m = G.mine?.key === s.key ? G.mine : null;
      act.innerHTML = `<div class="sealed">${m && m.v !== 's' ? `<div class="mine"><span>${flag(m.v === 'r' ? 'is-red' : 'is-green')}<small>Your vote</small></span>${m.t ? `<span>${face(G.who(m.t).a)}${mark(m.g)}<small>Your guess</small></span>` : ''}</div>` : ''}<h2>${m?.v === 's' ? 'Skipped' : 'Locked in'}</h2><p class="wait"></p></div>`; fit();
    }
    drawVote();
    return { update(isTick) {
      put('.net', offline());
      const st = G.state, ps = G.players(), done = new Set(st.answered); if (G.locked) done.add(me.pid);
      put('.dots', ps.map(p => `<li class="${done.has(p.pid) ? 'done' : ''}"><button data-poke="${esc(p.pid)}" aria-label="${esc(p.n)}: ${done.has(p.pid) ? 'answered' : 'still thinking'}">${face(p.a)}</button></li>`).join(''));
      const n = secs(); put('.clock', n != null && st.kind === 'most' ? `${n}s left` : `${ps.filter(p => done.has(p.pid)).length}/${ps.length} in`); $('.clock').classList.toggle('hot', n != null && n <= 10 && st.kind === 'most');
      if (G.locked && step !== 2) { step = 2; drawLocked(); }
      if (step === 1 && !isTick) guess();
      if (step === 2) { const w = ps.filter(p => !done.has(p.pid)); put('.wait', w.length ? `Waiting for ${w.length > 3 ? plural(w.length, 'slow judge') : list(names(w.map(p => p.pid)))}.<br><small>Tap a face up top to hurry them along.</small>` : 'Everyone is in. Here we go.'); }
    } };
  },

  reveal() {
    const s = G.state, A = s.result, skipped = Object.keys(A).filter(i => A[i].v === 's'), ids = Object.keys(A).filter(i => A[i].v !== 's').sort((a, b) => hash(a + s.key) - hash(b + s.key));
    const cnt = { r: 0, g: 0 }, total = { r: ids.filter(i => A[i].v === 'r').length }; total.g = ids.length - total.r;
    const guesses = ids.filter(i => A[i].t && A[A[i].t]);
    app.innerHTML = `<section class="reveal"><div class="net"></div><p class="recap">${esc(s.scenario.text)}</p>
      <div class="tug"><div class="side red"><b>0</b><ul></ul></div><div class="side green"><b>0</b><ul></ul></div></div>
      <h2 class="verdict" aria-live="polite">The votes are in…</h2>
      ${skipped.length ? `<p class="skips" hidden><span class="stack">${skipped.map(i => face(G.who(i).a)).join('')}</span>${list(names(skipped)).replace(/^you/, 'You')} skipped</p>` : ''}
      <div class="minds" hidden><h3>Who read who?</h3><ul>${guesses.map(i => { const a = A[i], ok = A[a.t].v === a.g, sk = A[a.t].v === 's'; return `<li class="${ok ? 'ok' : 'no'}">${face(G.who(i).a)}<p><b>${i === me.pid ? 'You' : esc(G.who(i).n)}</b> guessed ${a.t === me.pid ? 'you' : esc(G.who(a.t).n)} said ${a.g === 'r' ? 'red' : 'green'} ${mark(a.g)}</p><strong>${sk ? 'Skipped' : ok ? '+1' : 'Nope'}</strong></li>`; }).join('') || '<li><p>Nobody guessed. Cowards.</p></li>'}</ul></div>
      <div class="scores" hidden><h3><span>Scoreboard</span><span>Agrees</span><span>Points</span></h3><ol>${board(s.stats)}</ol></div>
      </section><div class="dock"><div class="reacts" aria-label="React">${['💀', '😭', '🤨', '👏', '🫵', '🚩'].map(e => `<button data-react="${e}">${e}</button>`).join('')}</div><button class="btn big" data-act="ready"></button></div>`;
    const sides = { r: $('.side.red'), g: $('.side.green') }, gap = Math.min(620, 3600 / ids.length); let T = 900;
    for (const id of ids) {
      later(() => {
        const a = A[id], w = G.who(id), el = sides[a.v]; cnt[a.v]++;
        $('ul', el).insertAdjacentHTML('beforeend', `<li>${face(w.a)}<b>${id === me.pid ? 'You' : esc(w.n)}</b><span>${mark(a.v).repeat(a.i)}</span></li>`);
        $('b', el).textContent = cnt[a.v]; el.style.flexGrow = 1 + cnt[a.v] * 1.2; el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); buzz(12);
      }, T); T += gap;
    }
    later(() => {
      for (const k of ['r', 'g']) sides[k].classList.toggle('gone', !total[k]);
      const h = $('.verdict'); h.textContent = verdict(A, i => G.who(i).n, s.key); h.classList.add('stamp'); if (skipped.length) $('.skips').hidden = false; buzz([20, 50, 40]);
    }, T += 350);
    later(() => { $('.minds').hidden = false; $$('.minds li').forEach((l, k) => l.style.setProperty('--d', k * 140 + 'ms')); if (A[me.pid]?.t && A[A[me.pid].t]?.v === A[me.pid].g) buzz([10, 40, 10, 40, 60]); }, T += 900);
    later(() => { $('.scores').hidden = false; if (scrollY < 10) { const h = $('.verdict').getBoundingClientRect().top + scrollY - 20; if (app.offsetHeight > innerHeight) scrollTo({ top: h, behavior: 'smooth' }); } }, T += 500 + guesses.length * 140);
    const open = Date.now() + T - 700, last = s.round >= s.total;
    return { update() {
      put('.net', offline());
      const b = $('.dock [data-act=ready]'), n = secs(), st = G.state, wait = G.players().length - st.ready.length;
      $('.dock').classList.toggle('up', Date.now() > open);
      b.classList.toggle('on', G.amReady);
      put(b, G.amReady ? (n != null && st.kind === 'most' ? `Moving on in ${n}` : wait > 0 ? `Waiting for ${wait} more` : 'Here we go') : (last ? 'See the awards' : 'Next scenario') + (n != null ? ` <small>${n}</small>` : ''));
    } };
  },

  awards() {
    const s = G.state, aw = awards(s.stats, s.pairs), nm = p => (p === me.pid ? 'You' : esc(G.who(p).n)), w = p => s.stats[p] || G.who(p);
    app.innerHTML = `<section class="awards"><div class="net"></div><h1>The verdict on all of you</h1>
      <ul class="medals">${aw.map((a, k) => `<li class="aw-${a.id}" style="--d:${300 + k * 420}ms"><div class="stack">${a.who.slice(0, 3).map(p => face(w(p).a)).join('')}</div><div><h2>${a.title}</h2><b>${a.who.length > 3 ? a.who.slice(0, 2).map(nm).join(', ') + ` and ${a.who.length - 2} more` : list(a.who.map(nm))}</b><p>${a.why}</p></div></li>`).join('')}</ul>
      <div class="scores"><h3><span>Final scores</span><span>Agrees</span><span>Points</span></h3><ol>${board(s.stats)}</ol></div>
      <div class="row"><button class="link" data-act="brag">Share results</button><button class="link" data-act="lobby">Back to lobby</button></div>
      </section><div class="dock up"><button class="btn big" data-act="ready"></button></div>`;
    screenBrag = () => share('Red Flag or Nah? results:\n' + aw.map(a => `${a.title}: ${a.who.map(p => w(p).n).join(' & ')}`).join('\n'));
    rain();
    return { update() {
      put('.net', offline());
      const b = $('.dock [data-act=ready]'), n = secs(), st = G.state, ps = G.players();
      b.classList.toggle('on', G.amReady);
      put(b, n != null && st.ready.length > 1 ? `Starting in ${n}` : G.amReady ? (ps.length < 2 ? 'Waiting for a second person' : `Waiting for ${ps.length - st.ready.length} more`) : 'Play again');
    } };
  },

  gone() {
    app.innerHTML = `<section class="gone">${flag('is-red')}<h1>You opened the game somewhere else</h1><p>It's running in another tab now.</p><button class="btn big pink" onclick="location.reload()">Play here instead</button></section>`;
    return {};
  },
};
let screenBrag = null;
const board = stats => { let rank = 0, last = null; return standings(stats).map((p, i) => { if (p.pts !== last) { rank = i + 1; last = p.pts; } const pc = agreePct(p); return `<li class="${p.pid === me.pid ? 'me' : ''}"><i>${rank}</i>${face(p.a)}<b>${esc(p.n)}</b><span>${pc == null ? '–' : pc + '%'}</span><strong>${p.pts}</strong></li>`; }).join(''); };

function remember(q) {
  let l = []; try { l = JSON.parse(store.getItem('rf_seen')) || []; } catch { /* fresh */ }
  const id = scenarioId(q); store.setItem('rf_seen', JSON.stringify([...l.filter(x => x !== id), id].slice(-600)));
}

// ---------- input ----------
let lastPoke = 0, lastReact = 0;
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.rounds) G.emit('opt', { rounds: +d.rounds });
  if (d.heat) G.emit('opt', { heat: +d.heat });
  if (d.react && Date.now() - lastReact > 180) { lastReact = Date.now(); G.emit('react', { e: d.react }); }
  if (d.poke && d.poke !== me.pid && Date.now() - lastPoke > 1500) { lastPoke = Date.now(); G.emit('poke', { to: d.poke }); toast(`You poked ${esc(G.who(d.poke).n)}`, G.who(d.poke).a); }
  if (d.act === 'share') share();
  if (d.act === 'brag') screenBrag?.();
  if (d.act === 'lobby') G.emit('lobby');
  if (d.act === 'ready') { buzz(15); wake(); G.setReady(!G.amReady); }
  if (d.act === 'rename') { G.setReady(false); editing = true; render(); }
});

// ---------- toasts, reactions, confetti ----------
function toast(html, a) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = (a ? face(a) : '') + `<span>${html}</span>`;
  const box = $('#toasts'); box.append(t); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => t.classList.add('bye'), 2400); setTimeout(() => t.remove(), 2700);
}
const POKES = ['is judging your slowness', 'would like you to hurry up', 'says it is not that deep', 'is staring at you'];
function onEvent(e) {
  const w = G.who(e.from), n = esc(w.n);
  if (e.k === 'joined') toast(`<b>${n}</b> walked in`, w.a);
  if (e.k === 'left') toast(`<b>${esc(e.n)}</b> left. Noted.`, e.a);
  if (e.k === 'poke' && e.to === me.pid) { toast(`<b>${n}</b> ${POKES[Math.floor(Math.random() * POKES.length)]}`, w.a); buzz([60, 40, 60]); app.classList.remove('shake'); void app.offsetWidth; app.classList.add('shake'); }
  if (e.k === 'react' && G.joined && ['💀', '😭', '🤨', '👏', '🫵', '🚩'].includes(e.e) && $('#floaters').children.length < 40) {
    const f = document.createElement('div'); f.className = 'floater'; f.style.left = 6 + Math.random() * 76 + '%'; f.style.setProperty('--r', Math.random() * 50 - 25 + 'deg');
    f.innerHTML = `<i>${e.e}</i><span>${e.from === me.pid ? 'You' : n}</span>`; $('#floaters').append(f); setTimeout(() => f.remove(), 2400);
  }
}
function rain() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $('#floaters').insertAdjacentHTML('beforeend', Array.from({ length: 26 }, () => `<div class="drop" style="left:${Math.random() * 100}%;--s:${16 + Math.random() * 22}px;--t:${2.4 + Math.random() * 2.4}s;--w:${Math.random() * 1.6}s;--r:${Math.random() * 720 - 360}deg">${mark(Math.random() < .5 ? 'r' : 'g')}</div>`).join(''));
  setTimeout(() => $$('.drop').forEach(d => d.remove()), 7000);
}

// Keep the screen on while people argue.
let lockObj = null;
async function wake() { try { if (!lockObj || lockObj.released) lockObj = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && G.joined) wake(); });

if (me.n) G.joined = true;
render();
