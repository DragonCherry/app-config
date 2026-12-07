// Notices + FAQ pages (no tracking, no cookies, no storage). Query:
//   lang=ko|en|…   page language (else the browser language; anything but Korean falls back to English)
//   app=1          opened by the app's in-app screen: native look, no web header/footer, links are plain text
//   theme=light|dark, bg=, card=, text=, accent= (hex, no #)   the app's palette
//   kids=1         kids app: no outside links at all (not even mail)
(function () {
  var q = new URLSearchParams(location.search);
  var root = document.documentElement;
  var lang = (q.get('lang') || navigator.language || 'en').toLowerCase().slice(0, 2) === 'ko' ? 'ko' : 'en';
  root.classList.add('js');
  root.setAttribute('data-lang', lang);
  root.lang = lang;
  var app = q.get('app') === '1';
  if (app) {
    root.classList.add('app', q.get('theme') === 'light' ? 'light' : 'dark');
    if (q.get('kids') === '1') root.classList.add('kids');
    var hex = function (v) { return v && /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v) ? '#' + v.slice(0, 6) : null; };
    var set = function (name, v) { if (hex(v)) root.style.setProperty(name, hex(v)); };
    set('--bg', q.get('bg'));
    set('--card', q.get('card'));
    set('--text', q.get('text'));
    if (hex(q.get('text'))) root.style.setProperty('--muted', hex(q.get('text')) + '99');
    if (hex(q.get('accent'))) {
      root.style.setProperty('--accent', hex(q.get('accent')));
      root.style.setProperty('--accent-soft', hex(q.get('accent')) + '2e');
    }
    if (hex(q.get('bg'))) {
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.content = hex(q.get('bg'));
    }
  }

  function toggle(item) {
    var a = item.querySelector('.kk-a');
    var btn = item.querySelector('.kk-q');
    var open = !item.classList.contains('open');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!a) { item.classList.toggle('open', open); return; }
    var full = a.scrollHeight;
    if (open) {
      item.classList.add('open');
      a.style.height = '0px';
      requestAnimationFrame(function () { a.style.height = full + 'px'; });
    } else {
      a.style.height = full + 'px';
      requestAnimationFrame(function () { item.classList.remove('open'); a.style.height = '0px'; });
    }
    a.addEventListener('transitionend', function done() {
      a.removeEventListener('transitionend', done);
      if (item.classList.contains('open')) a.style.height = 'auto';
    });
  }

  function wire(scope) {
    scope.querySelectorAll('.kk-q').forEach(function (b) {
      b.addEventListener('click', function () { toggle(b.closest('.kk-item')); });
    });
    if (app) {
      // game UX: content only, no navigation; mail stays for non-kids apps (the app hands mailto: to the system)
      scope.querySelectorAll('a[href]').forEach(function (a) {
        if (/^mailto:/.test(a.getAttribute('href')) && !root.classList.contains('kids')) return;
        var s = document.createElement('span');
        s.innerHTML = a.innerHTML;
        a.replaceWith(s);
      });
    }
  }

  var T = {
    ko: { empty: '새 공지가 없어요', offline: '인터넷에 연결되지 않았어요', retry: '다시 시도', pinned: '고정', loading: '불러오는 중…' },
    en: { empty: 'No announcements yet', offline: 'No internet connection', retry: 'Try again', pinned: 'Pinned', loading: 'Loading…' }
  };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function pick(texts) { return texts ? (texts[lang] || texts.en || '') : ''; }
  function when(s) { return Date.parse(/T/.test(s) ? s : s + 'T00:00:00Z'); }
  function fmtDate(s) {
    var d = new Date(when(s));
    if (lang === 'ko') return d.getUTCFullYear() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCDate() + '.';
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function loadNotices(box) {
    var t = T[lang];
    box.innerHTML = '<p class="kk-status">' + t.loading + '</p>';
    var id = document.body.getAttribute('data-app');
    fetch('../../../apps/' + id + '/notices.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (doc) {
        var now = Date.now();
        var list = (doc.notices || []).filter(function (n) {
          return n && n.id && when(n.date) <= now && !(n.endAt && when(n.endAt) <= now);
        });
        list.sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || when(b.date) - when(a.date); });
        if (!list.length) { box.innerHTML = '<p class="kk-empty">' + t.empty + '</p>'; return; }
        var html = '<div class="kk-card">';
        list.forEach(function (n, i) {
          var body = esc(pick(n.body)).split(/\n\s*\n/).map(function (p) { return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join('');
          if (n.linkUrl) body += '<p class="kk-ext"><a href="' + esc(n.linkUrl) + '">' + esc(n.linkUrl) + '</a></p>';
          html += '<div class="kk-item' + (i === 0 ? ' open' : '') + '" id="n-' + esc(n.id) + '">' +
            '<button class="kk-q" aria-expanded="' + (i === 0) + '"><span class="kk-t"><span class="kk-date">' +
            (n.pinned ? '<span class="kk-pin">' + t.pinned + '</span>' : '') + fmtDate(n.date) + '</span>' + esc(pick(n.title)) +
            '</span><i class="kk-chev" aria-hidden="true"></i></button><div class="kk-a"' + (i === 0 ? ' style="height:auto"' : '') +
            '><div class="kk-a-in">' + body + '</div></div></div>';
        });
        box.innerHTML = html + '</div>';
        wire(box);
      })
      .catch(function () {
        box.innerHTML = '<div class="kk-status"><p>' + t.offline + '</p><button type="button">' + t.retry + '</button></div>';
        box.querySelector('button').addEventListener('click', function () { loadNotices(box); });
      });
  }

  function start() {
    document.querySelectorAll('section.lang').forEach(wire);
    var box = document.getElementById('notices');
    if (box) loadNotices(box);
    root.classList.remove('kk-loading');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
