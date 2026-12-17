#!/usr/bin/env node
// Mirrors the apps' JSON files to Cloudflare Pages (project kongvillain-config), next to GitHub Pages.
// Only stateless, public files go there (docs/server-migration.md): apps/** (config.json, notices.json, page.json)
// and shared/** (more-apps.json + its icons), notices/** (KKNotice index.json, content.<lang>.txt, index.html). Same paths as in this repo, at the root of the Cloudflare site:
//   https://dragoncherry.github.io/app-config/apps/<appId>/config.json    (GitHub Pages, stays up)
//   https://kongvillain-config.pages.dev/apps/<appId>/config.json         (Cloudflare Pages, apps try it first)
// No Pages Functions / Worker, no Web Analytics: nothing on our side stores visitor data.
//
//   node tools/deploy-cloudflare.mjs              stage + deploy (needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
//   node tools/deploy-cloudflare.mjs --stage DIR  only write the files to upload into DIR (no network)
//   node tools/deploy-cloudflare.mjs --verify     compare every mirrored file on Cloudflare with this checkout
//   node tools/deploy-cloudflare.mjs --verify --github   ...and with GitHub Pages (after Pages has published)
// CI: .github/workflows/validate.yml runs it on every push to main after validate.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'kongvillain-config';
const CF_BASE = `https://${PROJECT}.pages.dev/`;
const GH_BASE = 'https://dragoncherry.github.io/app-config/';
const WRANGLER = 'wrangler@4.165.0';
const MIRRORED = ['apps', 'shared', 'notices'];
// Like GitHub Pages: open CORS, JSON as UTF-8; shorter cache (GitHub: 600 s) so edits reach apps sooner.
const HEADERS = `/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
  X-Content-Type-Options: nosniff
/*.json
  Content-Type: application/json; charset=utf-8
`;

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);

function files() {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) out.push(r);
    }
  };
  MIRRORED.forEach(walk);
  return out.sort();
}

function stage(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  const list = files();
  for (const f of list) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, '_headers'), HEADERS);
  // Not an index of anything: the root only says what this host is.
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>KongVillain app config</title><p>Static app config mirror. No tracking, no cookies.</p>\n');
  return list;
}

async function get(url) {
  const r = await fetch(url, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
  return { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()) };
}

async function verify(withGithub) {
  let bad = 0;
  const list = files();
  for (const f of list) {
    const local = fs.readFileSync(path.join(root, f));
    const cf = await get(CF_BASE + f + `?v=${Date.now()}`);
    const problems = [];
    if (cf.status !== 200) problems.push(`cloudflare HTTP ${cf.status}`);
    else if (!cf.body.equals(local)) problems.push('cloudflare differs from the checkout');
    if (f.endsWith('.json') && cf.type !== 'application/json; charset=utf-8') problems.push(`cloudflare content-type ${cf.type}`);
    if (withGithub) {
      const gh = await get(GH_BASE + f + `?v=${Date.now()}`);
      if (gh.status !== 200) problems.push(`github HTTP ${gh.status}`);
      else if (!gh.body.equals(cf.body)) problems.push('github differs from cloudflare');
    }
    if (problems.length) { bad++; console.log(`FAIL ${f}: ${problems.join('; ')}`); }
  }
  console.log(`${list.length - bad}/${list.length} identical${withGithub ? ' (cloudflare = checkout = github)' : ' (cloudflare = checkout)'}`);
  return bad === 0;
}

if (flag('--verify')) {
  process.exit((await verify(flag('--github'))) ? 0 : 1);
}

const stageAt = args.indexOf('--stage');
if (stageAt !== -1) {
  const dir = path.resolve(args[stageAt + 1] || path.join(os.tmpdir(), 'app-config-cf'));
  console.log(`staged ${stage(dir).length} file(s) in ${dir}`);
  process.exit(0);
}

for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
  if (!process.env[k]) { console.error(`${k} is not set`); process.exit(1); }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-config-cf-'));
console.log(`staged ${stage(dir).length} file(s)`);
const r = spawnSync('npx', ['--yes', WRANGLER, 'pages', 'deploy', dir, '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'],
  { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
fs.rmSync(dir, { recursive: true, force: true });
if (r.status !== 0) process.exit(r.status || 1);
// Cloudflare serves a new deployment within seconds; check it.
await new Promise((ok) => setTimeout(ok, 5000));
process.exit((await verify(false)) ? 0 : 1);
