// Language of the company pages (no tracking, no cookies, no storage). Same rule as kk-page.js:
// ?lang=ko|en, else (for old #ko / #en links) the anchor, else the browser language; anything but Korean is English.
(function () {
  var q = new URLSearchParams(location.search);
  var hash = /^#(ko|en)$/.exec(location.hash);
  var lang = (q.get('lang') || (hash && hash[1]) || navigator.language || 'en').toLowerCase().slice(0, 2) === 'ko' ? 'ko' : 'en';
  var root = document.documentElement;
  root.setAttribute('data-lang', lang);
  root.lang = lang;
  document.addEventListener('DOMContentLoaded', function () {
    // keep a chosen language while moving around the site
    if (q.get('lang')) {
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
