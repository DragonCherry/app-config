// 콩선물 (owner 12/20) for the local admin: the server side of public/gifts.html. Like reports.mjs, the admin server
// forwards to the kong-world Worker's operator routes (/gifts/send, /gifts/list, /gifts/cancel) with the operator key
// held in this process (environment KONG_OPERATOR_KEY); the page never sees it. Nothing is stored here.
//   KONG_OPERATOR_KEY=<key> node tools/admin/server.mjs  →  http://127.0.0.1:8787/gifts
// A gift reaches the user's app at its next start (config) or when it comes back to the front (at most every 10 min);
// the app claims it with its own rank proof, so only that account can take it, once.
import { ReportsError, DEFAULT_WORLD } from './reports.mjs';

export const KINDS = ['bug', 'improvement'];
export const DEFAULT_BEANS = 300; // owner 12/20 "기본 300콩 지급"
export const PRODUCTS = [['global', '힐링보카'], ['com.kongvillain.openkorean', 'TOPIK 대비']];
const UID = /^[0-9a-f]{16}$/;
const NICK = /^.{1,24}#[0-9]{4}$/u;
const LOCALE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** "ko: 퀴즈 소리\nen: quiz sound" or {ko, en} -> {ko, en}; throws on a bad line. */
export function parseNotes(input) {
  if (input == null || input === '') return null;
  if (typeof input === 'object') return Object.keys(input).length ? input : null;
  const out = {};
  for (const line of String(input).split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^([a-z]{2,3}(?:_[A-Z]{2})?)\s*[:：]\s*(.+)$/.exec(line);
    if (!m || !LOCALE.test(m[1])) throw new ReportsError(`note line "${line.slice(0, 40)}": use "ko: 내용" per line`, 422);
    if (m[2].length > 200) throw new ReportsError(`note for ${m[1]} is over 200 characters`, 422);
    out[m[1]] = m[2];
  }
  return Object.keys(out).length ? out : null;
}

export function giftsApi({ base = process.env.KONG_WORLD_URL || DEFAULT_WORLD, key = process.env.KONG_OPERATOR_KEY || '', fetchImpl = fetch } = {}) {
  const origin = new URL(base).origin;
  const call = async (method, path, body) => {
    if (!key) throw new ReportsError('KONG_OPERATOR_KEY is not set: start the admin with the operator key in its environment', 503);
    let res;
    try {
      res = await fetchImpl(origin + path, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { 'X-Operator-Key': key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw new ReportsError(`kong-world unreachable (${e.name})`); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) throw new ReportsError('kong-world refused the operator key (403)', 502);
    if (res.status === 409 && data.error === 'ambiguous') return { ok: false, ambiguous: data.candidates ?? [] };
    if (!res.ok) throw new ReportsError(`kong-world ${res.status}: ${data.error ?? 'error'}${data.field ? ' (' + data.field + ')' : ''}`, res.status === 400 || res.status === 404 ? 422 : 502);
    return data;
  };
  const product = (p) => { if (!PRODUCTS.some(([id]) => id === p)) throw new ReportsError('product missing', 422); return p; };
  return {
    'GET /api/gifts/config': () => ({ configured: !!key, world: origin, products: PRODUCTS, kinds: KINDS, defaultBeans: DEFAULT_BEANS }),
    'GET /api/gifts': async (q) => call('GET', '/gifts/list?' + new URLSearchParams({ product: product(q.get('product')), status: q.get('status') || 'all' })),
    'POST /api/gifts/send': async (_, b) => {
      const target = String(b.target ?? '').trim();
      const out = { product: product(b.product), kind: KINDS.includes(b.kind) ? b.kind : null,
        beans: b.beans === undefined || b.beans === '' ? DEFAULT_BEANS : Number(b.beans), note: parseNotes(b.note) };
      if (!out.kind) throw new ReportsError('kind must be bug or improvement', 422);
      if (!Number.isSafeInteger(out.beans) || out.beans < 1 || out.beans > 5000) throw new ReportsError('beans must be 1–5000', 422);
      if (UID.test(target)) out.uid = target;
      else if (NICK.test(target)) out.nick = target;
      else throw new ReportsError('target: the account id (16 hex) or nickname#1234', 422);
      return call('POST', '/gifts/send', out);
    },
    'POST /api/gifts/cancel': async (_, b) => call('POST', '/gifts/cancel', { product: product(b.product), id: String(b.id ?? '') }),
  };
}
