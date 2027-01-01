#!/usr/bin/env node
// Builds the company site (no dependencies). Sources: site-src/ (company data + common templates) and
// apps/<appId>/page.json (one data file per app). Output is static and committed.
//   node tools/build-site.mjs           write
//   node tools/build-site.mjs --check   exit 1 if any output is out of date (CI)
//   node tools/build-site.mjs --check --final   the same, and exit 1 while an effective date is open (before going online)
// Generated: site/index.html, site/support.html, site/apps/<appId>.html, site/sitemap.xml and, for apps with "languagePages": true in
// page.json, one page per language at its own address: site/<lang>/<appId>.html (search engines read one language per address).
// Stamped (hand-written body, common header/footer/blocks replaced): site/privacy.html, site/terms.html,
// site/apps/<appId>/{faq,notices}.html
import fs from 'node:fs';
import { createHash } from 'node:crypto';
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
// Languages of the apps (KongKit AppSettings.LANGUAGES, same order): code (JSON key, data-lang, ?lang=), name in itself
const LANGS = ['ko', 'en', 'ja', 'zh_CN', 'zh_TW', 'es', 'fr', 'de', 'pt_BR', 'ru', 'it', 'tr', 'id', 'vi', 'th', 'ar'];
const LANG_NAMES = { ko: '한국어', en: 'English', ja: '日本語', zh_CN: '简体中文', zh_TW: '繁體中文', es: 'Español', fr: 'Français',
  de: 'Deutsch', pt_BR: 'Português (Brasil)', ru: 'Русский', it: 'Italiano', tr: 'Türkçe', id: 'Bahasa Indonesia',
  vi: 'Tiếng Việt', th: 'ไทย', ar: 'العربية' };
const bcp = (l) => l.replace('_', '-');
const SITE = 'https://dragoncherry.github.io/app-config/site/';
const HREFLANG = { zh_CN: 'zh-Hans', zh_TW: 'zh-Hant' }; // readers everywhere, not one country
const langPath = (l, appId) => `${bcp(l)}/${appId}.html`;
const alternates = (appId) => [...LANGS.map((l) => [HREFLANG[l] || bcp(l), SITE + langPath(l, appId)]), ['x-default', `${SITE}apps/${appId}.html`]];
const attrs = (l) => `data-lang="${l}" lang="${bcp(l)}"${l === 'ar' ? ' dir="rtl"' : ''}`;
// every text is { ko, en, ja, ... } with all LANGS; a missing one fails the build (where says which)
function need(v, where) {
  const miss = LANGS.filter((l) => typeof v?.[l] !== 'string' && !Array.isArray(v?.[l]));
  if (miss.length) throw new Error(`${where}: missing ${miss.join(', ')}`);
  return v;
}
const t = (v, where = 'text') => LANGS.map((l) => `<span ${attrs(l)}>${esc(need(v, where)[l])}</span>`).join('');
const fill = (s, vars) => s.replace(/\{\{([\w.]+)\}\}/g, (m, k) => {
  if (!(k in vars)) throw new Error(`unknown placeholder ${m}`);
  return vars[k];
});

// UI labels: site-src/strings.json (also the notices strings that kk-page.js shows)
const LABELS = JSON.parse(read('site-src/strings.json'));
for (const [k, v] of Object.entries(LABELS)) need(v, `site-src/strings.json ${k}`);
const L = Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [`label.${k}`, t(v)]));

const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  bug: svg('<rect x="8" y="7" width="8" height="12" rx="4"/><path d="M12 11v8M3.5 13H8m8 0h4.5M4.5 7.5 8.5 10m11-2.500L15.5 10M4.500 19l4-2.500m11 2.500-4-2.500M9.5 7.500 8 4.500m6.500 3L16 4.500"/>'),
  idea: svg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.2 1 2.100h5c0-.9.4-1.6 1-2.100A6 6 0 0 0 12 3Z"/>'),
  device: svg('<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M11 18.500h2"/>'),
  play: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9.500 4.500 2.500-4.500 2.500Z"/>'),
  code: svg('<path d="m8.500 8-4 4 4 4m7-8 4 4-4 4M13.500 6l-3 12"/>'),
};

// content hash of the shared web assets (cache busting, owner saw a stale stylesheet 2026-12-08)
const ASSETV = createHash('sha256').update(['site/site.css', 'site/site-chrome.css', 'site/site.js'].map((p) => fs.readFileSync(path.join(root, p))).join('')).digest('hex').slice(0, 10);
const STATUS = { released: LABELS['status.released'], 'coming-soon': LABELS['status.coming-soon'], hold: LABELS['status.hold'] };

const GROUPS = ['education', 'productivity', 'board']; // order on the page (owner 2026-12-31: board games last)
const apps = [];
for (const id of fs.readdirSync(path.join(root, 'apps'))) {
  const f = path.join(root, 'apps', id, 'page.json');
  if (id === '_template' || !fs.existsSync(f)) continue;
  const a = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (a.appId !== id) errors.push(`${id}/page.json: appId must equal the folder name`);
  if (!STATUS[a.status]) errors.push(`${id}/page.json: status must be one of ${Object.keys(STATUS).join(', ')}`);
  if (a.status === 'released' && !/^\d+$/.test(a.appStoreId || '')) errors.push(`${id}/page.json: released apps need appStoreId`);
  // Android (owner 2026-12-08: the store shown follows the visitor's device and each platform's own release state)
  a.android = a.android || { status: 'coming-soon' };
  if (a.android.status !== 'none' && !STATUS[a.android.status]) errors.push(`${id}/page.json: android.status must be none or one of ${Object.keys(STATUS).join(', ')}`);
  if (a.android.status === 'released' && !/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(a.android.playId || '')) errors.push(`${id}/page.json: released Android apps need android.playId (package name)`);
  for (const k of ['name', 'tagline', 'features', ...(a.note ? ['note'] : [])]) {
    try { need(a[k], `${id}/page.json ${k}`); } catch (e) { errors.push(e.message); continue; }
    if (k === 'features' && LANGS.some((l) => a.features[l].length !== a.features.en.length)) errors.push(`${id}/page.json: features need the same number of items in every language`);
  }
  // hook = the lead of the app page (owner 2026-12-07): one catchy line + one plain sentence; every listed app has one
  if (a.hook || a.listed) {
    for (const k of ['headline', 'intro']) {
      try { need(a.hook?.[k], `${id}/page.json hook.${k}`); } catch (e) { errors.push(e.message); }
    }
  }
  // company page section (owner 2026-12-18: each app once; it was a CSS nth-child split that broke when apps were added)
  if (a.listed && !GROUPS.includes(a.group)) errors.push(`${id}/page.json: listed apps need group ${GROUPS.join(' or ')}`);
  if (!fs.existsSync(path.join(root, `site/assets/icons/${id}.png`))) errors.push(`missing site/assets/icons/${id}.png`);
  for (const s of a.screenshots || []) if (!fs.existsSync(path.join(root, 'site', s))) errors.push(`${id}: missing screenshot site/${s}`);
  apps.push(a);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
apps.sort((a, b) => a.order - b.order);
// retired (page.json): never on sale and replaced by another app; its pages stay, the site and the privacy page name it no more
const listed = apps.filter((a) => a.listed);
// Refresh cached icons in the company web view whenever the artwork changes.
const iconVersions = new Map(apps.map(({ appId }) => [appId,
  createHash('sha256').update(fs.readFileSync(path.join(root, 'site/assets/icons', appId + '.png'))).digest('hex').slice(0, 10)]));
const byId = Object.fromEntries(apps.map((a) => [a.appId, a]));

// e-mail only: two mailto links per language (owner 2026-12-07: bug report and idea are one entry);
// "[FEEDBACK][<appId>]" and "[문의]" are what the mail routine reads (App/BUG-REPORTS.md; old [BUG]/[IDEA] still accepted)
const KINDS = [
  { icon: 'mail', tag: '[문의]', label: LABELS['kind.inquiry'] },
  { icon: 'bug', tag: '[FEEDBACK]', label: LABELS['kind.feedback'], body: LABELS['kind.feedbackBody'] },
];
function contact(app) {
  return LANGS.map((lang) => {
    const links = KINDS.map((k) => {
      const subject = app ? `${k.tag}[${app.appId}] ${app.name[lang]}: ` : `${k.tag} ${LABELS['kind.appName'][lang]}: `;
      const body = k.body ? `&body=${encodeURIComponent(k.body[lang].replace(/\n/g, '\r\n'))}` : '';
      return `<a href="mailto:${company.email}?subject=${encodeURIComponent(subject)}${body}">${ICON[k.icon]}<span>${esc(k.label[lang])}</span></a>`;
    });
    return `  <div class="actions lang" ${attrs(lang)}>${links.join('')}</div>`;
  }).join('\n');
}

const privacyOf = (a, fromSite) => (a.privacyUrl ? (/^https:/.test(a.privacyUrl) ? a.privacyUrl : fromSite + a.privacyUrl) : `${fromSite}privacy.html`);

// header language menu: a <details> (works without scripts); site.js / kk-page.js mark the current one and close it
const GLOBE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.700 3.800 5.700 3.800 9s-1.300 6.300-3.800 9c-2.500-2.700-3.800-5.700-3.800-9S9.500 5.700 12 3Z"/></svg>';
const langMenu = (appId) => `<details class="kv-lang"><summary>${GLOBE}<span class="kv-lang-cur">${t(LANG_NAMES)}</span></summary>`
  + `<ul>${LANGS.map((l) => `<li><a href="${byId[appId]?.languagePages ? `../${langPath(l, appId)}` : `?lang=${l}`}" hreflang="${bcp(l)}" lang="${bcp(l)}"${l === 'ar' ? ' dir="rtl"' : ''}>${esc(LANG_NAMES[l])}</a></li>`).join('')}</ul></details>`;

function chrome(rootRel, appId) {
  const a = byId[appId];
  const subnav = a ? `\n  <nav class="kv-sub"><a href="${rootRel}apps/${appId}.html">${t(a.name)}</a><a href="${rootRel}apps/${appId}/notices.html">${L['label.notices']}</a><a href="${rootRel}apps/${appId}/faq.html">${L['label.faq']}</a></nav>` : '';
  const vars = { ...L, root: rootRel, company: t(company.name), email: company.email, copyright: esc(company.copyright), subnav, langMenu: langMenu(rootRel === '../' ? appId : null),
    appLinks: listed.map((x) => `<li><a href="${rootRel}apps/${x.appId}.html">${t(x.name)}</a></li>`).join('') };
  return { header: fill(tpl('header'), vars), footer: fill(tpl('footer'), vars) };
}

function block(html, name, content, file) {
  const re = new RegExp(`(<!-- kv:${name} -->)[\\s\\S]*?(<!-- /kv:${name} -->)`);
  if (!re.test(html)) throw new Error(`${file}: missing <!-- kv:${name} --> markers`);
  return html.replace(re, (m, open, close) => `${open}\n${content}\n${close}`);
}

function stamp(html, rootRel, appId, file) {
  html = html.replace(/(assets\/icons\/([\w-]+)\.png)(?:\?v=[a-f0-9]+)?/g,
    (url, filePath, id) => iconVersions.has(id) ? filePath + '?v=' + iconVersions.get(id) : url);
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
  // released iOS app pages: Safari's own "Open in App Store" banner (Apple smart app banner; iPhone/iPad only)
  const a = byId[appId];
  const banner = a && a.status === 'released' && file === `site/apps/${appId}.html` ? `\n<meta name="apple-itunes-app" content="app-id=${a.appStoreId}">` : '';
  const own = a?.languagePages;
  const links = own ? alternates(appId).map(([l, u]) => `\n<link rel="alternate" hreflang="${l}" href="${u}">`).join('') : '';
  const canonical = (p) => own ? `\n<link rel="canonical" href="${SITE}${p}">` : '';
  html = block(html, 'head', fill(tpl('head'), { root: rootRel, assetv: ASSETV }) + banner + canonical(`apps/${appId}.html`) + links, file);
  html = stamp(html, rootRel, appId, file);
  emit(file, html);
  if (own) for (const l of LANGS) emit('site/' + langPath(l, appId), oneLanguage(html, l, a, canonical));
}

// one language of a generated app page: the other languages are taken out, title and description are in this language only,
// links to pages without own addresses carry ?lang= (site.js does that on the shared page)
function oneLanguage(html, l, a, canonical) {
  html = html.replace(/<(span|div|ul)\b[^>]*\bdata-lang="(\w+)"[^>]*>[\s\S]*?<\/\1>/g, (m, tag, x) => x === l ? m : '')
    .replace(/<img\b[^>]*\bdata-lang="(\w+)"[^>]*>/g, (m, x) => x === l ? m : '').replace(/\n\s*\n(?=\s*(\n|<))/g, '\n');
  html = html.replace('<html lang="en">', `<html lang="${bcp(l)}"${l === 'ar' ? ' dir="rtl"' : ''} data-lang="${l}" data-page-lang="${l}">`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(a.name[l])} | ${esc(company.name.en)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${esc(`${a.tagline[l]} ${a.hook?.intro[l] ?? ''}`.trim())}">`)
    .replace(canonical(`apps/${a.appId}.html`), canonical(langPath(l, a.appId)));
  html = html.replaceAll(`href="${a.appId}/`, `href="../apps/${a.appId}/`);
  return html.replace(/(<a\b[^>]*href=")\.\.\/((?:apps\/)?[\w/-]+\.html)(#[\w-]+)?"/g, (m, open, p, hash = '') => {
    const id = /^apps\/([\w-]+)\.html$/.exec(p)?.[1];
    if (byId[id]?.languagePages) return `${open}../${langPath(l, id)}${hash}"`;
    return LANGS.some((x) => p.startsWith(bcp(x) + '/')) ? m : `${open}../${p}?lang=${l}${hash}"`;
  }).replace(`href="../${langPath(l, a.appId)}" hreflang=`, (m) => `aria-current="true" ${m}`);
}

// hand-written pages (privacy, FAQ, notices titles): one <section class="lang"> per language, each with the same markup
// (tags in the same order, same links) as the English one, so no language misses a sentence, list item or link
const tags = (h) => [...h.matchAll(/<\/?[a-z][a-z0-9]*/gi)].map((m) => m[0].toLowerCase()).join(' ');
const hrefs = (h) => [...h.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).join(' ');
function checkSections(html, file) {
  const secs = {};
  for (const m of html.matchAll(/(<section class="lang"[^>]*>)([\s\S]*?)<\/section>/g)) {
    const l = /data-lang="(\w+)"/.exec(m[1])?.[1];
    if (secs[l]) errors.push(`${file}: two sections for ${l}`);
    secs[l] = { open: m[1], body: m[2] };
  }
  for (const l of LANGS) {
    const sec = secs[l];
    if (!sec) { errors.push(`${file}: no <section class="lang" data-lang="${l}">`); continue; }
    if (!sec.open.includes(`lang="${bcp(l)}"`) || (l === 'ar') !== sec.open.includes('dir="rtl"')) errors.push(`${file}: section ${l} needs ${attrs(l)}`);
    if (l === 'en' || !secs.en) continue;
    if (tags(sec.body) !== tags(secs.en.body)) errors.push(`${file}: section ${l} has different markup than en (missing or extra element)`);
    if (hrefs(sec.body) !== hrefs(secs.en.body)) errors.push(`${file}: section ${l} has different links than en`);
  }
}

// site.js / kk-page.js: the language list and the notices strings come from here
function jsBlock(file, name, content) {
  const re = new RegExp(`(/\\* kv:${name} \\*/)[\\s\\S]*?(/\\* /kv:${name} \\*/)`);
  const js = read(file);
  if (!re.test(js)) throw new Error(`${file}: missing /* kv:${name} */ markers`);
  emit(file, js.replace(re, (m, open, close) => `${open}\n  ${content}\n  ${close}`));
}
const notices = Object.fromEntries(LANGS.map((l) => [l, Object.fromEntries(['empty', 'offline', 'retry', 'pinned', 'loading'].map((k) => [k, LABELS[`notices.${k}`][l]]))]));
jsBlock('site/site.js', 'langs', `var LANGS = ${JSON.stringify(LANGS)};`);
jsBlock('site/kk-page.js', 'strings', `var LANGS = ${JSON.stringify(LANGS)};\n  var T = ${JSON.stringify(notices, null, 2).replace(/\n/g, '\n  ')};`);

// per-platform status and store buttons: site.js marks <html> os-ios / os-android / os-desktop from the visitor's device,
// site.css then shows only that platform's line (both on a computer)
// an iOS-only app (android.status "none") keeps its iOS line on every device, so Android visitors see it is an iPhone app
const iosCls = (a) => (a.android.status === 'none' ? 'os' : 'os os-ios');
// one line per platform with its mark (owner 2026-12-08: "iOS Android 각각 다른 줄로", then "저작권 없을만한거 예쁜거"):
// marks = Phosphor Icons (MIT) apple-logo-fill / android-logo-fill, colored by CSS; store buttons = the official badges
// (Apple "Download on the App Store" from developer.apple.com, Google "Get it on Google Play" ko/en), used as the
// stores' marketing guidelines allow (link to our app, unmodified, not smaller than the minimum height)
const OS_MARK = {
  ios: '<svg class="os-mark" width="14" height="14" viewBox="0 0 256 256" role="img" aria-label="iOS"><path d="M128.23,30A40,40,0,0,1,167,0h1a8,8,0,0,1,0,16h-1a24,24,0,0,0-23.24,18,8,8,0,1,1-15.5-4ZM223.3,169.59a8.07,8.07,0,0,0-2.8-3.4C203.53,154.53,200,134.64,200,120c0-17.67,13.47-33.06,21.5-40.67a8,8,0,0,0,0-11.62C208.82,55.74,187.82,48,168,48a72.23,72.23,0,0,0-40,12.13,71.56,71.56,0,0,0-90.71,9.09A74.63,74.63,0,0,0,16,123.4a127,127,0,0,0,40.14,89.73A39.8,39.8,0,0,0,83.59,224h87.68a39.84,39.84,0,0,0,29.12-12.57,125,125,0,0,0,17.82-24.6C225.23,174,224.33,172,223.3,169.59Z"/></svg>',
  and: '<svg class="os-mark" width="14" height="14" viewBox="0 0 256 256" role="img" aria-label="Android"><path d="M207.06,80.67c-.74-.74-1.49-1.46-2.24-2.17l24.84-24.84a8,8,0,0,0-11.32-11.32l-26,26a111.43,111.43,0,0,0-128.55.19L37.66,42.34A8,8,0,0,0,26.34,53.66L51.4,78.72A113.38,113.38,0,0,0,16,161.13V184a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V160A111.25,111.25,0,0,0,207.06,80.67ZM92,160a12,12,0,1,1,12-12A12,12,0,0,1,92,160Zm72,0a12,12,0,1,1,12-12A12,12,0,0,1,164,160Z"/></svg>',
};
const osStatus = (a) => `<span class="${iosCls(a)}">${OS_MARK.ios}${t(STATUS[a.status])}</span>`
  + (a.android.status === 'none' ? '' : `<span class="os os-and">${OS_MARK.and}${t(STATUS[a.android.status])}</span>`);
const appStoreUrl = (a) => `https://apps.apple.com/app/id${a.appStoreId}`;
const playUrl = (a) => `https://play.google.com/store/apps/details?id=${a.android.playId}`;
// root = '../' on app pages; Google's badge has a Korean version, every other language uses the English one
const playBadge = (root) => LANGS.map((l) => `<img ${attrs(l)} class="badge play" src="${root}assets/badges/google-play-${l === 'ko' ? 'ko' : 'en'}.png" alt="Google Play">`).join('');
function storeBlock(a, root = '../') {
  const ios = a.status === 'released'
    ? `<a class="badge-link" href="${appStoreUrl(a)}"><img class="badge" src="${root}assets/badges/app-store.svg" alt="Download on the App Store"></a>`
    : `<span class="store-soon">${OS_MARK.ios}${t(STATUS[a.status])}</span>`;
  const and = a.android.status === 'none' ? ''
    : a.android.status === 'released' ? `<a class="badge-link" href="${playUrl(a)}">${playBadge(root)}</a>`
    : `<span class="store-soon">${OS_MARK.and}${t(STATUS[a.android.status])}</span>`;
  return `<p class="store"><span class="${iosCls(a)}">${ios}</span>${and ? `<span class="os os-and">${and}</span>` : ''}</p>\n`;
}


// index
const cards = (group) => listed.filter((a) => a.group === group).map((a) => `    <li><a href="apps/${a.appId}.html"><img class="app-icon" src="assets/icons/${a.appId}.png" width="56" height="56" alt=""><span class="body"><strong>${t(a.name)}</strong><span class="tagline">${t(a.tagline)}</span><span class="status">${osStatus(a)}</span></span></a></li>`).join('\n');
const philosophy = company.philosophy.map((p) => `    <div><dt>${t(p.title)}</dt><dd>${t(p.body)}</dd></div>`).join('\n');
// what we do (media content, software): same clean list as the philosophy, with a line icon
const work = company.work.map((w, i) => {
  if (!ICON[w.icon]) throw new Error(`site-src/company.json work[${i}]: unknown icon ${w.icon}`);
  return `    <div>${ICON[w.icon]}<div class="work-text"><dt>${t(w.title, `work[${i}].title`)}</dt><dd>${t(w.body, `work[${i}].body`)}</dd></div></div>`;
}).join('\n');
const channels = company.channels.map((c) => `    <li><a class="external" href="${c.url}" rel="noopener">${t(c.name)}</a></li>`).join('\n');
page('site/index.html', '', null, `${company.name.ko} · ${company.name.en}`,
  `${company.intro.ko} ${listed.map((a) => a.name.ko).join(', ')}. ${company.intro.en} ${listed.map((a) => a.name.en).join(', ')}.`,
  fill(tpl('index'), { ...L, companyName: t(company.name), headline: t(company.headline), intro: t(company.intro), appCardsEducation: cards('education'), appCardsProductivity: cards('productivity'), appCardsBoard: cards('board'), contact: contact(null), workTitle: t(company.workTitle, 'workTitle'), work, philosophyTitle: t(company.philosophyTitle), philosophy, channelsTitle: t(company.channelsTitle), channels }));

// support
const rows = listed.map((a) => `    <li><img class="app-icon small" src="assets/icons/${a.appId}.png" width="32" height="32" alt=""><a class="name" href="apps/${a.appId}.html">${t(a.name)}</a><span class="row-links"><a href="apps/${a.appId}/faq.html">${L['label.faq']}</a><a href="apps/${a.appId}.html#contact">${L['label.contact']}</a></span></li>`).join('\n');
page('site/support.html', '', null, `지원 · Support | ${company.name.en}`,
  '문의와 버그·개선 제보는 이메일로 받습니다. Questions, bug reports and ideas by e-mail.',
  fill(tpl('support'), { ...L, email: company.email, 'icon.mail': ICON.mail, contact: contact(null), appRows: rows }));

// app pages
for (const a of apps) {
  const store = storeBlock(a);
  const li = (list) => list.map((x) => `<li>${esc(x)}</li>`).join('');
  const shots = (a.screenshots || []).length ? `\n<section class="block">\n  <h2>${L['label.screens']}</h2>\n  <div class="shots">${a.screenshots.map((s) => `<img src="../${esc(s)}" alt="" loading="lazy">`).join('')}</div>\n</section>\n` : '';
  const hook = a.hook ? `<section class="hook">\n  <p class="hook-line">${t(a.hook.headline)}</p>\n  <p class="hook-intro">${t(a.hook.intro)}</p>\n</section>\n` : '';
  const description = a.hook ? `${a.hook.headline.ko} ${a.hook.intro.ko} ${a.hook.headline.en} ${a.hook.intro.en}` : `${a.tagline.ko} ${a.tagline.en}`;
  page(`site/apps/${a.appId}.html`, '../', a.appId, `${a.name.ko} · ${a.name.en} | ${company.name.en}`, description,
    fill(tpl('app'), { ...L, appId: a.appId, hook, 'icon.device': ICON.device, name: t(a.name), tagline: t(a.tagline), platforms: esc(a.platforms.join(' · ')),
      status: osStatus(a), store, features: LANGS.map((l) => `  <ul class="features lang" ${attrs(l)}>${li(a.features[l])}</ul>`).join('\n'),
      note: a.note ? `  <p class="muted">${t(a.note)}</p>\n` : '', screenshots: shots,
      contactNote: a.kids ? L['label.contactKids'] : L['label.mailOnly'],
      contact: contact(a), privacyUrl: privacyOf(a, '../') }));
}

// effective dates of the policy and the terms, filled in at ONE place: "privacyDate" and "termsDate" in
// site-src/company.json (YYYY-MM-DD, the day the changed text goes online); stamped between the kv:date markers of every
// language. "" = still open: the page shows a marked blank, the build says so, and --check fails with --final and on main
// (CI), so it cannot go online unnoticed.
const DATE_KEYS = ['privacyDate', 'termsDate'];
for (const key of DATE_KEYS) {
  const d = company[key];
  if (d !== '' && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00Z`).toJSON()?.startsWith(d))) {
    console.error(`site-src/company.json: ${key} must be a date YYYY-MM-DD, or "" while it is open, not ${JSON.stringify(d)}`);
    process.exit(1);
  }
}
const DATE_OPEN = '<mark>YYYY-MM-DD</mark>';
const monthName = (l, Y, M, D) => new Intl.DateTimeFormat(`${bcp(l)}-u-ca-gregory`, { day: 'numeric', month: 'long', timeZone: 'UTC' })
  .formatToParts(Date.UTC(Y, M - 1, D)).find((p) => p.type === 'month').value;
const DATE = { // (month name, year, month, day)
  ko: (m, Y, M, D) => `${Y}년 ${M}월 ${D}일`,
  en: (m, Y, M, D) => `${m} ${D}, ${Y}`,
  ja: (m, Y, M, D) => `${Y}年${M}月${D}日`,
  zh_CN: (m, Y, M, D) => `${Y} 年 ${M} 月 ${D} 日`,
  zh_TW: (m, Y, M, D) => `${Y} 年 ${M} 月 ${D} 日`,
  es: (m, Y, M, D) => `${D} de ${m} de ${Y}`,
  fr: (m, Y, M, D) => `${D === 1 ? '1er' : D} ${m} ${Y}`,
  de: (m, Y, M, D) => `${D}. ${m} ${Y}`,
  pt_BR: (m, Y, M, D) => `${D === 1 ? '1º' : D} de ${m} de ${Y}`,
  ru: (m, Y, M, D) => `${D} ${m} ${Y} г.`,
  it: (m, Y, M, D) => `${D === 1 ? '1º' : D} ${m} ${Y}`,
  tr: (m, Y, M, D) => `${D} ${m} ${Y}`,
  id: (m, Y, M, D) => `${D} ${m} ${Y}`,
  vi: (m, Y, M, D) => `ngày ${D} tháng ${M} năm ${Y}`,
  th: (m, Y, M, D) => `${D} ${m} ${Y + 543}`, // Buddhist year
  ar: (m, Y, M, D) => `${D} ${m} ${Y}`,
};
function stampDates(html, file, date) {
  const ymd = date.split('-').map(Number);
  const mark = /(<!-- kv:date -->)[\s\S]*?(<!-- \/kv:date -->)/;
  return html.replace(/(<section class="lang"[^>]*data-lang="(\w+)"[^>]*>)([\s\S]*?)(?=<\/section>)/g, (all, open, l, body) => {
    if (!mark.test(body)) { errors.push(`${file}: section ${l} has no <!-- kv:date --> markers`); return all; }
    return open + body.replace(mark, (m, a, b) => a + (date ? DATE[l](monthName(l, ...ymd), ...ymd) : DATE_OPEN) + b);
  });
}

// privacy: hand-written policy text; common head/header/footer, the date and the per-app table come from here
{
  const file = 'site/privacy.html';
  const group = (a) => LABELS[a.privacyUrl ? 'privacy.groupOwn' : a.kids ? 'privacy.groupKids' : 'privacy.groupDiag'];
  const table = `<h2 class="policy-h">${L['label.privacy.tableTitle']}</h2>\n<ul class="rows policy-apps">\n${apps.filter((a) => !a.retired).map((a) => `  <li id="${a.appId}"><img class="app-icon small" src="assets/icons/${a.appId}.png" width="32" height="32" alt=""><span class="name">${t(a.name)}</span><span class="row-links"><a href="${a.privacyUrl ? privacyOf(a, '') : a.kids ? '#kids' : '#diagnostics'}"${a.privacyUrl ? '' : ' data-section'}>${t(group(a))}</a></span></li>`).join('\n')}\n</ul>`;
  let html = read(file);
  html = block(html, 'head', fill(tpl('head'), { root: '', assetv: ASSETV }), file);
  html = block(html, 'apps', table, file);
  html = stampDates(html, file, company.privacyDate);
  checkSections(html, file);
  emit(file, stamp(html, '', null, file));
}

// terms of use: hand-written text, the same head/header/footer and its own date
{
  const file = 'site/terms.html';
  let html = block(read(file), 'head', fill(tpl('head'), { root: '', assetv: ASSETV }), file);
  html = stampDates(html, file, company.termsDate);
  checkSections(html, file);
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
    checkSections(html, file);
    emit(file, stamp(html, '../../', dir.name, file));
  }
}

// for search engines; hand it in once in Search Console (robots.txt of this host belongs to another repository)
const urls = [`  <url><loc>${SITE}index.html</loc></url>`, ...listed.flatMap((a) => a.languagePages
  ? alternates(a.appId).map(([, u]) => `  <url><loc>${u}</loc>${alternates(a.appId).map(([l, v]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${v}"/>`).join('')}</url>`)
  : [`  <url><loc>${SITE}apps/${a.appId}.html</loc></url>`])];
emit('site/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
if (check && stale.length) { console.error(`out of date (run node tools/build-site.mjs):\n${stale.join('\n')}`); process.exit(1); }
for (const key of DATE_KEYS.filter((k) => !company[k])) {
  console.error(`${key}: the effective date is open. On the day of publication set "${key}" in site-src/company.json (YYYY-MM-DD) and run node tools/build-site.mjs`);
  if (check && (process.argv.includes('--final') || process.env.GITHUB_REF === 'refs/heads/main')) process.exit(1);
}
console.log(check ? 'site up to date' : `built: ${stale.length} file(s) changed`);
