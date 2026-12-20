// ads.promos checks (KongShell per-country ad schedules), used by tools/validate.mjs and promos.test.mjs:
// unique ids, from < until, at least one country, no two windows overlapping for the same country.
export function checkPromos(promos) {
  const out = [];
  if (!Array.isArray(promos)) return out;
  const seen = new Set();
  const spans = promos.map((p) => ({ p, a: Date.parse(p?.from), b: Date.parse(p?.until) }));
  for (const { p, a, b } of spans) {
    if (seen.has(p?.id)) out.push(`duplicate id ${p?.id}`);
    seen.add(p?.id);
    if (!Number.isFinite(a) || !Number.isFinite(b)) out.push(`${p?.id}: from/until not parseable`);
    else if (a >= b) out.push(`${p?.id}: from must be before until`);
    if (!Array.isArray(p?.countries) || !p.countries.length) out.push(`${p?.id}: countries empty`);
  }
  for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
    const x = spans[i], y = spans[j];
    const shared = (x.p?.countries ?? []).filter((c) => (y.p?.countries ?? []).includes(c));
    if (shared.length && x.a <= y.b && y.a <= x.b) out.push(`${x.p.id} and ${y.p.id} overlap for ${shared.join(',')}`);
  }
  return out;
}
