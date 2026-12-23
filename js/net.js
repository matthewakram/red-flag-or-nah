// Transport: every message goes through two independent public MQTT brokers and is de-duplicated,
// so the game survives either one having a bad day. Plus the crypto that keeps votes sealed.
/* global mqtt */
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const ROOT = 'red-flag-or-nah/v1/';

export const rid = (n = 12) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

export class Net {
  /** onMessage(kind, data, retained) where kind is 's' (state), 'p' (presence) or 'e' (event). */
  constructor(room, bye, onMessage, onStatus) {
    this.base = ROOT + room + '/';
    this.seen = new Set();
    this.clients = BROKERS.map(url => {
      const c = mqtt.connect(url, {
        clientId: 'rfon_' + rid(16), clean: true, keepalive: 15, connectTimeout: 8000, reconnectPeriod: 2000,
        queueQoSZero: false, will: { topic: this.base + 'p', payload: JSON.stringify({ ...bye, soft: 1, m: rid() }), qos: 0, retain: false },
      });
      c.on('connect', () => { c.subscribe([this.base + 's', this.base + 'p', this.base + 'e'], { qos: 0 }); onStatus(); });
      c.on('close', onStatus);
      c.on('error', () => {});
      c.on('message', (topic, buf, pkt) => {
        if (buf.length > 60000) return;
        let d; try { d = JSON.parse(buf.toString()); } catch { return; }
        if (!d || typeof d !== 'object' || typeof d.m !== 'string' || this.seen.has(d.m)) return;
        this.seen.add(d.m);
        if (this.seen.size > 3000) this.seen = new Set([...this.seen].slice(-1500));
        onMessage(topic.slice(this.base.length), d, pkt.retain);
      });
      return c;
    });
  }
  get online() { return this.clients.some(c => c.connected); }
  send(kind, data, retain = false) {
    const m = JSON.stringify({ ...data, m: rid() });
    for (const c of this.clients) if (c.connected) c.publish(this.base + kind, m, { qos: 0, retain });
  }
  /** Phones silently kill sockets while asleep; start fresh ones on wake. */
  revive() { for (const c of this.clients) { try { c.reconnect(); } catch { /* already reconnecting */ } } }
}

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const EC = { name: 'ECDH', namedCurve: 'P-256' };

export class Sealer {
  static async create() {
    const s = new Sealer();
    s.pair = await crypto.subtle.generateKey(EC, false, ['deriveKey']);
    s.pub = b64(await crypto.subtle.exportKey('raw', s.pair.publicKey));
    s.cache = new Map();
    return s;
  }
  async key(pub) {
    if (!this.cache.has(pub)) {
      const k = await crypto.subtle.importKey('raw', unb64(pub), EC, false, []);
      this.cache.set(pub, await crypto.subtle.deriveKey({ name: 'ECDH', public: k }, this.pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
    }
    return this.cache.get(pub);
  }
  async seal(pub, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.key(pub), new TextEncoder().encode(JSON.stringify(obj).padEnd(200)));
    return b64(iv) + '.' + b64(ct);
  }
  async open(pub, s) {
    const [iv, ct] = s.split('.');
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await this.key(pub), unb64(ct))));
  }
}
