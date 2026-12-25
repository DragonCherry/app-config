// The staircase level test of the LangKing Korean village (features/placement/model/ladder.ts), same rules, with at most 12
// questions instead of 24 and a correction for lucky guesses (settle). Start at level 1; right = one level up, wrong = one level down; it stops as soon as the level is clear.
(function (root) {
  const RULES = { max: 12, minClear: 6, pass: 0.6, beginnerAfter: 3, beginnerBelow: 0.4, beginnerMin: 3, topMin: 4, clearMin: 3, clearFail: 0.5, resultMin: 2, belowMin: 2 };
  const TOP = 6;

  function random(seed) { // mulberry32: the same seed gives the same test, so a test left in the middle can be continued
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  class LevelTest {
    /** seen: ids of earlier tests on this device; they come last. */
    constructor(items, seed, seen = [], rules = {}) {
      this.rules = { ...RULES, ...rules };
      this.next = random(seed);
      this.bank = new Map();
      this.level = 1;
      this.asked = [];
      this.stop = '';
      const old = new Set(seen);
      for (const it of items) { if (!this.bank.has(it.level)) this.bank.set(it.level, []); this.bank.get(it.level).push(it); }
      this.types = new Set(items.map((i) => i.type));
      for (const [lv, list] of this.bank) { this.shuffle(list); this.bank.set(lv, [...list.filter((i) => old.has(i.id)), ...list.filter((i) => !old.has(i.id))]); }
      // the very first question is a short one about a word
      const first = this.bank.get(1);
      if (first) for (let i = first.length - 1; i >= 0; i--) if (!old.has(first[i].id) && first[i].type === 'choice' && first[i].text.length <= 22 && first[i].words) { first.push(first.splice(i, 1)[0]); break; }
      this.q = null;
    }
    shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
    get done() { return this.stop !== ''; }
    missing() { return [...this.types].filter((t) => !this.asked.some((a) => a.type === t)); }
    take() {
      const near = (d) => (d === 0 ? [this.level] : [this.level - d, this.level + d]);
      const missing = this.asked.length ? this.missing() : [];
      if (missing.length) for (let d = 0; d < 7; d++) for (const lv of near(d)) {
        const list = this.bank.get(lv) ?? [];
        for (let i = list.length - 1; i >= 0; i--) if (missing.includes(list[i].type)) return list.splice(i, 1)[0];
      }
      for (let d = 0; d < 7; d++) for (const lv of near(d)) if (this.bank.get(lv)?.length) return this.bank.get(lv).pop();
      return null;
    }
    current() {
      if (this.done) return null;
      if (!this.q) {
        const item = this.take();
        if (!item) { this.stop = 'bank'; return null; }
        this.q = { item, options: this.shuffle([item.answer, ...item.opts]) };
      }
      return this.q;
    }
    /** chosen: the option's text, '' = I don't know. */
    answer(chosen) {
      const { item } = this.current(), ok = chosen === item.answer;
      this.asked.push({ id: item.id, level: item.level, type: item.type, ok, chosen, item });
      this.level = ok ? Math.min(item.level + 1, TOP) : Math.max(item.level - 1, 1);
      this.q = null;
      this.check();
      if (!this.stop && this.asked.length >= this.rules.max) this.stop = 'max';
      return ok;
    }
    count(lv) { return this.asked.filter((a) => a.level === lv).length; }
    rate(lv) { const n = this.count(lv); return n ? this.asked.filter((a) => a.level === lv && a.ok).length / n : -1; }
    check() {
      const r = this.rules, n = this.asked.length;
      if (this.missing().length) return;
      if (n >= r.beginnerAfter && !this.asked.some((a) => a.ok)) { this.stop = 'beginner'; return; }
      if (this.count(1) >= r.beginnerMin && this.rate(1) < r.beginnerBelow) { this.stop = 'beginner'; return; }
      if (this.count(TOP) >= r.topMin && this.rate(TOP) >= r.pass) { this.stop = 'top'; return; }
      if (n < r.minClear) return;
      for (let lv = 1; lv < TOP; lv++) {
        if (this.count(lv) < r.clearMin || this.rate(lv) < r.pass || this.count(lv + 1) < r.clearMin || this.rate(lv + 1) >= r.clearFail) continue;
        let below = true;
        for (let b = 1; b < lv; b++) if (this.count(b) >= r.belowMin && this.rate(b) < r.pass) below = false;
        if (below) { this.stop = 'clear'; return; }
      }
    }
    /** The level shown: the app's result, lowered when the answers look like lucky guesses. */
    result() { return Math.min(this.appResult(), this.settle()); }
    /** The level that explains all answers best when a person who picks wrong options also hits one in four by luck. Someone who
     *  never picked a wrong option (only "I don't know") did not guess: nothing is taken off. It can lower the result, never raise it. */
    settle() {
      if (!this.asked.some((a) => !a.ok && a.chosen)) return TOP;
      let best = 0, top = -Infinity;
      for (let L = 0; L <= TOP; L++) {
        let fit = 0;
        for (const a of this.asked) {
          const knows = a.level < L ? 0.92 : a.level === L ? 0.8 : L && a.level === L + 1 ? 0.3 : 0, right = knows + (1 - knows) * 0.25;
          fit += Math.log(a.ok ? right : 1 - right);
        }
        if (fit > top + 1e-9) { top = fit; best = L; }
      }
      return best;
    }
    /** ladder.ts resultLevel: 0 (before level 1) to 6, the highest level with 60 % right out of two or more. */
    appResult() {
      if (this.stop === 'beginner') return 0;
      let best = 0;
      for (let lv = 1; lv <= TOP; lv++) {
        if (this.count(lv) < this.rules.resultMin) continue;
        if (this.rate(lv) >= this.rules.pass) best = lv; else if (lv > best + 1) break;
      }
      return best;
    }
  }
  root.LevelTest = LevelTest;
  if (typeof module !== 'undefined') module.exports = { LevelTest };
})(typeof window === 'undefined' ? globalThis : window);
