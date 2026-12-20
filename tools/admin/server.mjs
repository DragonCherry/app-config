#!/usr/bin/env node
// Local admin for the KongKit KKNotice launch notices (notices/<appId>/index.json) and the online switch.
//   node tools/admin/server.mjs [--port 8787] [--root <app-config working copy>] [--icons <kawaii icon dir>] [--open]
// Also the Kong World chat report review at /reports (reports.mjs): it needs KONG_OPERATOR_KEY in the environment
// (KONG_WORLD_URL or --world for a local or dev Worker). The key stays in this process; the page never sees it.
// Then open http://127.0.0.1:8787/ . It edits the files of this working copy only; "Publish" makes a local branch +
// commit and shows its diff. Nothing is ever pushed: the main operator reviews and pushes (app-config is public).
// Safety: listens on 127.0.0.1 only, accepts only Host 127.0.0.1 / localhost (DNS rebinding), and every /api call needs
// the per-run token that is written into the page (a custom header, so other web sites cannot call it). No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as lib from './lib.mjs';
import { reportsApi, ReportsError } from './reports.mjs';
import { giftsApi } from './gifts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/preview.js': ['preview.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/reports': ['reports.html', 'text/html; charset=utf-8'], '/reports.js': ['reports.js', 'text/javascript; charset=utf-8'],
  '/gifts': ['gifts.html', 'text/html; charset=utf-8'], '/gifts.js': ['gifts.js', 'text/javascript; charset=utf-8'] };
const ICON = /^\/icons\/([a-z0-9_]+)\.png$/;
const MAX_BODY = 4 * 1024 * 1024;

/**
 * icons: optional folder of KongKit's icon PNGs (addons/kongkit/icons/kawaii) for the preview, read at run time only
 * (the owner's art is not copied into this public repo); without it the preview draws plain discs.
 */
export function createAdminServer({ root = lib.DEFAULT_ROOT, token = crypto.randomBytes(24).toString('hex'), icons = null, reports = reportsApi(), gifts = giftsApi() } = {}) {
  root = lib.openRepo(root);
  if (icons && !fs.existsSync(path.join(icons, 'info.png'))) throw new Error(`--icons ${icons}: no info.png there (use addons/kongkit/icons/kawaii)`);
  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const fail = (res, e) => (e instanceof lib.InputError
    ? send(res, 422, { ok: false, errors: e.errors, warnings: e.warnings })
    : e instanceof ReportsError ? send(res, e.status, { ok: false, errors: [e.message], warnings: [] })
    : send(res, 500, { ok: false, errors: [String(e?.message ?? e)], warnings: [] }));
  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new lib.InputError(['request too large'])); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new lib.InputError(['request is not JSON'])); } });
    req.on('error', reject);
  });

  const appDetail = (appId) => {
    if (!lib.knownFolder(root, appId)) throw new lib.InputError([`unknown app "${appId}"`]);
    const doc = lib.loadIndex(root, appId);
    const now = Date.now();
    return {
      appId, exists: fs.existsSync(path.join(root, 'notices', appId, 'index.json')),
      service: doc.service ?? { online: 'on' }, updatedAt: doc.updatedAt ?? null,
      notices: (Array.isArray(doc.notices) ? doc.notices : []).map((n) => ({ stored: n, state: lib.noticeState(n, now), input: lib.noticeToInput(root, appId, n) })),
      validation: lib.validateFolder(root, appId),
    };
  };

  const api = {
    'GET /api/state': () => ({ root, git: lib.gitState(root), apps: lib.listApps(root), icons: !!icons,
      enums: { types: lib.TYPES, modes: lib.MODES, show: lib.SHOW, dontShow: lib.DONT_SHOW, screens: lib.SCREENS, service: lib.SERVICE, langs: lib.LANGS, labelIds: lib.LABEL_IDS } }),
    'GET /api/app': (q) => appDetail(q.get('app')),
    'POST /api/check': (_, b) => {
      try { const r = lib.saveNotice(root, b.app, b.input, { create: !!b.create, originalId: b.originalId, dryRun: true }); return { ok: true, errors: [], warnings: r.warnings, notice: r.notice, files: r.written }; }
      catch (e) { if (e instanceof lib.InputError) return { ok: false, errors: e.errors, warnings: e.warnings }; throw e; }
    },
    'POST /api/notice': (_, b) => ({ ok: true, ...pick(lib.saveNotice(root, b.app, b.input, { create: !!b.create, originalId: b.originalId })) }),
    'POST /api/notice/delete': (_, b) => ({ ok: true, ...pick(lib.deleteNotice(root, b.app, b.id)) }),
    'POST /api/service': (_, b) => ({ ok: true, ...pick(lib.setService(root, b.app, b.service ?? {})) }),
    'GET /api/validate': () => ({ results: lib.validateAll(root) }),
    'POST /api/publish': (_, b) => ({ ok: true, ...lib.publish(root, { branch: b.branch, message: b.message }) }),
    // Kong World chat report review (reports.mjs): forwarded to the Worker with the operator key held here.
    ...reports,
    // 콩선물 (gifts.mjs): same operator key, kong-world /gifts/* routes.
    ...gifts,
  };
  const pick = (r) => ({ written: r.written, removed: r.removed, warnings: r.warnings, notice: r.notice, createdId: r.createdId });

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address()?.port;
      const host = String(req.headers.host ?? '');
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host)) return send(res, 421, { ok: false, errors: ['wrong Host'] });
      const url = new URL(req.url, `http://${host}`);
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        let body = fs.readFileSync(path.join(HERE, 'public', file), 'utf8');
        if (file.endsWith('.html')) body = body.replace('__ADMIN_TOKEN__', token);
        return send(res, 200, body, type);
      }
      const icon = req.method === 'GET' && icons ? ICON.exec(url.pathname) : null;
      if (icon) {
        const f = path.join(icons, `${icon[1]}.png`);
        return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f), 'image/png') : send(res, 404, { ok: false, errors: ['no such icon'] });
      }
      const handler = api[`${req.method} ${url.pathname}`];
      if (!handler) return send(res, 404, { ok: false, errors: ['not found'] });
      const given = String(req.headers['x-admin-token'] ?? '');
      if (given.length !== token.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token)))
        return send(res, 403, { ok: false, errors: ['missing or wrong admin token (reload the page)'] });
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) return send(res, 403, { ok: false, errors: ['wrong Origin'] });
      const body = req.method === 'POST' ? await readBody(req) : null;
      return send(res, 200, await handler(url.searchParams, body ?? {}));
    } catch (e) { return fail(res, e); }
  });
  return { server, token, root };
}

function arg(argv, name, fallback) { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log('node tools/admin/server.mjs [--port 8787] [--root <app-config working copy>] [--icons <KongKit addons/kongkit/icons/kawaii>] [--world <kong-world origin>] [--open]');
    console.log('report review (/reports): KONG_OPERATOR_KEY=<operator key> in the environment');
    process.exit(0);
  }
  const port = Number(arg(argv, '--port', process.env.PORT || 8787));
  const { server, root } = createAdminServer({ root: arg(argv, '--root', lib.DEFAULT_ROOT), icons: arg(argv, '--icons', process.env.KK_ICONS || null),
    reports: reportsApi({ base: arg(argv, '--world', process.env.KONG_WORLD_URL || undefined) }),
    gifts: giftsApi({ base: arg(argv, '--world', process.env.KONG_WORLD_URL || undefined) }) });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const g = lib.gitState(root);
    console.log(`KKNotice admin: ${url}\n  working copy: ${root} (branch ${g.branch ?? '?'})\n  local only; Publish = local branch + commit, never a push. Ctrl-C to stop.`);
    if (argv.includes('--open')) execFile('open', [url], () => {});
  });
}
