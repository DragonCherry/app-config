// Notices + FAQ pages (no tracking, no cookies, no storage). Query:
//   lang=ko|en|ja|zh_CN|zh_TW|pt_BR|…   page language, the app's locale (else the browser languages; anything we
//                  do not have falls back to English). Same rule as site.js.
//   app=1          opened by the app's in-app screen: native look, no web header/footer, links are plain text
//   theme=light|dark, bg=, card=, text=, accent= (hex, no #)   the app's palette
//   kids=1         kids app: no outside links at all (not even mail)
(function () {
  /* kv:strings */
  var LANGS = ["ko","en","ja","zh_CN","zh_TW","es","fr","de","pt_BR","ru","it","tr","id","vi","th","ar"];
  var T = {
    "ko": {
      "empty": "새 공지가 없어요",
      "offline": "인터넷에 연결되지 않았어요",
      "retry": "다시 시도",
      "pinned": "고정",
      "loading": "불러오는 중…"
    },
    "en": {
      "empty": "No announcements yet",
      "offline": "No internet connection",
      "retry": "Try again",
      "pinned": "Pinned",
      "loading": "Loading…"
    },
    "ja": {
      "empty": "新しいお知らせはありません",
      "offline": "インターネットに接続されていません",
      "retry": "再読み込み",
      "pinned": "固定",
      "loading": "読み込み中…"
    },
    "zh_CN": {
      "empty": "暂时还没有公告",
      "offline": "未连接到互联网",
      "retry": "重试",
      "pinned": "置顶",
      "loading": "加载中…"
    },
    "zh_TW": {
      "empty": "目前沒有新公告",
      "offline": "沒有連上網際網路",
      "retry": "再試一次",
      "pinned": "置頂",
      "loading": "載入中…"
    },
    "es": {
      "empty": "Aún no hay avisos",
      "offline": "Sin conexión a internet",
      "retry": "Reintentar",
      "pinned": "Fijado",
      "loading": "Cargando…"
    },
    "fr": {
      "empty": "Aucune annonce pour le moment",
      "offline": "Pas de connexion Internet",
      "retry": "Réessayer",
      "pinned": "Épinglée",
      "loading": "Chargement…"
    },
    "de": {
      "empty": "Noch keine Mitteilungen",
      "offline": "Keine Internetverbindung",
      "retry": "Erneut versuchen",
      "pinned": "Angeheftet",
      "loading": "Wird geladen …"
    },
    "pt_BR": {
      "empty": "Ainda não há avisos",
      "offline": "Sem conexão com a internet",
      "retry": "Tentar de novo",
      "pinned": "Fixado",
      "loading": "Carregando…"
    },
    "ru": {
      "empty": "Новых объявлений пока нет",
      "offline": "Нет подключения к интернету",
      "retry": "Повторить",
      "pinned": "Закреплено",
      "loading": "Загрузка…"
    },
    "it": {
      "empty": "Ancora nessun avviso",
      "offline": "Nessuna connessione a Internet",
      "retry": "Riprova",
      "pinned": "In evidenza",
      "loading": "Caricamento…"
    },
    "tr": {
      "empty": "Henüz duyuru yok",
      "offline": "İnternet bağlantısı yok",
      "retry": "Tekrar dene",
      "pinned": "Sabitlendi",
      "loading": "Yükleniyor…"
    },
    "id": {
      "empty": "Belum ada pengumuman",
      "offline": "Tidak ada koneksi internet",
      "retry": "Coba lagi",
      "pinned": "Disematkan",
      "loading": "Memuat…"
    },
    "vi": {
      "empty": "Chưa có thông báo nào",
      "offline": "Không có kết nối internet",
      "retry": "Thử lại",
      "pinned": "Đã ghim",
      "loading": "Đang tải…"
    },
    "th": {
      "empty": "ยังไม่มีประกาศใหม่",
      "offline": "ไม่ได้เชื่อมต่ออินเทอร์เน็ต",
      "retry": "ลองอีกครั้ง",
      "pinned": "ปักหมุด",
      "loading": "กำลังโหลด…"
    },
    "ar": {
      "empty": "لا توجد إعلانات بعد",
      "offline": "لا يوجد اتصال بالإنترنت",
      "retry": "حاول مرة أخرى",
      "pinned": "مثبّت",
      "loading": "جارٍ التحميل…"
    }
  };
  /* /kv:strings */
  function pickLang(raw) {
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
    for (var i = 0; i < list.length; i++) if (pickLang(list[i])) return pickLang(list[i]);
    return 'en';
  }
  var q = new URLSearchParams(location.search);
  var root = document.documentElement;
  var lang = q.get('lang') ? pickLang(q.get('lang')) || 'en' : browser();
  var bcp = lang.replace('_', '-');
  root.classList.add('js');
  root.setAttribute('data-lang', lang);
  root.lang = bcp;
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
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

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // notice texts: { en, ko, ... } — this language (zh_CN / zh-CN / zh), else English
  function pick(texts) {
    if (!texts) return '';
    return texts[lang] || texts[bcp] || texts[lang.split('_')[0]] || texts.en || '';
  }
  function when(s) { return Date.parse(/T/.test(s) ? s : s + 'T00:00:00Z'); }
  function fmtDate(s) {
    var d = new Date(when(s));
    if (lang === 'ko') return d.getUTCFullYear() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCDate() + '.';
    try { return d.toLocaleDateString(lang === 'en' ? 'en-US' : bcp, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }); }
    catch (e) { return d.toISOString().slice(0, 10); }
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
    // header language menu (web only): mark the current language, close on a click outside or Escape
    document.querySelectorAll('.kv-lang').forEach(function (menu) {
      menu.querySelectorAll('a[href^="?lang="]').forEach(function (a) {
        if (a.getAttribute('href') === '?lang=' + lang) a.setAttribute('aria-current', 'true');
      });
      document.addEventListener('click', function (e) { if (!menu.contains(e.target)) menu.removeAttribute('open'); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu.removeAttribute('open'); });
    });
    var box = document.getElementById('notices');
    if (box) loadNotices(box);
    root.classList.remove('kk-loading');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
