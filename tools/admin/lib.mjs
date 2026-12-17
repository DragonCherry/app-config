// Write path of the launch-notice admin (tools/admin/server.mjs) and CLI (tools/notice.mjs). No dependencies.
// Every change is built in memory, checked with tools/notices-validate.mjs against the files it would leave on disk,
// and written only when there are no errors (InputError carries the messages otherwise). publish() only creates a
// local branch + commit; nothing here ever pushes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validate, TYPES, MODES, SHOW, DONT_SHOW, SCREENS, SERVICE, LANGS } from '../notices-validate.mjs';

export { TYPES, MODES, SHOW, DONT_SHOW, SCREENS, SERVICE, LANGS };
export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LABEL_IDS = ['KK_NOTICE_OK', 'KK_NOTICE_LATER', 'KK_NOTICE_MORE', 'KK_NOTICE_QUIT', 'UPDATE', 'CLOSE'];
const KST_MS = 9 * 3600 * 1000;
const ID = /^[a-z0-9-]+$/;
const NOTICE_KEYS = ['id', 'type', 'mode', 'priority', 'startAt', 'endAt', 'platforms', 'minAppVersion', 'maxAppVersion',
  'minSupportedVersion', 'show', 'dont_show_again', 'langs', 'title', 'buttons'];
const PROTECTED_BRANCHES = ['main', 'master', 'gh-pages'];

/** Refused input: errors (and warnings) to show to the person. */
export class InputError extends Error {
  constructor(errors, warnings = []) {
    super(errors.join('\n'));
    this.errors = errors;
    this.warnings = warnings;
  }
}

// ------------------------------------------------------------------------------------------------------------ repo / files
export function openRepo(root = DEFAULT_ROOT) {
  const r = path.resolve(root);
  if (!fs.existsSync(path.join(r, 'notices')) || !fs.existsSync(path.join(r, 'apps')))
    throw new Error(`${r} is not an app-config working copy (needs notices/ and apps/)`);
  return r;
}

const abs = (root, p) => {
  const full = path.resolve(root, ...p.split('/'));
  if (!full.startsWith(path.join(root, 'notices') + path.sep)) throw new Error(`refusing to touch ${p} (outside notices/)`);
  return full;
};
const readText = (root, p) => { try { return fs.readFileSync(path.resolve(root, ...p.split('/')), 'utf8'); } catch { return null; } };
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** "common" or an app with apps/<id>/config.json (tools/validate.mjs rejects other notices/ folders). */
export function knownFolder(root, appId) {
  return appId === 'common' || (ID.test(appId ?? '') && appId !== '_template' && fs.existsSync(path.join(root, 'apps', appId, 'config.json')));
}

export function loadIndex(root, appId) {
  const text = readText(root, `notices/${appId}/index.json`);
  if (text == null) return { schema: 1, appId, notices: [] };
  try { return JSON.parse(text); } catch (e) { throw new InputError([`notices/${appId}/index.json is not valid JSON (${e.message})`]); }
}

function appName(root, appId) {
  if (appId === 'common') return { ko: '모든 앱 공통', en: 'All apps (common)' };
  try {
    const page = JSON.parse(readText(root, `apps/${appId}/page.json`) ?? '{}');
    if (isObject(page.name)) return { ko: page.name.ko ?? page.name.en ?? appId, en: page.name.en ?? appId };
  } catch { /* no page.json */ }
  return { ko: appId, en: appId };
}

/** Validator options reading this working copy (optionally through an overlay of pending writes / removals). */
function fsOpts(root, appId, overlay) {
  const removed = (p) => overlay?.removed.some((r) => p === r || p.startsWith(`${r}/`));
  const readFile = (p) => (overlay?.writes.has(p) ? overlay.writes.get(p) : removed(p) ? null : readText(root, p));
  const hasFile = (p) => (overlay?.writes.has(p) ? true : removed(p) ? false : fs.existsSync(path.resolve(root, ...p.split('/'))));
  return { folder: appId, readFile, hasFile };
}

export function validateFolder(root, appId) {
  let doc;
  try { doc = loadIndex(root, appId); } catch (e) { return { errors: e.errors ?? [e.message], warnings: [] }; }
  const r = validate(doc, fsOpts(root, appId));
  if (!knownFolder(root, appId)) r.errors.unshift(`notices/${appId}: no apps/${appId}/config.json (folder must be an app id or "common")`);
  return r;
}

export function listApps(root) {
  const apps = fs.readdirSync(path.join(root, 'apps')).filter((d) => d !== '_template' && fs.existsSync(path.join(root, 'apps', d, 'config.json')));
  const extra = fs.readdirSync(path.join(root, 'notices')).filter((d) => fs.existsSync(path.join(root, 'notices', d, 'index.json')));
  const ids = [...new Set([...apps, ...extra])].filter((d) => d !== 'common').sort();
  return ['common', ...ids].map((id) => {
    const exists = fs.existsSync(path.join(root, 'notices', id, 'index.json'));
    let doc = { notices: [] };
    try { doc = loadIndex(root, id); } catch { /* reported by validateFolder */ }
    const v = validateFolder(root, id);
    const now = Date.now();
    const notices = Array.isArray(doc.notices) ? doc.notices : [];
    return {
      id, name: appName(root, id), exists,
      service: isObject(doc.service) ? doc.service : { online: 'on' },
      count: notices.length,
      active: notices.filter((n) => noticeState(n, now) === 'active').length,
      errors: v.errors, warnings: v.warnings,
    };
  });
}

export function noticeState(n, now = Date.now()) {
  if (n.endAt && Date.parse(n.endAt) <= now) return 'ended';
  if (n.startAt && Date.parse(n.startAt) > now) return 'scheduled';
  return 'active';
}

// ------------------------------------------------------------------------------------------------------------- KST / UTC
const KST_IN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** "2026-12-24 09:00" (KST, also with T or :ss) -> "2026-12-24T00:00:00Z". Throws InputError on a bad value. */
export function kstToUtc(s, field = 'date') {
  const m = KST_IN.exec(String(s ?? '').trim());
  if (!m) throw new InputError([`${field}: "${s}" is not a KST date-time like 2026-12-24 09:00`]);
  const [y, mo, d, h, mi, se] = m.slice(1).map((x) => Number(x ?? 0));
  const t = Date.UTC(y, mo - 1, d, h, mi, se);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || back.getUTCHours() !== h || mi > 59 || se > 59)
    throw new InputError([`${field}: "${s}" is not a real date-time`]);
  return new Date(t - KST_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** "2026-12-24T00:00:00Z" -> "2026-12-24 09:00" (KST; seconds only when not zero). */
export function utcToKst(iso) {
  const t = Date.parse(iso ?? '');
  if (Number.isNaN(t)) return '';
  const s = new Date(t + KST_MS).toISOString();
  return s.slice(17, 19) === '00' ? `${s.slice(0, 10)} ${s.slice(11, 16)}` : `${s.slice(0, 10)} ${s.slice(11, 19)}`;
}

const nowUtc = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const kstStamp = (t = Date.now()) => new Date(t + KST_MS).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

// ------------------------------------------------------------------------------------------------------ content files
/** content.<lang>.txt -> { title, body } (first non-empty line = title). */
export function parseContent(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const i = lines.findIndex((l) => l.trim());
  if (i < 0) return { title: '', body: '' };
  return { title: lines[i].trim(), body: lines.slice(i + 1).join('\n').replace(/^\n+/, '').trimEnd() };
}

export function formatContent({ title, body }) {
  const b = String(body ?? '').replace(/\r\n?/g, '\n').trimEnd();
  return `${String(title ?? '').trim()}\n${b ? `${b}\n` : ''}`;
}

const sortLangs = (langs) => [...langs].sort((a, b) => LANGS.indexOf(a) - LANGS.indexOf(b));

function cleanLocalized(v) {
  if (!isObject(v)) return undefined;
  const out = {};
  for (const l of sortLangs(Object.keys(v).filter((k) => LANGS.includes(k)))) if (String(v[l] ?? '').trim()) out[l] = String(v[l]).trim();
  for (const k of Object.keys(v)) if (!LANGS.includes(k) && String(v[k] ?? '').trim()) out[k] = String(v[k]).trim(); // validator names it
  return Object.keys(out).length ? out : undefined;
}

// ------------------------------------------------------------------------------------------------- input <-> notice
/** A stored notice -> the editable input the UI and CLI use (dates in KST, texts read from the content files). */
export function noticeToInput(root, appId, n) {
  const mode = n.mode ?? 'text';
  const input = {
    id: n.id, type: n.type, mode, priority: n.priority ?? 0,
    startKst: n.startAt ? utcToKst(n.startAt) : '', endKst: n.endAt ? utcToKst(n.endAt) : '',
    platforms: Array.isArray(n.platforms) ? [...n.platforms] : [],
    minAppVersion: n.minAppVersion ?? '', maxAppVersion: n.maxAppVersion ?? '', minSupportedVersion: n.minSupportedVersion ?? '',
    show: n.show ?? 'once', dont_show_again: n.dont_show_again ?? 'forever',
    buttons: Array.isArray(n.buttons) ? JSON.parse(JSON.stringify(n.buttons)) : [],
    texts: {}, title: isObject(n.title) ? { ...n.title } : {}, html: '',
  };
  if (mode === 'text') {
    const langs = Array.isArray(n.langs) ? n.langs : n.type === 'force_update' ? [] : ['ko', 'en'];
    for (const l of langs) {
      const t = readText(root, `notices/${appId}/${n.id}/content.${l}.txt`);
      if (t != null) input.texts[l] = parseContent(t);
    }
  } else input.html = readText(root, `notices/${appId}/${n.id}/index.html`) ?? '';
  return input;
}

function list(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
}

/**
 * Builds the index.json entry and the content files from an input. Pushes plain-language problems to errors (the
 * validator then checks the result as a whole). Returns { notice, files: Map<relPath, text> }.
 */
export function buildNotice(appId, input, errors) {
  const files = new Map();
  const n = {};
  if (!isObject(input)) { errors.push('notice: no data'); return { notice: n, files }; }
  const id = String(input.id ?? '').trim();
  if (!ID.test(id)) errors.push(`id: "${id}" must be lower case letters, digits and dashes (e.g. winter-event-2026)`);
  n.id = id;
  n.type = input.type;
  if (!TYPES.includes(input.type)) errors.push(`type: choose one of ${TYPES.join(', ')}`);
  const mode = input.mode || 'text';
  n.mode = mode;
  if (!MODES.includes(mode)) errors.push('mode: text or web');
  if (input.priority !== undefined && input.priority !== null && String(input.priority).trim() !== '') {
    const p = Number(input.priority);
    if (!Number.isInteger(p)) errors.push(`priority: "${input.priority}" is not a whole number`);
    else if (p !== 0) n.priority = p;
  }
  for (const [kst, utc, key] of [['startKst', 'startAt', 'startAt'], ['endKst', 'endAt', 'endAt']]) {
    const k = String(input[kst] ?? '').trim();
    const u = String(input[utc] ?? '').trim();
    if (k && u) errors.push(`${key}: give the KST time or the UTC time, not both`);
    else if (k) { try { n[key] = kstToUtc(k, `${key} (KST)`); } catch (e) { errors.push(...e.errors); } }
    else if (u) n[key] = u;
  }
  const platforms = list(input.platforms);
  if (platforms.length) n.platforms = platforms;
  for (const k of ['minAppVersion', 'maxAppVersion', 'minSupportedVersion']) {
    const v = String(input[k] ?? '').trim();
    if (v) n[k] = v;
  }
  n.show = input.show || 'once';
  n.dont_show_again = input.dont_show_again || 'forever';
  const dir = `notices/${appId}/${id}`;
  if (mode === 'text') {
    const texts = isObject(input.texts) ? input.texts : {};
    const langs = [];
    for (const [l, t] of Object.entries(texts)) {
      const title = String(t?.title ?? '').trim();
      const body = String(t?.body ?? '');
      if (!title && !body.trim()) continue; // an empty language = not given
      if (!LANGS.includes(l)) { errors.push(`texts.${l}: unknown language (use ${LANGS.join(' ')})`); continue; }
      if (!title) errors.push(`texts.${l}: title (first line) required`);
      else if (/\n/.test(String(t.title))) errors.push(`texts.${l}: the title must be one line`);
      langs.push(l);
      files.set(`${dir}/content.${l}.txt`, formatContent({ title, body }));
    }
    const builtIn = input.type === 'force_update' && langs.length === 0; // the app's own update text
    if (!builtIn) for (const l of ['ko', 'en']) if (!langs.includes(l)) errors.push(`texts.${l}: ${l === 'ko' ? 'Korean' : 'English'} text required`);
    if (langs.length) n.langs = sortLangs(langs);
  } else if (mode === 'web') {
    const title = cleanLocalized(input.title);
    if (title) n.title = title;
    if (typeof input.html === 'string' && input.html.trim()) files.set(`${dir}/index.html`, input.html.endsWith('\n') ? input.html : `${input.html}\n`);
  }
  const buttons = Array.isArray(input.buttons) ? input.buttons : [];
  if (buttons.length) {
    n.buttons = buttons.map((b) => {
      const out = {};
      if (!isObject(b)) return b;
      const label = String(b.label_id ?? '').trim();
      const text = cleanLocalized(b.text);
      if (label) out.label_id = label;
      if (text) out.text = text;
      out.action = String(b.action ?? '').trim();
      if (b.then !== undefined && b.then !== null && String(b.then).trim() !== '') out.then = String(b.then).trim();
      return out;
    });
  }
  const notice = {};
  for (const k of NOTICE_KEYS) if (n[k] !== undefined) notice[k] = n[k];
  return { notice, files };
}

// ---------------------------------------------------------------------------------------------------- change machinery
/**
 * Runs mutate(doc, change) on a copy of notices/<appId>/index.json, validates the result against the files it would
 * leave, and writes it unless opts.dryRun. Throws InputError when invalid; nothing is written then.
 */
function change(root, appId, mutate, opts = {}) {
  if (!knownFolder(root, appId)) throw new InputError([`"${appId}" is not an app (apps/${appId}/config.json) or "common"`]);
  const doc = loadIndex(root, appId);
  if (!Array.isArray(doc.notices)) doc.notices = [];
  const overlay = { writes: new Map(), removed: [] };
  const errors = [], warnings = [];
  const ctx = {
    errors, warnings,
    write: (p, text) => overlay.writes.set(p, text),
    remove: (p) => { overlay.writes.delete(p); overlay.removed.push(p); },
  };
  mutate(doc, ctx);
  if (errors.length) throw new InputError(errors, warnings);
  const out = { schema: 1, appId, updatedAt: nowUtc() };
  if (doc.service !== undefined) out.service = doc.service;
  out.notices = doc.notices;
  for (const k of Object.keys(doc)) if (!(k in out)) out[k] = doc[k]; // unknown keys: let the validator name them
  const json = `${JSON.stringify(out, null, 2)}\n`;
  overlay.writes.set(`notices/${appId}/index.json`, json);
  const r = validate(out, fsOpts(root, appId, overlay));
  warnings.push(...r.warnings);
  if (r.errors.length) throw new InputError(r.errors, warnings);
  const result = { appId, doc: out, written: [...overlay.writes.keys()], removed: [...overlay.removed], warnings };
  if (opts.dryRun) return result;
  for (const p of overlay.removed) fs.rmSync(abs(root, p), { recursive: true, force: true });
  for (const [p, text] of overlay.writes) {
    const f = abs(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, f);
  }
  return result;
}

/** Content files of a notice folder that the new version no longer uses. */
function staleFiles(root, appId, id, files, mode) {
  const dir = path.join(root, 'notices', appId, id);
  if (!fs.existsSync(dir)) return [];
  // text: every content file not written now, and a web page left from mode web; web: the content files (the page is
  // kept when no new html was given)
  return fs.readdirSync(dir).map((f) => `notices/${appId}/${id}/${f}`)
    .filter((p) => !files.has(p) && (/\/content\.[A-Za-z_]+\.txt$/.test(p) || (mode !== 'web' && p.endsWith('/index.html'))));
}

/**
 * Creates (opts.create) or replaces a notice. Ids never change and are never reused (devices remember them).
 * Returns { appId, doc, written, removed, warnings, notice }.
 */
export function saveNotice(root, appId, input, opts = {}) {
  let built;
  const res = change(root, appId, (doc, ctx) => {
    built = buildNotice(appId, input, ctx.errors);
    const { notice, files } = built;
    const i = doc.notices.findIndex((n) => n?.id === notice.id);
    if (opts.create) {
      if (i >= 0) ctx.errors.push(`id: "${notice.id}" already exists in notices/${appId}/index.json; ids are never reused, pick a new one`);
      else if (fs.existsSync(path.join(root, 'notices', appId, notice.id || '-')))
        ctx.errors.push(`id: notices/${appId}/${notice.id}/ already exists (left from an older notice); pick a new id`);
    } else {
      const orig = opts.originalId ?? notice.id;
      if (orig !== notice.id) ctx.errors.push(`id: cannot change "${orig}" to "${notice.id}"; create a new notice instead`);
      else if (i < 0) ctx.errors.push(`id: no notice "${notice.id}" in notices/${appId}/index.json (use add)`);
    }
    if (appId !== 'common' && loadIndexSafe(root, 'common').notices?.some?.((n) => n?.id === notice.id))
      ctx.warnings.push(`id "${notice.id}" is also in notices/common; this app's notice replaces it there`);
    if (ctx.errors.length) return;
    if (i >= 0) doc.notices[i] = notice; else doc.notices.unshift(notice);
    for (const [p, t] of files) ctx.write(p, t);
    for (const p of staleFiles(root, appId, notice.id, files, notice.mode)) ctx.remove(p);
  }, opts);
  return { ...res, notice: built?.notice };
}

function loadIndexSafe(root, appId) { try { return loadIndex(root, appId); } catch { return { notices: [] }; } }

/** Removes a notice and its folder (refused while service.message_id points at it). */
export function deleteNotice(root, appId, id, opts = {}) {
  return change(root, appId, (doc, ctx) => {
    const i = doc.notices.findIndex((n) => n?.id === id);
    if (i < 0) return ctx.errors.push(`no notice "${id}" in notices/${appId}/index.json`);
    if (doc.service?.message_id === id) return ctx.errors.push(`"${id}" is the service message (service.message_id); change the service switch first`);
    doc.notices.splice(i, 1);
    if (ID.test(id)) ctx.remove(`notices/${appId}/${id}`);
  }, opts);
}

/**
 * The online switch of an app or of common. s = { online: on|off|degraded, block?, message_id?, message? }.
 * message = { ko: {title, body}, en: {...}, ... } creates a new message-only outage notice "service-<online>-<KST stamp>"
 * (maxAppVersion 0.0.0: never a launch popup by itself) and points message_id at it. message_id undefined keeps the current one (off <-> degraded), '' clears it. Going back to on
 * clears message_id and removes the notice the switch created earlier (ids starting with "service-") unless keepOld.
 */
export function setService(root, appId, s = {}, opts = {}) {
  let createdId;
  const res = change(root, appId, (doc, ctx) => {
    const online = s.online;
    if (!SERVICE.includes(online)) return ctx.errors.push(`online: choose ${SERVICE.join(', ')}`);
    const prev = isObject(doc.service) ? doc.service : { online: 'on' };
    const svc = { online };
    const auto = typeof prev.message_id === 'string' && prev.message_id.startsWith('service-') ? prev.message_id : null;
    const dropAuto = () => {
      if (!auto || s.keepOld) return;
      const i = doc.notices.findIndex((n) => n?.id === auto);
      if (i >= 0) doc.notices.splice(i, 1);
      ctx.remove(`notices/${appId}/${auto}`);
    };
    if (s.block && online !== 'off') ctx.errors.push('block: only with online "off" (full-screen maintenance)');
    const hasMessage = isObject(s.message) && Object.values(s.message).some((t) => String(t?.title ?? '').trim() || String(t?.body ?? '').trim());
    if (online === 'on') {
      if (hasMessage || s.message_id) ctx.warnings.push('online "on" shows no service message; message ignored');
      dropAuto();
    } else if (hasMessage) {
      let id = `service-${online}-${kstStamp()}`;
      for (let k = 2; doc.notices.some((n) => n?.id === id) || fs.existsSync(path.join(root, 'notices', appId, id)); k++) id = `service-${online}-${kstStamp()}-${k}`;
      // message-only: maxAppVersion 0.0.0 keeps it out of the launch popups (KKNoticeFeed.eligible), so the app shows
      // it only through the switch (KKNotice.set_service: degraded = the banner strip, off = the maintenance popup or,
      // with block, the full-screen panel), never twice
      const { notice, files } = buildNotice(appId, {
        id, type: 'outage', mode: 'text', maxAppVersion: '0.0.0', show: 'once', dont_show_again: 'today', texts: s.message,
      }, ctx.errors);
      if (ctx.errors.length) return;
      dropAuto();
      doc.notices.unshift(notice);
      for (const [p, t] of files) ctx.write(p, t);
      svc.message_id = createdId = id;
    } else if (s.message_id !== undefined) {
      if (s.message_id) svc.message_id = String(s.message_id);
    } else if (prev.message_id) svc.message_id = prev.message_id;
    if (online === 'off' && s.block) svc.block = true;
    doc.service = svc;
  }, opts);
  return { ...res, createdId };
}

// ------------------------------------------------------------------------------------------------------------- git
function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

export function gitState(root) {
  try {
    const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    const head = git(root, ['rev-parse', '--short', 'HEAD']).trim();
    const changes = git(root, ['status', '--porcelain', '--untracked-files=all', '--', 'notices']).split('\n').filter(Boolean);
    return { branch, head, changes };
  } catch (e) {
    return { branch: null, head: null, changes: [], error: String(e.stderr || e.message).trim() };
  }
}

export function validateAll(root) {
  const dirs = fs.readdirSync(path.join(root, 'notices')).filter((d) => fs.existsSync(path.join(root, 'notices', d, 'index.json')));
  return dirs.map((d) => ({ folder: d, ...validateFolder(root, d) }));
}

/**
 * Publish = a new local branch from HEAD with one commit of notices/ only, and its diff. Never pushes: the main
 * operator reviews the branch and pushes it. Refuses when anything under notices/ is invalid or nothing changed.
 */
export function publish(root, opts = {}) {
  const bad = validateAll(root).filter((r) => r.errors.length);
  if (bad.length) throw new InputError(bad.flatMap((r) => r.errors.map((e) => `notices/${r.folder}/index.json: ${e}`)));
  const state = gitState(root);
  if (state.error) throw new InputError([`git: ${state.error}`]);
  if (!state.changes.length) throw new InputError(['nothing to publish: no changes under notices/']);
  const branch = String(opts.branch || `notices/${kstStamp()}`).trim();
  if (PROTECTED_BRANCHES.includes(branch)) throw new InputError([`branch: "${branch}" is not allowed; publish makes a review branch`]);
  try { git(root, ['check-ref-format', '--branch', branch]); } catch { throw new InputError([`branch: "${branch}" is not a valid branch name`]); }
  try { git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]); throw new InputError([`branch: "${branch}" already exists`]); } catch (e) { if (e instanceof InputError) throw e; }
  const folders = [...new Set(state.changes.map((l) => l.slice(3).replace(/^"|"$/g, '').split('/')[1]).filter(Boolean))].sort();
  const message = String(opts.message || `Launch notices: ${folders.join(', ')}`).trim();
  const body = `\n\nMade by tools/admin (KKNotice admin). Not pushed: review, then push and merge.\n\n${state.changes.join('\n')}\n`;
  git(root, ['switch', '-c', branch]);
  git(root, ['add', '-A', '--', 'notices']);
  git(root, ['commit', '-m', message + body, '--', 'notices']);
  const commit = git(root, ['rev-parse', '--short', 'HEAD']).trim();
  const diff = git(root, ['show', '--stat', '--patch', '--format=commit %H%nBranch: ' + branch + '%n%n    %s%n', 'HEAD']);
  return { branch, from: state.branch, commit, folders, diff, pushed: false };
}
