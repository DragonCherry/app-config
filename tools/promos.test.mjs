// node --test tools/promos.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPromos } from './promos.mjs';

const p = (id, countries, from, until) => ({ id, countries, from, until, bannerEnabled: false });

test('valid schedule: different countries may overlap, same country back to back', () => {
  assert.deepEqual(checkPromos([
    p('jp-launch', ['JP', 'VN'], '2027-01-10T00:00+09:00', '2027-01-31T23:59+09:00'),
    p('kr-launch', ['KR'], '2027-01-15T00:00+09:00', '2027-01-20T23:59+09:00'),
    p('jp-spring', ['JP'], '2027-02-01T00:00+09:00', '2027-02-10T23:59+09:00'),
  ]), []);
  assert.deepEqual(checkPromos(undefined), []);
});

test('overlap for a shared country, bad order, duplicate id, empty countries', () => {
  const e = checkPromos([
    p('a', ['JP', 'VN'], '2027-01-10T00:00+09:00', '2027-01-31T23:59+09:00'),
    p('b', ['VN'], '2027-01-31T00:00Z', '2027-02-05T00:00Z'),
    p('c', ['KR'], '2027-03-01T00:00Z', '2027-02-01T00:00Z'),
    p('c', [], '2027-04-01T00:00Z', '2027-04-02T00:00Z'),
  ]);
  assert.ok(e.includes('a and b overlap for VN'), e.join('\n'));
  assert.ok(e.includes('c: from must be before until'));
  assert.ok(e.includes('duplicate id c'));
  assert.ok(e.includes('c: countries empty'));
});
