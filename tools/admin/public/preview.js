// Approximate HTML rendering of KongKit's KKNotice screens, following the GDScript (KongKit addons/kongkit):
//   core/notice_feed.gd  ICONS per kind, buttons(): own buttons (max 2) else the type default; blocking drops "enter"
//   core/notice.gd       popup_data / present / show_blocking / set_service / _update_banner
//   ui/notice_popup.gd   dialog: icon 104, title, body, the 44 pt "don't show" row ABOVE the buttons, buttons stacked
//                        (first = primary, the rest chips, 84 tall); blocking: full-screen panel, icon 150, no box, no
//                        close; banner: top strip (icon, text, close) below the HUD row; web footer: box row + buttons
//                        side by side under the web view.
// Sizes are KongKit's design units (720 wide viewport, TOUCH_MIN 88 = 44 pt) scaled to the 280 px preview phone.
// Texts: the ko / en of KongKit's translations; other device languages show en here (the app translates them).

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICONS = { outage: 'solo', feature: 'idea', update: 'level_up', force_update: 'level_up', info: 'info',
  maintenance: 'timer', degraded: 'info', quit: 'stop', solo: 'solo', service_off: 'timer' };
const GLYPH = { solo: '●', idea: '✦', level_up: '︽', info: 'i', timer: '◔', stop: '■', close: '✕' };

const STR = {
  KK_NOTICE_OK: ['확인', 'OK'], KK_NOTICE_LATER: ['나중에', 'Later'], KK_NOTICE_MORE: ['자세히 보기', 'More details'],
  KK_NOTICE_QUIT: ['앱 종료', 'Quit app'], UPDATE: ['업데이트', 'Update'], CLOSE: ['닫기', 'Close'], KK_NOTICES: ['공지사항', 'Notices'],
  KK_NOTICE_HIDE: ['다시 보지 않기', "Don't show again"], KK_NOTICE_HIDE_TODAY: ['오늘 하루 보지 않기', "Don't show today"],
  UPDATE_REQUIRED: ['업데이트가 필요합니다.', 'A new version is required.'],
  KK_NOTICE_UPDATE_BODY: ['새 버전으로 업데이트해야 계속 이용할 수 있어요.', 'Please update to the new version to keep using the app.'],
  KK_NOTICE_MAINTENANCE_TITLE: ['서버 점검 중이에요', 'Server maintenance'],
  KK_NOTICE_MAINTENANCE_BODY: ['점검이 끝나면 자동으로 다시 함께해요. 그동안 혼자하기로 즐겨 주세요.', "We'll play together again automatically after maintenance. Enjoy solo play in the meantime."],
  KK_NOTICE_DEGRADED: ['접속이 불안정할 수 있어요', 'The connection may be unstable'],
};
const t = (key, lang) => (STR[key] ? STR[key][lang === 'ko' ? 0 : 1] : key);
const localized = (o, lang) => (o && typeof o === 'object' ? o[lang] ?? o.en ?? o.ko ?? '' : '');

/** notice_feed.gd buttons(): the notice's valid buttons (max 2), else the type's default; blocking drops "enter". */
export function feedButtons(n, blocking = false) {
  let out = (Array.isArray(n.buttons) ? n.buttons : []).filter((b) => b && b.action).slice(0, 2);
  if (!out.length) {
    if (n.type === 'update') out = [{ label_id: 'UPDATE', action: 'store' }, { label_id: 'KK_NOTICE_LATER', action: 'enter' }];
    else if (n.type === 'force_update') out = [{ label_id: 'UPDATE', action: 'store' }];
    else out = [{ label_id: 'KK_NOTICE_OK', action: 'enter' }];
  }
  return blocking ? out.filter((b) => b.action !== 'enter') : out;
}
const label = (b, lang) => (b.text ? localized(b.text, lang) : t(b.label_id || 'KK_NOTICE_OK', lang));
const hint = (b) => (b.action?.startsWith('url:') ? `→ ${b.action.slice(4)}${b.then ? ` (then ${b.then})` : ''}` : `→ ${b.action}`);

/** content_lang(): the device language when the notice has it, else en. */
function textOf(n, lang) {
  const texts = n.texts || {};
  const has = (l) => texts[l] && String(texts[l].title || '').trim();
  const l = has(lang) ? lang : has('en') ? 'en' : has('ko') ? 'ko' : null;
  return l ? { title: texts[l].title, body: texts[l].body || '' } : { title: '', body: '' };
}

function icon(name, opts) {
  if (opts.icons) return `<img class="kk-icon" src="icons/${esc(name)}.png" alt="${esc(name)}">`;
  return `<span class="kk-icon kk-glyph g-${esc(name)}">${esc(GLYPH[name] || 'i')}</span>`;
}

const scene = (inner, dim) => `<div class="kk-scene"><div class="kk-hud"><i class="tent"></i><i></i><i></i><i></i><i></i></div>
  <div class="kk-tabs"><i class="on"></i><i></i><i></i><i></i></div>${dim ? '<div class="kk-dim"></div>' : ''}${inner}</div>`;

const hideRow = (mode, lang) => (mode ? `<div class="kk-hide" title="44 pt tap row: the whole row toggles the box"><span class="kk-box"></span>${esc(t(mode === 'today' ? 'KK_NOTICE_HIDE_TODAY' : 'KK_NOTICE_HIDE', lang))}</div>` : '');

function buttonsCol(buttons, lang) {
  return buttons.map((b, i) => `<div class="kk-btn ${i === 0 ? 'primary' : 'chip'}" title="${esc(hint(b))}">${esc(label(b, lang))}</div>`).join('');
}

/** ui/notice_popup.gd _build_dialog (dialog or blocking). d = {icon, title, body, dont_show, buttons, blocking}. */
function dialog(d, lang, opts) {
  const inner = `${icon(d.icon, opts)}<div class="kk-title">${esc(d.title)}</div>${d.body ? `<div class="kk-body">${esc(d.body)}</div>` : ''}
    ${d.blocking ? '' : hideRow(d.dont_show, lang)}${buttonsCol(d.buttons, lang)}`;
  if (d.blocking) return `<div class="kk-scene"><div class="kk-panel"><div class="kk-col">${inner}</div></div></div>`;
  return scene(`<div class="kk-center"><div class="kk-card"><div class="kk-col">${inner}</div></div></div>`, true);
}

/** A notice as the app presents it (notice.gd present / show_blocking). platform: ios | android (web mode differs). */
export function noticeScreen(n, lang, opts = {}) {
  const type = n.type || 'info';
  if (type === 'force_update') {
    const x = textOf(n, lang);
    return dialog({ blocking: true, icon: ICONS.force_update, title: x.title || t('UPDATE_REQUIRED', lang),
      body: x.title ? x.body : t('KK_NOTICE_UPDATE_BODY', lang), buttons: [{ label_id: 'UPDATE', action: 'store' }] }, lang, opts);
  }
  const dontShow = n.dont_show_again === 'today' ? 'today' : 'forever';
  const buttons = feedButtons(n);
  if (n.mode === 'web') {
    const title = localized(n.title, lang);
    if (opts.platform === 'android') // no in-app web view: the dialog with "More details" (the page) + the first button
      return dialog({ icon: ICONS[type], title, body: '', dont_show: dontShow,
        buttons: [{ label_id: 'KK_NOTICE_MORE', action: 'url:(this notice\'s index.html)' }, ...buttons.slice(0, 1)] }, lang, opts);
    const html = n.html || '<p style="font:14px sans-serif;color:#888;padding:20px">(the current index.html is kept)</p>';
    return `<div class="kk-scene kk-web"><div class="kk-webbar"><span class="kk-x">${icon('close', opts)}</span><b>${esc(title || t('KK_NOTICES', lang))}</b><span></span></div>
      <iframe sandbox="" referrerpolicy="no-referrer" srcdoc="${esc(html)}"></iframe>
      <div class="kk-foot">${hideRow(dontShow, lang)}<div class="kk-row">${buttons.map((b, i) => `<div class="kk-btn ${i === 0 ? 'primary' : 'chip'}" title="${esc(hint(b))}">${esc(label(b, lang))}</div>`).join('')}</div></div></div>`;
  }
  const x = textOf(n, lang);
  return dialog({ icon: ICONS[type] || 'info', title: x.title || '(title)', body: x.body, dont_show: dontShow, buttons }, lang, opts);
}

/**
 * The service switch as the app shows it. s = {online, block}; msg = the message notice (input form) or null.
 * degraded: the banner strip (msg title or the built-in line); off: the maintenance dialog (오늘 하루 보지 않기);
 * off + block: the full-screen maintenance panel (only store / quit / url buttons).
 */
export function serviceScreen(s, msg, lang, opts = {}) {
  if (s.online === 'on') return scene('', false);
  const x = msg ? (msg.mode === 'web' ? { title: localized(msg.title, lang), body: '' } : textOf(msg, lang)) : { title: '', body: '' };
  if (s.online === 'degraded')
    return scene(`<div class="kk-banner">${icon('info', opts)}<span>${esc(x.title || t('KK_NOTICE_DEGRADED', lang))}</span><span class="kk-x">${icon('close', opts)}</span></div>`, false);
  const title = x.title || t('KK_NOTICE_MAINTENANCE_TITLE', lang);
  const body = x.title ? x.body : t('KK_NOTICE_MAINTENANCE_BODY', lang);
  if (s.block) {
    const buttons = (msg ? feedButtons(msg, true) : []).filter((b) => ['store', 'quit'].includes(b.action) || b.action.startsWith('url:'));
    return dialog({ blocking: true, icon: ICONS.service_off, title, body, buttons }, lang, opts);
  }
  return dialog({ icon: ICONS.maintenance, title, body, dont_show: 'today', buttons: msg ? feedButtons(msg) : feedButtons({}) }, lang, opts);
}
