// 콩선물 (local admin). Talks only to tools/admin/server.mjs (token in the page), which forwards to kong-world's
// operator routes (/gifts/*) with the operator key. No dependencies.
const TOKEN = document.querySelector('meta[name="admin-token"]').content;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kst = (ms) => (ms ? new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '');
const KIND = { bug: '버그 제보', improvement: '개선 제안' };

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'X-Admin-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ ok: false, errors: [`HTTP ${res.status}`] }));
  if (!res.ok) throw new Error((data.errors || [`HTTP ${res.status}`]).join('\n'));
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 5000); }

async function list() {
  const product = $('#product').value;
  try {
    const { gifts } = await api('GET', '/api/gifts?' + new URLSearchParams({ product, status: 'all' }));
    $('#list').innerHTML = gifts.length ? `<table><tr><th>보낸 때 (KST)</th><th>받는 사람</th><th>콩</th><th>종류</th><th>반영 내용</th><th>상태</th><th></th></tr>${
      gifts.map((g) => {
        const st = g.cancelled ? ['cancelled', '취소됨'] : g.claimed ? ['claimed', `받음 ${kst(g.claimed)}`] : ['pending', '대기'];
        const note = g.note ? Object.entries(g.note).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('<br>') : '';
        return `<tr><td>${kst(g.created)}</td><td>${esc(g.tag || '')}<br><code>${esc(g.uid)}</code></td><td>${g.beans}</td><td>${KIND[g.kind] ?? esc(g.kind)}</td>
          <td>${note}</td><td class="st-${st[0]}">${st[1]}</td><td>${st[0] === 'pending' ? `<button class="ghost" data-cancel="${esc(g.id)}">취소</button>` : ''}</td></tr>`;
      }).join('')}</table>` : '<p class="empty">아직 보낸 선물이 없어요.</p>';
  } catch (e) { $('#list').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

async function send(target) {
  const body = { product: $('#product').value, target: target ?? $('#target').value, beans: $('#beans').value, kind: $('#kind').value, note: $('#note').value };
  $('#cands').innerHTML = '';
  try {
    const r = await api('POST', '/api/gifts/send', body);
    if (r.ambiguous) {
      $('#cands').innerHTML = '같은 닉네임#태그가 여러 계정에 있어요. 받을 계정을 고르세요:<br>' + r.ambiguous.map((c) =>
        `<button type="button" class="ghost" data-uid="${esc(c.uid)}">${esc(c.tag)} · 등급 ${c.tier} · 마지막 ${kst(c.updated)}</button>`).join('');
      return;
    }
    toast(`보냈어요: ${r.sent.tag || r.sent.uid} · 콩 ${r.sent.beans}`);
    $('#target').value = ''; $('#note').value = '';
    await list();
  } catch (e) { toast(e.message); }
}

async function init() {
  const cfg = await api('GET', '/api/gifts/config');
  $('#world').textContent = cfg.configured ? cfg.world : 'KONG_OPERATOR_KEY 없음: 운영자 키로 관리자를 다시 시작하세요';
  $('#product').innerHTML = cfg.products.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  $('#beans').value = cfg.defaultBeans;
  $('#product').onchange = list;
  $('#btn-reload').onclick = list;
  $('#send').onsubmit = (e) => { e.preventDefault(); send(); };
  $('#cands').onclick = (e) => { const u = e.target.closest('[data-uid]')?.dataset.uid; if (u) send(u); };
  $('#list').onclick = async (e) => {
    const id = e.target.closest('[data-cancel]')?.dataset.cancel;
    if (!id || !confirm('이 선물을 취소할까요? (아직 받지 않은 선물만)')) return;
    try { await api('POST', '/api/gifts/cancel', { product: $('#product').value, id }); toast('취소했어요'); await list(); } catch (err) { toast(err.message); }
  };
  await list();
}
init().catch((e) => toast(e.message));
