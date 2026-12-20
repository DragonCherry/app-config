#!/usr/bin/env node
// Validate every apps/<id>/config.json against schema/config.schema.json and every apps/<id>/notices.json against
// schema/notices.schema.json, and apps/<id>/credits.json against schema/credits.schema.json (no dependencies).
// Usage: node tools/validate.mjs   (exit 1 on any error)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as notices from './notices-validate.mjs';
import { checkPromos } from './promos.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configSchema = JSON.parse(fs.readFileSync(path.join(root, 'schema/config.schema.json'), 'utf8'));
const noticesSchema = JSON.parse(fs.readFileSync(path.join(root, 'schema/notices.schema.json'), 'utf8'));
const creditsSchema = JSON.parse(fs.readFileSync(path.join(root, 'schema/credits.schema.json'), 'utf8'));
const creditIds = new Set();
const errors = [];

function isDate(s) { return typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /T/.test(s); }
function isDay(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)); }

function check(v, s, at, schema) {
  if (s.$ref) s = schema.$defs[s.$ref.replace('#/$defs/', '')];
  if ('const' in s && v !== s.const) return errors.push(`${at}: must be ${s.const}`);
  if (s.enum && !s.enum.includes(v)) return errors.push(`${at}: must be one of ${s.enum.join(', ')}`);
  const t = s.type;
  if (t === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return errors.push(`${at}: must be an object`);
    for (const k of s.required || []) if (!(k in v)) errors.push(`${at}: missing "${k}"`);
    for (const [k, val] of Object.entries(v)) {
      if (s.propertyNames && !new RegExp(s.propertyNames.pattern).test(k)) errors.push(`${at}.${k}: bad key`);
      if (s.properties && s.properties[k]) check(val, s.properties[k], `${at}.${k}`, schema);
      else if (s.additionalProperties === false) errors.push(`${at}: unknown key "${k}"`);
      else if (typeof s.additionalProperties === 'object') check(val, s.additionalProperties, `${at}.${k}`, schema);
    }
  } else if (t === 'array') {
    if (!Array.isArray(v)) return errors.push(`${at}: must be an array`);
    v.forEach((x, i) => check(x, s.items, `${at}[${i}]`, schema));
  } else if (t === 'string') {
    if (typeof v !== 'string') return errors.push(`${at}: must be a string`);
    if (s.minLength && v.length < s.minLength) errors.push(`${at}: empty`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errors.push(`${at}: "${v}" does not match ${s.pattern}`);
    if (s.format === 'date-time' && !isDate(v)) errors.push(`${at}: not an ISO date-time`);
    if (s.format === 'date-or-date-time' && !isDate(v) && !isDay(v)) errors.push(`${at}: not a date (YYYY-MM-DD) or ISO date-time`);
    if (s.format === 'uri' && !/^https:\/\//.test(v)) errors.push(`${at}: must be an https URL`);
  } else if (t === 'integer') {
    if (!Number.isInteger(v)) return errors.push(`${at}: must be an integer`);
    if ('minimum' in s && v < s.minimum) errors.push(`${at}: below ${s.minimum}`);
  } else if (t === 'boolean') {
    if (typeof v !== 'boolean') errors.push(`${at}: must be true/false`);
  }
}

function readJson(f, label) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(`${label}: invalid JSON (${e.message})`); return null; }
}

const appsDir = path.join(root, 'apps');
const ids = new Set();
const noticeIds = new Set();
for (const id of fs.readdirSync(appsDir)) {
  const f = path.join(appsDir, id, 'config.json');
  if (fs.existsSync(f)) {
    const cfg = readJson(f, id);
    if (cfg) {
      check(cfg, configSchema, id, configSchema);
      // Apply the schema's ads requirement only outside the KongKit kids line.
      if (!configSchema.if.properties.appId.enum.includes(cfg.appId))
        check(cfg, configSchema.else, id, configSchema);
      const pageFile = path.join(appsDir, id, 'page.json');
      const kids = ['kidscoding', 'kongenglish'].includes(id) || (fs.existsSync(pageFile) && readJson(pageFile, `${id}/page.json`)?.kids === true);
      for (const e of checkPromos(cfg.ads?.promos)) errors.push(`${id}.ads.promos: ${e}`);
      if (kids && cfg.ads && Object.entries(cfg.ads).some(([k, v]) => k === 'units' || k === 'screens' || k === 'byCountry' || k === 'promos' || v === true && k !== 'nonPersonalizedOnly'))
        errors.push(`${id}: a children's app must keep ads off`);
      const test = Object.values(cfg.ads?.units || {}).find((u) => String(u).startsWith('ca-app-pub-3940256099942544/'));
      if (test) errors.push(`${id}.ads.units: ${test} is a Google test id (test builds use test ids by themselves)`);
      if (id !== '_template' && cfg.appId !== id) errors.push(`${id}: appId "${cfg.appId}" must equal the folder name`);
      const seen = new Set();
      for (const n of cfg.notices || []) {
        if (seen.has(n.id)) errors.push(`${id}: duplicate notice id ${n.id}`);
        seen.add(n.id);
        if (Date.parse(n.endAt) <= Date.parse(n.startAt)) errors.push(`${id}: notice ${n.id} ends before it starts`);
      }
      ids.add(id);
    }
  }
  const nf = path.join(appsDir, id, 'notices.json');
  if (fs.existsSync(nf)) {
    const doc = readJson(nf, `${id}/notices.json`);
    if (doc) {
      check(doc, noticesSchema, `${id}/notices.json`, noticesSchema);
      if (id !== '_template' && doc.appId !== id) errors.push(`${id}/notices.json: appId "${doc.appId}" must equal the folder name`);
      const seen = new Set();
      for (const n of doc.notices || []) {
        if (seen.has(n.id)) errors.push(`${id}/notices.json: duplicate notice id ${n.id}`);
        seen.add(n.id);
        if (n.endAt && Date.parse(n.endAt) <= Date.parse(n.date)) errors.push(`${id}/notices.json: notice ${n.id} ends before its date`);
      }
      noticeIds.add(id);
    }
  }
  const cf = path.join(appsDir, id, 'credits.json');
  if (fs.existsSync(cf)) {
    const doc = readJson(cf, `${id}/credits.json`);
    if (doc) {
      check(doc, creditsSchema, `${id}/credits.json`, creditsSchema);
      if (doc.appId !== id) errors.push(`${id}/credits.json: appId "${doc.appId}" must equal the folder name`);
      for (const g of doc.groups || []) for (const it of g.items || []) {
        if (!it.text && !it.key && !it.license) errors.push(`${id}/credits.json: ${g.id} "${it.name}" needs text, key or license`);
        if (it.text && !it.text.en) errors.push(`${id}/credits.json: ${g.id} "${it.name}" text needs an en fallback`);
      }
      creditIds.add(id);
    }
  }
}
// KKNotice launch notices: notices/<appId>/index.json and notices/common/index.json (tools/notices-validate.mjs,
// schema/notice-index.schema.json), plus their content files; the legacy notices.json and storeUrls rules too.
const launchIds = [];
const nDir = path.join(root, 'notices');
const readRel = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } };
for (const id of fs.existsSync(nDir) ? fs.readdirSync(nDir) : []) {
  const f = path.join(nDir, id, 'index.json');
  if (!fs.existsSync(f)) continue;
  if (id !== 'common' && !ids.has(id)) errors.push(`notices/${id}: no apps/${id}/config.json (folder must be an app id or "common")`);
  const doc = readJson(f, `notices/${id}/index.json`);
  if (!doc) continue;
  const r = notices.validate(doc, { folder: id, readFile: readRel, hasFile: (p) => fs.existsSync(path.join(root, p)) });
  for (const e of r.errors) errors.push(`notices/${id}/index.json: ${e}`);
  for (const w of r.warnings) console.warn(`warn notices/${id}/index.json: ${w}`);
  launchIds.push(id);
}
for (const id of fs.readdirSync(appsDir)) {
  const nf = path.join(appsDir, id, 'notices.json');
  if (fs.existsSync(nf)) for (const e of notices.validateLegacy(readJson(nf, `${id}/notices.json`), { folder: id }).errors) errors.push(`${id}/notices.json: ${e}`);
  const cf = path.join(appsDir, id, 'config.json');
  if (fs.existsSync(cf)) for (const e of notices.validateStoreUrls(readJson(cf, id)).errors) errors.push(`${id}/config.json: ${e}`);
}
for (const e of notices.selfTest()) errors.push(`notices-validate self test: ${e}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`ok: ${[...ids].join(', ')}; notices: ${[...noticeIds].join(', ')}; credits: ${[...creditIds].join(', ')}; launch notices: ${launchIds.join(', ')}`);
