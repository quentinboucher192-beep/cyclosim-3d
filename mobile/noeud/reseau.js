// The requests go through the phone itself, not through the page: no rule of the browser on
// other addresses, like Electron's net.fetch. The page reads the answer at /__net/<id>.
export const page = globalThis.fetch.bind(globalThis);
let n = 0;
const b64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
  return btoa(s);
};
export { b64 };
export async function reach(url, o = {}) {
  const method = (o.method || 'GET').toUpperCase(), headers = {};
  new Headers(o.headers || {}).forEach((v, k) => (headers[k] = v));
  let body = null;
  if (o.body != null) {
    // (a form gets its own mark in the heading, as a browser would write it)
    const r = new Request('https://x.invalid/', { method: 'POST', body: o.body });
    if (!headers['content-type'] && r.headers.get('content-type')) headers['content-type'] = r.headers.get('content-type');
    body = b64(new Uint8Array(await r.arrayBuffer()));
  }
  const id = `${Date.now().toString(36)}-${++n}`;
  window.Pont.demande(id, JSON.stringify({ url: String(url), method, headers, body, suivre: o.redirect !== 'error' && o.redirect !== 'manual' }));
  const r = await page(`/__net/${id}`, { signal: o.signal, cache: 'no-store' });
  if (r.status === 599) throw new TypeError('fetch failed');
  return r;
}
