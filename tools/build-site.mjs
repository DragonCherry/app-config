#!/usr/bin/env node
// Builds the company site (no dependencies). Sources: site-src/ (company data + common templates) and
// apps/<appId>/page.json (one data file per app). Output is static and committed.
//   node tools/build-site.mjs           write
//   node tools/build-site.mjs --check   exit 1 if any output is out of date (CI)
// Generated: site/index.html, site/support.html, site/apps/<appId>.html.
// Stamped (hand-written body, common header/footer/blocks replaced): site/privacy.html, site/apps/<appId>/{faq,notices}.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const tpl = (n) => read(`site-src/templates/${n}.html`).trimEnd();
const company = JSON.parse(read('site-src/company.json'));
const check = process.argv.includes('--check');
const errors = [];
const stale = [];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const t = (v) => `<span data-lang="ko" lang="ko">${esc(v.ko)}</span><span data-lang="en" lang="en">${esc(v.en)}</span>`;
const fill = (s, vars) => s.replace(/\{\{([\w.]+)\}\}/g, (m, k) => {
  if (!(k in vars)) throw new Error(`unknown placeholder ${m}`);
  return vars[k];
});

const LABELS = {
  apps: { ko: '앱', en: 'Apps' },
  support: { ko: '지원', en: 'Support' },
  privacy: { ko: '개인정보', en: 'Privacy' },
  privacyFull: { ko: '개인정보처리방침', en: 'Privacy Policy' },
  contact: { ko: '문의', en: 'Contact' },
  features: { ko: '주요 기능', en: 'Features' },
  screens: { ko: '화면', en: 'Screenshots' },
  faq: { ko: '자주 묻는 질문', en: 'FAQ' },
  notices: { ko: '공지사항', en: 'Notices' },
  byApp: { ko: '앱별 안내', en: 'By app' },
  mailOnly: { ko: '문의와 버그·개선 제보는 모두 이메일로만 받습니다.', en: 'Questions, bug reports and ideas are received by e-mail only.' },
  mailHint: { ko: '버튼을 누르면 메일 앱이 열립니다. 앱 이름, 기기, 어떤 일이 있었는지(또는 무엇이 있으면 좋을지) 적어 주세요. 앱의 설정에 있는 “버그·개선 제보”도 같은 주소로 메일을 보냅니다.',
    en: 'Each button opens your mail app. Please include the app name, your device and what happened (or what you would like). “Report a bug or idea” in the app settings sends mail to the same address.' },
  parents: { ko: '어린이용 앱에 관한 문의는 보호자께서 보내 주세요.', en: 'For our children’s apps, we ask that a parent or guardian write to us.' },
};
const L = Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [`label.${k}`, t(v)]));

const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  bug: svg('<rect x="8" y="7" width="8" height="12" rx="4"/><path d="M12 11v8M3.5 13H8m8 0h4.5M4.5 7.5 8.5 10m11-2.500L15.5 10M4.500 19l4-2.500m11 2.500-4-2.500M9.5 7.500 8 4.500m6.500 3L16 4.500"/>'),
  idea: svg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.2 1 2.100h5c0-.9.4-1.6 1-2.100A6 6 0 0 0 12 3Z"/>'),
  device: svg('<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M11 18.500h2"/>'),
};

const STATUS = {
  released: { ko: '출시', en: 'Available' },
  'coming-soon': { ko: '출시 예정', en: 'Coming soon' },
  hold: { ko: '준비 중', en: 'In preparation' },
};

const apps = [];
for (const id of fs.readdirSync(path.join(root, 'apps'))) {
  const f = path.join(root, 'apps', id, 'page.json');
  if (id === '_template' || !fs.existsSync(f)) continue;
  const a = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (a.appId !== id) errors.push(`${id}/page.json: appId must equal the folder name`);
  if (!STATUS[a.status]) errors.push(`${id}/page.json: status must be one of ${Object.keys(STATUS).join(', ')}`);
  if (a.status === 'released' && !/^\d+$/.test(a.appStoreId || '')) errors.push(`${id}/page.json: released apps need appStoreId`);
  for (const k of ['name', 'tagline', 'features']) if (!a[k]?.ko || !a[k]?.en) errors.push(`${id}/page.json: ${k} needs ko and en`);
  if (!fs.existsSync(path.join(root, `site/assets/icons/${id}.png`))) errors.push(`missing site/assets/icons/${id}.png`);
  for (const s of a.screenshots || []) if (!fs.existsSync(path.join(root, 'site', s))) errors.push(`${id}: missing screenshot site/${s}`);
  apps.push(a);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
apps.sort((a, b) => a.order - b.order);
const listed = apps.filter((a) => a.listed);
const byId = Object.fromEntries(apps.map((a) => [a.appId, a]));

// e-mail only: two mailto links per language (owner 2026-12-07: bug report and idea are one entry);
// "[FEEDBACK][<appId>]" and "[문의]" are what the mail routine reads (App/BUG-REPORTS.md; old [BUG]/[IDEA] still accepted)
const KINDS = [
  { icon: 'mail', tag: '[문의]', label: { ko: '문의', en: 'Inquiry' } },
  { icon: 'bug', tag: '[FEEDBACK]', label: { ko: '버그·개선 제보', en: 'Report a bug or idea' },
    body: { ko: '무엇이 문제였나요? 또는 무엇이 있으면 좋을까요?\n\n\n기기:\niOS 버전:\n', en: 'What went wrong or what would you like?\n\n\nDevice:\niOS version:\n' } },
];
function contact(app) {
  return ['ko', 'en'].map((lang) => {
    const links = KINDS.map((k) => {
      const subject = app ? `${k.tag}[${app.appId}] ${app.name[lang]}: ` : `${k.tag} ${lang === 'ko' ? '앱 이름' : 'App name'}: `;
      const body = k.body ? `&body=${encodeURIComponent(k.body[lang].replace(/\n/g, '\r\n'))}` : '';
      return `<a href="mailto:${company.email}?subject=${encodeURIComponent(subject)}${body}">${ICON[k.icon]}<span>${esc(k.label[lang])}</span></a>`;
    });
    return `  <div class="actions lang" data-lang="${lang}" lang="${lang}">${links.join('')}</div>`;
  }).join('\n');
}

const privacyOf = (a, fromSite) => (a.privacyUrl ? (/^https:/.test(a.privacyUrl) ? a.privacyUrl : fromSite + a.privacyUrl) : `${fromSite}privacy.html`);

function chrome(rootRel, appId) {
  const a = byId[appId];
  const subnav = a ? `\n  <nav class="kv-sub"><a href="${rootRel}apps/${appId}.html">${t(a.name)}</a><a href="${rootRel}apps/${appId}/notices.html">${t(LABELS.notices)}</a><a href="${rootRel}apps/${appId}/faq.html">${t(LABELS.faq)}</a></nav>` : '';
  const vars = { ...L, root: rootRel, company: t(company.name), email: company.email, copyright: esc(company.copyright), subnav,
    appLinks: listed.map((x) => `<li><a href="${rootRel}apps/${x.appId}.html">${t(x.name)}</a></li>`).join('') };
  return { header: fill(tpl('header'), vars), footer: fill(tpl('footer'), vars) };
}

function block(html, name, content, file) {
  const re = new RegExp(`(<!-- kv:${name} -->)[\\s\\S]*?(<!-- /kv:${name} -->)`);
  if (!re.test(html)) throw new Error(`${file}: missing <!-- kv:${name} --> markers`);
  return html.replace(re, (m, open, close) => `${open}\n${content}\n${close}`);
}

function stamp(html, rootRel, appId, file) {
  const c = chrome(rootRel, appId);
  const h = /<header class="site">[\s\S]*?<\/header>/;
  const f = /<footer class="site">[\s\S]*?<\/footer>/;
  if (!h.test(html) || !f.test(html)) throw new Error(`${file}: needs <header class="site"> and <footer class="site">`);
  return html.replace(h, () => c.header).replace(f, () => c.footer);
}

function emit(file, content) {
  const full = path.join(root, file);
  const old = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  if (old === content) return;
  stale.push(file);
  if (!check) { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, content); }
}

function page(file, rootRel, appId, title, description, main) {
  let html = fill(tpl('page'), { title: esc(title), description: esc(description), main }) + '\n';
  html = block(html, 'head', fill(tpl('head'), { root: rootRel }), file);
  emit(file, stamp(html, rootRel, appId, file));
}

// index
const cards = listed.map((a) => `    <li><a href="apps/${a.appId}.html"><img class="app-icon" src="assets/icons/${a.appId}.png" width="56" height="56" alt=""><span class="body"><strong>${t(a.name)}</strong><span class="tagline">${t(a.tagline)}</span><span class="status">${t(STATUS[a.status])}</span></span></a></li>`).join('\n');
const philosophy = company.philosophy.map((p) => `    <div><dt>${t(p.title)}</dt><dd>${t(p.body)}</dd></div>`).join('\n');
const channels = company.channels.map((c) => `    <li><a class="external" href="${c.url}" rel="noopener">${t(c.name)}</a></li>`).join('\n');
page('site/index.html', '', null, `${company.name.ko} · ${company.name.en}`,
  `${company.intro.ko} ${listed.map((a) => a.name.ko).join(', ')}. ${company.intro.en} ${listed.map((a) => a.name.en).join(', ')}.`,
  fill(tpl('index'), { ...L, headline: t(company.headline), intro: t(company.intro), appCards: cards, contact: contact(null), philosophyTitle: t(company.philosophyTitle), philosophy, channelsTitle: t(company.channelsTitle), channels }));

// support
const rows = listed.map((a) => `    <li><img class="app-icon small" src="assets/icons/${a.appId}.png" width="32" height="32" alt=""><a class="name" href="apps/${a.appId}.html">${t(a.name)}</a><span class="row-links"><a href="apps/${a.appId}/faq.html">${t(LABELS.faq)}</a><a href="apps/${a.appId}.html#contact">${t(LABELS.contact)}</a></span></li>`).join('\n');
page('site/support.html', '', null, `지원 · Support | ${company.name.en}`,
  '문의와 버그·개선 제보는 이메일로 받습니다. Questions, bug reports and ideas by e-mail.',
  fill(tpl('support'), { ...L, email: company.email, 'icon.mail': ICON.mail, contact: contact(null), appRows: rows }));

// app pages
for (const a of apps) {
  const store = a.status === 'released' ? `<p class="store"><a class="button" href="https://apps.apple.com/app/id${a.appStoreId}">App Store</a></p>\n` : '';
  const li = (list) => list.map((x) => `<li>${esc(x)}</li>`).join('');
  const shots = (a.screenshots || []).length ? `\n<section class="block">\n  <h2>${t(LABELS.screens)}</h2>\n  <div class="shots">${a.screenshots.map((s) => `<img src="../${esc(s)}" alt="" loading="lazy">`).join('')}</div>\n</section>\n` : '';
  page(`site/apps/${a.appId}.html`, '../', a.appId, `${a.name.ko} · ${a.name.en} | ${company.name.en}`, `${a.tagline.ko} ${a.tagline.en}`,
    fill(tpl('app'), { ...L, appId: a.appId, 'icon.device': ICON.device, name: t(a.name), tagline: t(a.tagline), platforms: esc(a.platforms.join(' · ')),
      status: t(STATUS[a.status]), store, featuresKo: li(a.features.ko), featuresEn: li(a.features.en),
      note: a.note ? `  <p class="muted">${t(a.note)}</p>\n` : '', screenshots: shots,
      contactNote: t(a.kids ? { ko: `보호자께: ${LABELS.mailOnly.ko} 보호자께서 보내 주세요.`, en: `For parents: ${LABELS.mailOnly.en} Please have a grown-up write.` } : LABELS.mailOnly),
      contact: contact(a), privacyUrl: privacyOf(a, '../') }));
}

// privacy: hand-written policy text; common head/header/footer and the per-app table come from here
{
  const file = 'site/privacy.html';
  const group = (a) => (a.privacyUrl ? { ko: '이 앱만의 방침', en: 'Has its own policy' }
    : a.kids ? { ko: '어린이 앱 · 수집 없음', en: 'Children’s app · collects nothing' }
      : { ko: '진단 정보 · 기기 식별자', en: 'Diagnostics · device identifier' });
  const table = `<h2 class="policy-h">${t({ ko: '앱별 적용 항목', en: 'Which part applies to each app' })}</h2>\n<ul class="rows policy-apps">\n${apps.map((a) => `  <li id="${a.appId}"><img class="app-icon small" src="assets/icons/${a.appId}.png" width="32" height="32" alt=""><span class="name">${t(a.name)}</span><span class="row-links"><a href="${a.privacyUrl ? privacyOf(a, '') : a.kids ? '#kids' : '#diagnostics'}"${a.privacyUrl ? '' : ' data-section'}>${t(group(a))}</a></span></li>`).join('\n')}\n</ul>`;
  let html = read(file);
  html = block(html, 'head', fill(tpl('head'), { root: '' }), file);
  html = block(html, 'apps', table, file);
  emit(file, stamp(html, '', null, file));
}

// notices + FAQ pages keep their own (in-app) style; only the web header/footer is the common one
for (const dir of fs.readdirSync(path.join(root, 'site/apps'), { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  for (const name of ['faq.html', 'notices.html']) {
    const file = `site/apps/${dir.name}/${name}`;
    if (!fs.existsSync(path.join(root, file))) continue;
    let html = read(file);
    if (!html.includes('site-chrome.css')) {
      html = html.replace('<link rel="stylesheet" href="../../kk-page.css">', '<link rel="stylesheet" href="../../kk-page.css">\n<link rel="stylesheet" href="../../site-chrome.css">');
      if (!html.includes('site-chrome.css')) throw new Error(`${file}: cannot add site-chrome.css`);
    }
    emit(file, stamp(html, '../../', dir.name, file));
  }
}

if (check && stale.length) { console.error(`out of date (run node tools/build-site.mjs):\n${stale.join('\n')}`); process.exit(1); }
console.log(check ? 'site up to date' : `built: ${stale.length} file(s) changed`);
