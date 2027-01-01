// Language of the company pages (no tracking, no cookies, no storage). Same rule as kk-page.js:
// ?lang=<code> (the apps pass their locale, e.g. ja, zh_CN, zh_TW, pt_BR; zh-Hant / pt-PT style also understood), else
// (for old #ko / #en links) the anchor, else the browser languages; anything we do not have is English.
// ?app=1 (the apps' "About us" screen, KongKit): native look in the app's palette (&theme=&bg=&card=&text=&accent=,
// hex without #), no web header/footer, links only between these company pages (parameters kept), mail links except
// with &kids=1 (no mail, no contact block); everything else is not a link. Same list as KKWebScreen.SITE_PATHS.
(function () {
  /* kv:langs */
  var LANGS = ["ko","en","ja","zh_CN","zh_TW","es","fr","de","pt_BR","ru","it","tr","id","vi","th","ar"];
  /* /kv:langs */
  function pick(raw) {
    var s = String(raw || '').replace(/-/g, '_').toLowerCase();
    if (!s) return null;
    if (/^zh/.test(s)) return /_(tw|hk|mo|hant)/.test(s) ? 'zh_TW' : 'zh_CN';
    var base = s.split('_')[0];
    if (base === 'pt') return 'pt_BR';
    if (base === 'in') return 'id';
    return LANGS.indexOf(base) >= 0 ? base : null;
  }
  function browser() {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (var i = 0; i < list.length; i++) if (pick(list[i])) return pick(list[i]);
    return 'en';
  }
  var q = new URLSearchParams(location.search);
  var hash = /^#(ko|en)$/.exec(location.hash);
  // a page with its own address per language (site/<lang>/<app>.html) stays in that language
  var lang = document.documentElement.getAttribute('data-page-lang') || (q.get('lang') ? pick(q.get('lang')) || 'en' : (hash && hash[1]) || browser());
  var root = document.documentElement;
  // visitor's device → which store line shows (owner 2026-12-08): iPhone/iPad = App Store, Android = Google Play, else both
  var ua = navigator.userAgent || '';
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  root.classList.add(ios ? 'os-ios' : /Android/.test(ua) ? 'os-android' : 'os-desktop');
  root.setAttribute('data-lang', lang);
  root.lang = lang.replace('_', '-');
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  var app = q.get('app') === '1';
  var kids = app && q.get('kids') === '1';
  if (app) {
    root.classList.add('app', q.get('theme') === 'light' ? 'light' : 'dark');
    if (kids) root.classList.add('kids');
    var hex = function (v) { return v && /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v) ? '#' + v.slice(0, 6) : null; };
    var set = function (name, v) { if (v) root.style.setProperty(name, v); };
    set('--bg', hex(q.get('bg')));
    set('--card', hex(q.get('card')));
    set('--kv-text', hex(q.get('text')));
    set('--kv-muted', hex(q.get('text')) && hex(q.get('text')) + '99');
    set('--kv-accent', hex(q.get('accent')));
  }

  function inApp() {
    var base = location.pathname.replace(/(apps\/)?[^\/]*$/, '');
    var PAGES = /^(index\.html|support\.html|privacy\.html|terms\.html|apps\/[A-Za-z0-9_-]+\.html)?$/;
    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      var keep = false;
      if (href.charAt(0) === '#') return;
      if (/^mailto:/i.test(href)) keep = !kids;
      else if (!kids && a.classList.contains('external')) keep = true;   // channel links open outside (non-kids)
      else {
        var url = new URL(href, location.href);
        var same = url.origin === location.origin || url.origin === 'https://dragoncherry.github.io';
        if (same && url.pathname.indexOf(base) === 0 && PAGES.test(url.pathname.slice(base.length)) &&
            !(kids && url.hash === '#contact')) {
          a.setAttribute('href', url.pathname + '?' + q.toString() + url.hash);
          keep = true;
        }
      }
      if (keep) return;
      if (a.closest('.row-links, .links, .actions')) { a.remove(); return; }
      var span = document.createElement('span');
      span.innerHTML = a.innerHTML;
      a.replaceWith(span);
    });
    if (!kids) return;
    document.querySelectorAll('section#contact').forEach(function (section) {
      var links = section.querySelector('.links');
      if (!links) { section.remove(); return; }
      Array.prototype.slice.call(section.children).forEach(function (c) { if (c !== links) c.remove(); });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (app) inApp();
    // keep a chosen language while moving around the site
    else if (q.get('lang')) {
      document.querySelectorAll('a[href]').forEach(function (a) {
        var href = a.getAttribute('href');
        if (/^([a-z]+:|#|\?)/i.test(href) || /[?&]lang=/.test(href)) return;
        var parts = href.split('#');
        a.setAttribute('href', parts[0] + '?lang=' + lang + (parts[1] ? '#' + parts[1] : ''));
      });
    }
    // privacy page: section anchors exist once per language (kids, kids-ko, kids-ja, ...)
    document.querySelectorAll('a[data-section]').forEach(function (a) {
      if (lang !== 'en') a.setAttribute('href', a.getAttribute('href') + '-' + lang);
    });
    var there = lang !== 'en' && /^#[a-z]+$/.test(location.hash) && document.getElementById(location.hash.slice(1) + '-' + lang);
    if (there) there.scrollIntoView();
    // header language menu: mark the current language, close on a click outside or Escape
    document.querySelectorAll('.kv-lang').forEach(function (menu) {
      menu.querySelectorAll('a[href^="?lang="]').forEach(function (a) {
        if (a.getAttribute('href') === '?lang=' + lang) a.setAttribute('aria-current', 'true');
      });
      document.addEventListener('click', function (e) { if (!menu.contains(e.target)) menu.removeAttribute('open'); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu.removeAttribute('open'); });
    });
  });
})();
