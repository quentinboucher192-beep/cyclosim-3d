// Who is there on the home network that could show the ride: asked with the two usual
// questions (mDNS for the Cast devices, SSDP for the televisions), only while the panel is
// open. The questions say nothing of the rider nor of this computer. The answers come from
// anybody: only home addresses, short, read within limits, and only the device that
// answered is asked for its description.
const dgram = require('dgram');
const http = require('http');
const { near, addresses } = require('./phone');
const { clean } = require('./ecran-windows');

const DNS = ['224.0.0.251', 5353], UPNP = ['239.255.255.250', 1900];
const CAST = '_googlecast._tcp.local';
const TYPES = ['urn:schemas-upnp-org:device:MediaRenderer:1', 'urn:dial-multiscreen-org:service:dial:1', 'urn:lge-com:service:webos-second-screen:1'];
const MOST = 40, PAGE = 200000, PATIENCE = 2500; // devices; octets of a description; ms
const ipv4 = (s) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every((x) => +x < 256);
const home = (s) => typeof s === 'string' && ipv4(s) && near(s);

// ----------------------------------------------------------- mDNS -----
/** One question: who has this service (the answer comes to the one who asks) */
function question(name = CAST) {
  const parts = name.split('.').map((p) => Buffer.concat([Buffer.from([Buffer.byteLength(p)]), Buffer.from(p)]));
  return Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), ...parts, Buffer.from([0, 0, 12, 0x80, 1])]);
}
// A name, that may point elsewhere in the message (always before, so never in a circle)
function nameAt(b, at) {
  const out = [];
  let end = -1, low = at, size = 0;
  for (;;) {
    if (at >= b.length) throw new Error('name');
    const n = b[at];
    if (n >= 0xc0) {
      if (at + 1 >= b.length) throw new Error('name');
      const to = ((n & 63) << 8) | b[at + 1];
      if (end < 0) end = at + 2;
      if (to >= low) throw new Error('circle');
      at = low = to;
    } else if (n > 63) throw new Error('name');
    else if (!n) return [out, end < 0 ? at + 1 : end];
    else {
      if (at + 1 + n > b.length || (size += n + 1) > 255) throw new Error('name');
      out.push(b.toString('utf8', at + 1, at + 1 + n));
      at += n + 1;
    }
  }
}
/** -> [{ name, port, id, model, video }] ; nothing when the message is broken */
function readCast(b) {
  try {
    if (!Buffer.isBuffer(b) || b.length < 12 || b.length > 9000 || !(b[2] & 0x80)) return [];
    const asked = b.readUInt16BE(4), many = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10);
    if (asked > 20 || many > 200) return [];
    let at = 12;
    for (let i = 0; i < asked; i++) at = nameAt(b, at)[1] + 4;
    const who = new Set(), srv = new Map(), txt = new Map();
    for (let i = 0; i < many; i++) {
      const [labels, next] = nameAt(b, at), key = labels.join('.').toLowerCase();
      if (next + 10 > b.length) break;
      const type = b.readUInt16BE(next), len = b.readUInt16BE(next + 8), from = next + 10, to = from + len;
      if (to > b.length) break;
      if (type === 12 && key === CAST) who.add(nameAt(b, from)[0].join('.').toLowerCase());
      else if (type === 33 && len >= 7) srv.set(key, b.readUInt16BE(from + 4));
      else if (type === 16) {
        const t = {};
        for (let q = from; q < to; ) {
          const n = b[q], line = b.toString('utf8', q + 1, Math.min(to, q + 1 + n)), k = line.indexOf('=');
          if (k > 0 && k < 20) t[line.slice(0, k).toLowerCase()] = line.slice(k + 1);
          q += n + 1;
        }
        txt.set(key, t);
      }
      at = to;
    }
    return [...who].slice(0, 8).filter((k) => k.endsWith(`.${CAST}`)).map((k) => {
      const t = txt.get(k) || {}, port = srv.get(k);
      // (ca: what it can do; the first bit is a picture)
      return { name: clean(t.fn) || 'Appareil Cast', model: clean(t.md), id: /^[0-9a-f-]{8,40}$/i.test(t.id || '') ? t.id.replace(/-/g, '').toLowerCase() : '', port: port > 0 ? port : 8009, video: t.ca === undefined || !!(parseInt(t.ca, 10) & 1) };
    });
  } catch {
    return [];
  }
}

// ----------------------------------------------------------- SSDP -----
const search = (type) => Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: ${UPNP[0]}:${UPNP[1]}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${type}\r\n\r\n`);
/** -> { url, st, server } or null. from: who answered; its description is there and nowhere else */
function readSsdp(b, from) {
  if (!Buffer.isBuffer(b) || b.length > 4000 || !home(from)) return null;
  const [first, ...lines] = b.toString('latin1').split(/\r?\n/);
  if (!/^HTTP\/1\.[01] 200\b/.test(first)) return null;
  const h = {};
  for (const l of lines.slice(0, 40)) {
    const m = /^([A-Za-z0-9.-]{1,40}):\s*(.*)$/.exec(l);
    if (m) h[m[1].toLowerCase()] = m[2].trim().slice(0, 300);
  }
  const url = there(h.location, from);
  return url ? { url, st: h.st || '', server: clean(h.server) } : null;
}
// An address on that very device, or null
function there(text, host, base) {
  try {
    const u = new URL(String(text || ''), base);
    return u.protocol === 'http:' && u.hostname === host && home(host) && !u.username && u.href.length < 500 ? u.href : null;
  } catch {
    return null;
  }
}
const plain = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');
const word = (s) => clean(plain(s));
const tag = (xml, name) => (new RegExp(`<(?:\\w+:)?${name}(?:\\s[^<>]{0,200})?>([^<]{0,500})<`).exec(xml) || [])[1] || '';
/** The description of a device -> { name, maker, model, id, renderer, control, manager } */
function readDevice(xml, url) {
  if (typeof xml !== 'string' || xml.length > PAGE || !/<(?:\w+:)?root[\s>]/.test(xml.slice(0, 2000))) return null;
  const host = new URL(url).hostname, base = there(tag(xml, 'URLBase').trim() || url, host, url) || url;
  const out = { name: word(tag(xml, 'friendlyName')) || 'Appareil', maker: word(tag(xml, 'manufacturer')), model: word(tag(xml, 'modelName')), id: (/^uuid:([\w-]{8,60})$/i.exec(tag(xml, 'UDN').trim()) || [])[1] || '', renderer: /device:MediaRenderer:\d/.test(xml), control: null, manager: null };
  for (const part of xml.split(/<(?:\w+:)?service>/).slice(1, 60)) {
    const one = part.slice(0, 3000), type = tag(one, 'serviceType').trim(), to = there(plain(tag(one, 'controlURL')).trim(), host, base);
    if (/service:AVTransport:\d$/.test(type)) out.control ||= to && { url: to, type };
    if (/service:ConnectionManager:\d$/.test(type)) out.manager ||= to && { url: to, type };
  }
  return out;
}
// Asks a device of the home; never follows it elsewhere, never waits long, never reads much
function ask(url, { method = 'GET', headers = {}, body = '', most = PAGE, patience = PATIENCE } = {}) {
  return new Promise((ok, no) => {
    const u = new URL(url);
    if (!home(u.hostname)) return no(new Error('address'));
    const q = http.request(u, { method, headers: { ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) }, agent: false }, (r) => {
      const all = [];
      let n = 0;
      r.on('data', (d) => ((n += d.length) > most ? q.destroy(new Error('too much')) : all.push(d)));
      r.on('end', () => (clearTimeout(t), ok({ code: r.statusCode, text: Buffer.concat(all).toString('utf8') })));
      r.on('error', (e) => (clearTimeout(t), no(e)));
    });
    // (the whole of it: a device that gives one letter at a time is slow too)
    const t = setTimeout(() => q.destroy(new Error('slow')), patience);
    q.on('error', (e) => (clearTimeout(t), no(e)));
    q.end(body);
  });
}

// ------------------------------------------------------- the search ---
const kindOf = (d) => (/\blg\b/i.test(d.maker) && (d.webos || /webos|\btv\b|oled|nano|qned/i.test(`${d.name} ${d.model}`)) ? 'webos' : /samsung/i.test(d.maker) && (d.dial || /\btv\b|\b[ukq][a-z]?\d\d/i.test(`${d.name} ${d.model}`)) ? 'tizen' : d.renderer && d.control ? 'dlna' : 'other');

/** found(device): each one, as soon as it answers. ports: other ones for the tests */
function finder({ found, ports = { dns: DNS[1], upnp: UPNP[1] }, ways = null }) {
  let sockets = [], timer = null, on = false, asking = 0;
  const read = new Map(); // address of a description -> when it was read
  const byHost = new Map(); // (a television answers once for each of its services)
  function heard(b, from) {
    if (!on || !home(from.address)) return;
    for (const c of readCast(b)) if (byHost.size < MOST) found({ id: `cast:${c.id || `${from.address}:${c.port}`}`, kind: c.video ? 'cast' : 'sound', name: c.name, model: c.model, host: from.address, port: c.port });
    const s = readSsdp(b, from.address);
    if (s) void describe(s, from.address);
  }
  async function describe(s, host) {
    const h = byHost.get(host) || (byHost.size < MOST ? byHost.set(host, { host }).get(host) : null);
    if (!h) return;
    if (/dial/.test(s.st)) h.dial = true;
    if (/webos/.test(s.st) || /webos/i.test(s.server)) h.webos = true;
    // (known better now)
    if (h.kind && kindOf(h) !== h.kind) found({ ...h, id: `net:${host}`, kind: (h.kind = kindOf(h)) });
    if (asking >= 6 || Date.now() - (read.get(s.url) || -1e9) < 60000 || read.size > 200) return;
    read.set(s.url, Date.now());
    asking++;
    try {
      const r = await ask(s.url), d = r.code === 200 && readDevice(r.text, s.url);
      if (!d || !on) return;
      // (what one description knows and not the other is kept)
      Object.assign(h, { name: d.renderer || !h.name ? d.name : h.name, maker: d.maker || h.maker || '', model: d.model || h.model || '', uid: h.uid || d.id, renderer: h.renderer || d.renderer, control: h.control || d.control, manager: h.manager || d.manager });
      h.kind = kindOf(h);
      found({ ...h, id: `net:${host}` });
    } catch {
      read.delete(s.url); // (asked again at the next turn)
    } finally {
      asking--;
    }
  }
  function turn(s) {
    const send = (b, port, to) => s.send(b, port, to, () => {});
    send(question(), ports.dns, DNS[0]);
    for (const t of TYPES) send(search(t), ports.upnp, UPNP[0]);
  }
  return {
    start() {
      if (on) return;
      on = true;
      for (const a of (ways || addresses().map((q) => q.address)).slice(0, 4)) {
        const s = dgram.createSocket({ type: 'udp4' });
        s.on('error', () => {
          sockets = sockets.filter((q) => q !== s);
          s.close();
        });
        s.on('message', heard);
        // (from any door: nothing is opened to the others, only the answers come back)
        s.bind(0, a, () => {
          try {
            s.setMulticastInterface(a);
            s.setMulticastTTL(1); // (never beyond the home)
          } catch {
            /* an interface that has just gone */
          }
          if (!on) return s.close();
          sockets.push(s);
          turn(s);
        });
      }
      timer = setInterval(() => sockets.forEach(turn), 5000);
    },
    stop() {
      on = false;
      clearInterval(timer);
      for (const s of sockets) s.close();
      sockets = [];
      read.clear();
    },
  };
}

module.exports = { finder, question, readCast, readSsdp, readDevice, there, ask, home, kindOf, tag, word };
