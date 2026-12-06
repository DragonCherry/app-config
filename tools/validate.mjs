#!/usr/bin/env node
// Validate every apps/<id>/config.json against schema/config.schema.json (no dependencies).
// Usage: node tools/validate.mjs   (exit 1 on any error)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'schema/config.schema.json'), 'utf8'));
const errors = [];

function resolve(ref) { return schema.$defs[ref.replace('#/$defs/', '')]; }
function isDate(s) { return typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /T/.test(s); }

function check(v, s, at) {
  if (s.$ref) s = resolve(s.$ref);
  if ('const' in s && v !== s.const) return errors.push(`${at}: must be ${s.const}`);
  if (s.enum && !s.enum.includes(v)) return errors.push(`${at}: must be one of ${s.enum.join(', ')}`);
  const t = s.type;
  if (t === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return errors.push(`${at}: must be an object`);
    for (const k of s.required || []) if (!(k in v)) errors.push(`${at}: missing "${k}"`);
    for (const [k, val] of Object.entries(v)) {
      if (s.propertyNames && !new RegExp(s.propertyNames.pattern).test(k)) errors.push(`${at}.${k}: bad key`);
      if (s.properties && s.properties[k]) check(val, s.properties[k], `${at}.${k}`);
      else if (s.additionalProperties === false) errors.push(`${at}: unknown key "${k}"`);
      else if (typeof s.additionalProperties === 'object') check(val, s.additionalProperties, `${at}.${k}`);
    }
  } else if (t === 'array') {
    if (!Array.isArray(v)) return errors.push(`${at}: must be an array`);
    v.forEach((x, i) => check(x, s.items, `${at}[${i}]`));
  } else if (t === 'string') {
    if (typeof v !== 'string') return errors.push(`${at}: must be a string`);
    if (s.minLength && v.length < s.minLength) errors.push(`${at}: empty`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errors.push(`${at}: "${v}" does not match ${s.pattern}`);
    if (s.format === 'date-time' && !isDate(v)) errors.push(`${at}: not an ISO date-time`);
    if (s.format === 'uri' && !/^https:\/\//.test(v)) errors.push(`${at}: must be an https URL`);
  } else if (t === 'integer') {
    if (!Number.isInteger(v)) return errors.push(`${at}: must be an integer`);
    if ('minimum' in s && v < s.minimum) errors.push(`${at}: below ${s.minimum}`);
  } else if (t === 'boolean') {
    if (typeof v !== 'boolean') errors.push(`${at}: must be true/false`);
  }
}

const appsDir = path.join(root, 'apps');
const ids = new Set();
for (const id of fs.readdirSync(appsDir)) {
  const f = path.join(appsDir, id, 'config.json');
  if (!fs.existsSync(f)) continue;
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(`${id}: invalid JSON (${e.message})`); continue; }
  check(cfg, schema, id);
  if (id !== '_template' && cfg.appId !== id) errors.push(`${id}: appId "${cfg.appId}" must equal the folder name`);
  const seen = new Set();
  for (const n of cfg.notices || []) {
    if (seen.has(n.id)) errors.push(`${id}: duplicate notice id ${n.id}`);
    seen.add(n.id);
    if (Date.parse(n.endAt) <= Date.parse(n.startAt)) errors.push(`${id}: notice ${n.id} ends before it starts`);
  }
  ids.add(id);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`ok: ${[...ids].join(', ')}`);
