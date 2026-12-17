// Kong World chat report review (App Store guideline 1.2) for the local admin: the server side of public/reports.html.
// The admin server forwards these calls to the kong-world Worker's operator routes (/safety/*) with the operator key,
// which stays in this process (environment KONG_OPERATOR_KEY): the page never sees it. Nothing is stored here.
//   KONG_OPERATOR_KEY=<key> [KONG_WORLD_URL=<worker origin>] node tools/admin/server.mjs  →  http://127.0.0.1:8787/reports
// Decisions (제재 / 경고 / 문제없음) are made by the Worker: 제재 takes the next ladder step (warning, 1, 3, 7, 30 days,
// permanent; one step down per 30 days without a sanction), 경고 warns without a step, 문제없음 closes the reports and
// lifts an automatic interim restriction. Every decision is logged there.

export const DEFAULT_WORLD = 'https://kong-world.kongvillain.workers.dev';
export const ACTIONS = ['sanction', 'warn', 'dismiss'];
export const REASONS = ['offensive', 'harassment', 'spam', 'other'];

export class ReportsError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

/**
 * Handlers keyed like server.mjs's api table ('GET /api/reports', ...). base: the Worker origin; key: the operator key
 * (may be empty: every call then answers "not configured"); fetchImpl: for tests.
 */
export function reportsApi({ base = process.env.KONG_WORLD_URL || DEFAULT_WORLD, key = process.env.KONG_OPERATOR_KEY || '', fetchImpl = fetch } = {}) {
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
    if (!res.ok) throw new ReportsError(`kong-world ${res.status}: ${data.error ?? 'error'}${data.field ? ' (' + data.field + ')' : ''}`, res.status === 400 ? 422 : 502);
    return data;
  };
  const str = (v, name) => { if (typeof v !== 'string' || !v || v.length > 200) throw new ReportsError(`${name} missing`, 422); return v; };
  const qs = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '')).toString();
  return {
    'GET /api/reports/config': () => ({ configured: !!key, world: origin }),
    'GET /api/reports': (q) => call('GET', '/safety/reports?' + qs({ status: q.get('status') === 'all' ? 'all' : '' })),
    'GET /api/reports/target': (q) => call('GET', '/safety/target?' + qs({ scope: str(q.get('scope'), 'scope'), key: str(q.get('key'), 'key') })),
    'GET /api/reports/log': (q) => call('GET', '/safety/log?' + qs({ scope: str(q.get('scope'), 'scope'), world: str(q.get('world'), 'world'),
      around: q.get('around'), stage: q.get('stage'), uid: q.get('uid'), mid: q.get('mid') })),
    'POST /api/reports/decide': (_, b) => {
      if (!ACTIONS.includes(b.action)) throw new ReportsError('action must be sanction, warn or dismiss', 422);
      const out = { scope: str(b.scope, 'scope'), key: str(b.key, 'key'), action: b.action };
      if (Array.isArray(b.reports)) out.reports = b.reports.filter(Number.isSafeInteger);
      if (REASONS.includes(b.reason_code)) out.reason_code = b.reason_code;
      if (typeof b.note === 'string' && b.note.trim()) out.note = b.note.trim().slice(0, 500);
      return call('POST', '/safety/decide', out);
    },
  };
}
