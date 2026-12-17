#!/usr/bin/env node
// Launch notices validator (KongKit KKNotice). A plain ES module with no dependencies and no repo glue, so an admin page
// can import it in the browser:
//   import { validate, validateLegacy, validateStoreUrls } from './notices-validate.mjs';
//   validate(doc, { folder, hasFile, readFile, now }) -> { errors: string[], warnings: string[] }
// Format: schema/notice-index.schema.json (every field documented there). Checks beyond the schema: unique ids, UTC
// dates and their order, ko + en texts, version strings and ranges, https-only URLs, the screen allow-list, 1-2 buttons,
// the service message id, and (when hasFile / readFile are given) that each text notice has content.<lang>.txt for every
// listed language with a title line and each web notice has its index.html.
// CLI: node tools/notices-validate.mjs            all notices/*/index.json, apps/*/notices.json, apps/*/config.json storeUrls
//      node tools/notices-validate.mjs <file...>  just those files
//      node tools/notices-validate.mjs --selftest the built-in good / bad samples (CI runs it)
// Exit 1 on any error.

export const TYPES = ['outage', 'feature', 'update', 'force_update', 'info'];
export const MODES = ['text', 'web'];
export const SHOW = ['once', 'daily', 'every_launch'];
export const DONT_SHOW = ['forever', 'today'];
export const SCREENS = ['wardrobe', 'rankings', 'settings', 'village'];
export const SERVICE = ['on', 'off', 'degraded'];
export const LANGS = ['ko', 'en', 'ja', 'zh_CN', 'zh_TW', 'es', 'fr', 'de', 'pt_BR', 'ru', 'it', 'tr', 'id', 'vi', 'th', 'ar',
  'hi', 'bn', 'ur', 'ms', 'pl', 'uk', 'nl', 'sv', 'da', 'nb', 'fi'];
const NOTICE_KEYS = ['id', 'type', 'mode', 'priority', 'startAt', 'endAt', 'platforms', 'minAppVersion', 'maxAppVersion',
  'minSupportedVersion', 'show', 'dont_show_again', 'langs', 'title', 'buttons'];
const ID = /^[a-z0-9-]+$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const LABEL_ID = /^[A-Z0-9_]+$/;

export function compareVersions(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  return 0;
}

export function validAction(action) {
  if (typeof action !== 'string') return false;
  if (['enter', 'store', 'quit'].includes(action)) return true;
  if (action.startsWith('url:')) return isHttps(action.slice(4));
  if (action.startsWith('screen:')) return SCREENS.includes(action.slice(7));
  return false;
}

export function isHttps(u) {
  if (typeof u !== 'string' || !u.startsWith('https://')) return false;
  try { const x = new URL(u); return x.protocol === 'https:' && !!x.hostname && !x.username && !x.password; } catch { return false; }
}

function isObject(v) { return typeof v === 'object' && v !== null && !Array.isArray(v); }

function localized(v, at, errors) {
  if (!isObject(v)) return errors.push(`${at}: must be an object of texts per language`);
  for (const k of ['ko', 'en']) if (typeof v[k] !== 'string' || !v[k].trim()) errors.push(`${at}: "${k}" text required`);
  for (const [k, t] of Object.entries(v)) {
    if (!LANGS.includes(k)) errors.push(`${at}.${k}: unknown language (use ${LANGS.join(' ')})`);
    else if (typeof t !== 'string' || !t.trim()) errors.push(`${at}.${k}: empty`);
  }
}

function utc(v, at, errors) {
  if (typeof v !== 'string' || !UTC.test(v) || Number.isNaN(Date.parse(v))) {
    errors.push(`${at}: "${v}" is not a UTC date-time like 2026-12-24T00:00:00Z`);
    return NaN;
  }
  return Date.parse(v);
}

/**
 * Validates one notices index (notices/<folder>/index.json).
 * opts.folder: expected appId (folder name); opts.hasFile(relPath) / opts.readFile(relPath) -> string|null: content checks
 * (paths relative to the repo, e.g. notices/wordcurve/maint-1/content.ko.txt); opts.now (ms) for expiry warnings.
 */
export function validate(doc, opts = {}) {
  const errors = [], warnings = [];
  const folder = opts.folder;
  if (!isObject(doc)) return { errors: ['the file must be a JSON object'], warnings };
  if (doc.schema !== 1) errors.push('"schema" must be 1');
  for (const k of Object.keys(doc)) if (!['schema', 'appId', 'updatedAt', 'service', 'notices'].includes(k)) errors.push(`unknown key "${k}"`);
  if (typeof doc.appId !== 'string' || !ID.test(doc.appId)) errors.push('"appId" must be lower case letters, digits, dashes');
  else if (folder && doc.appId !== folder) errors.push(`"appId" "${doc.appId}" must equal the folder name "${folder}"`);
  if (doc.updatedAt !== undefined) utc(doc.updatedAt, 'updatedAt', errors);
  if (!Array.isArray(doc.notices)) { errors.push('"notices" must be an array'); return { errors, warnings }; }
  const ids = new Set();
  doc.notices.forEach((n, i) => {
    const at = `notices[${i}]${n && n.id ? ` (${n.id})` : ''}`;
    if (!isObject(n)) return errors.push(`${at}: must be an object`);
    for (const k of Object.keys(n)) if (!NOTICE_KEYS.includes(k)) errors.push(`${at}: unknown key "${k}"`);
    if (typeof n.id !== 'string' || !ID.test(n.id)) errors.push(`${at}: "id" must be lower case letters, digits, dashes`);
    else if (ids.has(n.id)) errors.push(`${at}: duplicate id "${n.id}"`);
    else ids.add(n.id);
    if (!TYPES.includes(n.type)) errors.push(`${at}: "type" must be one of ${TYPES.join(', ')}`);
    const mode = n.mode ?? 'text';
    if (!MODES.includes(mode)) errors.push(`${at}: "mode" must be text or web`);
    if (n.priority !== undefined && !Number.isInteger(n.priority)) errors.push(`${at}: "priority" must be an integer`);
    const start = n.startAt !== undefined ? utc(n.startAt, `${at}.startAt`, errors) : NaN;
    const end = n.endAt !== undefined ? utc(n.endAt, `${at}.endAt`, errors) : NaN;
    if (!Number.isNaN(start) && !Number.isNaN(end) && end <= start) errors.push(`${at}: endAt must be after startAt`);
    if (!Number.isNaN(end) && end <= (opts.now ?? Date.now())) warnings.push(`${at}: already ended (${n.endAt}); remove it`);
    if (n.platforms !== undefined && (!Array.isArray(n.platforms) || !n.platforms.length || n.platforms.some((p) => !['ios', 'android'].includes(p))))
      errors.push(`${at}: "platforms" must list ios and / or android`);
    for (const k of ['minAppVersion', 'maxAppVersion', 'minSupportedVersion'])
      if (n[k] !== undefined && (typeof n[k] !== 'string' || !SEMVER.test(n[k]))) errors.push(`${at}: "${k}" must be a version like 1.2.3`);
    if (SEMVER.test(n.minAppVersion ?? '') && SEMVER.test(n.maxAppVersion ?? '') && compareVersions(n.minAppVersion, n.maxAppVersion) > 0)
      errors.push(`${at}: minAppVersion is above maxAppVersion`);
    if (n.type === 'force_update' && !SEMVER.test(n.minSupportedVersion ?? '')) errors.push(`${at}: force_update needs "minSupportedVersion"`);
    if (n.type !== 'force_update' && n.minSupportedVersion !== undefined) errors.push(`${at}: "minSupportedVersion" is for force_update only`);
    if (n.show !== undefined && !SHOW.includes(n.show)) errors.push(`${at}: "show" must be one of ${SHOW.join(', ')}`);
    if (n.dont_show_again !== undefined && !DONT_SHOW.includes(n.dont_show_again)) errors.push(`${at}: "dont_show_again" must be forever or today`);
    if (n.title !== undefined) localized(n.title, `${at}.title`, errors);
    if (mode === 'text') {
      const langs = n.langs ?? ['ko', 'en'];
      if (!Array.isArray(langs) || langs.some((l) => !LANGS.includes(l))) errors.push(`${at}: "langs" must list known languages`);
      else {
        if (!langs.includes('ko') || !langs.includes('en')) errors.push(`${at}: "langs" must include ko and en`);
        if (new Set(langs).size !== langs.length) errors.push(`${at}: "langs" has duplicates`);
        // force_update without langs uses the app's built-in update text
        if (opts.readFile && typeof n.id === 'string' && !(n.type === 'force_update' && n.langs === undefined)) for (const l of langs) {
          const p = `notices/${folder ?? doc.appId}/${n.id}/content.${l}.txt`;
          const text = opts.readFile(p);
          if (text == null) errors.push(`${at}: ${p} is missing`);
          else if (!text.split(/\r?\n/).some((line) => line.trim())) errors.push(`${at}: ${p} is empty (first line = title)`);
          else if (text.split(/\r?\n/).find((line) => line.trim()).trim().length > 40) warnings.push(`${at}: ${p} title is over 40 characters`);
        }
      }
    } else {
      if (n.langs !== undefined) errors.push(`${at}: "langs" is for text notices`);
      const p = `notices/${folder ?? doc.appId}/${n.id}/index.html`;
      if (opts.hasFile && typeof n.id === 'string' && !opts.hasFile(p)) errors.push(`${at}: ${p} is missing`);
    }
    if (n.buttons !== undefined) {
      if (!Array.isArray(n.buttons) || n.buttons.length < 1 || n.buttons.length > 2) errors.push(`${at}: "buttons" must have 1 or 2 buttons`);
      else n.buttons.forEach((b, j) => {
        const bt = `${at}.buttons[${j}]`;
        if (!isObject(b)) return errors.push(`${bt}: must be an object`);
        for (const k of Object.keys(b)) if (!['label_id', 'text', 'action', 'then'].includes(k)) errors.push(`${bt}: unknown key "${k}"`);
        if ((b.label_id === undefined) === (b.text === undefined)) errors.push(`${bt}: give either "label_id" or "text"`);
        if (b.label_id !== undefined && (typeof b.label_id !== 'string' || !LABEL_ID.test(b.label_id))) errors.push(`${bt}: "label_id" must be a string key like KK_NOTICE_OK`);
        if (b.text !== undefined) localized(b.text, `${bt}.text`, errors);
        if (!validAction(b.action)) errors.push(`${bt}: action "${b.action}" must be enter, store, quit, url:<https URL> or screen:<${SCREENS.join('|')}>`);
        if (b.then !== undefined) {
          if (!['stay', 'enter'].includes(b.then)) errors.push(`${bt}: "then" must be stay or enter`);
          if (!String(b.action).startsWith('url:')) errors.push(`${bt}: "then" is only for url actions`);
        }
        if (n.type === 'force_update' && b.action === 'enter') warnings.push(`${bt}: force_update ignores enter (it cannot be dismissed)`);
      });
    }
  });
  if (doc.service !== undefined) {
    const s = doc.service;
    if (!isObject(s)) errors.push('"service" must be an object');
    else {
      for (const k of Object.keys(s)) if (!['online', 'message_id', 'block'].includes(k)) errors.push(`service: unknown key "${k}"`);
      if (!SERVICE.includes(s.online)) errors.push(`service.online must be one of ${SERVICE.join(', ')}`);
      if (s.message_id !== undefined && s.message_id !== '' && !ids.has(s.message_id)) errors.push(`service.message_id "${s.message_id}" is not a notice id in this file`);
      if (s.block !== undefined && typeof s.block !== 'boolean') errors.push('service.block must be true or false');
      if (s.block === true && s.online !== 'off') errors.push('service.block only goes with online "off"');
    }
  }
  return { errors, warnings };
}

/** The older apps/<appId>/notices.json (schemaVersion 1; still read by every app): ids, dates, ko + en, https links. */
export function validateLegacy(doc, opts = {}) {
  const errors = [], warnings = [];
  if (!isObject(doc) || doc.schemaVersion !== 1 || !Array.isArray(doc.notices)) return { errors: ['not a schemaVersion 1 notices.json'], warnings };
  const ids = new Set();
  doc.notices.forEach((n, i) => {
    const at = `notices[${i}]${n && n.id ? ` (${n.id})` : ''}`;
    if (!isObject(n) || typeof n.id !== 'string' || !ID.test(n.id)) return errors.push(`${at}: bad id`);
    if (ids.has(n.id)) errors.push(`${at}: duplicate id`);
    ids.add(n.id);
    const day = (v) => typeof v === 'string' && (/^\d{4}-\d{2}-\d{2}$/.test(v) || UTC.test(v)) && !Number.isNaN(Date.parse(v));
    if (!day(n.date)) errors.push(`${at}: "date" must be YYYY-MM-DD or a UTC date-time`);
    if (n.endAt !== undefined && (!day(n.endAt) || Date.parse(n.endAt) <= Date.parse(n.date))) errors.push(`${at}: "endAt" must be a date after "date"`);
    localized(n.title, `${at}.title`, errors);
    localized(n.body, `${at}.body`, errors);
    if (n.linkUrl !== undefined && !isHttps(n.linkUrl)) errors.push(`${at}: linkUrl must be https`);
    for (const k of ['minAppVersion', 'maxAppVersion']) if (n[k] !== undefined && !SEMVER.test(String(n[k]))) errors.push(`${at}: ${k} must be like 1.2.3`);
  });
  if (opts.folder && opts.folder !== '_template' && doc.appId !== opts.folder) errors.push(`appId must equal the folder name "${opts.folder}"`);
  return { errors, warnings };
}

/** config.json storeUrls: the "store" action's first choice; https App Store / Google Play pages only. */
export function validateStoreUrls(cfg) {
  const errors = [];
  const urls = isObject(cfg) ? cfg.storeUrls : undefined;
  if (urls === undefined) return { errors, warnings: [] };
  if (!isObject(urls)) return { errors: ['storeUrls must be an object'], warnings: [] };
  for (const [k, u] of Object.entries(urls)) {
    if (k === 'ios' && !(isHttps(u) && /^https:\/\/apps\.apple\.com\/.*id\d+/.test(u))) errors.push(`storeUrls.ios "${u}" must be https://apps.apple.com/...id<number>`);
    else if (k === 'android' && !(isHttps(u) && /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[\w.]+/.test(u))) errors.push(`storeUrls.android "${u}" must be https://play.google.com/store/apps/details?id=<package>`);
    else if (!['ios', 'android'].includes(k)) errors.push(`storeUrls.${k}: only ios and android`);
  }
  return { errors, warnings: [] };
}

// Built-in samples: the self test proves each rule fires (CI: --selftest).
export const SAMPLES = {
  good: {
    schema: 1, appId: 'demo', service: { online: 'degraded', message_id: 'slow' },
    notices: [
      { id: 'slow', type: 'outage', priority: 5, startAt: '2026-12-20T00:00:00Z', endAt: '2026-12-21T00:00:00Z', langs: ['ko', 'en'], show: 'daily', dont_show_again: 'today' },
      { id: 'fu', type: 'force_update', minSupportedVersion: '1.2.0', buttons: [{ label_id: 'UPDATE', action: 'store' }] },
      { id: 'web-news', type: 'feature', mode: 'web', title: { ko: '소식', en: 'News' },
        buttons: [{ text: { ko: '옷장', en: 'Wardrobe' }, action: 'screen:wardrobe' }, { label_id: 'KK_NOTICE_MORE', action: 'url:https://example.com/a', then: 'enter' }] },
    ],
  },
  bad: [
    [{ schema: 2, appId: 'demo', notices: [] }, '"schema" must be 1'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info' }, { id: 'a', type: 'info' }] }, 'duplicate id'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'promo' }] }, '"type" must be one of'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', startAt: '2026-12-20' }] }, 'not a UTC date-time'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', startAt: '2026-12-20T00:00:00Z', endAt: '2026-12-19T00:00:00Z' }] }, 'endAt must be after startAt'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', langs: ['en'] }] }, 'must include ko and en'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', minAppVersion: '1.2' }] }, 'must be a version'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'force_update' }] }, 'needs "minSupportedVersion"'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', buttons: [{ label_id: 'X', action: 'url:http://example.com' }] }] }, 'must be enter, store'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', buttons: [{ label_id: 'X', action: 'screen:shop' }] }] }, 'must be enter, store'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', buttons: [{ label_id: 'A', action: 'enter' }, { label_id: 'B', action: 'enter' }, { label_id: 'C', action: 'enter' }] }] }, '1 or 2 buttons'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', mode: 'web', title: { en: 'x' } }] }, '"ko" text required'],
    [{ schema: 1, appId: 'demo', service: { online: 'off', message_id: 'nope' }, notices: [] }, 'is not a notice id'],
    [{ schema: 1, appId: 'demo', notices: [{ id: 'a', type: 'info', dont_show_again: 'week' }] }, 'forever or today'],
  ],
};

export function selfTest() {
  const out = [];
  const files = { 'notices/demo/slow/content.ko.txt': '점검 안내\n본문', 'notices/demo/slow/content.en.txt': 'Maintenance\nBody' };
  const good = validate(SAMPLES.good, { folder: 'demo', readFile: (p) => files[p] ?? null, hasFile: (p) => p === 'notices/demo/web-news/index.html', now: 0 });
  if (good.errors.length) out.push(`good sample failed: ${good.errors.join('; ')}`);
  const missing = validate(SAMPLES.good, { folder: 'demo', readFile: () => null, hasFile: () => false, now: 0 });
  if (!missing.errors.some((e) => e.includes('content.ko.txt is missing')) || !missing.errors.some((e) => e.includes('index.html is missing')))
    out.push('missing content files not reported');
  for (const [doc, expect] of SAMPLES.bad) {
    const r = validate(doc, { folder: 'demo' });
    if (!r.errors.some((e) => e.includes(expect))) out.push(`bad sample not caught (${expect}): got ${JSON.stringify(r.errors)}`);
  }
  if (!validateStoreUrls({ storeUrls: { ios: 'itms-apps://x' } }).errors.length) out.push('bad store URL not caught');
  if (validateStoreUrls({ storeUrls: { ios: 'https://apps.apple.com/app/id6846121910', android: 'https://play.google.com/store/apps/details?id=com.kongvillain.wordcurve' } }).errors.length)
    out.push('good store URLs rejected');
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- CLI
async function main(argv) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (argv.includes('--selftest')) {
    const problems = selfTest();
    if (problems.length) { console.error(problems.join('\n')); return 1; }
    console.log(`notices-validate self test: ok (${SAMPLES.bad.length} bad samples caught)`);
    return 0;
  }
  const rel = (p) => path.relative(root, path.resolve(p)).split(path.sep).join('/');
  const readFile = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } };
  const hasFile = (p) => fs.existsSync(path.join(root, p));
  let files = argv.filter((a) => !a.startsWith('--')).map(rel);
  if (!files.length) {
    const list = (dir) => (fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)) : []);
    files = [
      ...list('notices').filter((d) => hasFile(`notices/${d}/index.json`)).map((d) => `notices/${d}/index.json`),
      ...list('apps').filter((d) => hasFile(`apps/${d}/notices.json`)).map((d) => `apps/${d}/notices.json`),
      ...list('apps').filter((d) => hasFile(`apps/${d}/config.json`)).map((d) => `apps/${d}/config.json`),
    ];
  }
  let failed = 0;
  for (const f of files) {
    let doc;
    try { doc = JSON.parse(readFile(f)); } catch (e) { console.error(`FAIL ${f}: invalid JSON (${e.message})`); failed++; continue; }
    const parts = f.split('/');
    const folder = parts[1];
    let r;
    if (parts[0] === 'notices') r = validate(doc, { folder, readFile, hasFile });
    else if (f.endsWith('notices.json')) r = validateLegacy(doc, { folder });
    else r = validateStoreUrls(doc);
    for (const w of r.warnings) console.warn(`warn ${f}: ${w}`);
    if (r.errors.length) { failed++; for (const e of r.errors) console.error(`FAIL ${f}: ${e}`); }
    else if (!argv.includes('--quiet')) console.log(`ok   ${f}`);
  }
  console.log(`${files.length} files, ${failed} failed`);
  return failed ? 1 : 0;
}

// Run as a script (not when imported by tools/validate.mjs or an admin page).
if (typeof process !== 'undefined' && /(^|[\\/])notices-validate\.mjs$/.test(process.argv?.[1] ?? '')) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
