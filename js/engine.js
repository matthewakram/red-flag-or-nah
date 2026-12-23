// The shared game. One player's device is the referee ("host"): it owns the state, everyone else mirrors it.
// If the host leaves, sleeps or crashes, another device takes over with a higher `term` and play continues.
//
// Players never send one-off "ready"/"vote" actions. Their current intent rides along in every presence
// heartbeat instead, so nothing is lost when a packet drops or the host changes mid-round.
import { Net, Sealer, rid } from './net.js';
import { chooseScenario, scenarioId, scoreRound, newStats, cleanScenarios } from './logic.js';

const HEARTBEAT = 2500, GONE = 9000, HOST_BEAT = 2000, HOST_LOST = 6000, STALE = 60000;
export const ROUND_OPTIONS = [5, 8, 12];
const s = sec => sec * 1000;

export class Engine {
  constructor({ room, me, loadScenarios, onChange, onEvent }) {
    Object.assign(this, { me, loadScenarios, onChange, onEvent });
    this.sid = rid(); this.joinedAt = Date.now(); this.joined = false;
    this.peers = new Map(); this.state = null; this.isHost = false; this.maxTerm = 0;
    this.answers = new Map(); this.pool = []; this.deadline = null; this.rdy = ''; this.mine = null;
    this.hostSeen = Date.now() - 2500; this.lastTick = Date.now(); this.lastBeat = 0; this.lastPub = 0; this.quietUntil = Date.now() + 4000;
    try { this.mine = JSON.parse(sessionStorage.getItem('rf_answer')); } catch { /* none */ }
    this.boot(room);
  }
  async boot(room) {
    this.sealer = await Sealer.create();
    this.net = new Net(room, { pid: this.me.pid, sid: this.sid, bye: 1 }, (k, d, r) => this.receive(k, d, r), () => { this.beat(); this.onChange(); });
    this.timer = setInterval(() => this.tick(), 500);
    document.addEventListener('visibilitychange', () => { this.beat(); if (document.hidden) this.handOff(); else this.tick(); });
    addEventListener('pagehide', () => this.joined && this.net.send('p', { pid: this.me.pid, sid: this.sid, bye: 1 }));
    addEventListener('pageshow', e => { if (e.persisted) this.net.revive(); });
  }
  stop() { clearInterval(this.timer); this.isHost = false; this.stopped = true; this.net?.clients.forEach(c => c.end(true)); }

  // ---- what the UI calls ----
  get online() { return this.net?.online ?? false; }
  players() { return [...this.peers.values()].sort((a, b) => a.j - b.j || (a.pid < b.pid ? -1 : 1)); }
  who(pid) { return this.peers.get(pid) || this.state?.stats?.[pid] || { n: 'Someone', a: '' }; }
  join(me) { Object.assign(this.me, me); this.joined = true; this.beat(); this.onChange(); }
  setReady(on) { this.rdy = on && this.state ? this.state.key : ''; this.beat(); this.nudgeHost(); this.onChange(); }
  get amReady() { return !!this.state && this.rdy === this.state.key; }
  lock(answer) {
    this.mine = { key: this.state.key, ...answer };
    sessionStorage.setItem('rf_answer', JSON.stringify(this.mine));
    this.beat(); this.nudgeHost(); this.onChange();
  }
  get locked() { return !!this.state && (this.mine?.key === this.state.key || this.state.answered?.includes(this.me.pid)); }
  emit(k, x = {}) { const e = { k, from: this.me.pid, ...x }; this.net?.send('e', e); this.event(e); }
  nudgeHost() { if (this.isHost) this.step(); }

  // ---- presence ----
  async beat() {
    if (!this.joined || !this.net || this.stopped) return;
    this.lastBeat = Date.now();
    const p = { pid: this.me.pid, sid: this.sid, n: this.me.n, a: this.me.a, v: document.hidden ? 0 : 1, j: this.joinedAt, k: this.sealer.pub, rdy: this.rdy };
    const st = this.state;
    if (st?.phase === 'vote' && !this.isHost && this.mine?.key === st.key) {
      const tag = st.key + st.host.sid;
      try {
        if (this.sealed?.tag !== tag) this.sealed = { tag, b: await this.sealer.seal(st.host.k, this.mine) };
        p.ans = { r: st.key, h: st.host.sid, b: this.sealed.b };
      } catch { /* bad host key: that host will be replaced */ }
    }
    this.sawPeer(p);
    this.net.send('p', p);
  }
  sawPeer(p) {
    const isNew = !this.peers.has(p.pid);
    this.peers.set(p.pid, { ...p, seen: Date.now() });
    if (isNew && p.pid !== this.me.pid && Date.now() > this.quietUntil) this.onEvent({ k: 'joined', from: p.pid });
  }
  drop(pid) {
    const p = this.peers.get(pid); if (!p) return;
    if (pid !== this.me.pid) this.onEvent({ k: 'left', from: pid, n: p.n, a: p.a });
    this.peers.delete(pid);
    if (this.state?.host.pid === pid) this.hostSeen = Math.min(this.hostSeen, Date.now() - HOST_LOST + 500);
    this.nudgeHost();
  }

  // ---- incoming ----
  receive(kind, d, retained) {
    if (this.stopped || d.sid === this.sid) return;
    if (kind === 's') return this.receiveState(d, retained);
    if (kind === 'e') { if (d.from !== this.me.pid) this.event(d); return; }
    if (kind !== 'p' || typeof d.pid !== 'string' || d.pid.length > 24 || d.pid === this.me.pid) return;
    if (d.bye) {
      const p = this.peers.get(d.pid); if (!p || p.sid !== d.sid) return;
      // A soft bye is a broker noticing a dead socket. They may still be here via the other broker, so give them a beat.
      if (d.soft) p.seen = Math.min(p.seen, Date.now() - GONE + 4000); else this.drop(d.pid);
      return this.onChange();
    }
    if (typeof d.n !== 'string' || typeof d.k !== 'string') return;
    this.sawPeer({ pid: d.pid, sid: String(d.sid), n: d.n.slice(0, 14), a: String(d.a).slice(0, 12), v: d.v ? 1 : 0, j: +d.j || 0, k: d.k, rdy: String(d.rdy || '') });
    if (this.isHost) this.collect(d).then(() => this.step());
    this.onChange();
  }
  async collect(d) {
    const st = this.state, a = d.ans;
    if (st.phase !== 'vote' || !a || a.r !== st.key || a.h !== this.sid || this.answers.has(d.pid)) return;
    try {
      const x = await this.sealer.open(d.k, a.b);
      if (this.isHost && this.state.key === a.r && x.key === a.r) this.record(d.pid, x);
    } catch { /* not for us */ }
  }
  record(pid, x) {
    if (this.answers.has(pid) || !['r', 'g', 's'].includes(x.v)) return;
    const t = x.v !== 's' && typeof x.t === 'string' && x.t !== pid && ['r', 'g'].includes(x.g) ? x.t : null;
    this.answers.set(pid, { v: x.v, i: Math.min(5, Math.max(1, x.i | 0)), t, g: t && x.g });
    this.dirty = true;
  }
  receiveState(d, retained) {
    if (!d.host || typeof d.term !== 'number' || typeof d.key !== 'string') return;
    this.maxTerm = Math.max(this.maxTerm, d.term);
    if (retained && Date.now() - d.at > STALE) return; // leftovers from an abandoned game
    const c = this.state;
    if (c && !retained && d.host.sid === c.host.sid && d.term === c.term) this.hostSeen = Date.now();
    const newer = !c || d.term > c.term || (d.term === c.term && (d.host.sid === c.host.sid ? d.seq > c.seq : d.host.sid < c.host.sid));
    if (!newer) return;
    const hostChanged = c?.host.sid !== d.host.sid;
    this.state = d;
    this.deadline = d.left == null ? null : Date.now() + d.left;
    if (!retained) this.hostSeen = Date.now();
    this.isHost = false;
    if (d.host.sid === this.sid) this.acceptHandOff(d);
    else if (hostChanged) this.beat();
    this.onChange();
  }
  event(e) {
    if (this.isHost && e.k === 'opt') {
      const o = this.state.opts;
      if (ROUND_OPTIONS.includes(e.rounds)) o.rounds = e.rounds;
      if ([1, 2, 3].includes(e.heat)) o.heat = e.heat;
      this.publish(); this.onChange();
    }
    if (this.isHost && e.k === 'lobby' && this.state.phase === 'awards') { this.enter('lobby'); this.step(); }
    this.onEvent(e);
  }

  // ---- host election ----
  tick() {
    if (this.stopped) return;
    const now = Date.now(), gap = now - this.lastTick; this.lastTick = now;
    if (gap > 5000) { // we were asleep, so nothing we believe is trustworthy
      this.isHost = false; this.hostSeen = now; this.quietUntil = now + 4000;
      for (const p of this.peers.values()) p.seen = now;
      this.net.revive();
    }
    if (this.joined && now - this.lastBeat > HEARTBEAT) this.beat();
    for (const p of [...this.peers.values()]) if (p.pid !== this.me.pid && now - p.seen > GONE) this.drop(p.pid);
    if (this.isHost) {
      if (document.hidden) this.handOff();
      this.step();
      if (now - this.lastPub > HOST_BEAT) this.publish();
    } else if (this.joined && this.net.online) {
      const line = this.players().sort((a, b) => b.v - a.v || a.j - b.j);
      const rank = Math.max(0, line.findIndex(p => p.pid === this.me.pid));
      if (now - this.hostSeen > HOST_LOST + rank * 2500) this.takeOver();
    }
    this.onChange(true);
  }
  self() { return { pid: this.me.pid, sid: this.sid, k: this.sealer.pub }; }
  takeOver() {
    const resume = this.state && Date.now() - this.state.at < STALE;
    this.isHost = true; this.answers.clear();
    if (!resume) { this.state = { opts: { rounds: 8, heat: 3 }, seq: 0 }; this.enter('lobby'); }
    this.state.host = this.self(); this.state.term = this.maxTerm + 1; this.maxTerm++;
    this.kind = this.state.kind; this.phaseAt = Date.now();
    this.refreshPool(); this.publish(); this.beat(); this.step(); this.onChange();
  }
  /** Give the whistle to someone whose screen is on, along with the sealed votes collected so far. */
  async handOff() {
    if (!this.isHost || this.handing) return;
    const to = this.players().find(p => p.pid !== this.me.pid && p.v && Date.now() - p.seen < 4000);
    if (!to) return;
    this.handing = true;
    try {
      const xfer = await this.sealer.seal(to.k, { key: this.state.key, answers: Object.fromEntries(this.answers) });
      if (!this.isHost) return;
      this.state = { ...this.state, term: ++this.maxTerm, host: { pid: to.pid, sid: to.sid, k: to.k }, xfer, from: this.sealer.pub };
      this.publish(); this.isHost = false; this.hostSeen = Date.now(); delete this.state.xfer;
      this.beat();
    } finally { this.handing = false; }
  }
  async acceptHandOff(d) {
    this.answers.clear();
    if (d.xfer) try {
      const x = await this.sealer.open(d.from, d.xfer);
      if (this.state.key === x.key) for (const [pid, a] of Object.entries(x.answers)) this.record(pid, a);
    } catch { /* players will resend */ }
    if (this.state !== d) return;
    delete d.xfer; delete d.from;
    this.isHost = true; this.kind = d.kind; this.phaseAt = Date.now();
    this.refreshPool(); this.publish(); this.beat(); this.step(); this.onChange();
  }

  // ---- host: running the game ----
  publish() {
    const st = this.state;
    if (this.maxTerm > st.term) st.term = ++this.maxTerm;
    st.seq = (st.seq || 0) + 1; st.at = Date.now(); st.kind = this.kind || null;
    st.left = this.deadline == null ? null : Math.max(0, this.deadline - Date.now());
    this.lastPub = Date.now(); this.dirty = false;
    this.net.send('s', st, true);
  }
  async refreshPool() { try { const p = cleanScenarios(await this.loadScenarios()); if (p.length) this.pool = p; } catch { /* keep the old pool */ } }
  enter(phase, patch = {}) {
    Object.assign(this.state, patch, { phase, key: rid(8), ready: [], answered: [] });
    this.answers.clear(); this.deadline = null; this.kind = null; this.phaseAt = Date.now(); this.dirty = true;
  }
  /** kind 'all' = everyone's in, go soon. 'most' = enough are in, start a countdown for the stragglers. */
  gate(kind, all, most) {
    if (kind === this.kind) return;
    const now = Date.now(), was = this.kind; this.kind = kind; this.dirty = true;
    if (!kind) this.deadline = null;
    else if (kind === 'all') this.deadline = Math.min(was ? this.deadline : Infinity, now + all);
    else this.deadline = now + most;
    if (!was && this.state.phase !== 'vote') this.refreshPool();
  }
  step() {
    if (!this.isHost || this.stopped) return;
    const st = this.state, on = this.players(), age = Date.now() - this.phaseAt, phase = st.phase;
    const due = () => this.deadline != null && Date.now() >= this.deadline;
    // Someone checking another app for a moment shouldn't end a two-player game.
    this.aloneSince = on.length > 1 ? null : this.aloneSince || Date.now();
    const alone = this.aloneSince && Date.now() - this.aloneSince > s(25);
    if (phase === 'vote') {
      if (this.mine?.key === st.key) this.record(this.me.pid, this.mine);
      const done = [...this.answers.keys()], here = on.filter(p => this.answers.has(p.pid)).length;
      if (done.length !== st.answered.length) { st.answered = done; this.dirty = true; }
      this.gate(done.length > 1 && here === on.length ? 'all' : done.length && (here * 2 >= on.length || age > s(75)) ? 'most' : null, 700, s(30));
      if (due() && done.length > 1) this.reveal();
      else if (age > s(240) || alone) this.finish();
    } else {
      const ready = on.filter(p => p.rdy === st.key).map(p => p.pid);
      if (ready.join() !== st.ready.join()) { st.ready = ready; this.dirty = true; }
      const all = ready.length === on.length, half = ready.length * 2 >= on.length;
      if (phase === 'reveal') {
        this.gate(!ready.length ? null : all ? 'all' : half || age > s(60) ? 'most' : null, 500, s(12));
        if (alone || age > s(300)) this.finish();
        else if (due() && on.length > 1) st.round >= st.total ? this.finish() : this.nextRound();
      } else {
        this.gate(ready.length < 2 ? null : all ? 'all' : half ? 'most' : null, s(3.2), s(20));
        if (due() && this.pool.length) this.startGame();
        else if (phase === 'awards' && age > s(180)) this.enter('lobby');
      }
    }
    if (this.dirty) { this.publish(); this.onChange(); }
  }
  startGame() {
    const st = this.state;
    Object.assign(st, { round: 0, total: st.opts.rounds, stats: {}, pairs: {}, used: [], result: null });
    this.nextRound();
  }
  nextRound() {
    const st = this.state;
    let seen = []; try { seen = JSON.parse(localStorage.getItem('rf_seen')) || []; } catch { /* first game */ }
    const q = chooseScenario(this.pool, { heat: st.opts.heat, seen, usedNow: st.used, lastCat: st.scenario?.cat });
    if (!q) return this.refreshPool();
    this.enter('vote', { round: st.round + 1, scenario: q, used: [...st.used, scenarioId(q)], result: null });
  }
  reveal() {
    const st = this.state, result = Object.fromEntries(this.answers);
    for (const pid of Object.keys(result)) {
      const p = this.who(pid);
      st.stats[pid] = { ...(st.stats[pid] || newStats()), n: p.n, a: p.a };
    }
    scoreRound(result, st.stats, st.pairs);
    this.enter('reveal', { result });
  }
  finish() { this.enter(Object.keys(this.state.stats || {}).length ? 'awards' : 'lobby'); }
}
