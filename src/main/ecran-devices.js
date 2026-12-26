// Shows the ride on a device of the home network, each kind in its own words, from what
// their makers or the open source software publish:
//  cast   the usual picture player of a Cast device: a picture, then the next one
//  dlna   the picture player of a television: the same, more slowly
//  webos, tizen   the television opens the page in its own browser, once accepted on it
// play(device, tools) -> { stop() }. tools: { from(local): the address of the page seen from
// there, said(text), over(text), keep: { get(), set(k) }, way, turn() }
// These devices sign their certificates themselves: nothing can be checked there, and
// nothing but the address of a page that only shows the ride is told to them.
const tls = require('tls');
const net = require('net');
const crypto = require('crypto');
const { ask, tag, home } = require('./ecran-find');

const WAIT = 6000, STILL = 5000, SLOW = 10000, BIG = 65536;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const parse = (s) => {
  try {
    const o = JSON.parse(s);
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
};
function door(host, port, safe) {
  return new Promise((ok, no) => {
    if (!home(host) || !(port > 0 && port < 65536)) return no(new Error('address'));
    const s = safe ? tls.connect({ host, port, rejectUnauthorized: false }) : net.connect({ host, port }), t = setTimeout(() => s.destroy(new Error('slow')), WAIT);
    s.once(safe ? 'secureConnect' : 'connect', () => {
      clearTimeout(t);
      s.setNoDelay(true);
      ok(s);
    });
    s.once('error', (e) => (clearTimeout(t), no(e)));
    s.on('error', () => {}); // (« close » follows)
  });
}

// --------------------------------------------------- the words of Cast ---
const varint = (n) => {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
  return Buffer.from([...out, n]);
};
const field = (n, text) => Buffer.concat([Buffer.from([(n << 3) | 2]), varint(Buffer.byteLength(text)), Buffer.from(text)]);
function castWrite({ from = 'sender-0', to = 'receiver-0', space, data }) {
  const m = Buffer.concat([Buffer.from([8, 0]), field(2, from), field(3, to), field(4, space), Buffer.from([40, 0]), field(6, JSON.stringify(data))]), n = Buffer.alloc(4);
  n.writeUInt32BE(m.length);
  return Buffer.concat([n, m]);
}
/** One message -> { from, to, space, data }, or null when it is broken */
function castRead(b) {
  const out = {};
  let at = 0;
  const number = () => {
    let v = 0;
    for (let k = 1, i = 0; i < 6; i++, k *= 128) {
      if (at >= b.length) return NaN;
      const c = b[at++];
      v += (c & 127) * k;
      if (c < 128) return v;
    }
    return NaN;
  };
  while (at < b.length) {
    const key = number(), kind = key & 7;
    if (Number.isNaN(key)) return null;
    if (kind === 0) {
      if (Number.isNaN(number())) return null;
    } else if (kind === 2) {
      const n = number();
      if (!(n >= 0) || at + n > b.length) return null;
      const name = { 2: 'from', 3: 'to', 4: 'space', 6: 'data' }[key >> 3];
      if (name) out[name] = b.toString('utf8', at, at + n);
      at += n;
    } else return null;
  }
  if (!out.space) return null;
  out.data = parse(out.data);
  return out;
}
/** Cuts what comes into messages; false: too long, not a device of this kind */
function castCut(got) {
  let rest = Buffer.alloc(0);
  return (d) => {
    rest = Buffer.concat([rest, d]);
    while (rest.length >= 4) {
      const n = rest.readUInt32BE(0);
      if (n > BIG) return false;
      if (rest.length < 4 + n) break;
      const m = castRead(rest.subarray(4, 4 + n));
      rest = rest.subarray(4 + n);
      if (m) got(m);
    }
    return true;
  };
}
const SPACE = { link: 'urn:x-cast:com.google.cast.tp.connection', beat: 'urn:x-cast:com.google.cast.tp.heartbeat', home: 'urn:x-cast:com.google.cast.receiver', media: 'urn:x-cast:com.google.cast.media' };
const PLAYER = 'CC1AD845'; // (the player every Cast device has: no registration)

async function cast(d, { from, said, over, way, turn }) {
  const s = await door(d.host, d.port, true), page = from(s.localAddress.replace(/^::ffff:/, ''));
  let n = 1, app = null, media = 0, heard = Date.now(), gone = false, wrong = 0, beat = null, next = null, shown = false;
  const put = (space, data, to) => !gone && s.writableLength < BIG && s.write(castWrite({ space, data, to }));
  const quit = (text) => {
    if (gone) return;
    gone = true;
    clearInterval(beat);
    clearTimeout(next);
    s.destroy();
    if (text !== null) over(text);
  };
  const load = async () => {
    if (gone) return;
    const url = way === 'live' ? `${page}/images` : `${page}/image/${await turn()}.jpg`;
    put(SPACE.media, { type: 'LOAD', requestId: (media = n++), sessionId: app.sessionId, autoplay: true, media: { contentId: url, contentType: 'image/jpeg', streamType: 'NONE', metadata: { metadataType: 0, title: 'CycloSim 3D' } } }, app.transportId);
    if (way !== 'live') next = setTimeout(load, STILL);
  };
  const ready = new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error('Cet appareil ne répond pas.')), 15000);
    const cut = castCut((m) => {
      heard = Date.now();
      const q = m.data;
      if (m.space === SPACE.beat && q.type === 'PING') return put(SPACE.beat, { type: 'PONG' });
      if (m.space === SPACE.home && q.type === 'LAUNCH_ERROR') return no(new Error('Cet appareil refuse d’ouvrir son lecteur d’images.'));
      if (m.space === SPACE.home && q.type === 'RECEIVER_STATUS') {
        const all = q.status && Array.isArray(q.status.applications) ? q.status.applications : [], mine = all.find((a) => a && a.appId === PLAYER && typeof a.transportId === 'string' && typeof a.sessionId === 'string');
        if (app && !all.some((a) => a && a.sessionId === app.sessionId)) return quit(`${d.name} montre autre chose : diffusion arrêtée.`);
        if (!app && mine && q.requestId !== 1) {
          app = mine;
          put(SPACE.link, { type: 'CONNECT' }, app.transportId);
          void load();
        }
      } else if (m.space === SPACE.media && (q.type === 'LOAD_FAILED' || q.type === 'INVALID_REQUEST')) {
        if (q.requestId === media && (++wrong > 2 || way === 'live')) (no(new Error('Cet appareil n’a pas pu montrer l’image.')), quit(shown ? 'Cet appareil ne montre plus l’image.' : null));
      } else if (m.space === SPACE.media && q.type === 'MEDIA_STATUS') {
        wrong = 0;
        shown = true;
        clearTimeout(late);
        ok();
      } else if (m.space === SPACE.link && q.type === 'CLOSE' && app && m.from === app.transportId) quit(`${d.name} a fermé l’image.`);
      return undefined;
    });
    s.on('data', (b) => cut(b) || s.destroy());
    s.on('close', () => (clearTimeout(late), no(new Error('Cet appareil a coupé la liaison.')), quit(shown ? '' : null)));
  });
  beat = setInterval(() => (Date.now() - heard > 16000 ? s.destroy() : put(SPACE.beat, { type: 'PING' })), 5000);
  put(SPACE.link, { type: 'CONNECT' });
  put(SPACE.home, { type: 'GET_STATUS', requestId: n++ });
  put(SPACE.home, { type: 'LAUNCH', appId: PLAYER, requestId: n++ });
  try {
    await ready;
  } catch (e) {
    quit(null);
    throw e;
  }
  said('');
  return {
    async stop() {
      if (gone) return;
      put(SPACE.home, { type: 'STOP', sessionId: app.sessionId, requestId: n++ });
      await sleep(250);
      quit(null);
    },
  };
}

// --------------------------------------------------------------- DLNA ---
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
async function soap({ url, type }, action, args = {}) {
  const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${xml(type)}">${Object.entries(args).map(([k, v]) => `<${k}>${xml(v)}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`;
  const r = await ask(url, { method: 'POST', headers: { 'content-type': 'text/xml; charset="utf-8"', soapaction: `"${type}#${action}"` }, body, patience: WAIT });
  if (r.code !== 200) throw new Error(`${action} ${r.code}`);
  return r.text;
}
async function dlna(d, { from, said, over, turn }) {
  if (d.manager) {
    const can = tag(await soap(d.manager, 'GetProtocolInfo').catch(() => ''), 'Sink');
    if (can && !/image\/(jpeg|\*)|http-get:\*:\*:/i.test(can)) throw new Error('Cet appareil ne montre pas d’images : ouvrez plutôt l’adresse dans son navigateur.');
  }
  // (which address of this computer it sees)
  const u = new URL(d.control.url), s = await door(u.hostname, +u.port || 80, false), page = from(s.localAddress.replace(/^::ffff:/, ''));
  s.destroy();
  let gone = false, next = null, missed = 0;
  const show = async () => {
    const url = `${page}/image/${await turn()}.jpg`;
    const what = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1"><dc:title>CycloSim 3D</dc:title><upnp:class>object.item.imageItem.photo</upnp:class><res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG">${xml(url)}</res></item></DIDL-Lite>`;
    await soap(d.control, 'SetAVTransportURI', { InstanceID: 0, CurrentURI: url, CurrentURIMetaData: what });
    await soap(d.control, 'Play', { InstanceID: 0, Speed: 1 });
  };
  const again = async () => {
    try {
      await show();
      missed = 0;
    } catch {
      if (!gone && ++missed > 2) return (gone = true), over('');
    }
    if (!gone) next = setTimeout(again, SLOW);
    return undefined;
  };
  try {
    await show();
  } catch {
    throw new Error('Cette télé n’accepte pas l’image : ouvrez plutôt l’adresse dans son navigateur.');
  }
  said('');
  next = setTimeout(again, SLOW);
  return {
    async stop() {
      gone = true;
      clearTimeout(next);
      await soap(d.control, 'Stop', { InstanceID: 0 }).catch(() => {});
    },
  };
}

// ------------------------------------- the televisions with a browser ---
/** A small talk by « web socket », as a client. got(text), closed() */
async function talk(host, port, safe, way, got, closed) {
  const s = await door(host, port, safe), key = crypto.randomBytes(16).toString('base64');
  const good = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  const frame = (code, data) => {
    const n = data.length, head = n < 126 ? Buffer.from([0x80 | code, 0x80 | n]) : Buffer.from([0x80 | code, 0xfe, n >> 8, n & 255]), mask = crypto.randomBytes(4), out = Buffer.from(data);
    for (let i = 0; i < n; i++) out[i] ^= mask[i & 3];
    s.write(Buffer.concat([head, mask, out]));
  };
  let rest = Buffer.alloc(0), open = false, long = null;
  await new Promise((ok, no) => {
    const t = setTimeout(() => s.destroy(), WAIT);
    s.on('close', () => (clearTimeout(t), no(new Error('refused')), open && closed()));
    s.on('data', (d) => {
      rest = Buffer.concat([rest, d]);
      if (rest.length > 4 * BIG) return s.destroy();
      if (!open) {
        const end = rest.indexOf('\r\n\r\n');
        if (end < 0) return undefined;
        const head = rest.toString('latin1', 0, end);
        rest = rest.subarray(end + 4);
        if (!/^HTTP\/1\.1 101/.test(head) || (/^sec-websocket-accept:\s*(\S+)/im.exec(head) || [])[1] !== good) return s.destroy();
        open = true;
        clearTimeout(t);
        ok();
      }
      while (rest.length >= 2) {
        const code = rest[0] & 15, last = rest[0] & 128, few = rest[1] & 127, from = few < 126 ? 2 : 4;
        if (few === 127 || rest[1] & 128) return s.destroy(); // (nothing that long is for us)
        if (rest.length < from) break;
        const n = few < 126 ? few : rest.readUInt16BE(2);
        if (rest.length < from + n) break;
        const data = rest.subarray(from, from + n);
        rest = rest.subarray(from + n);
        if (code === 8) return s.destroy();
        if (code === 9) frame(10, data);
        else if (code < 3) {
          long = long ? Buffer.concat([long, data]) : Buffer.from(data);
          if (long.length > BIG) return s.destroy();
          if (last) {
            const text = long.toString('utf8');
            long = null;
            got(parse(text));
          }
        }
      }
      return undefined;
    });
    s.write(`GET ${way} HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  });
  return { local: s.localAddress.replace(/^::ffff:/, ''), say: (o) => !s.destroyed && frame(1, Buffer.from(JSON.stringify(o))), close: () => s.destroy() };
}
// the new way first, then the one of the older televisions
const either = (d, ways, got, closed) => talk(d.host, ...ways[0], got, closed).catch(() => talk(d.host, ...ways[1], got, closed)).catch(() => {
  throw new Error('La télé ne répond pas. Est-elle allumée ?');
});
// An answer is waited for: the person has to accept on the television
function answer(ms = 60000) {
  let ok, no;
  const p = new Promise((a, b) => ((ok = a), (no = b))), t = setTimeout(() => no(new Error('Rien n’a été accepté sur la télé.')), ms);
  p.catch(() => {}).finally(() => clearTimeout(t));
  return { p, ok, no };
}

const LG = [[3001, true, '/'], [3000, false, '/']], RIGHTS = ['LAUNCH', 'LAUNCH_WEBAPP', 'APP_TO_APP'];
async function webos(d, { from, said, keep, ports = LG }) {
  const paired = answer(), opened = answer(75000);
  const t = await either(d, ports, (m) => {
    const p = m.payload && typeof m.payload === 'object' ? m.payload : {};
    if (m.id === 'in' && m.type === 'registered') {
      if (typeof p['client-key'] === 'string' && p['client-key'].length < 200) keep.set(p['client-key']);
      paired.ok();
    } else if (m.id === 'in' && m.type === 'response') said('Acceptez sur la télé, avec sa télécommande.');
    else if (m.id === 'in' && m.type === 'error') paired.no(new Error('La télé a refusé.'));
    else if (m.id === 'open') m.type === 'error' || p.returnValue === false ? opened.no(new Error('La télé n’a pas pu ouvrir la page.')) : opened.ok(p);
  }, () => (paired.no(new Error('La télé a coupé la liaison.')), opened.no(new Error('La télé a coupé la liaison.'))));
  try {
    const key = keep.get();
    t.say({ type: 'register', id: 'in', payload: { ...(key ? { 'client-key': key } : {}), pairingType: 'PROMPT', manifest: { manifestVersion: 1, permissions: RIGHTS } } });
    await paired.p;
    t.say({ type: 'request', id: 'open', uri: 'ssap://system.launcher/open', payload: { target: from(t.local) } });
    const o = await opened.p;
    said('');
    return {
      browser: true,
      async stop() {
        t.say({ type: 'request', id: 'end', uri: 'ssap://system.launcher/close', payload: { id: String(o.id || 'com.webos.app.browser'), ...(o.sessionId ? { sessionId: String(o.sessionId) } : {}) } });
        await sleep(250);
        t.close();
      },
    };
  } catch (e) {
    t.close();
    throw e;
  }
}

async function tizen(d, { from, said, keep, ports = null }) {
  const accepted = answer(), key = keep.get(), way = `/api/v2/channels/samsung.remote.control?name=${encodeURIComponent(Buffer.from('CycloSim 3D').toString('base64'))}`;
  said('Acceptez sur la télé, avec sa télécommande.');
  const t = await either(d, ports || [[8002, true, way + (key ? `&token=${encodeURIComponent(key)}` : '')], [8001, false, way]], (m) => {
    if (m.event === 'ms.channel.connect') {
      const k = m.data && m.data.token;
      if (/^[\w-]{1,100}$/.test(String(k || ''))) keep.set(String(k));
      accepted.ok();
    } else if (m.event === 'ms.channel.unauthorized') accepted.no(new Error('La télé a refusé.'));
  }, () => accepted.no(new Error('La télé a coupé la liaison.')));
  try {
    await accepted.p;
    t.say({ method: 'ms.channel.emit', params: { event: 'ed.apps.launch', to: 'host', data: { action_type: 'NATIVE_LAUNCH', appId: 'org.tizen.browser', metaTag: from(t.local) } } });
    said('');
    return {
      browser: true,
      async stop() {
        t.say({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: 'KEY_HOME', Option: 'false', TypeOfRemote: 'SendRemoteKey' } });
        await sleep(250);
        t.close();
      },
    };
  } catch (e) {
    t.close();
    throw e;
  }
}

module.exports = { play: { cast, dlna, webos, tizen }, castWrite, castRead, castCut, talk, SPACE, PLAYER };
