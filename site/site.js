// Language of the company pages (no tracking, no cookies, no storage). Same rule as kk-page.js:
// ?lang=ko|en, else (for old #ko / #en links) the anchor, else the browser language; anything but Korean is English.
// ?app=1 (the apps' "About us" screen, KongKit): native look in the app's palette (&theme=&bg=&card=&text=&accent=,
// hex without #), no web header/footer, links only between these company pages (parameters kept), mail links except
// with &kids=1 (no mail, no contact block); everything else is not a link. Same list as KKWebScreen.SITE_PATHS.
(function () {
  var q = new URLSearchParams(location.search);
  var hash = /^#(ko|en)$/.exec(location.hash);
  var lang = (q.get('lang') || (hash && hash[1]) || navigator.language || 'en').toLowerCase().slice(0, 2) === 'ko' ? 'ko' : 'en';
  var root = document.documentElement;
  root.setAttribute('data-lang', lang);
  root.lang = lang;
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
    var PAGES = /^(index\.html|support\.html|privacy\.html|apps\/[A-Za-z0-9_-]+\.html)?$/;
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
    // privacy page: section anchors exist once per language (kids / kids-ko)
    document.querySelectorAll('a[data-section]').forEach(function (a) {
      if (lang === 'ko') a.setAttribute('href', a.getAttribute('href') + '-ko');
    });
  });
})();
