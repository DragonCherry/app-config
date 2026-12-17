#!/usr/bin/env node
// CLI twin of the local notice admin (tools/admin/): KongKit KKNotice launch notices and the online switch.
// Same write path (tools/admin/lib.mjs): every change is validated (tools/notices-validate.mjs) and refused when invalid.
// "publish" only makes a local branch + commit and prints the diff; nothing here pushes.
import fs from 'node:fs';
import * as lib from './admin/lib.mjs';

const USAGE = `Usage: node tools/notice.mjs <command> [options]
  list [app]                          apps with their switch and notice counts, or one app's notices
  show <app> <id>                     a notice as editable JSON (the --json input format)
  add <app> --id <id> --type <type> [notice options]
  edit <app> <id> [notice options]    only the given options change
  remove <app> <id>                   delete the notice and its folder
  service <app|common> on|off|degraded [--ko "Title\\nBody" --en "Title\\nBody" | --message-id <id>|""] [--block] [--keep-old]
                                      off/degraded with --ko/--en creates a message-only outage notice
                                      service-<state>-<KST stamp> (maxAppVersion 0.0.0: never a launch popup itself);
                                      on clears the message and removes that notice (unless --keep-old)
  validate                            check every notices/*/index.json
  publish [--branch <name>] [-m <message>]   new local branch + commit of notices/, prints the diff; never pushes
Notice options:
  --type outage|feature|update|force_update|info   --mode text|web   --priority <int>
  --start "2026-12-24 09:00"  --end "..."  (KST; stored as UTC)   --start-utc / --end-utc <ISO Z>   ("" clears)
  --platforms ios,android|all   --min <x.y.z>  --max <x.y.z>  --min-supported <x.y.z> (force_update)
  --show once|daily|every_launch   --dont-show forever|today
  --ko "Title\\nBody"  --en "Title\\nBody"  --text <lang>="Title\\nBody"  --text-file <lang>=<path>   (mode text; ko + en required)
  --drop-lang <lang>   --title-ko <t> --title-en <t>   --html-file <path>   (mode web)
  --button "label=KK_NOTICE_OK;action=enter"  --button "ko=옷장 열기;en=Open wardrobe;action=screen:wardrobe"
           "label=KK_NOTICE_MORE;action=url:https://example.com;then=enter"   (repeat, max 2; --no-buttons clears)
  --json <file|->   a whole input object (as printed by show), applied before the other options
Common: --root <app-config working copy> (default: this checkout)   --dry-run (validate, write nothing)
Exit: 0 ok, 1 refused (errors printed), 2 usage.`;

const BOOL = new Set(['--block', '--keep-old', '--dry-run', '--no-buttons', '-h', '--help']);
const MULTI = new Set(['--button', '--text', '--text-file', '--drop-lang']);

function parse(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('-') && a !== '-') {
      if (BOOL.has(a)) { o[a] = true; continue; }
      if (i + 1 >= argv.length) throw usage(`${a} needs a value`);
      const v = argv[++i];
      if (MULTI.has(a)) (o[a] ??= []).push(v); else o[a] = v;
    } else pos.push(a);
  }
  return { pos, o };
}

class UsageError extends Error {}
const usage = (m) => new UsageError(m);
const unescape = (s) => String(s).replace(/\\n/g, '\n');
const splitText = (s) => { const t = unescape(s); const i = t.indexOf('\n'); return i < 0 ? { title: t, body: '' } : { title: t.slice(0, i), body: t.slice(i + 1) }; };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function readJsonArg(v) {
  const text = v === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(v, 'utf8');
  try { return JSON.parse(text); } catch (e) { throw usage(`--json: ${e.message}`); }
}

function parseButton(spec) {
  const b = {};
  for (const part of spec.split(';').map((x) => x.trim()).filter(Boolean)) {
    const i = part.indexOf('=');
    if (i < 0) throw usage(`--button "${spec}": parts are key=value (label, ko, en, <lang>, action, then)`);
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === 'label' || k === 'label_id') b.label_id = v;
    else if (k === 'action') b.action = v;
    else if (k === 'then') b.then = v;
    else (b.text ??= {})[k] = v;
  }
  return b;
}

/** Applies the CLI options to an input object (lib.noticeToInput format). */
function applyOptions(input, o) {
  if (o['--json']) Object.assign(input, readJsonArg(o['--json']));
  const map = { '--type': 'type', '--mode': 'mode', '--priority': 'priority', '--min': 'minAppVersion', '--max': 'maxAppVersion',
    '--min-supported': 'minSupportedVersion', '--show': 'show', '--dont-show': 'dont_show_again' };
  for (const [flag, key] of Object.entries(map)) if (has(o, flag)) input[key] = o[flag];
  for (const [flag, kst, utc] of [['--start', 'startKst', 'startAt'], ['--end', 'endKst', 'endAt']]) {
    if (has(o, flag)) { input[kst] = o[flag]; delete input[utc]; }
    if (has(o, `${flag}-utc`)) { input[utc] = o[`${flag}-utc`]; input[kst] = ''; }
  }
  if (has(o, '--platforms')) input.platforms = ['all', ''].includes(o['--platforms']) ? [] : o['--platforms'].split(',').map((x) => x.trim());
  input.texts ??= {};
  if (has(o, '--ko')) input.texts.ko = splitText(o['--ko']);
  if (has(o, '--en')) input.texts.en = splitText(o['--en']);
  for (const t of o['--text'] ?? []) { const i = t.indexOf('='); if (i < 1) throw usage(`--text "${t}": use <lang>="Title\\nBody"`); input.texts[t.slice(0, i)] = splitText(t.slice(i + 1)); }
  for (const t of o['--text-file'] ?? []) {
    const i = t.indexOf('='); if (i < 1) throw usage(`--text-file "${t}": use <lang>=<path>`);
    input.texts[t.slice(0, i)] = lib.parseContent(fs.readFileSync(t.slice(i + 1), 'utf8'));
  }
  for (const l of o['--drop-lang'] ?? []) delete input.texts[l];
  input.title ??= {};
  if (has(o, '--title-ko')) input.title.ko = o['--title-ko'];
  if (has(o, '--title-en')) input.title.en = o['--title-en'];
  if (has(o, '--html-file')) input.html = fs.readFileSync(o['--html-file'], 'utf8');
  if (o['--no-buttons']) input.buttons = [];
  if (o['--button']) input.buttons = o['--button'].map(parseButton);
  return input;
}

function report(r, o) {
  for (const w of r.warnings ?? []) console.warn(`warn: ${w}`);
  const verb = o['--dry-run'] ? 'would write' : 'wrote';
  for (const p of r.written ?? []) console.log(`${verb} ${p}`);
  for (const p of r.removed ?? []) console.log(`${o['--dry-run'] ? 'would remove' : 'removed'} ${p}`);
  if (o['--dry-run']) console.log('dry run: valid, nothing written');
  else console.log('valid. Not committed: node tools/notice.mjs publish (local branch + commit, no push)');
}

const pad = (s, n) => String(s).padEnd(n);

export async function main(argv) {
  const { pos, o } = parse(argv);
  const [cmd, app, id] = pos;
  if (!cmd || o['-h'] || o['--help']) { console.log(USAGE); return cmd ? 0 : 2; }
  const root = lib.openRepo(o['--root'] ?? lib.DEFAULT_ROOT);
  const dry = { dryRun: !!o['--dry-run'] };
  switch (cmd) {
    case 'list': {
      if (!app) {
        for (const a of lib.listApps(root)) {
          const s = a.service;
          console.log(`${pad(a.id, 14)} ${pad(s.online + (s.block ? '+block' : ''), 15)} ${pad(`${a.active}/${a.count} active`, 11)} ${a.errors.length ? `ERRORS: ${a.errors.join('; ')}` : ''}${s.message_id ? `message ${s.message_id}` : ''}`);
        }
        return 0;
      }
      const doc = lib.loadIndex(root, app);
      const s = doc.service ?? { online: 'on' };
      console.log(`${app}: online ${s.online}${s.block ? ' (block)' : ''}${s.message_id ? `, message ${s.message_id}` : ''}; ${doc.notices.length} notice(s)`);
      for (const n of doc.notices) {
        console.log(`  ${pad(n.id, 28)} ${pad(n.type, 12)} ${pad(n.mode ?? 'text', 5)} ${pad(lib.noticeState(n), 9)} ${n.startAt ? lib.utcToKst(n.startAt) : 'now'} -> ${n.endAt ? lib.utcToKst(n.endAt) : 'no end'} KST  ${(n.platforms ?? ['all']).join(',')}  ${n.show ?? 'once'}/${n.dont_show_again ?? 'forever'}`);
      }
      const v = lib.validateFolder(root, app);
      for (const e of v.errors) console.error(`  ERROR ${e}`);
      for (const w of v.warnings) console.warn(`  warn ${w}`);
      return v.errors.length ? 1 : 0;
    }
    case 'show': {
      if (!app || !id) throw usage('show <app> <id>');
      const n = lib.loadIndex(root, app).notices.find((x) => x.id === id);
      if (!n) throw new lib.InputError([`no notice "${id}" in notices/${app}/index.json`]);
      console.log(JSON.stringify(lib.noticeToInput(root, app, n), null, 2));
      return 0;
    }
    case 'add': {
      if (!app) throw usage('add <app> --id <id> --type <type> ...');
      const input = applyOptions({ id: o['--id'] ?? id ?? '', type: 'info', mode: 'text', texts: {}, buttons: [] }, o);
      if (o['--id']) input.id = o['--id'];
      report(lib.saveNotice(root, app, input, { create: true, ...dry }), o);
      return 0;
    }
    case 'edit': {
      if (!app || !id) throw usage('edit <app> <id> [options]');
      const n = lib.loadIndex(root, app).notices.find((x) => x.id === id);
      if (!n) throw new lib.InputError([`no notice "${id}" in notices/${app}/index.json (use add)`]);
      const input = applyOptions(lib.noticeToInput(root, app, n), o);
      if ((input.mode ?? 'text') === 'web' && !has(o, '--html-file')) delete input.html; // keep the current page
      report(lib.saveNotice(root, app, input, { originalId: id, ...dry }), o);
      return 0;
    }
    case 'remove': case 'delete': {
      if (!app || !id) throw usage('remove <app> <id>');
      report(lib.deleteNotice(root, app, id, dry), o);
      return 0;
    }
    case 'service': {
      const online = pos[2];
      if (!app || !online) throw usage('service <app|common> on|off|degraded [...]');
      const s = { online, block: !!o['--block'], keepOld: !!o['--keep-old'] };
      if (has(o, '--ko') || has(o, '--en') || o['--text']) {
        s.message = {};
        if (has(o, '--ko')) s.message.ko = splitText(o['--ko']);
        if (has(o, '--en')) s.message.en = splitText(o['--en']);
        for (const t of o['--text'] ?? []) { const i = t.indexOf('='); s.message[t.slice(0, i)] = splitText(t.slice(i + 1)); }
      }
      if (has(o, '--message-id')) s.message_id = o['--message-id'];
      const r = lib.setService(root, app, s, dry);
      if (r.createdId) console.log(`message notice: ${r.createdId}`);
      console.log(`service ${app}: ${JSON.stringify(r.doc.service)}`);
      report(r, o);
      return 0;
    }
    case 'validate': {
      let bad = 0;
      for (const r of lib.validateAll(root)) {
        for (const w of r.warnings) console.warn(`warn notices/${r.folder}: ${w}`);
        for (const e of r.errors) console.error(`FAIL notices/${r.folder}: ${e}`);
        if (r.errors.length) bad++; else console.log(`ok   notices/${r.folder}/index.json`);
      }
      return bad ? 1 : 0;
    }
    case 'publish': {
      const r = lib.publish(root, { branch: o['--branch'], message: o['-m'] ?? o['--message'] });
      console.log(r.diff);
      console.log(`\nCommitted ${r.commit} on new local branch ${r.branch} (from ${r.from}). NOT pushed: main reviews and pushes it.`);
      return 0;
    }
    default:
      throw usage(`unknown command "${cmd}"`);
  }
}

if (process.argv[1] && /(^|[\\/])notice\.mjs$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exit(2); }
    if (e instanceof lib.InputError) {
      for (const w of e.warnings) console.warn(`warn: ${w}`);
      console.error('refused:');
      for (const x of e.errors) console.error(`  - ${x}`);
      process.exit(1);
    }
    console.error(e.stack || e.message); process.exit(1);
  });
}
