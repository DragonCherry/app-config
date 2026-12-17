#!/usr/bin/env node
// Tests of the notice admin's write path (tools/admin/lib.mjs, server.mjs) and CLI (tools/notice.mjs).
//   node tools/admin/test.mjs
// Each test works in a throw-away app-config copy (temp dir): written files must pass schema/notice-index.schema.json
// (checked by a small JSON Schema subset checker below) and tools/notices-validate.mjs; invalid input must be refused
// with nothing written. No dependencies.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as lib from './lib.mjs';
import { createAdminServer } from './server.mjs';
import { validate } from '../notices-validate.mjs';

const REPO = lib.DEFAULT_ROOT;
const SCHEMA = JSON.parse(fs.readFileSync(path.join(REPO, 'schema/notice-index.schema.json'), 'utf8'));
const CLI = path.join(REPO, 'tools/notice.mjs');

// ------------------------------------------------------------------------------------------------ JSON Schema subset
function schemaErrors(value, schema = SCHEMA, at = '$', root = SCHEMA) {
  const out = [];
  if (schema.$ref) return schemaErrors(value, schema.$ref.replace('#/', '').split('/').reduce((o, k) => o[k], root), at, root);
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value;
  if (schema.type && !(schema.type === type || (schema.type === 'number' && type === 'integer'))) return [`${at}: expected ${schema.type}, got ${type}`];
  if ('const' in schema && value !== schema.const) out.push(`${at}: must be ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: ${JSON.stringify(value)} not in enum`);
  if (type === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${at}: "${value}" !~ ${schema.pattern}`);
    if (schema.minLength && value.length < schema.minLength) out.push(`${at}: too short`);
    if (schema.format === 'date-time' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) out.push(`${at}: not date-time`);
  }
  if (type === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${at}: fewer than ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${at}: more than ${schema.maxItems}`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) out.push(`${at}: duplicates`);
    if (schema.items) value.forEach((v, i) => out.push(...schemaErrors(v, schema.items, `${at}[${i}]`, root)));
  }
  if (type === 'object') {
    for (const k of schema.required ?? []) if (!(k in value)) out.push(`${at}: missing ${k}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.propertyNames && !new RegExp(schema.propertyNames.pattern).test(k)) out.push(`${at}.${k}: bad key`);
      if (schema.properties?.[k]) out.push(...schemaErrors(v, schema.properties[k], `${at}.${k}`, root));
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected key ${k}`);
      else if (typeof schema.additionalProperties === 'object') out.push(...schemaErrors(v, schema.additionalProperties, `${at}.${k}`, root));
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------ fixtures
const TEMP = [];
after(() => { for (const d of TEMP) fs.rmSync(d, { recursive: true, force: true }); });

function makeRepo({ git = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-admin-test-'));
  TEMP.push(root);
  for (const app of ['demo', 'other']) {
    fs.mkdirSync(path.join(root, 'apps', app), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps', app, 'config.json'), '{}\n');
  }
  for (const f of ['common', 'demo']) {
    fs.mkdirSync(path.join(root, 'notices', f), { recursive: true });
    fs.writeFileSync(path.join(root, 'notices', f, 'index.json'), `${JSON.stringify({ schema: 1, appId: f, notices: [] }, null, 2)}\n`);
  }
  if (git) {
    const g = (...a) => execFileSync('git', ['-C', root, ...a], { stdio: 'pipe' });
    g('init', '-q', '-b', 'main');
    g('config', 'user.name', 'test'); g('config', 'user.email', 'test@example.invalid'); g('config', 'commit.gpgsign', 'false');
    g('add', '-A'); g('commit', '-q', '-m', 'base');
  }
  return root;
}

function snapshot(root) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else out[path.relative(root, p)] = fs.readFileSync(p, 'utf8');
  } };
  walk(root);
  return out;
}

const read = (root, p) => fs.readFileSync(path.join(root, p), 'utf8');
const readJson = (root, p) => JSON.parse(read(root, p));

/** The file on disk passes the JSON schema and the full validator (with its content-file checks). */
function assertValidOnDisk(root, appId) {
  const doc = readJson(root, `notices/${appId}/index.json`);
  assert.deepEqual(schemaErrors(doc), [], 'schema');
  const r = validate(doc, { folder: appId, readFile: (p) => { try { return read(root, p); } catch { return null; } }, hasFile: (p) => fs.existsSync(path.join(root, p)) });
  assert.deepEqual(r.errors, [], 'notices-validate');
  return doc;
}

const goodText = () => ({
  id: 'winter-event-2026', type: 'feature', mode: 'text', priority: 5, startKst: '2026-12-24 09:00', endKst: '2027-01-05 09:00',
  platforms: ['ios', 'android'], minAppVersion: '1.0.3', maxAppVersion: '', show: 'daily', dont_show_again: 'today',
  texts: { ko: { title: '겨울 이벤트', body: '옷장에서 새 옷을 받아 보세요.\n12월 24일부터!' }, en: { title: 'Winter event', body: 'Get new clothes in the wardrobe.' }, ja: { title: '冬のイベント', body: '' } },
  buttons: [{ text: { ko: '옷장 열기', en: 'Open wardrobe' }, action: 'screen:wardrobe' }, { label_id: 'KK_NOTICE_LATER', action: 'enter' }],
});

// --------------------------------------------------------------------------------------------------------------- tests
test('schema checker itself catches a bad file', () => {
  assert.ok(schemaErrors({ schema: 1, appId: 'x', notices: [{ id: 'a', type: 'promo' }] }).length > 0);
  assert.deepEqual(schemaErrors({ schema: 1, appId: 'x', notices: [] }), []);
});

test('KST input becomes UTC, and back', () => {
  assert.equal(lib.kstToUtc('2026-12-24 09:00'), '2026-12-24T00:00:00Z');
  assert.equal(lib.kstToUtc('2026-12-24T08:30'), '2026-12-23T23:30:00Z');
  assert.equal(lib.kstToUtc('2027-01-01 00:00:15'), '2026-12-31T15:00:15Z');
  assert.equal(lib.utcToKst('2026-12-24T00:00:00Z'), '2026-12-24 09:00');
  assert.throws(() => lib.kstToUtc('2026-02-30 10:00'), lib.InputError);
  assert.throws(() => lib.kstToUtc('24.12.2026'), lib.InputError);
});

test('add a text notice: schema-valid index.json and content files', () => {
  const root = makeRepo();
  const r = lib.saveNotice(root, 'demo', goodText(), { create: true });
  const doc = assertValidOnDisk(root, 'demo');
  const n = doc.notices[0];
  assert.deepEqual(Object.keys(doc), ['schema', 'appId', 'updatedAt', 'notices']);
  assert.equal(n.startAt, '2026-12-24T00:00:00Z');
  assert.equal(n.endAt, '2027-01-05T00:00:00Z');
  assert.deepEqual(n.langs, ['ko', 'en', 'ja']);
  assert.equal(n.maxAppVersion, undefined, 'empty fields are left out');
  assert.equal(n.dont_show_again, 'today');
  assert.equal(read(root, 'notices/demo/winter-event-2026/content.ko.txt'), '겨울 이벤트\n옷장에서 새 옷을 받아 보세요.\n12월 24일부터!\n');
  assert.equal(read(root, 'notices/demo/winter-event-2026/content.ja.txt'), '冬のイベント\n');
  assert.equal(r.written.length, 4);
  // round trip: what the editor loads is what was saved
  const back = lib.noticeToInput(root, 'demo', n);
  assert.deepEqual(back.texts.ko, goodText().texts.ko);
  assert.equal(back.startKst, '2026-12-24 09:00');
});

test('web notice: page written, kept on edit without html, removed when switched to text', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'common', { id: 'news-web', type: 'info', mode: 'web', title: { ko: '소식', en: 'News', ja: '' }, html: '<h1>Hi</h1>',
    buttons: [{ label_id: 'KK_NOTICE_MORE', action: 'url:https://example.com/a?b=1', then: 'enter' }] }, { create: true });
  let doc = assertValidOnDisk(root, 'common');
  assert.deepEqual(doc.notices[0].title, { ko: '소식', en: 'News' });
  assert.equal(read(root, 'notices/common/news-web/index.html'), '<h1>Hi</h1>\n');
  lib.saveNotice(root, 'common', { id: 'news-web', type: 'info', mode: 'web', title: { ko: '소식2', en: 'News 2' } });
  assert.equal(read(root, 'notices/common/news-web/index.html'), '<h1>Hi</h1>\n');
  lib.saveNotice(root, 'common', { id: 'news-web', type: 'info', mode: 'text', texts: { ko: { title: '소식' }, en: { title: 'News' } } });
  doc = assertValidOnDisk(root, 'common');
  assert.equal(doc.notices[0].mode, 'text');
  assert.ok(!fs.existsSync(path.join(root, 'notices/common/news-web/index.html')));
});

test('edit: dropped language file removed; id cannot change', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'demo', goodText(), { create: true });
  const input = goodText(); delete input.texts.ja;
  lib.saveNotice(root, 'demo', input);
  assertValidOnDisk(root, 'demo');
  assert.ok(!fs.existsSync(path.join(root, 'notices/demo/winter-event-2026/content.ja.txt')));
  assert.throws(() => lib.saveNotice(root, 'demo', { ...goodText(), id: 'renamed' }, { originalId: 'winter-event-2026' }), /cannot change/);
});

test('force_update: built-in text allowed, minSupportedVersion required', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'demo', { id: 'fu-120', type: 'force_update', minSupportedVersion: '1.2.0', buttons: [{ label_id: 'UPDATE', action: 'store' }] }, { create: true });
  const doc = assertValidOnDisk(root, 'demo');
  assert.equal(doc.notices[0].langs, undefined);
});

const BAD = [
  ['missing English text', (i) => { delete i.texts.en; }, 'English text required'],
  ['missing Korean text', (i) => { i.texts.ko = { title: '', body: '' }; }, 'Korean text required'],
  ['title on two lines', (i) => { i.texts.ko.title = 'a\nb'; }, 'one line'],
  ['body without title', (i) => { i.texts.en = { title: '', body: 'x' }; }, 'title (first line) required'],
  ['unknown language', (i) => { i.texts.xx = { title: 'x' }; }, 'unknown language'],
  ['end before start', (i) => { i.endKst = '2026-12-01 00:00'; }, 'endAt must be after startAt'],
  ['impossible KST date', (i) => { i.startKst = '2026-13-01 10:00'; }, 'not a real date-time'],
  ['KST in another format', (i) => { i.endKst = '05.01.2027'; }, 'not a KST date-time'],
  ['KST and UTC both', (i) => { i.startAt = '2026-12-24T00:00:00Z'; }, 'not both'],
  ['http link', (i) => { i.buttons[0].action = 'url:http://example.com'; }, 'must be enter, store'],
  ['unknown screen', (i) => { i.buttons[0].action = 'screen:shop'; }, 'must be enter, store'],
  ['three buttons', (i) => { i.buttons.push({ label_id: 'KK_NOTICE_OK', action: 'enter' }); }, '1 or 2 buttons'],
  ['label_id and text', (i) => { i.buttons[0].label_id = 'KK_NOTICE_OK'; }, 'either "label_id" or "text"'],
  ['button text without en', (i) => { i.buttons[0].text = { ko: '열기' }; }, '"en" text required'],
  ['then on a non-url', (i) => { i.buttons[1].then = 'enter'; }, 'only for url actions'],
  ['bad id', (i) => { i.id = 'Winter Event'; }, 'lower case letters'],
  ['path in id', (i) => { i.id = '../../etc'; }, 'lower case letters'],
  ['bad type', (i) => { i.type = 'promo'; }, 'type: choose one of'],
  ['bad version', (i) => { i.minAppVersion = '1.2'; }, 'must be a version'],
  ['min above max', (i) => { i.maxAppVersion = '1.0.0'; }, 'minAppVersion is above maxAppVersion'],
  ['force_update without minSupportedVersion', (i) => { i.type = 'force_update'; }, 'needs "minSupportedVersion"'],
  ['minSupportedVersion on feature', (i) => { i.minSupportedVersion = '1.0.0'; }, 'for force_update only'],
  ['bad platform', (i) => { i.platforms = ['web']; }, '"platforms" must list ios'],
  ['bad show', (i) => { i.show = 'weekly'; }, '"show" must be one of'],
  ['bad dont_show_again', (i) => { i.dont_show_again = 'week'; }, 'forever or today'],
  ['priority not an integer', (i) => { i.priority = '1.5'; }, 'not a whole number'],
  ['web without page', (i) => { i.mode = 'web'; i.title = { ko: '소식', en: 'News' }; }, 'index.html is missing'],
];

for (const [name, mutate, expect] of BAD) {
  test(`refused, nothing written: ${name}`, () => {
    const root = makeRepo();
    const before = snapshot(root);
    const input = goodText(); mutate(input);
    assert.throws(() => lib.saveNotice(root, 'demo', input, { create: true }), (e) => e instanceof lib.InputError && e.errors.some((x) => x.includes(expect)) || assert.fail(`expected "${expect}", got ${e.errors ?? e.message}`));
    assert.deepEqual(snapshot(root), before);
  });
}

test('refused: duplicate id on create, unknown app, existing invalid file', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'demo', goodText(), { create: true });
  const before = snapshot(root);
  assert.throws(() => lib.saveNotice(root, 'demo', goodText(), { create: true }), /already exists/);
  assert.throws(() => lib.saveNotice(root, 'nope', goodText(), { create: true }), /not an app/);
  assert.throws(() => lib.saveNotice(root, '_template', goodText(), { create: true }), /not an app/);
  assert.deepEqual(snapshot(root), before);
  // a hand-broken file blocks saves until fixed
  fs.writeFileSync(path.join(root, 'notices/common/index.json'), '{"schema": 1, "appId": "common", "notices": [{"id": "x", "type": "promo"}]}');
  assert.throws(() => lib.saveNotice(root, 'common', { ...goodText(), id: 'ok' }, { create: true }), /"type" must be one of/);
});

test('new app folder is created on first save', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'other', goodText(), { create: true });
  assertValidOnDisk(root, 'other');
});

test('service switch: off with a message, degraded keeps it, on cleans up', () => {
  const root = makeRepo();
  const r = lib.setService(root, 'common', { online: 'off', block: true, message: { ko: { title: '서버 점검', body: '30분' }, en: { title: 'Maintenance', body: '30 min' } } });
  let doc = assertValidOnDisk(root, 'common');
  assert.match(r.createdId, /^service-off-\d{8}-\d{4}$/);
  assert.deepEqual(doc.service, { online: 'off', message_id: r.createdId, block: true });
  assert.equal(doc.notices[0].type, 'outage');
  assert.equal(doc.notices[0].maxAppVersion, '0.0.0', 'message-only: never a launch popup by itself');
  lib.setService(root, 'common', { online: 'degraded' });
  doc = assertValidOnDisk(root, 'common');
  assert.deepEqual(doc.service, { online: 'degraded', message_id: r.createdId });
  assert.throws(() => lib.deleteNotice(root, 'common', r.createdId), /service message/);
  lib.setService(root, 'common', { online: 'on' });
  doc = assertValidOnDisk(root, 'common');
  assert.deepEqual(doc.service, { online: 'on' });
  assert.equal(doc.notices.length, 0);
  assert.ok(!fs.existsSync(path.join(root, 'notices/common', r.createdId)));
});

test('service switch refusals', () => {
  const root = makeRepo();
  const before = snapshot(root);
  assert.throws(() => lib.setService(root, 'demo', { online: 'degraded', block: true }), /only with online "off"/);
  assert.throws(() => lib.setService(root, 'demo', { online: 'off', message_id: 'nope' }), /not a notice id/);
  assert.throws(() => lib.setService(root, 'demo', { online: 'down' }), /online: choose/);
  assert.throws(() => lib.setService(root, 'demo', { online: 'off', message: { ko: { title: '점검' } } }), /English text required/);
  assert.deepEqual(snapshot(root), before);
});

test('delete removes the notice and its folder', () => {
  const root = makeRepo();
  lib.saveNotice(root, 'demo', goodText(), { create: true });
  lib.deleteNotice(root, 'demo', 'winter-event-2026');
  const doc = assertValidOnDisk(root, 'demo');
  assert.equal(doc.notices.length, 0);
  assert.ok(!fs.existsSync(path.join(root, 'notices/demo/winter-event-2026')));
});

test('publish: new local branch + commit of notices/ only, never pushes', () => {
  const root = makeRepo({ git: true });
  const g = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
  const mainBefore = g('rev-parse', 'main');
  assert.throws(() => lib.publish(root), /nothing to publish/);
  lib.saveNotice(root, 'demo', goodText(), { create: true });
  fs.writeFileSync(path.join(root, 'apps/demo/config.json'), '{"x": 1}\n'); // not under notices/: must stay out
  assert.throws(() => lib.publish(root, { branch: 'main' }), /not allowed/);
  assert.throws(() => lib.publish(root, { branch: 'bad..name' }), /not a valid branch/);
  const r = lib.publish(root, { branch: 'notices/test-1' });
  assert.equal(r.branch, 'notices/test-1');
  assert.equal(r.pushed, false);
  assert.equal(g('rev-parse', '--abbrev-ref', 'HEAD'), 'notices/test-1');
  assert.equal(g('rev-parse', 'main'), mainBefore, 'main untouched');
  const files = g('show', '--name-only', '--format=', 'HEAD').split('\n').sort();
  assert.deepEqual(files, ['notices/demo/index.json', 'notices/demo/winter-event-2026/content.en.txt',
    'notices/demo/winter-event-2026/content.ja.txt', 'notices/demo/winter-event-2026/content.ko.txt']);
  assert.match(r.diff, /\+\s+"id": "winter-event-2026"/);
  assert.match(g('status', '--porcelain'), /apps\/demo\/config.json/);
  assert.equal(g('remote'), '');
  // an invalid notices file blocks publishing
  fs.writeFileSync(path.join(root, 'notices/demo/index.json'), '{"schema": 2, "appId": "demo", "notices": []}');
  assert.throws(() => lib.publish(root, { branch: 'notices/test-2' }), /"schema" must be 1/);
});

test('publish code has no push', () => {
  const src = fs.readFileSync(path.join(REPO, 'tools/admin/lib.mjs'), 'utf8') + fs.readFileSync(path.join(REPO, 'tools/admin/server.mjs'), 'utf8') + fs.readFileSync(CLI, 'utf8');
  assert.ok(!/['"]push['"]/.test(src), 'no git push call anywhere');
});

test('server: token, Host and Origin checks; save valid, refuse invalid', async () => {
  const root = makeRepo();
  const { server, token } = createAdminServer({ root, token: 't'.repeat(48) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const call = (method, p, body, headers = {}) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token, ...headers }, body: body && JSON.stringify(body) });
  try {
    const page = await (await fetch(`${base}/`)).text();
    assert.ok(page.includes(token), 'token served in the page');
    assert.equal((await fetch(`${base}/api/state`)).status, 403);
    assert.equal((await call('GET', '/api/state', null, { 'X-Admin-Token': 'x'.repeat(48) })).status, 403);
    assert.equal((await call('POST', '/api/notice', { app: 'demo', input: goodText(), create: true }, { Origin: 'https://evil.example' })).status, 403);
    const st = await (await call('GET', '/api/state')).json();
    assert.deepEqual(st.apps.map((a) => a.id), ['common', 'demo', 'other']);
    const before = snapshot(root);
    const chk = await (await call('POST', '/api/check', { app: 'demo', input: { ...goodText(), texts: { ko: { title: 'x' } } }, create: true })).json();
    assert.equal(chk.ok, false);
    assert.ok(chk.errors.some((e) => e.includes('English')));
    const bad = await call('POST', '/api/notice', { app: 'demo', input: { ...goodText(), endKst: '2020-01-01 00:00' }, create: true });
    assert.equal(bad.status, 422);
    assert.deepEqual(snapshot(root), before);
    const ok = await call('POST', '/api/notice', { app: 'demo', input: goodText(), create: true });
    assert.equal(ok.status, 200);
    assertValidOnDisk(root, 'demo');
    const svc = await call('POST', '/api/service', { app: 'demo', service: { online: 'degraded', message_id: 'winter-event-2026' } });
    assert.equal(svc.status, 200);
    assert.deepEqual(assertValidOnDisk(root, 'demo').service, { online: 'degraded', message_id: 'winter-event-2026' });
    const detail = await (await call('GET', '/api/app?app=demo')).json();
    assert.equal(detail.notices[0].input.texts.en.title, 'Winter event');
    const rebind = await new Promise((resolve) => {
      import('node:http').then(({ request }) => {
        const req = request({ host: '127.0.0.1', port, path: '/api/state', headers: { Host: 'evil.example', 'X-Admin-Token': token } }, (res) => resolve(res.statusCode));
        req.end();
      });
    });
    assert.equal(rebind, 421);
  } finally { server.close(); }
});

// ------------------------------------------------------------------------------------------- Kong World report review
// A stand-in kong-world Worker on 127.0.0.1: records each request, answers /safety/* like the real operator routes.
async function fakeWorld(answer) {
  const { createServer } = await import('node:http');
  const seen = [];
  const world = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, key: req.headers['x-operator-key'], body: body ? JSON.parse(body) : null });
      const [status, out] = answer(req.method, req.url, body ? JSON.parse(body) : null);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => world.listen(0, '127.0.0.1', r));
  return { world, seen, base: `http://127.0.0.1:${world.address().port}` };
}
async function adminWith(reports) {
  const { server, token } = createAdminServer({ root: makeRepo(), token: 'r'.repeat(48), reports });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, p, body, headers = {}) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token, ...headers }, body: body && JSON.stringify(body) });
  return { server, token, base, call };
}

test('reports: the page is served with the token; /api/reports needs it and forwards with the operator key, never shown', async () => {
  const { reportsApi } = await import('./reports.mjs');
  const KEY = 'operator-key-fixture-1234567890';
  const w = await fakeWorld((method, url) => (url.startsWith('/safety/reports')
    ? [200, { scopes: [{ scope: 'global', targets: [{ key: '00000000000000aa', open: 2 }] }] }]
    : url.startsWith('/safety/target') ? [200, { scope: 'global', key: '00000000000000aa', reports: [], decisions: [] }]
      : url.startsWith('/safety/log') ? [200, { room: true, lines: [{ mid: '3', text: 'hi' }] }] : [404, { error: 'not_found' }]));
  const a = await adminWith(reportsApi({ base: w.base, key: KEY }));
  try {
    const page = await (await fetch(`${a.base}/reports`)).text();
    assert.ok(page.includes(a.token) && !page.includes(KEY), 'token in the page, operator key not');
    assert.ok((await (await fetch(`${a.base}/`)).text()).includes('href="/reports"'), 'menu entry on the notice admin');
    assert.ok((await (await fetch(`${a.base}/reports.js`)).text()).includes('/api/reports/decide'));
    assert.equal((await fetch(`${a.base}/api/reports`)).status, 403, 'no admin token');
    assert.equal(w.seen.length, 0);
    const cfg = await (await a.call('GET', '/api/reports/config')).json();
    assert.deepEqual(cfg, { configured: true, world: w.base });
    const res = await a.call('GET', '/api/reports?status=all');
    const text = await res.text();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(text).scopes[0].targets[0].open, 2);
    assert.ok(!text.includes(KEY));
    assert.deepEqual([w.seen[0].url, w.seen[0].key], ['/safety/reports?status=all', KEY]);
    await a.call('GET', '/api/reports/target?scope=global&key=00000000000000aa');
    assert.equal(w.seen[1].url, '/safety/target?scope=global&key=00000000000000aa');
    const log = await (await a.call('GET', '/api/reports/log?scope=global&world=public:ABCDEFGH&around=5&stage=1&uid=00000000000000aa&x=1')).json();
    assert.deepEqual(log.lines, [{ mid: '3', text: 'hi' }]);
    assert.equal(w.seen[2].url, '/safety/log?scope=global&world=public%3AABCDEFGH&around=5&stage=1&uid=00000000000000aa');
    assert.equal((await a.call('GET', '/api/reports/target?scope=global')).status, 422, 'key required');
  } finally { a.server.close(); w.world.close(); }
});

test('reports: decide sends only sanction / warn / dismiss with the allowed fields; Worker errors come back readable', async () => {
  const { reportsApi } = await import('./reports.mjs');
  const w = await fakeWorld((method, url, body) => (body?.key === 'none'
    ? [400, { error: 'no_open_reports' }] : [200, { scope: 'global', decision: { id: 7, action: body?.action }, delivered: 1 }]));
  const a = await adminWith(reportsApi({ base: w.base, key: 'k'.repeat(32) }));
  try {
    assert.equal((await a.call('POST', '/api/reports/decide', { scope: 'global', key: 'x', action: 'ban' })).status, 422);
    assert.equal(w.seen.length, 0, 'refused before the Worker');
    const ok = await (await a.call('POST', '/api/reports/decide', { scope: 'global', key: '00000000000000aa', action: 'sanction',
      reason_code: 'spam', note: '  repeat  ', reports: [1, 'x', 2], until: 0, step: 6 })).json();
    assert.equal(ok.decision.id, 7);
    assert.deepEqual(w.seen[0].body, { scope: 'global', key: '00000000000000aa', action: 'sanction', reports: [1, 2], reason_code: 'spam', note: 'repeat' },
      'the ladder step and duration are the Worker\'s, never the page\'s');
    const twice = await a.call('POST', '/api/reports/decide', { scope: 'global', key: 'none', action: 'sanction' });
    assert.equal(twice.status, 422);
    assert.match((await twice.json()).errors[0], /no_open_reports/);
  } finally { a.server.close(); w.world.close(); }
});

test('reports: without KONG_OPERATOR_KEY nothing is sent; a refused key and an unreachable Worker are explained', async () => {
  const { reportsApi } = await import('./reports.mjs');
  const w = await fakeWorld(() => [403, { op: 'denied' }]);
  const none = await adminWith(reportsApi({ base: w.base, key: '' }));
  const wrong = await adminWith(reportsApi({ base: w.base, key: 'wrong' }));
  const gone = await adminWith(reportsApi({ base: 'http://127.0.0.1:9', key: 'k' }));
  try {
    assert.deepEqual(await (await none.call('GET', '/api/reports/config')).json(), { configured: false, world: w.base });
    const off = await none.call('GET', '/api/reports');
    assert.equal(off.status, 503);
    assert.match((await off.json()).errors[0], /KONG_OPERATOR_KEY/);
    assert.equal(w.seen.length, 0);
    const refused = await wrong.call('GET', '/api/reports');
    assert.equal(refused.status, 502);
    assert.match((await refused.json()).errors[0], /refused the operator key/);
    const down = await gone.call('GET', '/api/reports');
    assert.equal(down.status, 502);
    assert.match((await down.json()).errors[0], /unreachable/);
  } finally { for (const x of [none, wrong, gone]) x.server.close(); w.world.close(); }
});

test('reports page script: every Worker value is escaped before it reaches the page', () => {
  const src = fs.readFileSync(path.join(REPO, 'tools/admin/public/reports.js'), 'utf8');
  for (const field of ['l.text', 'l.nick', 'r.verify.text', 'x.note', 'd.uid', 'r.world'])
    assert.ok(src.includes(`esc(${field}`) || !src.includes('${' + field), `${field} escaped`);
  assert.ok(!src.includes('innerHTML = d.') && !src.includes('KONG_OPERATOR_KEY ='), 'no raw values, no key');
});

test('preview follows KongKit: default buttons, order, box row, blocking, banner, web', async () => {
  const pv = await import('./public/preview.js');
  assert.deepEqual(pv.feedButtons({ type: 'update' }).map((b) => b.label_id), ['UPDATE', 'KK_NOTICE_LATER']);
  assert.deepEqual(pv.feedButtons({ type: 'force_update' }).map((b) => b.label_id), ['UPDATE']);
  assert.deepEqual(pv.feedButtons({ type: 'info' }).map((b) => b.label_id), ['KK_NOTICE_OK']);
  assert.deepEqual(pv.feedButtons({ type: 'update' }, true).map((b) => b.action), ['store'], 'blocking drops enter');
  assert.equal(pv.ICONS.feature, 'idea');
  const text = { ko: { title: '제목', body: '본문' }, en: { title: 'Title', body: 'Body' } };
  const upd = pv.noticeScreen({ type: 'update', mode: 'text', dont_show_again: 'today', texts: text }, 'ko');
  assert.ok(upd.indexOf('kk-hide') < upd.indexOf('kk-btn primary'), 'box row above the buttons');
  assert.ok(upd.indexOf('>업데이트<') < upd.indexOf('>나중에<'), 'primary first');
  assert.match(upd, /오늘 하루 보지 않기/);
  assert.match(upd, /kk-dim/);
  const fu = pv.noticeScreen({ type: 'force_update', minSupportedVersion: '1.2.0', texts: {} }, 'ko');
  assert.match(fu, /kk-panel/);
  assert.doesNotMatch(fu, /kk-hide|kk-x|kk-dim|g-close|close\.png/, 'no box, no close, no dim');
  assert.match(fu, /업데이트가 필요합니다/);
  assert.equal((fu.match(/kk-btn/g) || []).length, 1);
  const deg = pv.serviceScreen({ online: 'degraded' }, null, 'ko');
  assert.match(deg, /kk-banner[\s\S]*접속이 불안정할 수 있어요/);
  assert.doesNotMatch(deg, /kk-card|kk-dim/, 'a strip, not a popup');
  const off = pv.serviceScreen({ online: 'off' }, null, 'ko');
  assert.match(off, /kk-card[\s\S]*서버 점검 중이에요[\s\S]*오늘 하루 보지 않기/);
  assert.match(pv.serviceScreen({ online: 'off', block: true }, null, 'ko'), /kk-panel/);
  const webA = pv.noticeScreen({ type: 'info', mode: 'web', title: { ko: '소식', en: 'News' } }, 'ko', { platform: 'android' });
  assert.ok(webA.indexOf('자세히 보기') < webA.indexOf('>확인<'));
  assert.match(pv.noticeScreen({ type: 'info', mode: 'web', title: { ko: '소식', en: 'News' } }, 'ko', { platform: 'ios' }), /<iframe sandbox=""/);
});

test('server: --icons folder served by safe name only', async () => {
  const root = makeRepo();
  const icons = path.join(root, 'icons');
  fs.mkdirSync(icons);
  fs.writeFileSync(path.join(icons, 'info.png'), 'png');
  const { server } = createAdminServer({ root, icons });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/icons/info.png`)).status, 200);
    assert.equal((await fetch(`${base}/icons/timer.png`)).status, 404);
    assert.equal((await fetch(`${base}/icons/..%2Fnotices%2Fdemo%2Findex.json`)).status, 404);
  } finally { server.close(); }
  assert.throws(() => createAdminServer({ root, icons: root }), /no info\.png/);
});

test('CLI: add, list, edit, service, refuse invalid', () => {
  const root = makeRepo();
  const run = (...a) => spawnSync(process.execPath, [CLI, ...a, '--root', root], { encoding: 'utf8' });
  let r = run('add', 'demo', '--id', 'cli-1', '--type', 'info', '--start', '2026-12-24 09:00', '--ko', '공지\\n본문', '--en', 'Notice\\nBody',
    '--button', 'label=KK_NOTICE_MORE;action=url:https://example.com/?a=1;then=enter', '--dont-show', 'today', '--platforms', 'ios');
  assert.equal(r.status, 0, r.stderr);
  let doc = assertValidOnDisk(root, 'demo');
  assert.equal(doc.notices[0].startAt, '2026-12-24T00:00:00Z');
  assert.deepEqual(doc.notices[0].buttons, [{ label_id: 'KK_NOTICE_MORE', action: 'url:https://example.com/?a=1', then: 'enter' }]);
  assert.equal(read(root, 'notices/demo/cli-1/content.ko.txt'), '공지\n본문\n');
  r = run('edit', 'demo', 'cli-1', '--end', '2027-01-01 00:00', '--platforms', 'all', '--no-buttons');
  assert.equal(r.status, 0, r.stderr);
  doc = assertValidOnDisk(root, 'demo');
  assert.equal(doc.notices[0].endAt, '2026-12-31T15:00:00Z');
  assert.equal(doc.notices[0].platforms, undefined);
  assert.equal(doc.notices[0].buttons, undefined);
  const before = snapshot(root);
  r = run('add', 'demo', '--id', 'cli-2', '--type', 'info', '--ko', '공지');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /refused[\s\S]*English text required/);
  r = run('edit', 'demo', 'cli-1', '--end', '2020-01-01 00:00');
  assert.equal(r.status, 1);
  assert.deepEqual(snapshot(root), before);
  r = run('add', 'demo', '--id', 'cli-3', '--type', 'info', '--ko', 'a', '--en', 'b', '--dry-run');
  assert.equal(r.status, 0);
  assert.deepEqual(snapshot(root), before);
  r = run('service', 'demo', 'off', '--ko', '점검\\n곧 끝나요', '--en', 'Maintenance\\nSoon over');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(assertValidOnDisk(root, 'demo').service.online, 'off');
  r = run('list');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /demo\s+off/);
  r = run('show', 'demo', 'cli-1');
  assert.equal(JSON.parse(r.stdout).texts.en.title, 'Notice');
  assert.equal(run('bogus').status, 2);
});
