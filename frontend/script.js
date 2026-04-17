// API base URL — set window.GATE_API_URL in index.html before this script loads
const API = (window.GATE_API_URL || '').replace(/\/$/, '') || 'http://127.0.0.1:5000';

// ──────────────────────────────────────────────
// ADMIN AUTH
// ──────────────────────────────────────────────
let adminToken = sessionStorage.getItem('gate_admin_token') || null;

function isLoggedIn() { return !!adminToken; }

async function adminLogin() {
  const username = document.getElementById('loginUser').value.trim();
  const password = document.getElementById('loginPass').value;
  const errEl    = document.getElementById('loginError');
  errEl.textContent = '';

  if (!username || !password) { errEl.textContent = 'Enter username and password.'; return; }

  try {
    const res  = await fetch(API + '/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) { errEl.textContent = data.error || 'Login failed.'; return; }

    adminToken = data.token;
    sessionStorage.setItem('gate_admin_token', adminToken);
    document.getElementById('loginOverlay').style.display = 'none';
    loadStats(); loadStudents(); loadLogs();
  } catch(e) {
    errEl.textContent = 'Cannot reach backend.';
  }
}

async function adminLogout() {
  try { await authFetch('/admin/logout', { method: 'POST' }); } catch(e) {}
  adminToken = null;
  sessionStorage.removeItem('gate_admin_token');
  document.getElementById('loginOverlay').style.display = 'flex';
  document.getElementById('loginPass').value = '';
}

// Wrapper: attach auth token and handle 401 globally
async function authFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  const res = await fetch(API + path, { ...options, headers });
  if (res.status === 401) {
    adminToken = null;
    sessionStorage.removeItem('gate_admin_token');
    document.getElementById('loginOverlay').style.display = 'flex';
    throw new Error('Session expired — please log in again.');
  }
  return res;
}

// Allow pressing Enter in login form
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('loginPass')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') adminLogin();
  });

  // Auto-show admin panel if token already in session
  if (!isLoggedIn()) {
    document.getElementById('loginOverlay').style.display = 'flex';
  }
});

// ──────────────────────────────────────────────
// PAGE NAVIGATION
// ──────────────────────────────────────────────
function showPage(id) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  document.getElementById('page-' + id).classList.add('active');
  event.target.classList.add('active');
  if (id === 'admin') {
    if (!isLoggedIn()) {
      document.getElementById('loginOverlay').style.display = 'flex';
      return;
    }
    loadStats(); loadStudents(); loadLogs();
  }
}

function showAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.admin-section').forEach(s => s.classList.remove('active'));
  document.getElementById('sec-' + tab).classList.add('active');
  event.target.classList.add('active');
  if (tab === 'logs') loadLogs();
}

// ──────────────────────────────────────────────
// CAMERA / QR SCANNING
// ──────────────────────────────────────────────
let html5QrCode = null;
let cameraRunning = false;
const GATE = 'MAIN';

async function toggleCamera() {
  const btn = document.getElementById('cameraBtn');
  const dot = document.getElementById('camDot');

  if (!cameraRunning) {
    if (!html5QrCode) html5QrCode = new Html5Qrcode("reader");
    try {
      await html5QrCode.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 260, height: 260 } },
        (decodedText) => {
          document.getElementById('studentInput').value = decodedText;
          verifyStudent();
        },
        () => {}
      );
      cameraRunning = true;
      btn.innerHTML = '<span>⏹</span> Stop Camera';
      btn.style.background = 'rgba(255,59,92,0.15)';
      btn.style.borderColor = 'rgba(255,59,92,0.4)';
      dot.classList.add('live');
    } catch (e) {
      showToast('Camera not available: ' + e.message, 'error');
    }
  } else {
    await html5QrCode.stop();
    cameraRunning = false;
    btn.innerHTML = '<span>📷</span> Start Camera';
    btn.style.background = '';
    btn.style.borderColor = '';
    dot.classList.remove('live');
  }
}

// ──────────────────────────────────────────────
// VERIFY STUDENT  (public — no token needed)
// ──────────────────────────────────────────────
const recentScans = [];

async function verifyStudent() {
  const input = document.getElementById('studentInput');
  const studentNumber = input.value.trim();
  if (!studentNumber) return;

  const card = document.getElementById('resultCard');
  card.className = 'result-card idle';
  card.innerHTML = `<div style="font-size:2rem">⏳</div><div style="margin-top:12px;color:var(--muted)">Verifying…</div>`;

  try {
    const res = await fetch(API + '/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_number: studentNumber, gate: GATE })
    });
    const data = await res.json();
    renderResult(data);
    addRecentScan(studentNumber, data);
    input.value = '';
    playSound(data.status === 'GRANTED');
  } catch (e) {
    card.className = 'result-card denied';
    card.innerHTML = `
      <div class="result-badge">Error</div>
      <div class="result-icon">⚠️</div>
      <div class="result-name">Connection Failed</div>
      <div class="result-message">Cannot reach backend — is it running?</div>
    `;
  }
}

function renderResult(data) {
  const card = document.getElementById('resultCard');
  const isGranted = data.status === 'GRANTED';
  card.className = `result-card ${isGranted ? 'granted' : 'denied'}`;
  if (isGranted) {
    card.innerHTML = `
      <div class="result-badge">✓ Access Granted</div>
      <div class="result-icon">✅</div>
      <div class="result-name">${esc(data.name)}</div>
      <div class="result-course">${esc(data.course)}</div>
      <div class="result-id">${esc(data.student_number)}</div>
      ${data.year_level ? `<div class="result-year">${esc(data.year_level)}</div>` : ''}
      <div class="result-message">${esc(data.message)}</div>
    `;
  } else {
    card.innerHTML = `
      <div class="result-badge">✗ Access Denied</div>
      <div class="result-icon">🚫</div>
      ${data.name ? `<div class="result-name">${esc(data.name)}</div>
      <div class="result-course">${esc(data.course)}</div>` : ''}
      <div class="result-message">${esc(data.message)}</div>
    `;
  }
}

function addRecentScan(id, data) {
  const time = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  recentScans.unshift({ id, name: data.name || id, isGranted: data.status === 'GRANTED', time });
  if (recentScans.length > 20) recentScans.pop();
  renderRecentScans();
}

function renderRecentScans() {
  const list = document.getElementById('recentList');
  document.getElementById('scanCount').textContent = `${recentScans.length} today`;
  if (!recentScans.length) {
    list.innerHTML = `<div style="padding:24px;text-align:center;color:var(--muted);font-size:0.85rem">No scans yet</div>`;
    return;
  }
  list.innerHTML = recentScans.map(s => `
    <div class="recent-item">
      <div class="recent-dot ${s.isGranted ? 'granted' : 'denied'}"></div>
      <div class="recent-name">${esc(s.name)}</div>
      <div class="recent-id">${esc(s.id)}</div>
      <span class="recent-badge ${s.isGranted ? 'granted' : 'denied'}">${s.isGranted ? 'IN' : 'DENY'}</span>
      <div class="recent-time">${s.time}</div>
    </div>
  `).join('');
}

// ──────────────────────────────────────────────
// SOUNDS
// ──────────────────────────────────────────────
const AudioCtx = window.AudioContext || window.webkitAudioContext;
function playSound(granted) {
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    if (granted) {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1108, ctx.currentTime + 0.1);
    } else {
      osc.frequency.setValueAtTime(330, ctx.currentTime);
      osc.frequency.setValueAtTime(220, ctx.currentTime + 0.1);
    }
    osc.start(); osc.stop(ctx.currentTime + 0.6);
  } catch(e) {}
}

// ──────────────────────────────────────────────
// ADMIN — STATS
// ──────────────────────────────────────────────
async function loadStats() {
  try {
    const res = await authFetch('/admin/stats');
    const d = await res.json();
    document.getElementById('statTotal').textContent     = d.total_students;
    document.getElementById('statActive').textContent    = d.active_students;
    document.getElementById('statSuspended').textContent = d.suspended;
    document.getElementById('statExpired').textContent   = d.expired;
    document.getElementById('statToday').textContent     = d.today_scans;
    document.getElementById('statGranted').textContent   = d.today_granted;
  } catch(e) { showToast(e.message, 'error'); }
}

// ──────────────────────────────────────────────
// ADMIN — STUDENTS
// ──────────────────────────────────────────────
let allStudents = [];

async function loadStudents() {
  try {
    const res = await authFetch('/admin/students');
    allStudents = await res.json();
    renderStudents(allStudents);
  } catch(e) {
    document.getElementById('studentsTable').innerHTML =
      `<tr><td colspan="6" style="text-align:center;color:var(--red);padding:24px">${esc(e.message)}</td></tr>`;
  }
}

function renderStudents(list) {
  const tbody = document.getElementById('studentsTable');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:32px">No students found</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map(s => `
    <tr>
      <td><span style="font-family:'DM Mono',monospace;color:var(--accent);font-size:0.85rem">${esc(s.student_number)}</span></td>
      <td style="font-weight:500">${esc(s.full_name)}</td>
      <td style="color:var(--muted)">${esc(s.course)}</td>
      <td style="color:var(--muted)">${esc(s.year_level)}</td>
      <td><span class="status-badge ${s.status}">${s.status}</span></td>
      <td>
        <div class="action-btns">
          <button class="btn btn-secondary btn-sm" onclick="editStudent('${esc(s.student_number)}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteStudent('${esc(s.student_number)}')">Del</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function filterStudents(search) {
  const status = document.getElementById('stuStatus').value;
  const q = (search || '').toLowerCase();
  renderStudents(allStudents.filter(s =>
    (!q || s.full_name.toLowerCase().includes(q) || s.student_number.toLowerCase().includes(q) || s.course.toLowerCase().includes(q)) &&
    (!status || s.status === status)
  ));
}

// ──────────────────────────────────────────────
// MODAL
// ──────────────────────────────────────────────
let editingId = null;

function openModal(student = null) {
  editingId = student ? student.student_number : null;
  document.getElementById('modalTitle').textContent        = student ? 'Edit Student' : 'Add Student';
  document.getElementById('fStudentNum').value             = student ? student.student_number : '';
  document.getElementById('fStudentNum').disabled          = !!student;
  document.getElementById('fFullName').value               = student ? student.full_name : '';
  document.getElementById('fCourse').value                 = student ? student.course : '';
  document.getElementById('fYear').value                   = student ? student.year_level : '1st Year';
  document.getElementById('fStatus').value                 = student ? student.status : 'active';
  document.getElementById('modalOverlay').classList.add('open');
}

function closeModal() { document.getElementById('modalOverlay').classList.remove('open'); }
function closeModalOutside(e) { if (e.target === document.getElementById('modalOverlay')) closeModal(); }

async function saveStudent() {
  const body = {
    student_number: document.getElementById('fStudentNum').value.trim(),
    full_name:      document.getElementById('fFullName').value.trim(),
    course:         document.getElementById('fCourse').value.trim(),
    year_level:     document.getElementById('fYear').value,
    status:         document.getElementById('fStatus').value
  };
  if (!body.student_number || !body.full_name || !body.course) {
    showToast('Please fill all required fields', 'error'); return;
  }
  try {
    const path    = editingId ? '/admin/students/' + editingId : '/admin/students';
    const method  = editingId ? 'PUT' : 'POST';
    const res     = await authFetch(path, { method, body: JSON.stringify(body) });
    const d       = await res.json();
    if (d.error) { showToast(d.error, 'error'); return; }
    showToast(editingId ? 'Student updated!' : 'Student added!', 'success');
    closeModal(); loadStudents(); loadStats();
  } catch(e) { showToast(e.message, 'error'); }
}

function editStudent(sn) {
  const s = allStudents.find(x => x.student_number === sn);
  if (s) openModal(s);
}

async function deleteStudent(sn) {
  if (!confirm(`Delete student ${sn}? This cannot be undone.`)) return;
  try {
    await authFetch('/admin/students/' + sn, { method: 'DELETE' });
    showToast('Student deleted', 'success');
    loadStudents(); loadStats();
  } catch(e) { showToast(e.message, 'error'); }
}

// ──────────────────────────────────────────────
// LOGS
// ──────────────────────────────────────────────
async function loadLogs() {
  const date = document.getElementById('logDate').value;
  const gate = document.getElementById('logGate').value;
  let path = '/admin/logs?limit=200';
  if (date) path += '&date=' + date;
  if (gate) path += '&gate=' + gate;
  try {
    const res  = await authFetch(path);
    const logs = await res.json();
    renderLogs(logs);
  } catch(e) {
    document.getElementById('logsTable').innerHTML =
      `<tr><td colspan="5" style="text-align:center;color:var(--red);padding:24px">${esc(e.message)}</td></tr>`;
  }
}

function renderLogs(logs) {
  const tbody = document.getElementById('logsTable');
  if (!logs.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:32px">No logs found</td></tr>`;
    return;
  }
  tbody.innerHTML = logs.map(l => {
    const ts      = new Date(l.timestamp + 'Z');
    const timeStr = ts.toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
    return `
      <tr>
        <td style="font-family:'DM Mono',monospace;font-size:0.8rem;color:var(--muted)">${timeStr}</td>
        <td style="font-family:'DM Mono',monospace;color:var(--accent);font-size:0.85rem">${esc(l.student_number)}</td>
        <td style="color:var(--muted)">${esc(l.gate)}</td>
        <td><span class="recent-badge ${l.result.toLowerCase()}">${l.result}</span></td>
        <td style="color:var(--muted)">${esc(l.message)}</td>
      </tr>
    `;
  }).join('');
}

function clearLogFilters() {
  document.getElementById('logDate').value = '';
  document.getElementById('logGate').value = '';
  loadLogs();
}

// ──────────────────────────────────────────────
// QR GENERATOR
// ──────────────────────────────────────────────
function generateQR() {
  const id = document.getElementById('qrStudentId').value.trim().toUpperCase();
  if (!id) { showToast('Enter a student ID', 'error'); return; }

  const student = allStudents.find(s => s.student_number === id);
  document.getElementById('qrPreview').style.display = 'flex';

  const canvas = document.getElementById('qrCanvas');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);

  const container = document.createElement('div');
  new QRCode(container, {
    text: id, width: 160, height: 160,
    colorDark: '#000000', colorLight: '#ffffff',
    correctLevel: QRCode.CorrectLevel.H
  });

  setTimeout(() => {
    const img = container.querySelector('img') || container.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = 160; canvas.height = 160;
    if (img.tagName === 'IMG') {
      const i = new Image(); i.onload = () => ctx.drawImage(i, 0, 0, 160, 160); i.src = img.src;
    } else {
      ctx.drawImage(img, 0, 0, 160, 160);
    }
  }, 100);

  document.getElementById('qrStudentName').textContent   = student ? student.full_name : id;
  document.getElementById('qrStudentCourse').textContent = student ? student.course : 'Unknown';
}

function downloadQR() {
  const canvas = document.getElementById('qrCanvas');
  const id     = document.getElementById('qrStudentId').value.trim().toUpperCase();
  const link   = document.createElement('a');
  link.download = `QR_${id}.png`;
  link.href     = canvas.toDataURL();
  link.click();
}

// ──────────────────────────────────────────────
// TOAST
// ──────────────────────────────────────────────
function showToast(msg, type = 'success') {
  const c = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span>${type === 'success' ? '✓' : '✗'}</span> ${esc(msg)}`;
  c.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ──────────────────────────────────────────────
// UTILS
// ──────────────────────────────────────────────
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
