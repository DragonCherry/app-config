// KKNotice local admin UI. Talks only to tools/admin/server.mjs on 127.0.0.1 (token in the page). No dependencies.
const TOKEN = document.querySelector('meta[name="admin-token"]').content;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = { enums: null, apps: [], git: null, root: '', app: null, detail: null, edit: null, check: null, pvLang: 'ko', pvTheme: 'light', pvWhat: 'notice', svc: null };

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'X-Admin-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ ok: false, errors: [`HTTP ${res.status}`] }));
  if (!res.ok) { const e = new Error((data.errors || []).join('\n')); e.data = data; throw e; }
  return data;
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3200);
}

const list = (items, cls) => (items?.length ? `<div class="${cls}"><ul>${items.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '');

// ------------------------------------------------------------------------------------------------------------ KST helpers
const KST = 9 * 3600e3;
function kstToUtc(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s || '');
  if (!m) return '';
  const t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - KST;
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
function fmtKst(iso) {
  if (!iso) return '';
  const s = new Date(Date.parse(iso) + KST).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)}`;
}

// ------------------------------------------------------------------------------------------------------------- loading
async function loadState() {
  const st = await api('GET', '/api/state');
  Object.assign(S, { enums: st.enums, apps: st.apps, git: st.git, root: st.root });
  renderTop(); renderApps();
}

async function openApp(appId, opts = {}) {
  S.app = appId;
  S.detail = await api('GET', `/api/app?app=${encodeURIComponent(appId)}`);
  S.svc = svcFromDetail();
  if (!opts.keepEdit) S.edit = null;
  renderApps(); renderWork(); renderPreview();
  updateHash();
}

function updateHash() {
  const p = new URLSearchParams();
  if (S.app) p.set('app', S.app);
  if (S.edit?.create) p.set('new', '1'); else if (S.edit) p.set('edit', S.edit.originalId);
  history.replaceState(null, '', `#${p}`);
}

function renderTop() {
  const g = S.git || {};
  const changes = g.changes?.length || 0;
  $('#repo').innerHTML = `${esc(S.root)} · branch <b>${esc(g.branch ?? '?')}</b> @ ${esc(g.head ?? '')} · ${changes ? `<b>${changes}</b> unpublished change${changes > 1 ? 's' : ''} in notices/` : 'no changes in notices/'}`;
}

function renderApps() {
  $('#apps').innerHTML = S.apps.map((a) => `
    <div class="app ${a.id === S.app ? 'sel' : ''} ${a.errors.length ? 'err' : ''}" data-app="${esc(a.id)}" title="${esc(a.errors.join('\n'))}">
      <span class="dot ${esc(a.service.online)}" title="online: ${esc(a.service.online)}"></span>
      <span class="nm"><b>${esc(a.id)}</b><small>${esc(a.name.ko)}</small></span>
      <span class="count" title="active / total">${a.active}/${a.count}${a.errors.length ? ' !' : ''}</span>
    </div>`).join('');
}

// ---------------------------------------------------------------------------------------------------------- app view
function svcFromDetail() {
  const s = S.detail.service || { online: 'on' };
  return { online: s.online, block: !!s.block, source: s.message_id ? 'keep' : 'none', message_id: s.message_id || '', message: { ko: { title: '', body: '' }, en: { title: '', body: '' } } };
}

function renderWork() {
  const d = S.detail;
  if (!d) { $('#work').innerHTML = '<p class="empty">Choose an app on the left.</p>'; return; }
  const a = S.apps.find((x) => x.id === d.appId);
  const v = d.validation;
  $('#work').innerHTML = `
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <h2 style="margin:0">${esc(d.appId)} <span class="hint">${esc(a?.name.ko ?? '')}</span></h2>
        <span class="hint">notices/${esc(d.appId)}/index.json${d.exists ? '' : ' (not created yet)'}${d.updatedAt ? ` · updated ${esc(fmtKst(d.updatedAt))} KST` : ''}</span>
      </div>
      ${v.errors.length ? `<p class="errors">This file has errors now (saving is refused until they are fixed):</p>${list(v.errors, 'errors')}` : ''}
      ${list(v.warnings, 'warnings')}
    </div>
    ${renderService()}
    <div class="card">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Notices</h2><button class="primary" data-act="new">+ New notice</button></div>
      ${d.notices.length ? `<table><thead><tr><th>id</th><th>type</th><th>mode</th><th>KST</th><th>target</th><th>show</th><th></th></tr></thead><tbody>
        ${d.notices.map(({ stored: n, state }) => `<tr class="${S.edit?.originalId === n.id ? 'sel' : ''}">
          <td><b>${esc(n.id)}</b><br><span class="pill ${state}">${state}</span>${d.service?.message_id === n.id ? ' <span class="pill">service message</span>' : ''}</td>
          <td class="t-${esc(n.type)}">${esc(n.type)}${n.priority ? `<br><span class="hint">priority ${n.priority}</span>` : ''}</td>
          <td>${esc(n.mode ?? 'text')}${n.langs ? `<br><span class="hint">${esc(n.langs.join(' '))}</span>` : ''}</td>
          <td class="hint">${n.startAt ? esc(fmtKst(n.startAt)) : 'now'}<br>→ ${n.endAt ? esc(fmtKst(n.endAt)) : 'no end'}</td>
          <td class="hint">${esc((n.platforms ?? ['all']).join(', '))}${n.minAppVersion || n.maxAppVersion ? `<br>${esc(n.minAppVersion ?? '…')}–${esc(n.maxAppVersion ?? '…')}` : ''}${n.minSupportedVersion ? `<br>min ${esc(n.minSupportedVersion)}` : ''}</td>
          <td class="hint">${esc(n.show ?? 'once')}<br>${esc(n.dont_show_again ?? 'forever')}</td>
          <td style="white-space:nowrap"><button class="small" data-act="edit" data-id="${esc(n.id)}">Edit</button> <button class="small danger" data-act="del" data-id="${esc(n.id)}">Delete</button></td>
        </tr>`).join('')}</tbody></table>` : '<p class="empty">No notices. The app shows nothing at launch.</p>'}
    </div>
    <div id="editor">${S.edit ? renderEditor() : ''}</div>`;
}

function renderService() {
  const s = S.svc, d = S.detail, cur = d.service || { online: 'on' };
  const ids = d.notices.map((x) => x.stored.id);
  const seg = S.enums.service.map((o) => `<label class="${o}"><input type="radio" name="svc-online" value="${o}" ${s.online === o ? 'checked' : ''}>${o}</label>`).join('');
  const msg = s.online === 'on' ? '' : `
    <div class="grid" style="margin-top:10px">
      <label class="wide">Message shown for ${esc(s.online)}
        <select data-svc="source">
          ${cur.message_id ? `<option value="keep" ${s.source === 'keep' ? 'selected' : ''}>keep current: ${esc(cur.message_id)}</option>` : ''}
          <option value="none" ${s.source === 'none' ? 'selected' : ''}>none (the app's built-in text)</option>
          ${ids.filter((i) => i !== cur.message_id).map((i) => `<option value="id:${esc(i)}" ${s.source === `id:${i}` ? 'selected' : ''}>existing notice: ${esc(i)}</option>`).join('')}
          <option value="new" ${s.source === 'new' ? 'selected' : ''}>new message (creates an outage notice)…</option>
        </select></label>
      ${s.source === 'new' ? ['ko', 'en'].map((l) => `
        <label>${l} title <input data-svc="message.${l}.title" value="${esc(s.message[l].title)}" placeholder="${l === 'ko' ? '서버 점검 안내' : 'Server maintenance'}"></label>
        <label style="grid-column: span 2">${l} body <input data-svc="message.${l}.body" value="${esc(s.message[l].body)}"></label>`).join('') : ''}
      ${s.online === 'off' ? `<label class="wide" style="flex-direction:row;gap:8px;color:var(--text)"><input type="checkbox" data-svc="block" ${s.block ? 'checked' : ''}> block: full-screen maintenance, no way into the app (emergencies only)</label>` : ''}
    </div>`;
  return `<div class="card">
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">Online service switch</h2>
      <span class="hint">now: <b>${esc(cur.online)}</b>${cur.message_id ? ` · message ${esc(cur.message_id)}` : ''}${cur.block ? ' · block' : ''}</span></div>
    <p class="hint">on = normal · off = maintenance (every client solo, no connection attempts) · degraded = online with an info banner.
      ${d.appId === 'common' ? 'common applies to every app; the stricter of common and the app wins.' : 'The stricter of this and common wins.'}</p>
    <div class="row"><div class="seg">${seg}</div><span style="flex:1"></span><button data-act="svc-preview" class="ghost">Preview</button><button class="primary" data-act="svc-save">Save switch</button></div>
    ${msg}
    <div id="svc-errors"></div>
  </div>`;
}

// ------------------------------------------------------------------------------------------------------------- editor
function blankInput() {
  return { id: '', type: 'info', mode: 'text', priority: 0, startKst: '', endKst: '', platforms: [], minAppVersion: '', maxAppVersion: '',
    minSupportedVersion: '', show: 'once', dont_show_again: 'forever', buttons: [], texts: { ko: { title: '', body: '' }, en: { title: '', body: '' } }, title: { ko: '', en: '' }, html: '' };
}

function buttonToUI(b) {
  const a = String(b.action ?? 'enter');
  const kind = a.startsWith('url:') ? 'url' : a.startsWith('screen:') ? 'screen' : a;
  return { labelKind: b.text ? 'text' : 'label_id', label_id: b.label_id ?? 'KK_NOTICE_OK', text: { ko: b.text?.ko ?? '', en: b.text?.en ?? '' },
    actionKind: kind, url: kind === 'url' ? a.slice(4) : 'https://', screen: kind === 'screen' ? a.slice(7) : 'wardrobe', then: b.then ?? '' };
}
function buttonFromUI(u) {
  const b = {};
  if (u.labelKind === 'text') b.text = { ...u.text }; else b.label_id = u.label_id;
  b.action = u.actionKind === 'url' ? `url:${u.url}` : u.actionKind === 'screen' ? `screen:${u.screen}` : u.actionKind;
  if (u.actionKind === 'url' && u.then) b.then = u.then;
  return b;
}

function startEdit(id, scroll = true) {
  if (id) {
    const n = S.detail.notices.find((x) => x.stored.id === id);
    const input = JSON.parse(JSON.stringify(n.input));
    for (const l of ['ko', 'en']) input.texts[l] ??= { title: '', body: '' };
    input.title = { ko: '', en: '', ...input.title };
    S.edit = { create: false, originalId: id, input, buttons: input.buttons.map(buttonToUI), lang: 'ko', result: null };
  } else S.edit = { create: true, originalId: null, input: blankInput(), buttons: [], lang: 'ko', result: null };
  S.pvWhat = 'notice';
  renderWork(); renderPreview(); scheduleCheck(); updateHash();
  if (scroll) $('#editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function currentInput() {
  const e = S.edit;
  const input = JSON.parse(JSON.stringify(e.input));
  input.buttons = e.buttons.map(buttonFromUI);
  if (input.mode === 'text') delete input.title; else delete input.texts;
  if (input.mode === 'text') delete input.html;
  return input;
}

function renderEditor() {
  const e = S.edit, n = e.input, E = S.enums;
  const opt = (vals, cur) => vals.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const langsPresent = Object.keys(n.texts);
  const textTab = n.mode === 'text' ? `
    <h3>Text per language <span class="hint" style="text-transform:none">(content.&lt;lang&gt;.txt: first line = title; ko and en required${n.type === 'force_update' ? '; leave all empty to use the app\'s built-in update text' : ''})</span></h3>
    <div class="tabs">${langsPresent.map((l) => `<button type="button" data-act="lang" data-lang="${l}" class="${l === e.lang ? 'sel' : ''} ${['ko', 'en'].includes(l) && !n.texts[l].title.trim() ? 'missing' : ''}">${l}</button>`).join('')}
      <select data-act="addlang" style="width:auto;font-size:12px;padding:2px 6px"><option value="">+ language</option>${E.langs.filter((l) => !langsPresent.includes(l)).map((l) => `<option>${l}</option>`).join('')}</select>
      ${!['ko', 'en'].includes(e.lang) ? `<button type="button" class="small danger" data-act="droplang">remove ${esc(e.lang)}</button>` : ''}</div>
    <div class="grid">
      <label class="wide">Title (${esc(e.lang)}) <input data-k="texts.${e.lang}.title" value="${esc(n.texts[e.lang]?.title)}" maxlength="80"></label>
      <label class="wide">Body (${esc(e.lang)}) <textarea data-k="texts.${e.lang}.body" rows="5">${esc(n.texts[e.lang]?.body)}</textarea></label>
    </div>` : `
    <h3>Web page <span class="hint" style="text-transform:none">(notices/${esc(S.app)}/${esc(n.id || '&lt;id&gt;')}/index.html; in-app web view on iOS, the browser elsewhere)</span></h3>
    <div class="grid">
      <label>Screen title ko <input data-k="title.ko" value="${esc(n.title?.ko)}"></label>
      <label>Screen title en <input data-k="title.en" value="${esc(n.title?.en)}"></label>
      <label class="wide">index.html ${e.create ? '' : '<span class="hint">(leave empty to keep the current page)</span>'}<textarea data-k="html" rows="8" style="font-family:ui-monospace,Menlo,monospace;font-size:12px">${esc(n.html)}</textarea></label>
    </div>`;
  const btns = e.buttons.map((b, i) => `
    <div class="btnrow"><div class="grid">
      <label>Button ${i + 1} label <select data-b="${i}.labelKind"><option value="label_id" ${b.labelKind === 'label_id' ? 'selected' : ''}>app string (label_id)</option><option value="text" ${b.labelKind === 'text' ? 'selected' : ''}>own text per language</option></select></label>
      ${b.labelKind === 'label_id' ? `<label>label_id <select data-b="${i}.label_id">${opt(E.labelIds, b.label_id)}</select></label>`
        : `<label>ko <input data-b="${i}.text.ko" value="${esc(b.text.ko)}"></label><label>en <input data-b="${i}.text.en" value="${esc(b.text.en)}"></label>`}
      <label>Action <select data-b="${i}.actionKind">${['enter', 'store', 'url', 'screen', 'quit'].map((k) => `<option ${k === b.actionKind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      ${b.actionKind === 'url' ? `<label style="grid-column:span 2">https URL <input data-b="${i}.url" value="${esc(b.url)}"></label>
        <label>then <select data-b="${i}.then"><option value="" ${!b.then ? 'selected' : ''}>stay (default)</option><option ${b.then === 'enter' ? 'selected' : ''}>enter</option><option ${b.then === 'stay' ? 'selected' : ''}>stay</option></select></label>` : ''}
      ${b.actionKind === 'screen' ? `<label>screen <select data-b="${i}.screen">${opt(E.screens, b.screen)}</select></label>` : ''}
      <label style="justify-content:flex-end"><button type="button" class="small danger" data-act="delbtn" data-i="${i}">remove</button></label>
    </div></div>`).join('');
  return `<div class="card">
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${e.create ? 'New notice' : `Edit ${esc(e.originalId)}`}</h2><button class="ghost" data-act="close">Close</button></div>
    <div class="grid">
      <label>id ${e.create ? '' : '(fixed)'}<input data-k="id" value="${esc(n.id)}" ${e.create ? '' : 'readonly'} placeholder="winter-event-2026"></label>
      <label>type <select data-k="type" data-re>${opt(E.types, n.type)}</select></label>
      <label>mode <select data-k="mode" data-re>${opt(E.modes, n.mode)}</select></label>
      <label>priority <input data-k="priority" type="number" step="1" value="${esc(n.priority)}"></label>
      <label>start (KST) <input data-k="startKst" type="datetime-local" value="${esc(String(n.startKst || '').replace(' ', 'T'))}"><span class="hint" data-utc="startKst">${n.startKst ? `UTC ${esc(kstToUtc(n.startKst))}` : 'empty = now'}</span></label>
      <label>end (KST) <input data-k="endKst" type="datetime-local" value="${esc(String(n.endKst || '').replace(' ', 'T'))}"><span class="hint" data-utc="endKst">${n.endKst ? `UTC ${esc(kstToUtc(n.endKst))}` : 'empty = no end'}</span></label>
      <label>platforms <span class="row" style="color:var(--text)">${['ios', 'android'].map((p) => `<label style="flex-direction:row;gap:4px;color:var(--text)"><input type="checkbox" data-plat="${p}" ${n.platforms.includes(p) ? 'checked' : ''}>${p}</label>`).join('')}</span><span class="hint">none = all</span></label>
      <label>min app version <input data-k="minAppVersion" value="${esc(n.minAppVersion)}" placeholder="1.0.3"></label>
      <label>max app version <input data-k="maxAppVersion" value="${esc(n.maxAppVersion)}" placeholder=""></label>
      ${n.type === 'force_update' ? `<label>min supported version <input data-k="minSupportedVersion" value="${esc(n.minSupportedVersion)}" placeholder="1.2.0"></label>` : ''}
      <label>show <select data-k="show">${opt(E.show, n.show)}</select></label>
      <label>dont_show_again <select data-k="dont_show_again">${opt(E.dontShow, n.dont_show_again)}</select><span class="hint">${n.dont_show_again === 'today' ? '오늘 하루 보지 않기' : '다시 보지 않기'}</span></label>
    </div>
    ${textTab}
    <h3>Buttons <span class="hint" style="text-transform:none">(1-2; none = the default for the type)</span></h3>
    ${btns}
    ${e.buttons.length < 2 ? '<button type="button" data-act="addbtn">+ Button</button>' : ''}
    <div class="sticky-save">
      <div id="check">${renderCheck()}</div>
      <div class="row end" style="margin-top:8px">
        <button class="ghost" data-act="close">Cancel</button>
        <button class="primary" data-act="save">${e.create ? 'Create notice' : 'Save notice'}</button>
      </div>
    </div>
  </div>`;
}

function renderCheck() {
  const r = S.edit?.result;
  if (!r) return '<span class="hint">checking…</span>';
  if (r.ok) return `<div class="okline">Valid: would write ${esc((r.files || []).map((f) => f.split('/').slice(2).join('/')).join(', '))}</div>${list(r.warnings, 'warnings')}`;
  return `<div class="errors">Not valid yet (save is refused):</div>${list(r.errors, 'errors')}${list(r.warnings, 'warnings')}`;
}

let checkTimer;
function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    if (!S.edit) return;
    try { S.edit.result = await api('POST', '/api/check', { app: S.app, input: currentInput(), create: S.edit.create, originalId: S.edit.originalId }); }
    catch (e) { S.edit.result = e.data ?? { ok: false, errors: [e.message] }; }
    const el = $('#check'); if (el) el.innerHTML = renderCheck();
  }, 250);
}

function setPath(obj, p, v) {
  const ks = p.split('.'); let o = obj;
  for (const k of ks.slice(0, -1)) o = o[k] ??= {};
  o[ks.at(-1)] = v;
}

// ------------------------------------------------------------------------------------------------------------- preview
const LABELS = {
  KK_NOTICE_OK: { ko: '확인', en: 'OK' }, KK_NOTICE_LATER: { ko: '나중에', en: 'Later' }, KK_NOTICE_MORE: { ko: '자세히 보기', en: 'Learn more' },
  KK_NOTICE_QUIT: { ko: '종료', en: 'Quit' }, UPDATE: { ko: '업데이트', en: 'Update' }, CLOSE: { ko: '닫기', en: 'Close' },
};
const TYPE_LOOK = {
  outage: { c: '#e5484d', ic: '!', ko: '서비스 안내', en: 'SERVICE NOTICE' }, feature: { c: '#7c5cff', ic: '★', ko: '새 소식', en: "WHAT'S NEW" },
  update: { c: '#2f80ed', ic: '↑', ko: '업데이트', en: 'UPDATE' }, force_update: { c: '#2f80ed', ic: '↑', ko: '업데이트 필요', en: 'UPDATE REQUIRED' },
  info: { c: '#18a058', ic: 'i', ko: '안내', en: 'NOTICE' },
};
const DSA = { forever: { ko: '다시 보지 않기', en: "Don't show again" }, today: { ko: '오늘 하루 보지 않기', en: "Don't show today" } };
const tr = (o, l) => o?.[l] ?? o?.en ?? o?.ko ?? '';
function defaultButtons(type) {
  if (type === 'update') return [{ label_id: 'UPDATE', action: 'store' }, { label_id: 'KK_NOTICE_LATER', action: 'enter' }];
  if (type === 'force_update') return [{ label_id: 'UPDATE', action: 'store' }];
  return [{ label_id: 'KK_NOTICE_OK', action: 'enter' }];
}
const btnLabel = (b, l) => (b.text ? tr(b.text, l) : tr(LABELS[b.label_id], l) || b.label_id || '?');
const actHint = (b) => (b.action?.startsWith('url:') ? `→ ${b.action.slice(4)}${b.then ? ` (then ${b.then})` : ''}` : `→ ${b.action}`);

function previewNotice(n, l) {
  const look = TYPE_LOOK[n.type] || TYPE_LOOK.info;
  const buttons = n.buttons?.length ? n.buttons : defaultButtons(n.type);
  // the main (accent) button: the one that does something other than enter, else the first
  const mainIdx = Math.max(0, buttons.findIndex((b) => b.action !== 'enter'));
  if (n.type === 'force_update') {
    const t = n.texts?.[l] ?? n.texts?.en;
    const title = t?.title || (l === 'ko' ? '업데이트가 필요해요' : 'Update required');
    const body = t?.title ? t.body : (l === 'ko' ? '계속 이용하려면 최신 버전으로 업데이트해 주세요.' : 'Please update to the latest version to keep playing.');
    return `<div class="full"><div class="ic" style="background:${look.c}">${look.ic}</div><div class="ttl">${esc(title)}</div><div class="bdy">${esc(body)}</div>
      ${buttons.map((b) => `<div class="b">${esc(btnLabel(b, l))}</div>`).join('')}<div class="hint">blocks versions below ${esc(n.minSupportedVersion || '?')}</div></div>`;
  }
  const btns = `<div class="btns">${buttons.map((b, i) => `<div><span class="b ${i === mainIdx ? 'main' : ''}" style="${i === mainIdx ? `--pv-accent:${look.c}` : ''}">${esc(btnLabel(b, l))}</span><span class="act">${esc(actHint(b))}</span></div>`).join('')}</div>`;
  const dsa = `<div class="dsa"><span></span>${esc(tr(DSA[n.dont_show_again || 'forever'], l))}</div>`;
  if (n.mode === 'web') {
    const html = n.html || '<p style="font:14px sans-serif;color:#888;padding:20px">(the current index.html is kept)</p>';
    return `<div class="web"><div class="bar"><span>${esc(tr(n.title, l) || ' ')}</span><span>✕</span></div>
      <iframe sandbox="" referrerpolicy="no-referrer" srcdoc="${esc(html)}"></iframe>
      <div class="wb">${buttons.map((b, i) => `<span class="b ${i === mainIdx ? 'main' : ''}">${esc(btnLabel(b, l))}</span>`).join('')}</div></div>`;
  }
  const t = n.texts?.[l]?.title ? n.texts[l] : n.texts?.en?.title ? n.texts.en : n.texts?.ko ?? {};
  return `<div class="app-bg"><i></i><i></i><i></i><i></i></div><div class="scrim"><div class="nc">
    <div class="ic" style="background:${look.c}">${look.ic}</div>
    <div class="kind" style="color:${look.c}">${esc(tr(look, l))}</div>
    <div class="ttl">${esc(t.title || '(title)')}</div>
    <div class="bdy">${esc(t.body || '')}</div>
    ${btns}${dsa}</div></div>`;
}

function previewService(s, l) {
  const d = S.detail;
  let title = '', body = '';
  if (s.source === 'new') ({ title, body } = s.message[l]?.title ? s.message[l] : s.message.en);
  else {
    const id = s.source === 'keep' ? d.service?.message_id : s.source.startsWith('id:') ? s.source.slice(3) : '';
    const n = d.notices.find((x) => x.stored.id === id)?.input;
    if (n) ({ title, body } = n.texts?.[l] ?? n.texts?.en ?? { title: tr(n.title, l), body: '' });
  }
  if (s.online === 'on') return '<div class="app-bg"><i></i><i></i><i></i><i></i></div>';
  if (s.online === 'degraded') return `<div class="app-bg"><i></i><i></i><i></i><i></i></div><div class="banner"><b>i</b>${esc(title || (l === 'ko' ? '일부 기능이 느릴 수 있어요.' : 'Some features may be slow.'))}</div>`;
  const t = title || (l === 'ko' ? '서버 점검 중이에요' : 'Server maintenance');
  const b = body || (l === 'ko' ? '점검이 끝날 때까지 혼자 하기로 즐길 수 있어요.' : 'You can keep playing solo until it is over.');
  if (s.block) return `<div class="full"><div class="ic" style="background:#e5484d">!</div><div class="ttl">${esc(t)}</div><div class="bdy">${esc(b)}</div><div class="hint">no way into the app</div></div>`;
  return `<div class="app-bg"><i></i><i></i><i></i><i></i></div><div class="scrim"><div class="nc"><div class="ic" style="background:#e5484d">!</div>
    <div class="ttl">${esc(t)}</div><div class="bdy">${esc(b)}</div><div class="btns"><div><span class="b main" style="--pv-accent:#e5484d">${l === 'ko' ? '혼자 하기' : 'Play solo'}</span></div></div></div></div>`;
}

function renderPreview() {
  const el = $('#preview');
  if (!S.detail) { el.innerHTML = '<p class="empty">Preview</p>'; return; }
  const what = S.edit && S.pvWhat === 'notice' ? 'notice' : 'service';
  const n = S.edit ? currentInput() : null;
  const langs = what === 'notice' && n?.mode === 'text' ? Object.keys(S.edit.input.texts) : ['ko', 'en'];
  if (!langs.includes(S.pvLang)) S.pvLang = 'ko';
  const l = S.pvLang;
  const body = what === 'notice' ? previewNotice(n, l) : previewService(S.svc, l);
  const meta = what === 'notice' ? `
    <b>${esc(n.type)}</b> · ${esc(n.mode)} · priority ${esc(n.priority || 0)}<br>
    ${n.startKst ? esc(n.startKst) : 'now'} → ${n.endKst ? esc(n.endKst) : 'no end'} KST<br>
    ${esc(n.platforms?.length ? n.platforms.join(', ') : 'all platforms')} · app ${esc(n.minAppVersion || 'any')}–${esc(n.maxAppVersion || 'any')}<br>
    show <b>${esc(n.show)}</b> · ${esc(tr(DSA[n.dont_show_again], 'ko'))} (${esc(n.dont_show_again)})<br>
    <span class="hint">Approximate rendering of the in-app KKNotice card; other languages fall back to en.</span>`
    : `<b>service: ${esc(S.svc.online)}</b>${S.svc.block ? ' · block' : ''}<br><span class="hint">Approximate: degraded = banner, off = maintenance (solo), off + block = full screen.</span>`;
  el.innerHTML = `
    <div class="pv-tools">Preview
      ${S.edit ? `<select data-pv="what"><option value="notice" ${what === 'notice' ? 'selected' : ''}>notice</option><option value="service" ${what === 'service' ? 'selected' : ''}>service switch</option></select>` : '<b>service switch</b>'}
      <select data-pv="lang">${langs.map((x) => `<option ${x === l ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <select data-pv="theme"><option ${S.pvTheme === 'light' ? 'selected' : ''}>light</option><option ${S.pvTheme === 'dark' ? 'selected' : ''}>dark</option></select>
    </div>
    <div class="phone ${S.pvTheme}">${body}</div>
    <div class="pv-meta">${meta}</div>`;
}

// -------------------------------------------------------------------------------------------------------------- events
document.addEventListener('click', async (ev) => {
  const appEl = ev.target.closest('[data-app]');
  if (appEl) return openApp(appEl.dataset.app);
  const b = ev.target.closest('[data-act]');
  if (!b || b.tagName === 'SELECT') return;
  const act = b.dataset.act;
  if (act === 'new') return startEdit(null);
  if (act === 'edit') return startEdit(b.dataset.id);
  if (act === 'close') { S.edit = null; renderWork(); renderPreview(); updateHash(); return; }
  if (act === 'lang') { S.edit.lang = b.dataset.lang; S.pvLang = b.dataset.lang; renderWork(); renderPreview(); return; }
  if (act === 'droplang') { delete S.edit.input.texts[S.edit.lang]; S.edit.lang = 'ko'; renderWork(); renderPreview(); scheduleCheck(); return; }
  if (act === 'addbtn') { S.edit.buttons.push(buttonToUI({ label_id: 'KK_NOTICE_OK', action: 'enter' })); renderWork(); renderPreview(); scheduleCheck(); return; }
  if (act === 'delbtn') { S.edit.buttons.splice(+b.dataset.i, 1); renderWork(); renderPreview(); scheduleCheck(); return; }
  if (act === 'del') {
    if (!confirm(`Delete notice "${b.dataset.id}" and its folder? (ids are never reused)`)) return;
    try { await api('POST', '/api/notice/delete', { app: S.app, id: b.dataset.id }); toast(`Deleted ${b.dataset.id}`); await refresh(); }
    catch (e) { alert((e.data?.errors || [e.message]).join('\n')); }
    return;
  }
  if (act === 'save') {
    try {
      const r = await api('POST', '/api/notice', { app: S.app, input: currentInput(), create: S.edit.create, originalId: S.edit.originalId });
      toast(`Saved ${r.notice.id}: ${r.written.length} file(s) written${r.removed.length ? `, ${r.removed.length} removed` : ''}`);
      const id = r.notice.id; S.edit = null; await refresh(); startEdit(id);
    } catch (e) { S.edit.result = e.data ?? { ok: false, errors: [e.message] }; $('#check').innerHTML = renderCheck(); }
    return;
  }
  if (act === 'svc-preview') { S.pvWhat = 'service'; renderPreview(); return; }
  if (act === 'svc-save') {
    const s = S.svc;
    const service = { online: s.online, block: s.online === 'off' && s.block };
    if (s.online !== 'on') {
      if (s.source === 'new') service.message = s.message;
      else if (s.source === 'none') service.message_id = '';
      else if (s.source.startsWith('id:')) service.message_id = s.source.slice(3);
    }
    try {
      const r = await api('POST', '/api/service', { app: S.app, service });
      toast(`Switch saved: ${s.online}${r.createdId ? ` (message ${r.createdId})` : ''}`);
      await refresh();
    } catch (e) { $('#svc-errors').innerHTML = list(e.data?.errors || [e.message], 'errors'); }
  }
});

document.addEventListener('input', (ev) => onField(ev.target, ev.type));
document.addEventListener('change', (ev) => onField(ev.target, ev.type));

function onField(el, type) {
  if (el.dataset.pv) {
    if (type !== 'change') return;
    if (el.dataset.pv === 'lang') S.pvLang = el.value; else if (el.dataset.pv === 'theme') S.pvTheme = el.value; else S.pvWhat = el.value;
    return renderPreview();
  }
  if (el.name === 'svc-online') { S.svc.online = el.value; if (el.value !== 'off') S.svc.block = false; S.pvWhat = 'service'; renderWork(); renderPreview(); return; }
  if (el.dataset.svc) {
    if (el.dataset.svc === 'block') S.svc.block = el.checked; else setPath(S.svc, el.dataset.svc, el.value);
    if (el.dataset.svc === 'source' && type === 'change') renderWork();
    S.pvWhat = 'service'; renderPreview(); return;
  }
  if (!S.edit) return;
  if (el.dataset.act === 'addlang' && type === 'change' && el.value) {
    S.edit.input.texts[el.value] = { title: '', body: '' }; S.edit.lang = el.value; S.pvLang = el.value;
    renderWork(); renderPreview(); scheduleCheck(); return;
  }
  if (el.dataset.plat) {
    const p = el.dataset.plat, ps = S.edit.input.platforms;
    S.edit.input.platforms = el.checked ? [...new Set([...ps, p])].sort() : ps.filter((x) => x !== p);
  } else if (el.dataset.k) {
    let v = el.value;
    if (el.type === 'datetime-local') {
      v = v.replace('T', ' ');
      const hint = document.querySelector(`[data-utc="${el.dataset.k}"]`);
      if (hint) hint.textContent = v ? `UTC ${kstToUtc(v)}` : (el.dataset.k === 'startKst' ? 'empty = now' : 'empty = no end');
    }
    setPath(S.edit.input, el.dataset.k, v);
    if ((el.hasAttribute('data-re') && type === 'change')) renderWork();
  } else if (el.dataset.b) {
    const [i, ...rest] = el.dataset.b.split('.');
    setPath(S.edit.buttons[+i], rest.join('.'), el.value);
    if (type === 'change' && ['labelKind', 'actionKind'].includes(rest[0])) renderWork();
  } else return;
  S.pvWhat = 'notice';
  renderPreview(); scheduleCheck();
}

async function refresh() {
  await loadState();
  if (S.app) await openApp(S.app);
}

// ------------------------------------------------------------------------------------------------------------- publish
$('#btn-publish').addEventListener('click', async () => {
  await loadState();
  const ch = S.git?.changes || [];
  $('#publish-changes').textContent = ch.length ? ch.join('\n') : 'No changes under notices/.';
  $('#publish-errors').innerHTML = ''; $('#publish-diff').hidden = true; $('#publish-go').disabled = !ch.length;
  $('#publish-dialog').showModal();
});
$('#publish-go').addEventListener('click', async () => {
  $('#publish-go').disabled = true;
  try {
    const r = await api('POST', '/api/publish', { branch: $('#publish-branch').value.trim(), message: $('#publish-message').value.trim() });
    $('#publish-errors').innerHTML = `<div class="okline">Committed ${esc(r.commit)} on new branch <b>${esc(r.branch)}</b> (from ${esc(r.from)}). Not pushed: ask main to review and push it.</div>`;
    $('#publish-diff').textContent = r.diff; $('#publish-diff').hidden = false;
    await loadState();
  } catch (e) { $('#publish-errors').innerHTML = list(e.data?.errors || [e.message], 'errors'); $('#publish-go').disabled = false; }
});
$('#btn-validate').addEventListener('click', async () => {
  const r = await api('GET', '/api/validate');
  const bad = r.results.filter((x) => x.errors.length);
  toast(bad.length ? `${bad.length} file(s) with errors: ${bad.map((x) => x.folder).join(', ')}` : `All ${r.results.length} notices files valid`);
  await refresh();
});

// ---------------------------------------------------------------------------------------------------------------- boot
(async () => {
  try {
    await loadState();
    const h = new URLSearchParams(location.hash.slice(1));
    const app = h.get('app') && S.apps.some((a) => a.id === h.get('app')) ? h.get('app') : S.apps[0]?.id;
    if (app) await openApp(app);
    if (h.get('edit') && S.detail?.notices.some((x) => x.stored.id === h.get('edit'))) startEdit(h.get('edit'), false);
    else if (h.get('new')) startEdit(null, false);
  } catch (e) { $('#work').innerHTML = `<p class="errors">${esc(e.message)}</p>`; }
})();
