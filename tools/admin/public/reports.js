// Kong World chat report review (local admin). Talks only to tools/admin/server.mjs (token in the page), which
// forwards to the kong-world Worker's /safety/* operator routes with the operator key. No dependencies.
const TOKEN = document.querySelector('meta[name="admin-token"]').content;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const REASON = { offensive: '욕설·불쾌한 표현', harassment: '괴롭힘', spam: '스팸', other: '기타' };
const ACTION = { sanction: '제재', warn: '경고', dismiss: '문제없음' };
const VERIFY = { match: ['서버 기록과 일치', 'ok'], mismatch: ['서버 기록과 다름', 'bad'], missing: ['서버 기록 없음 (24시간 지남)', 'muted'],
  other_world: ['다른 월드에서 보낸 신고', 'muted'], no_mid: ['메시지 번호 없음', 'muted'], none: ['플레이어 신고 (메시지 없음)', 'muted'] };
const PRODUCT = (scope) => (scope === 'global' ? '힐링보카' : scope === 'com.kongvillain.openkorean' ? 'TOPIK' : scope);
const S = { status: 'open', scopes: [], sel: null, detail: null, logs: {} };

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'X-Admin-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ ok: false, errors: [`HTTP ${res.status}`] }));
  if (!res.ok) throw new Error((data.errors || [`HTTP ${res.status}`]).join('\n'));
  return data;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 4000);
}
const kst = (ms) => (ms ? new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '');
const ago = (ms) => { const h = (Date.now() - ms) / 3600e3; return h < 1 ? `${Math.max(1, Math.round(h * 60))}분 전` : `${Math.floor(h)}시간 전`; };
const restrictText = (r) => (!r ? '제한 없음' : r.reason_code === 'review' ? '검토 전 임시 제한 (이모지만)' :
  r.until === null ? '영구 제한 (이모지만)' : `${kst(r.until * 1000)} KST까지 제한 (이모지만)`);
const sanctionText = (s) => (!s ? '' : s.label === 'warning' ? '경고' : s.label === 'permanent' ? '영구 제한' : `${s.label.replace(' days', '')}일 제한`);

async function load() {
  const cfg = await api('GET', '/api/reports/config');
  $('#world').textContent = `kong-world: ${cfg.world}` + (cfg.configured ? '' : ' · KONG_OPERATOR_KEY 없음: 관리 서버를 키와 함께 다시 시작하세요');
  if (!cfg.configured) { $('#targets').innerHTML = ''; $('#detail').innerHTML = '<p class="empty">운영 키가 설정되지 않았습니다.</p>'; return; }
  const data = await api('GET', `/api/reports${S.status === 'all' ? '?status=all' : ''}`);
  S.scopes = data.scopes;
  renderTargets();
  if (S.sel) await openTarget(S.sel.scope, S.sel.key);
  else $('#detail').innerHTML = `<p class="empty">${S.scopes.some((s) => s.targets.length) ? '왼쪽에서 신고 대상을 고르세요.' : '열린 신고가 없습니다.'}</p>`;
}

function renderTargets() {
  const html = S.scopes.map((s) => `
    <div class="group">${esc(PRODUCT(s.scope))} <span class="count">${s.targets.reduce((n, t) => n + t.open, 0)}</span></div>
    ${s.targets.map((t) => {
      const late = t.oldest && Date.now() - t.oldest > 20 * 3600e3;
      const sel = S.sel?.scope === s.scope && S.sel?.key === t.key;
      return `<div class="app ${sel ? 'sel' : ''}" data-scope="${esc(s.scope)}" data-key="${esc(t.key)}">
        <span class="dot ${t.interim || t.restrict ? 'off' : t.open ? 'degraded' : ''}"></span>
        <span class="nm"><b>${esc(t.nick || '(이름 없음)')}</b><small>${t.uid ? esc(t.uid) : '구버전 앱 (uid 없음)'} · ${Object.entries(t.reasons).map(([r, n]) => `${esc(REASON[r] ?? r)} ${n}`).join(', ') || '처리됨'}</small></span>
        <span class="count ${late ? 'late' : ''}" title="열린 신고 / 신고자">${t.open}/${t.reporters}${t.oldest ? ' · ' + ago(t.oldest) : ''}</span>
      </div>`;
    }).join('') || '<p class="hint pad">없음</p>'}`).join('');
  $('#targets').innerHTML = html || '<p class="hint pad">없음</p>';
}

async function openTarget(scope, key) {
  S.sel = { scope, key };
  renderTargets();
  try { S.detail = await api('GET', `/api/reports/target?scope=${encodeURIComponent(scope)}&key=${encodeURIComponent(key)}`); }
  catch (e) { $('#detail').innerHTML = `<div class="errors">${esc(e.message)}</div>`; return; }
  renderDetail();
}

function lineHtml(l, cls = '') {
  return `<div class="line ${cls} ${l.own ? 'own' : ''}"><span class="who">${esc(l.nick || '#' + l.id)}${l.own ? ' (신고자)' : ''}</span>
    <span class="txt">${esc(l.text)}</span><span class="when">${l.ts ? kst(l.ts) : l.at ? kst(l.at) : ''}${l.mid ? ' · #' + esc(l.mid) : ''}</span></div>`;
}

function renderDetail() {
  const d = S.detail;
  const open = d.reports.filter((r) => r.status === 'open');
  const reasons = {};
  for (const r of open) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other';
  const canSanction = !!d.uid;
  $('#detail').innerHTML = `
  <div class="card">
    <div class="row"><h2>${esc(d.reports[0]?.target_nick || '(이름 없음)')}</h2><span class="pill">${esc(PRODUCT(d.scope))}</span>
      ${d.uid ? `<code>${esc(d.uid)}</code>` : '<span class="pill bad">구버전 앱: uid 없음, 제재·경고 불가</span>'}</div>
    <div class="facts">
      <div><small>현재</small><b>${esc(restrictText(d.restrict))}</b></div>
      <div><small>제재 단계</small><b>${d.step} → 지금 ${d.eff}${d.last_at ? ` <span class="hint">(마지막 제재 ${kst(d.last_at)}, 30일마다 한 단계 내려감)</span>` : ''}</b></div>
      <div><small>신고</small><b>열린 ${open.length}건 · 전체 ${d.reports.length}건 · 신고자 ${new Set(open.map((r) => r.reporter).filter(Boolean)).size}명</b></div>
    </div>
  </div>
  <div class="card decide">
    <h3>결정 (열린 신고 ${open.length}건)</h3>
    ${open.length ? `
    <div class="row">
      <label class="inline">사유 <select id="reason">${Object.entries(REASON).map(([k, v]) => `<option value="${k}" ${k === top ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <input id="note" placeholder="메모 (선택, 결정 기록에 남음)">
    </div>
    <div class="row">
      <button class="danger" data-act="sanction" ${canSanction ? '' : 'disabled'}>제재 → ${esc(sanctionText(d.sanction))}${d.sanction ? ` (${d.sanction.step}단계)` : ''}</button>
      <button data-act="warn" ${canSanction ? '' : 'disabled'}>경고 (단계 그대로)</button>
      <button class="primary" data-act="dismiss">문제없음${d.interim ? ' (임시 제한 해제)' : ''}</button>
    </div>
    <p class="hint">제재 단계: 경고 → 1일 → 3일 → 7일 → 30일 → 영구. 결정은 열린 신고 전체에 적용되고, 접속 중이면 바로 전달됩니다.</p>` : '<p class="hint">열린 신고가 없습니다.</p>'}
  </div>
  <h3>신고 (${d.reports.length})</h3>
  ${d.reports.map((r) => {
    const [vtext, vcls] = VERIFY[r.verify?.state] ?? [r.verify?.state ?? '', 'muted'];
    const log = S.logs[r.id];
    return `<div class="card report ${r.status === 'open' ? '' : 'closed'}">
      <div class="row"><b>${esc(REASON[r.reason] ?? r.reason)}</b><span class="pill">${r.status === 'open' ? '열림' : esc(ACTION[r.status] ?? r.status)}</span>
        <span class="hint">${kst(r.created)} KST · ${esc(r.world)} · 마을 ${r.stage} · 신고자 ${r.reporter ? esc(r.reporter.slice(0, 8)) : '(식별 안 됨)'}</span></div>
      ${r.msg ? `<div class="lines">${(r.context || []).map((l) => lineHtml(l, 'ctx')).join('')}${lineHtml(r.msg, 'hit')}</div>` :
        r.context?.length ? `<div class="lines">${r.context.map((l) => lineHtml(l, 'ctx')).join('')}</div>` : '<p class="hint">메시지 없이 플레이어를 신고함</p>'}
      <div class="row"><span class="pill ${vcls}">${esc(vtext)}</span>${r.verify?.text && r.verify.text !== r.msg?.text ? `<span class="hint">서버가 받은 원문: ${esc(r.verify.text)}</span>` : ''}
        ${/^(public|private):/.test(r.world) ? `<button class="small ghost" data-log="${r.id}">서버 기록 보기 (24시간)</button>` : ''}</div>
      ${log ? `<div class="lines log">${log.length ? log.map((l) => lineHtml({ ...l, nick: (l.nick || '#' + l.id) + (l.uid === d.uid ? ' ◀' : '') }, l.uid === d.uid ? 'hit' : '')).join('') : '<p class="hint">24시간 기록에 남은 줄이 없습니다.</p>'}</div>` : ''}
    </div>`;
  }).join('')}
  <h3>결정 기록 (${d.decisions.length})</h3>
  ${d.decisions.length ? `<table class="hist"><tr><th>시각 (KST)</th><th>결정</th><th>단계</th><th>내용</th><th>사유</th><th>메모</th></tr>
    ${d.decisions.map((x) => `<tr><td>${kst(x.at)}</td><td>${esc(ACTION[x.action] ?? x.action)}</td><td>${x.step ?? ''}</td>
      <td>${x.action === 'sanction' ? esc(sanctionText({ label: x.sanction })) : ''}</td><td>${esc(REASON[x.reason_code] ?? x.reason_code)}</td><td>${esc(x.note ?? '')}</td></tr>`).join('')}</table>` : '<p class="hint">없음</p>'}`;
}

async function decide(action) {
  const d = S.detail;
  const what = action === 'sanction' ? `제재: ${sanctionText(d.sanction)}` : ACTION[action];
  if (!confirm(`${d.reports[0]?.target_nick || '이 플레이어'}: ${what}\n열린 신고 ${d.reports.filter((r) => r.status === 'open').length}건에 적용합니다.`)) return;
  try {
    const out = await api('POST', '/api/reports/decide', { scope: d.scope, key: d.key, action, reason_code: $('#reason')?.value, note: $('#note')?.value });
    toast(`${ACTION[action]} 기록됨 (#${out.decision.id})${out.delivered ? ` · 접속 중인 기기 ${out.delivered}대에 전달` : ''}`);
    await load();
  } catch (e) { toast(e.message); }
}

async function showLog(id) {
  const d = S.detail;
  const r = d.reports.find((x) => x.id === id);
  const around = r.msg?.ts || r.created;
  try {
    const out = await api('GET', `/api/reports/log?scope=${encodeURIComponent(d.scope)}&world=${encodeURIComponent(r.world)}&around=${around}&stage=${r.stage}${d.uid ? '&uid=' + d.uid : ''}`);
    S.logs[id] = out.lines;
    if (!out.room) toast('그 월드가 더 이상 없습니다');
  } catch (e) { toast(e.message); return; }
  renderDetail();
}

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-key],[data-act],[data-log],#btn-reload,#btn-status');
  if (!t) return;
  if (t.dataset.key) openTarget(t.dataset.scope, t.dataset.key);
  else if (t.dataset.act) decide(t.dataset.act);
  else if (t.dataset.log) showLog(Number(t.dataset.log));
  else if (t.id === 'btn-reload') load().catch((e) => toast(e.message));
  else if (t.id === 'btn-status') { S.status = S.status === 'open' ? 'all' : 'open'; t.textContent = S.status === 'open' ? '처리된 신고도 보기' : '열린 신고만 보기'; load().catch((e) => toast(e.message)); }
});
load().catch((e) => { $('#detail').innerHTML = `<div class="errors">${esc(e.message)}</div>`; });
