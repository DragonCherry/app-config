// node --test tools/admin/gifts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { giftsApi, parseNotes, DEFAULT_BEANS } from './gifts.mjs';

const fake = (status, body) => {
  const calls = [];
  return { calls, fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); } };
};

test('send: default 300 beans, uid or nick target, note lines, operator key header', async () => {
  const f = fake(200, { sent: { id: 'g_x', uid: '0123456789abcdef', beans: 300 } });
  const api = giftsApi({ base: 'https://w.test', key: 'op', fetchImpl: f.fetchImpl });
  assert.equal(DEFAULT_BEANS, 300);
  await api['POST /api/gifts/send'](null, { product: 'global', target: '0123456789abcdef', kind: 'bug', note: 'ko: 퀴즈 소리\nen: quiz sound' });
  const sent = JSON.parse(f.calls[0].init.body);
  assert.deepEqual(sent, { product: 'global', kind: 'bug', beans: 300, note: { ko: '퀴즈 소리', en: 'quiz sound' }, uid: '0123456789abcdef' });
  assert.equal(f.calls[0].init.headers['X-Operator-Key'], 'op');
  assert.equal(f.calls[0].url, 'https://w.test/gifts/send');
  await api['POST /api/gifts/send'](null, { product: 'com.kongvillain.openkorean', target: '콩콩#0420', kind: 'improvement', beans: '500' });
  assert.deepEqual(JSON.parse(f.calls[1].init.body).nick, '콩콩#0420');
  assert.equal(JSON.parse(f.calls[1].init.body).beans, 500);
});

test('send refuses bad input before calling kong-world; ambiguous nick returns the candidates', async () => {
  const f = fake(200, {});
  const api = giftsApi({ base: 'https://w.test', key: 'op', fetchImpl: f.fetchImpl });
  for (const b of [{ product: 'global', target: 'x', kind: 'bug' }, { product: 'nope', target: '0123456789abcdef', kind: 'bug' },
    { product: 'global', target: '0123456789abcdef', kind: 'other' }, { product: 'global', target: '0123456789abcdef', kind: 'bug', beans: 0 },
    { product: 'global', target: '0123456789abcdef', kind: 'bug', note: 'no colon here' }])
    await assert.rejects(api['POST /api/gifts/send'](null, b), undefined, JSON.stringify(b));
  assert.equal(f.calls.length, 0);
  const amb = fake(409, { error: 'ambiguous', candidates: [{ uid: 'a'.repeat(16), tag: 'x#0001' }, { uid: 'b'.repeat(16), tag: 'x#0001' }] });
  const r = await giftsApi({ base: 'https://w.test', key: 'op', fetchImpl: amb.fetchImpl })['POST /api/gifts/send'](null, { product: 'global', target: 'x#0001', kind: 'bug' });
  assert.equal(r.ambiguous.length, 2);
  await assert.rejects(giftsApi({ key: '' })['GET /api/gifts'](new URLSearchParams('product=global')), /KONG_OPERATOR_KEY/);
  assert.equal(parseNotes(''), null);
});
