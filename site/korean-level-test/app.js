(() => {
  // both links name this page (never the person), so that the stores can show totals of what came from it
  const APPLE = { name: 'App Store', url: 'https://apps.apple.com/app/id6846121910?pt=129937701&ct=web_ko_test_1&mt=8', on: 'iPhone and iPad' };
  const GOOGLE = { name: 'Google Play', url: 'https://play.google.com/store/apps/details?id=com.kongvillain.wordcurve&referrer=utm_source%3Dweb%26utm_medium%3Dko_test_1', on: 'Android' };
  const PAGE = document.querySelector('link[rel=canonical]').href; // the published address, set once in tools/build-page.py
  // Totals only: the page's name, one of four event names and which of our links led here (?from=wp our blog, ?from=video a film of
  // ours, anything else = other), nothing about the person or the answers. false = nothing is sent.
  const COUNTING = true;
  const COUNT = 'https://kong-web-count.kongvillain-apps.workers.dev/count';
  const FROM = /[?&]from=(wp|video)(?:&|$)/.exec(location.search)?.[1] ?? 'other';
  const counted = new Set();
  function count(event) {
    if (!COUNTING || location.origin !== new URL(PAGE).origin || counted.has(event)) return; // once per visit, only on the published page
    counted.add(event);
    try { navigator.sendBeacon(COUNT, `ko-level-test ${event} ${FROM}`); } catch { /* the test never depends on it */ }
  }
  const KEY = 'langking-korean-test';
  const DAYS = 7;
  // what a level stands for: the app's own level texts (TIER_DESC_S1..S6), shortened to one line
  const LEVELS = [
    { can: "Your first words and sentences come next. It's the best place to start.", card: 'Taking the first steps' },
    { exam: 'TOPIK level 1', can: 'You can handle basic everyday language such as introducing yourself, shopping and ordering food.', card: 'Shopping, ordering food, introductions' },
    { exam: 'TOPIK level 2', can: 'You can manage everyday talk such as phone calls and requests, and the language needed at places like the post office and the bank.', card: 'Phone calls, the post office, the bank' },
    { exam: 'TOPIK level 3', can: 'You get by in daily life without much difficulty.', card: 'Daily life without much difficulty' },
    { exam: 'TOPIK level 4', can: 'You handle language for public services and social relationships without trouble.', card: 'News, newspapers and social topics' },
    { exam: 'TOPIK level 5', can: 'You manage, to some extent, the language needed for research or work in a specialised field.', card: 'Politics, economy, society and culture' },
    { exam: 'TOPIK level 6', can: 'You have little difficulty getting your meaning across, even in a specialised field.', card: 'Research and work in a specialised field' },
  ];
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const HANGUL = /([\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+(?:[ ]+[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+)*)/;

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  }
  const ko = (text, tag = 'span', cls = '') => { const e = el(tag, cls, text); e.lang = 'ko'; return e; };
  /** English text with Korean words in it: every Korean run gets its language mark. */
  const mixed = (text) => text.split(HANGUL).map((s, i) => (i % 2 ? ko(s) : s));
  const button = (cls, text, act) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', act); return b; };

  /* ---------- state on this device only: seed, answers, ids already seen ---------- */
  let items = [], test = null, state = null, notice = '';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: the test works, it just cannot be continued */ } };
  const beatParam = () => { const m = /[?&]beat=([0-6])(?:&|$)/.exec(location.search); return m ? Number(m[1]) : null; };

  function begin(seen = []) {
    state = { seed: Math.floor(Math.random() * 2 ** 32), answers: [], ids: [], seen, exit: false, t: Date.now(), beat: beatParam() };
    test = new LevelTest(items, state.seed, seen);
  }
  /** The test left in the middle (or its result), rebuilt from the seed and the answers. */
  function restore() {
    const s = read();
    if (!Array.isArray(s.answers) || !s.answers.length || Date.now() - s.t > DAYS * 864e5) return Array.isArray(s.seen) ? s.seen : [];
    const known = [...new Set([...(s.seen || []), ...(s.ids || [])])];
    if (beatParam() !== null && beatParam() !== s.beat) return known; // a friend's new challenge: a new test
    const t = new LevelTest(items, s.seed, s.seen || []);
    for (let i = 0; i < s.answers.length; i++) { const q = t.current(); if (!q || q.item.id !== s.ids[i]) return known; t.answer(s.answers[i]); }
    if (s.exit) t.stop = 'beginner';
    test = t; state = s;
    return null;
  }

  /* ---------- question ---------- */
  function sentence(item, filled) {
    const m = /^([^{]*)\{([^}]*)\}([\s\S]*)$/.exec(item.text);
    const p = ko('', 'p', 'sentence');
    let gap;
    if (filled) gap = el('span', 'fill', m[2]);
    else { gap = el('span', 'blank'); gap.setAttribute('role', 'img'); gap.setAttribute('aria-label', 'blank'); gap.lang = 'en'; }
    p.append(m[1], gap, m[3]);
    return p;
  }
  function reason(item, chosen) {
    const out = [];
    if (item.note) out.push(el('p', 'why', el('b', '', ...mixed(item.note[0])), '  ', ...mixed(item.note[1])));
    const w = item.words || {};
    const line = (g) => [ko(g[0], 'b'), ' = ', ...mixed(g[1])];
    if (w[item.answer]) out.push(el('p', 'why', ...line(w[item.answer])));
    if (chosen && chosen !== item.answer && w[chosen]) out.push(el('p', 'why', 'You chose ', ...line(w[chosen])));
    return out;
  }
  function showQuestion(focus) {
    const q = test.current();
    if (!q) return showResult(focus);
    const n = test.asked.length + 1;
    $('intro').hidden = n > 1;
    $('about').hidden = n > 1;
    stage.replaceChildren();
    if (n > 1) {
      if (notice) stage.append(el('p', 'dare', notice));
      stage.append(el('div', 'count', el('span', '', `Question ${n}`), el('span', '', 'up to 12')));
      const bar = el('div', 'bar', el('i')); bar.setAttribute('aria-hidden', 'true'); bar.firstChild.style.width = `${((n - 1) / 12) * 100}%`;
      stage.append(bar);
    }
    const s = sentence(q.item); s.tabIndex = -1;
    const card = el('div', 'card', n === 1 ? el('p', 'ask', 'Pick what fits the blank.') : null, s, el('p', 'en', q.item.en));
    const opts = el('div', 'opts');
    opts.setAttribute('role', 'group'); opts.setAttribute('aria-label', 'Which one fits the blank?');
    q.options.forEach((o, i) => {
      const k = el('b', '', 'ABCD'[i]); k.setAttribute('aria-hidden', 'true');
      const b = button('opt', k, () => answer(o)); b.append(ko(o)); b.dataset.o = o; opts.append(b);
    });
    const links = el('div', 'links', button('link', "I don't know", () => answer('')));
    if (n <= 3) links.append(button('link', "I can't read Hangul yet", cannotRead));
    if (notice) { links.append(button('link', 'Start again', again)); notice = ''; }
    stage.append(card, opts, links);
    if (focus) { window.scrollTo(0, 0); s.focus({ preventScroll: true }); }
  }
  function answer(chosen) {
    const { item } = test.current(), ok = test.answer(chosen);
    state.answers.push(chosen); state.ids.push(item.id); state.t = Date.now(); save();
    if (test.asked.length === 3) preparePicture();
    stage.querySelector('.sentence').replaceWith(sentence(item, true));
    for (const b of stage.querySelectorAll('.opt')) {
      b.disabled = true;
      const right = b.dataset.o === item.answer, mine = b.dataset.o === chosen;
      if (!right && !mine) { b.hidden = true; continue; }
      b.classList.add(right ? 'right' : 'wrong');
      b.firstChild.textContent = right ? '✓' : '✕';
      if (!right || !ok) b.append(el('span', 'tag', right ? 'right answer' : 'your answer'));
    }
    stage.querySelector('.links').remove();
    const said = ok ? 'Right.' : chosen ? 'Not quite.' : "That's fine. Now you know it.";
    const box = el('div', 'card', el('p', `said ${ok ? 'ok' : 'no'}`, said), ...reason(item, chosen));
    if (ok && box.children.length === 1) box.firstChild.style.margin = '0';
    $('live').textContent = `${said} ${ok ? '' : `The answer is ${item.answer}.`}`;
    const next = button('btn', test.done ? 'See my level' : 'Next', () => { if (test.done) count('finished'); showQuestion(true); });
    next.disabled = true; // a double tap on an answer must not skip the explanation
    stage.append(box, next);
    setTimeout(() => { next.disabled = false; next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest' }); }, 300);
  }
  function cannotRead() { test.stop = 'beginner'; state.exit = true; state.answers.length || (state.ids = []); state.t = Date.now(); save(); count('finished'); showResult(true); }
  function again() {
    const seen = [...new Set([...(state.seen || []), ...state.ids])];
    begin(seen); save(); notice = ''; showQuestion(true);
  }

  /* ---------- result ---------- */
  const pageLink = (lv) => `${PAGE}?beat=${lv}`;
  const shareText = (lv) => (lv === 0 ? 'I just started Korean. How far do you get?' : lv === 6 ? 'I got Korean level 6 of 6. Can you match me?' : `I got Korean level ${lv} of 6. Beat me?`);
  /** The store of this phone; on a computer both. */
  function stores() {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return [APPLE];
    return /Android/.test(ua) ? [GOOGLE] : [APPLE, GOOGLE];
  }

  function showResult(focus) {
    const lv = test.result(), L = LEVELS[lv];
    $('intro').hidden = true; $('about').hidden = true;
    stage.replaceChildren();
    const title = el('h1', 'big', lv ? `Level ${lv}` : 'Just starting'); title.tabIndex = -1;
    const steps = el('div', 'steps'); steps.setAttribute('role', 'img'); steps.setAttribute('aria-label', lv ? `${lv} of 6 levels` : 'before level 1');
    for (let i = 1; i <= 6; i++) { const s = el('i', i <= lv ? 'on' : ''); s.style.height = `${22 + i * 13}%`; steps.append(s); }
    const beat = state.beat;
    const res = el('section', 'res', el('p', 'soft', 'Your Korean'), title, L.exam ? el('p', '', `about ${L.exam} of 6`) : null, steps,
      beat != null ? el('p', 'dare', lv > beat ? `You beat your friend's level ${beat}.` : lv === beat ? `You and your friend are both at level ${lv}.`.replace('level 0', 'the start') : `Your friend is at level ${beat}. Not yet beaten.`) : null,
      el('p', '', state.exit ? "Let's start with Hangul. You'll learn the Korean letters and their sounds first, one at a time." : L.can),
      lv ? el('p', 'small soft', 'This is a short test. Your real level can be one higher or lower.') : null);
    const pic = el('img', 'pic'); pic.hidden = true; pic.alt = `Picture card: my Korean, ${lv ? `level ${lv} of 6` : 'just starting'}, LangKing`;
    const share = button('btn', 'Share my result', () => doShare(lv));
    const keep = button('btn line', 'Save the picture', () => download());
    const copy = button('btn line', 'Copy the link', () => copyLink(lv));
    const note = el('p', 'small soft'); note.id = 'sharenote'; note.setAttribute('role', 'status');
    res.append(pic, share, el('div', 'pair', keep, copy), note);
    stage.append(res);

    // the misses that teach most: closest to the next level
    const missed = test.asked.filter((a) => !a.ok).sort((a, b) => Math.abs(a.level - lv - 1) - Math.abs(b.level - lv - 1)).slice(0, 3);
    if (missed.length) {
      stage.append(el('h2', '', missed.length > 1 ? 'Worth another look' : 'One to look at again'));
      const ul = el('ul', 'miss');
      for (const a of missed) ul.append(el('li', 'card', sentence(a.item, true), el('p', 'en', a.item.en), ...reason(a.item, a.chosen)));
      stage.append(ul);
    }
    const icon = el('img'); icon.src = 'icon.webp'; icon.width = 64; icon.height = 64; icon.alt = '';
    const shops = stores(), one = shops.length === 1;
    const go = shops.map((s) => { const a = el('a', 'btn', one ? 'Keep learning free in LangKing' : s.name); a.href = s.url; a.rel = 'noopener'; a.addEventListener('click', () => count('store')); return a; });
    const offer = el('section', 'card'); offer.style.marginTop = '1.6rem';
    offer.append(el('div', 'app', icon, el('div', '', el('h2', '', one ? 'Go on from here' : 'Keep learning free in LangKing'), el('p', 'soft', 'Learn Korean at your own pace in a quiet village.'))), one ? go[0] : el('div', 'pair', ...go),
      el('p', 'small soft', `Free, for ${one ? shops[0].on : 'iPhone, iPad and Android'}. `, el('span', 'nb', 'No sign-up.')));
    stage.append(offer, el('div', 'links', button('link', 'Take the test again', again)));
    $('live').textContent = '';
    if (focus) { window.scrollTo(0, 0); title.focus({ preventScroll: true }); }
    drawCard(lv).then((b) => { if (!b || !pic.isConnected) return; card = b; pic.src = URL.createObjectURL(b); pic.hidden = false; });
  }

  /* ---------- picture card, drawn in the browser ---------- */
  let village = null, card = null;
  function preparePicture() {
    village ??= new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = 'village.webp'; });
    return village;
  }
  async function drawCard(lv) {
    card = null;
    const img = await preparePicture();
    const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), serif = 'ui-serif, "Iowan Old Style", Georgia, serif', sans = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    g.fillStyle = '#f6f0e2'; g.fillRect(0, 0, W, H);
    const top = 560;
    if (img) { const s = Math.max(W / img.width, top / img.height), w = W / s, h = top / s; g.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, W, top); } else { g.fillStyle = '#c9d8e2'; g.fillRect(0, 0, W, top); }
    g.fillStyle = '#12304f'; g.fillRect(0, top - 6, W, 22);
    for (let x = 30; x < W + 30; x += 60) { g.beginPath(); g.arc(x, top + 14, 27, 0, Math.PI); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const text = (t, y, px, font, color, weight = 400) => { let p = px; do { g.font = `${weight} ${p}px ${font}`; p -= 2; } while (g.measureText(t).width > W - 120 && p > 20); g.fillStyle = color; g.fillText(t, W / 2, y); };
    text('My Korean', 684, 46, sans, '#5b6169');
    text(lv ? `Level ${lv}` : 'Just starting', 836, lv ? 176 : 130, serif, '#12304f', 700);
    if (lv) text(`about TOPIK level ${lv} of 6`, 902, 44, sans, '#1f2933');
    for (let i = 1; i <= 6; i++) { const h = 24 + i * 15; g.fillStyle = i <= lv ? '#9a4524' : '#dfd4ba'; g.beginPath(); g.roundRect(W / 2 - 246 + (i - 1) * 84, 1044 - h, 72, h, [10, 10, 0, 0]); g.fill(); }
    text(LEVELS[lv].card, 1104, 42, sans, '#1f2933');
    g.fillStyle = '#12304f'; g.fillRect(0, 1146, W, H - 1146);
    text(lv === 6 ? 'Can you match me?' : lv ? 'Beat me?' : 'How far do you get?', 1216, 58, serif, '#fdf6e3', 700);
    text(PAGE.replace(/^https:\/\/|\/$/g, ''), 1272, 36, sans, '#fdf6e3', 600);
    text('LangKing · free Korean level test · not an official TOPIK test', 1320, 28, sans, '#d9cfb8');
    return new Promise((done) => c.toBlob(done, 'image/png'));
  }
  const fileOf = () => new File([card], 'my-korean-level.png', { type: 'image/png' });
  const say = (t) => { const n = $('sharenote'); if (n) n.textContent = t; };
  async function doShare(lv) {
    const url = pageLink(lv), text = shareText(lv);
    // the link stands in the text too: with a picture many apps drop a separate link
    const withPicture = card ? { files: [fileOf()], text: `${text} ${url}` } : null;
    try {
      if (withPicture && navigator.canShare?.(withPicture)) await navigator.share(withPicture);
      else if (navigator.share) await navigator.share({ title: 'How good is your Korean, really?', text, url });
      else return await copyLink(lv, 'This browser has no share window. The text and link are copied.');
      count('shared');
    } catch (e) { if (e.name !== 'AbortError') await copyLink(lv, 'Sharing did not work here. The text and link are copied.'); }
  }
  async function copyLink(lv, done = 'Copied. Paste it to a friend.') {
    const t = `${shareText(lv)} ${pageLink(lv)}`;
    try { await navigator.clipboard.writeText(t); say(done); count('shared'); } catch { say(t); }
  }
  function download() {
    if (!card) return say('The picture is not ready yet.');
    const a = el('a'); a.href = URL.createObjectURL(card); a.download = 'my-korean-level.png'; document.body.append(a); a.click(); a.remove();
    count('shared');
    say('Saved. You can also press and hold the picture.');
  }

  /* ---------- keyboard: 1-4 or A-D choose ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const i = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
    const b = i >= 0 && e.key.length === 1 ? stage.querySelectorAll('.opt')[i] : null;
    if (b && !b.disabled) b.click();
  });

  /* ---------- start ---------- */
  async function load() {
    try {
      items = window.QUESTIONS ?? await (await fetch('questions.json')).json();
    } catch {
      stage.replaceChildren(el('p', '', 'The questions did not load.'), button('btn', 'Try again', load));
      return;
    }
    const seen = restore();
    if (seen) begin(seen);
    else if (!test.done) notice = `Welcome back. You stopped at question ${test.asked.length + 1}.`;
    const beat = beatParam();
    if (beat !== null) { $('dare').textContent = beat ? `Your friend got level ${beat} of 6. Can you ${beat === 6 ? 'match' : 'beat'} it?` : 'Your friend just started Korean. How far do you get?'; $('dare').hidden = false; }
    showQuestion(false);
    count('opened');
  }
  $('counting').hidden = !COUNTING;
  load();
})();
