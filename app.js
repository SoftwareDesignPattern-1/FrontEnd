const BASE_URL = 'http://localhost:8080';

let members = [];
let currentRequester = null; // { id, name, role } — role은 API 반환 한국어 그대로
let currentSession = null;   // { startTime: Date, attendanceCutoffMin, lateCutoffMin, latePenalty, absentPenalty }
let sessionInterval = null;

function isLeader() {
  return currentRequester?.role === '스터디장';
}

// ── 세션 경과에 따른 자동 출결 상태 ────────────────────────────────

function getAutoStatus() {
  if (!currentSession) return null;
  const elapsed = (Date.now() - currentSession.startTime) / 60000;
  if (elapsed <= currentSession.attendanceCutoffMin) return 'PRESENT';
  if (elapsed <= currentSession.lateCutoffMin) return 'LATE';
  return 'ABSENT';
}

function calcSessionPhase() {
  if (!currentSession) return null;
  const elapsed = (Date.now() - currentSession.startTime) / 60000;
  if (elapsed <= currentSession.attendanceCutoffMin) {
    const rem = Math.ceil(currentSession.attendanceCutoffMin - elapsed);
    return { label: '출석 가능', cls: 'phase-present', bannerCls: 'banner-present',
             remaining: `${rem}분 후 지각으로 전환`, autoStatus: 'PRESENT' };
  }
  if (elapsed <= currentSession.lateCutoffMin) {
    const rem = Math.ceil(currentSession.lateCutoffMin - elapsed);
    return { label: '지각 처리 중', cls: 'phase-late', bannerCls: 'banner-late',
             remaining: `${rem}분 후 결석으로 전환`, autoStatus: 'LATE' };
  }
  return { label: '결석 처리 중', cls: 'phase-absent', bannerCls: 'banner-absent',
           remaining: '출결 마감', autoStatus: 'ABSENT' };
}

// ── Toast ──────────────────────────────────────────────────────────

let _toastTimer = null;
function showToast(msg, type = 'info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast toast-${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.className = 'toast hidden'; }, 3500);
}

// ── API ────────────────────────────────────────────────────────────

async function apiFetch(path, method = 'GET') {
  const res = await fetch(BASE_URL + path, { method });
  let body = {};
  try { body = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(body.error || `오류 (HTTP ${res.status})`);
  return body;
}

async function apiLoadMembers() { return apiFetch('/api/members'); }

async function apiAddMember(name, role) {
  const p = new URLSearchParams({ requesterId: currentRequester.id, name, role });
  return apiFetch(`/api/members?${p}`, 'POST');
}

async function apiGetAttendance(memberId) {
  const p = new URLSearchParams({ requesterId: currentRequester.id, memberId });
  return apiFetch(`/api/attendance?${p}`);
}

async function apiCheckAttendance(memberId, date, status) {
  const p = new URLSearchParams({ requesterId: currentRequester.id, memberId, date, status });
  return apiFetch(`/api/attendance?${p}`, 'POST');
}

async function apiGetHistory() {
  const p = new URLSearchParams({ requesterId: currentRequester.id });
  return apiFetch(`/api/history?${p}`);
}

async function apiGetReport() {
  const p = new URLSearchParams({ requesterId: currentRequester.id });
  return apiFetch(`/api/report?${p}`);
}

// POST /api/sessions — 백엔드 구현 필요 (FR-02, FR-05)
async function apiStartSession(config) {
  const p = new URLSearchParams({
    requesterId:        currentRequester.id,
    attendanceCutoffMin: config.attendanceCutoffMin,
    lateCutoffMin:       config.lateCutoffMin,
    latePenalty:         config.latePenalty,
    absentPenalty:       config.absentPenalty,
  });
  return apiFetch(`/api/sessions?${p}`, 'POST');
}

// ── XSS 방어 ───────────────────────────────────────────────────────

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Render: 멤버 테이블 ────────────────────────────────────────────

function statusClass(kor) {
  if (kor === '출석') return 'status-present';
  if (kor === '지각') return 'status-late';
  if (kor === '결석') return 'status-absent';
  return '';
}

function renderMembersTable(list) {
  const wrap = document.getElementById('membersTableWrap');
  if (!list.length) { wrap.innerHTML = '<p class="empty">멤버가 없습니다.</p>'; return; }
  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>ID</th><th>이름</th><th>역할</th></tr></thead>
        <tbody>
          ${list.map(m => `
            <tr>
              <td style="font-family:monospace;color:var(--gray-400);font-size:0.8rem">${esc(m.id)}</td>
              <td><strong>${esc(m.name)}</strong></td>
              <td>
                <span class="status-badge ${m.role === '스터디장' ? 'status-present' : ''}"
                      style="${m.role !== '스터디장' ? 'background:var(--gray-100);color:var(--gray-600)' : ''}">
                  ${esc(m.role)}
                </span>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

// ── Render: 출결 기록 테이블 ──────────────────────────────────────

function renderAttendanceTable(records) {
  const wrap = document.getElementById('attendanceTableWrap');
  if (!records.length) { wrap.innerHTML = '<p class="empty">출결 기록이 없습니다.</p>'; return; }
  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>날짜</th><th>상태</th></tr></thead>
        <tbody>
          ${records.map(r => `
            <tr>
              <td>${esc(r.date)}</td>
              <td><span class="status-badge ${statusClass(r.status)}">${esc(r.status)}</span></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

// ── Render: 변경 이력 ─────────────────────────────────────────────

function renderHistory(items) {
  const wrap = document.getElementById('historyWrap');
  if (!items.length) { wrap.innerHTML = '<p class="empty">변경 이력이 없습니다.</p>'; return; }
  wrap.innerHTML = `<div class="history-list">
    ${items.map(item => `<div class="history-item">${esc(item)}</div>`).join('')}
  </div>`;
}

// ── Render: 벌금 리포트 GUI ───────────────────────────────────────

function parseReportText(text) {
  const members = [];
  let total = 0;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.includes('===')) continue;
    const totalMatch = t.match(/총 벌금 합계:\s*([\d,]+)원/);
    if (totalMatch) { total = parseInt(totalMatch[1].replace(/,/g, '')); continue; }
    const m = t.match(/^(.+?)\s*\|\s*결석 (\d+)회\s*\|\s*지각 (\d+)회\s*\|\s*벌금 ([\d,]+)원/);
    if (m) members.push({
      name: m[1].trim(),
      absent: parseInt(m[2]),
      late:   parseInt(m[3]),
      fine:   parseInt(m[4].replace(/,/g, '')),
    });
  }
  return { members, total };
}

function renderReport(text) {
  const { members, total } = parseReportText(text);
  members.sort((a, b) => b.fine - a.fine);
  const withFine = members.filter(m => m.fine > 0).length;
  const clean    = members.length - withFine;

  document.getElementById('reportWrap').innerHTML = `
    <div class="report-gui">

      <div class="report-stats">
        <div class="stat-card stat-total">
          <div class="stat-value">${total.toLocaleString()}원</div>
          <div class="stat-label">총 벌금 합계</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${withFine}명</div>
          <div class="stat-label">벌금 발생 멤버</div>
        </div>
        <div class="stat-card stat-clean">
          <div class="stat-value">${clean}명</div>
          <div class="stat-label">클린 멤버</div>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>이름</th>
              <th>결석</th>
              <th>지각</th>
              <th style="text-align:right">벌금</th>
            </tr>
          </thead>
          <tbody>
            ${members.map(m => `
              <tr class="${m.fine === 0 ? 'row-clean' : ''}">
                <td><strong>${esc(m.name)}</strong></td>
                <td>${m.absent > 0
                  ? `<span class="count-badge count-absent">${m.absent}회</span>`
                  : `<span class="count-badge count-zero">-</span>`}</td>
                <td>${m.late > 0
                  ? `<span class="count-badge count-late">${m.late}회</span>`
                  : `<span class="count-badge count-zero">-</span>`}</td>
                <td style="text-align:right">
                  <span class="${m.fine > 0 ? 'fine-nonzero' : 'fine-zero'}">
                    ${m.fine > 0 ? m.fine.toLocaleString() + '원' : '없음'}
                  </span>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>

    </div>`;
}

// ── Render: 세션 상태 카드 ────────────────────────────────────────

function renderSessionStatus() {
  const wrap = document.getElementById('sessionStatusWrap');
  if (!currentSession) {
    wrap.innerHTML = '<p class="empty">활성 세션이 없습니다. 세션을 시작하면 멤버들이 출결 체크를 할 수 있습니다.</p>';
    return;
  }
  const phase = calcSessionPhase();
  const startStr = currentSession.startTime.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  wrap.innerHTML = `
    <div class="session-info">
      <div class="session-phase">
        <span class="session-phase-label">현재 상태</span>
        <span class="phase-badge ${phase.cls}">${phase.label}</span>
      </div>
      <div class="session-meta">
        <span>시작: <strong>${startStr}</strong></span>
        <span>출석: <strong>${currentSession.attendanceCutoffMin}분</strong> 이내</span>
        <span>지각: <strong>${currentSession.lateCutoffMin}분</strong> 이내</span>
        <span>지각 벌금: <strong>${currentSession.latePenalty.toLocaleString()}원</strong></span>
        <span>결석 벌금: <strong>${currentSession.absentPenalty.toLocaleString()}원</strong></span>
      </div>
      <span class="session-countdown">
        <span class="countdown-value">${phase.remaining}</span>
      </span>
    </div>`;
  updateSessionPhaseBanner();
}

// ── Session gate & phase banner ────────────────────────────────────

function updateSessionGate() {
  const active = currentSession !== null;
  document.getElementById('checkSessionGate').classList.toggle('hidden', active);
  document.getElementById('checkFormWrap').classList.toggle('hidden', !active);
  if (active) updateSessionPhaseBanner();
}

function updateSessionPhaseBanner() {
  const banner = document.getElementById('sessionPhaseBanner');
  if (!banner || !currentSession) return;
  const phase = calcSessionPhase();
  const statusLabel = { PRESENT: '출석', LATE: '지각', ABSENT: '결석' };

  if (isLeader()) {
    banner.innerHTML = `
      <span class="phase-badge ${phase.cls}">${phase.label}</span>
      <span class="banner-text">${phase.remaining}</span>`;
  } else {
    banner.innerHTML = `
      <span class="phase-badge ${phase.cls}">${phase.label}</span>
      <span class="banner-text">지금 체크인하면 <strong>${statusLabel[phase.autoStatus]}</strong>으로 처리됩니다.</span>
      <span class="banner-sub">${phase.remaining}</span>`;
  }
  banner.className = `session-phase-banner ${phase.bannerCls}`;
}

// ── UI 역할별 가시성 ──────────────────────────────────────────────

function updateLeaderFeatures() {
  const leader = isLeader();

  // LEADER 전용 요소: 완전히 숨김/표시
  document.querySelectorAll('[data-leader-only]').forEach(el => {
    el.classList.toggle('hidden', !leader);
  });

  // MEMBER이거나 미선택 상태에서 LEADER 전용 탭이 활성화되어 있으면 멤버 관리로 이동
  if (!leader) {
    const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;
    if (activeTab === 'history' || activeTab === 'report') {
      document.querySelector('.tab-btn[data-tab="members"]').click();
    }
  }
}

function updateMemberSelects() {
  const leader = isLeader();

  // 출결 조회 대상
  const attSel = document.getElementById('selectAttMember');
  if (leader) {
    attSel.innerHTML = '<option value="">-- 멤버 선택 --</option>' +
      members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  } else if (currentRequester) {
    attSel.innerHTML = `<option value="${currentRequester.id}">${esc(currentRequester.name)}</option>`;
  } else {
    attSel.innerHTML = '<option value="">요청자를 먼저 선택하세요</option>';
  }

  // 출결 체크 대상
  const checkSel = document.getElementById('selectCheckMember');
  if (leader) {
    checkSel.innerHTML = '<option value="">-- 멤버 선택 --</option>' +
      members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    checkSel.disabled = false;
  } else if (currentRequester) {
    checkSel.innerHTML = `<option value="${currentRequester.id}">${esc(currentRequester.name)}</option>`;
    checkSel.disabled = true;
  } else {
    checkSel.innerHTML = '<option value="">요청자를 먼저 선택하세요</option>';
    checkSel.disabled = false;
  }
}

function updateRequesterBadge() {
  const badge = document.getElementById('requesterBadge');
  if (!currentRequester) { badge.className = 'badge hidden'; return; }
  badge.textContent = currentRequester.role;
  badge.className = `badge ${isLeader() ? 'badge-leader' : 'badge-member'}`;
}

function populateRequesterSelect() {
  const sel = document.getElementById('selectRequester');
  const prev = sel.value;
  sel.innerHTML = '<option value="">-- 선택 --</option>' +
    members.map(m => `<option value="${m.id}">${esc(m.name)} (${m.id})</option>`).join('');
  if (prev) sel.value = prev;
}

// ── 세션 타이머 ────────────────────────────────────────────────────

function startSessionTicker() {
  clearInterval(sessionInterval);
  sessionInterval = setInterval(() => {
    renderSessionStatus();
    updateSessionPhaseBanner();
  }, 30000);
}

// ── Modal ──────────────────────────────────────────────────────────

function openSessionModal() {
  document.getElementById('sessionModal').classList.remove('hidden');
  document.getElementById('inputAttCutoff').focus();
}

function closeSessionModal() {
  document.getElementById('sessionModal').classList.add('hidden');
}

function updateFlowPreview() {
  const att  = parseInt(document.getElementById('inputAttCutoff').value)  || 5;
  const late = parseInt(document.getElementById('inputLateCutoff').value) || 30;
  document.getElementById('previewPresent').textContent = `${att}분`;
  document.getElementById('previewLate').textContent    = `${late}분`;
}

// ── 핸들러 ─────────────────────────────────────────────────────────

function handleRequesterChange() {
  const id = document.getElementById('selectRequester').value;
  const found = members.find(m => m.id === id);
  currentRequester = found ? { ...found } : null;
  updateRequesterBadge();
  updateLeaderFeatures();
  updateMemberSelects();
  updateSessionGate();
}

async function handleRefreshMembers() {
  const btn = document.getElementById('btnRefreshMembers');
  btn.disabled = true;
  try {
    const data = await apiLoadMembers();
    members = data;
    renderMembersTable(data);
    populateRequesterSelect();
    updateMemberSelects();
    showToast('멤버 목록이 갱신되었습니다.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleAddMember(e) {
  e.preventDefault();
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
  const name = document.getElementById('newMemberName').value.trim();
  const role = document.getElementById('newMemberRole').value;
  if (!name) { showToast('이름을 입력해주세요.', 'error'); return; }
  try {
    const added = await apiAddMember(name, role);
    showToast(`${added.name} 멤버가 추가되었습니다.`, 'success');
    document.getElementById('newMemberName').value = '';
    await handleRefreshMembers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleLoadAttendance() {
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
  const memberId = document.getElementById('selectAttMember').value;
  if (!memberId) { showToast('조회할 멤버를 선택해주세요.', 'error'); return; }
  const btn = document.getElementById('btnLoadAttendance');
  btn.disabled = true;
  try {
    const records = await apiGetAttendance(memberId);
    renderAttendanceTable(records);
  } catch (err) {
    showToast(err.message, 'error');
    document.getElementById('attendanceTableWrap').innerHTML =
      `<p class="empty" style="color:var(--danger)">${esc(err.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}

async function handleCheckAttendance(e) {
  e.preventDefault();
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
  const memberId = document.getElementById('selectCheckMember').value;
  const date     = document.getElementById('checkDate').value;
  if (!memberId) { showToast('대상 멤버를 선택해주세요.', 'error'); return; }
  if (!date)     { showToast('날짜를 선택해주세요.', 'error'); return; }

  // LEADER: 수동 상태 / MEMBER: 세션 경과 시간으로 자동 판정 (NFR-02)
  const status = isLeader()
    ? document.getElementById('checkStatus').value
    : getAutoStatus();

  if (!status) { showToast('세션이 활성화되지 않았습니다.', 'error'); return; }

  try {
    const result = await apiCheckAttendance(memberId, date, status);
    showToast(`체크인 완료: ${result.status}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleLoadHistory() {
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
  const btn = document.getElementById('btnLoadHistory');
  btn.disabled = true;
  try {
    const items = await apiGetHistory();
    renderHistory(items);
  } catch (err) {
    showToast(err.message, 'error');
    document.getElementById('historyWrap').innerHTML =
      `<p class="empty" style="color:var(--danger)">${esc(err.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}

async function handleLoadReport() {
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
  const btn = document.getElementById('btnLoadReport');
  btn.disabled = true;
  try {
    const data = await apiGetReport();
    renderReport(data.report);
  } catch (err) {
    showToast(err.message, 'error');
    document.getElementById('reportWrap').innerHTML =
      `<p class="empty" style="color:var(--danger)">${esc(err.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}

async function handleStartSession(e) {
  e.preventDefault();
  if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }

  const attendanceCutoffMin = parseInt(document.getElementById('inputAttCutoff').value);
  const lateCutoffMin       = parseInt(document.getElementById('inputLateCutoff').value);
  const latePenalty         = parseInt(document.getElementById('inputLatePenalty').value);
  const absentPenalty       = parseInt(document.getElementById('inputAbsentPenalty').value);

  if (attendanceCutoffMin >= lateCutoffMin) {
    showToast('출석 인정 시간은 지각 인정 시간보다 짧아야 합니다.', 'error');
    return;
  }

  try {
    const result = await apiStartSession({ attendanceCutoffMin, lateCutoffMin, latePenalty, absentPenalty });
    currentSession = {
      startTime: result.startTime ? new Date(result.startTime) : new Date(),
      attendanceCutoffMin,
      lateCutoffMin,
      latePenalty,
      absentPenalty,
    };
    closeSessionModal();
    renderSessionStatus();
    updateSessionGate();
    startSessionTicker();
    showToast('출석 세션이 시작되었습니다.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── 초기화 ─────────────────────────────────────────────────────────

async function init() {
  document.getElementById('checkDate').value = new Date().toISOString().split('T')[0];

  // 탭 전환
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // 이벤트 바인딩
  document.getElementById('selectRequester').addEventListener('change', handleRequesterChange);
  document.getElementById('btnRefreshMembers').addEventListener('click', handleRefreshMembers);
  document.getElementById('formAddMember').addEventListener('submit', handleAddMember);
  document.getElementById('btnLoadAttendance').addEventListener('click', handleLoadAttendance);
  document.getElementById('formCheckAttendance').addEventListener('submit', handleCheckAttendance);
  document.getElementById('btnLoadHistory').addEventListener('click', handleLoadHistory);
  document.getElementById('btnLoadReport').addEventListener('click', handleLoadReport);

  document.getElementById('btnOpenSessionModal').addEventListener('click', () => {
    if (!currentRequester) { showToast('요청자를 선택해주세요.', 'error'); return; }
    openSessionModal();
  });
  document.getElementById('btnCloseModal').addEventListener('click', closeSessionModal);
  document.getElementById('btnCancelSession').addEventListener('click', closeSessionModal);
  document.getElementById('sessionModal').addEventListener('click', e => {
    if (e.target === document.getElementById('sessionModal')) closeSessionModal();
  });
  document.getElementById('formStartSession').addEventListener('submit', handleStartSession);
  document.getElementById('inputAttCutoff').addEventListener('input', updateFlowPreview);
  document.getElementById('inputLateCutoff').addEventListener('input', updateFlowPreview);

  // 초기 상태: leader-only 숨김, 세션 게이트 표시
  updateLeaderFeatures();
  updateSessionGate();

  // 멤버 로드
  try {
    const data = await apiLoadMembers();
    members = data;
    renderMembersTable(data);
    populateRequesterSelect();
    updateMemberSelects();
  } catch (_) {
    document.getElementById('membersTableWrap').innerHTML =
      '<p class="empty" style="color:var(--danger)">서버에 연결할 수 없습니다. 백엔드(localhost:8080)가 실행 중인지 확인하세요.</p>';
  }
}

document.addEventListener('DOMContentLoaded', init);
