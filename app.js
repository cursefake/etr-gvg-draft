'use strict';
/* ETR GvG draft practice: defense builder + attack draft, no server. */

const CH = {}; CHARS.forEach(([slug, name, rarity, element]) => CH[slug] = { slug, name, rarity, element });
const SH = {}; SHELLS.forEach(([slug, name, rarity, cls]) => SH[slug] = { slug, name, rarity, cls });
const EUC = ['Reason', 'Odd', 'Hollow', 'Disorder', 'Constant'];
const EL_TH = { Reason: 'แดง', Odd: 'น้ำเงิน', Hollow: 'เขียว', Disorder: 'มืด', Constant: 'แสง' };
const EL_COLOR = { Reason: '#e0524f', Odd: '#4a8df0', Hollow: '#4bc27a', Disorder: '#a45ad8', Constant: '#e8c04a' };
const ELS = ['Reason', 'Odd', 'Hollow', 'Disorder', 'Constant'];
const CLS_TH = { Striker: 'Striker', Survivor: 'Survivor', Supporter: 'Supporter', Healer: 'Healer' };
const KEY = 'etrGvG';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cImg = slug => `img/c/${slug}.webp`;
const sImg = slug => `img/s/${slug}.webp`;
const eImg = el => `img/e/${el.toLowerCase()}.webp`;
const app = $('#app');

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ---------- link encoding (light obfuscation, not security) ---------- */
const XK = [101, 116, 114, 103, 118, 103];
function encode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  bytes.forEach((b, i) => bin += String.fromCharCode(b ^ XK[i % XK.length]));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c, i) => c.charCodeAt(0) ^ XK[i % XK.length]);
  return JSON.parse(new TextDecoder().decode(bytes));
}

/* ---------- compact link (#b=): binary, ~45 chars for 5 houses ----------
   byte0 = version (2), byte1 = flags (bit0: 5 houses, bit1: shadow, bit2: EUC),
   then per house 3 char ids + 3 shell ids (0 = none, else id+1), then the defender name as UTF-8. */
function b64u(bytes) { let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b)); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64u(str) { const b64 = str.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b64 + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0)); }
function xor(bytes) { return bytes.map((b, i) => b ^ XK[i % XK.length]); }
function encodeShort(p) {
  const out = [2, (p.n === 5 ? 1 : 0) | (p.sh ? 2 : 0) | (p.e ? 4 : 0)];
  p.h.forEach(r => {
    r.slice(0, 3).forEach(c => out.push(CHAR_IDS.indexOf(c)));
    r.slice(3).forEach(s => out.push(s ? SHELL_IDS.indexOf(s) + 1 : 0));
  });
  new TextEncoder().encode(p.d || '').forEach(b => out.push(b));
  if (out.some(v => v < 0 || v > 255)) throw new Error('id out of range');
  return b64u(xor(Uint8Array.from(out)));
}
function decodeShort(str) {
  const by = xor(unb64u(str));
  if (by[0] !== 2) throw new Error('bad version');
  const f = by[1], n = f & 1 ? 5 : 4;
  const h = [];
  for (let k = 0; k < n; k++) {
    const o = 2 + k * 6;
    if (o + 6 > by.length) throw new Error('short');
    h.push([...[0, 1, 2].map(i => CHAR_IDS[by[o + i]]), ...[3, 4, 5].map(i => by[o + i] ? SHELL_IDS[by[o + i] - 1] : '')]);
  }
  const d = new TextDecoder().decode(by.slice(2 + n * 6));
  return { v: 2, d, n, sh: f & 2 ? 1 : 0, e: f & 4 ? 1 : 0, h };
}

/* ---------- shared picker state ---------- */
const filt = { q: '', rar: 'SSR', el: null };
let autoShell = true;

function filterBar() {
  const rars = [['ALL', 'ทั้งหมด'], ['SSR', 'SSR'], ['SR', 'SR'], ['R', 'R']];
  return `<div class="filters">
    <input type="text" id="q" placeholder="ค้นหาชื่อตัวละคร..." value="${esc(filt.q)}">
  </div>
  <div class="filters">
    ${rars.map(([k, l]) => `<button type="button" class="chip ${filt.rar === k ? 'on' : ''}" data-rar="${k}">${l}</button>`).join('')}
    <span style="width:6px"></span>
    ${ELS.map(e => `<button type="button" class="chip ${filt.el === e ? 'on' : ''}" data-el="${e}" title="${e}"><img src="${eImg(e)}" alt="">${EL_TH[e]}</button>`).join('')}
  </div>`;
}
function bindFilterBar(root, rerender) {
  const q = $('#q', root);
  q.addEventListener('input', () => { filt.q = q.value; rerender(); });
  root.querySelectorAll('[data-rar]').forEach(b => b.addEventListener('click', () => { filt.rar = b.dataset.rar; rerenderPicker(); }));
  root.querySelectorAll('[data-el]').forEach(b => b.addEventListener('click', () => { filt.el = filt.el === b.dataset.el ? null : b.dataset.el; rerenderPicker(); }));
}
function visibleChars() {
  const q = filt.q.trim().toLowerCase();
  return CHARS.map(c => CH[c[0]]).filter(c =>
    (filt.rar === 'ALL' || c.rarity === filt.rar) &&
    (!filt.el || c.element === filt.el) &&
    (!q || c.name.toLowerCase().includes(q)));
}
/* status(slug) -> {cls:'used'|'banned'|'inHouse'|'', tag} */
function charGrid(status) {
  const list = visibleChars();
  if (!list.length) return '<div class="mute small">ไม่พบตัวละคร</div>';
  return list.map(c => {
    const st = status(c.slug);
    return `<button type="button" class="card ${st.cls}" data-c="${c.slug}" title="${esc(c.name)} · ${c.rarity} · ${EL_TH[c.element]}">
      <img class="portrait" src="${cImg(c.slug)}" alt="" loading="lazy">
      <img class="el" src="${eImg(c.element)}" alt="">
      <span class="rar ${c.rarity}">${c.rarity}</span>
      ${st.tag ? `<span class="tag">${st.tag}</span>` : ''}
      <div class="nm">${esc(c.name)}</div>
    </button>`;
  }).join('');
}
let rerenderPicker = () => {};

/* ---------- shell modal ---------- */
let shellCtx = null; let shellCls = null;
function openShell(current, onPick, onCancel) {
  shellCtx = { current, onPick, onCancel };
  renderShellModal();
  $('#shellModal').classList.remove('hidden');
}
function closeShell(cancel) {
  const ctx = shellCtx; $('#shellModal').classList.add('hidden'); shellCtx = null;
  if (cancel && ctx && ctx.onCancel) ctx.onCancel();
}
function renderShellModal() {
  const classes = ['Striker', 'Survivor', 'Supporter', 'Healer'];
  $('#shellFilters').innerHTML =
    `<button type="button" class="chip ${!shellCls ? 'on' : ''}" data-sc="">ทั้งหมด</button>` +
    classes.map(c => `<button type="button" class="chip ${shellCls === c ? 'on' : ''}" data-sc="${c}">${CLS_TH[c]}</button>`).join('') +
    `<span style="flex:1"></span><button type="button" class="chip" data-sc-none>ไม่ใส่เชล</button>`;
  const rank = { Mythic: 0, Unique: 1, Epic: 2, Rare: 3 };
  const list = SHELLS.map(s => SH[s[0]]).filter(s => !shellCls || s.cls === shellCls)
    .sort((a, b) => rank[a.rarity] - rank[b.rarity] || a.name.localeCompare(b.name));
  $('#shellGrid').innerHTML = list.map(s => `<button type="button" class="shellcard ${shellCtx && shellCtx.current === s.slug ? 'on' : ''}" data-s="${s.slug}">
      <img src="${sImg(s.slug)}" alt=""><div class="nm">${esc(s.name)}</div><div class="cl">${s.rarity} · ${s.cls}</div></button>`).join('');
}
$('#shellClose').addEventListener('click', () => closeShell(true));
$('#shellModal').addEventListener('click', e => {
  if (e.target.id === 'shellModal') return closeShell(true);
  const sc = e.target.closest('[data-sc]');
  if (sc) { shellCls = sc.dataset.sc || null; renderShellModal(); return; }
  if (e.target.closest('[data-sc-none]')) { const ctx = shellCtx; closeShell(); ctx && ctx.onPick(null); return; }
  const b = e.target.closest('[data-s]');
  if (b && shellCtx) { const ctx = shellCtx; closeShell(); ctx.onPick(b.dataset.s); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && shellCtx) closeShell(true); });

/* ---------- slot markup ---------- */
function slotHTML({ slug, shell, selected, h, i, editable, shellMode }) {
  const c = slug && CH[slug];
  let shellPart = '';
  if (shellMode === 'edit') {
    shellPart = `<button type="button" class="shellbtn ${shell ? 'set' : ''}" data-shell="${h}:${i}" ${c ? '' : 'disabled'}>
      ${shell ? `<img src="${sImg(shell)}" alt=""><span>${esc(SH[shell].name)}</span>` : '<span>+ เชล</span>'}</button>`;
  } else if (shellMode === 'show') {
    shellPart = `<div class="shellstatic">${shell ? `<img src="${sImg(shell)}" alt=""><span>${esc(SH[shell].name)}</span>` : '<span>ไม่มีเชล</span>'}</div>`;
  }
  const face = c
    ? `<img class="portrait" src="${cImg(slug)}" alt=""><img class="el" src="${eImg(c.element)}" alt="">${editable ? `<span class="x" data-clear="${h}:${i}" title="เอาออก">✕</span>` : ''}`
    : (editable ? '+' : '');
  const tag = editable ? 'button' : 'div';
  return `<div class="slot">
    <${tag} ${editable ? 'type="button"' : ''} class="face ${c ? 'filled' : ''} ${selected ? 'sel' : ''}" ${editable ? `data-slot="${h}:${i}"` : ''}>${face}</${tag}>
    <div class="nm">${c ? esc(c.name) : ''}</div>
    ${shellPart}
  </div>`;
}
function banBadge(idx) {
  const el = EUC[idx];
  return `<span class="ban"><i style="background:${EL_COLOR[el]}"></i>ห้ามบุกด้วยสี${EL_TH[el]}</span>`;
}

/* =====================================================================
   DEFENSE BUILDER
   ===================================================================== */
function blankDef() {
  return { name: '', n: 5, shadow: false, euc: false, houses: Array.from({ length: 5 }, () => ({ c: [null, null, null], s: [null, null, null] })) };
}
let D = null; let dsel = { h: 0, i: 0 };
function loadDef() {
  try { const x = JSON.parse(localStorage.getItem(KEY + ':def')); if (x && x.houses && x.houses.length === 5) return x; } catch (e) {}
  return blankDef();
}
function saveDef() { localStorage.setItem(KEY + ':def', JSON.stringify(D)); }
function defUsed() {
  const m = {};
  D.houses.slice(0, D.n).forEach((h, hi) => h.c.forEach((c, i) => { if (c) m[c] = { h: hi, i }; }));
  return m;
}
function defComplete() { return D.houses.slice(0, D.n).every(h => h.c.every(Boolean)); }
function nextEmptyDef(fromH, fromI) {
  for (let k = 0; k < D.n * 3; k++) {
    const idx = (fromH * 3 + fromI + k) % (D.n * 3);
    const h = Math.floor(idx / 3), i = idx % 3;
    if (!D.houses[h].c[i]) return { h, i };
  }
  return null;
}

function renderDefense() {
  $('#modeTag').textContent = 'ฝั่งสร้างทีมกันบ้าน'; $('#modeTag').className = 'mode-tag def';
  if (D.n !== 5) D.euc = false;
  if (dsel.h >= D.n) dsel = { h: 0, i: 0 };
  app.innerHTML = `<div class="layout">
    <section class="panel">
      <h2>ตั้งค่าบ้าน</h2>
      <div class="settings">
        <div class="field"><label>ชื่อฝั่งกัน (ไม่บังคับ)</label><input type="text" id="defName" maxlength="40" value="${esc(D.name)}" placeholder="เช่น NooBMaster"></div>
        <div class="field"><label>จำนวนบ้าน</label>
          <div class="seg"><button type="button" data-n="4" class="${D.n === 4 ? 'on' : ''}">4 หลัง</button><button type="button" data-n="5" class="${D.n === 5 ? 'on' : ''}">5 หลัง</button></div></div>
        <label class="toggle ${D.shadow ? 'on' : ''}"><input type="checkbox" id="optShadow" ${D.shadow ? 'checked' : ''}>
          <div>บ้านเงา<div class="desc">ฝั่งบุกเห็นทีละหลัง ต้องดราฟต์เสร็จก่อน</div></div></label>
        <label class="toggle ${D.euc ? 'on' : ''} ${D.n !== 5 ? 'disabled' : ''}" title="${D.n !== 5 ? 'ใช้ได้เฉพาะ 5 หลัง' : ''}"><input type="checkbox" id="optEuc" ${D.euc ? 'checked' : ''} ${D.n !== 5 ? 'disabled' : ''}>
          <div>บ้านทอง EUC<div class="desc">${D.n === 5 ? 'แต่ละหลังห้ามบุกด้วยสีที่กำหนด' : 'ใช้ได้เฉพาะ 5 หลัง'}</div></div></label>
      </div>
      <div class="houses" id="houses"></div>
      <div class="actions">
        <button type="button" class="btn" id="genLink">สร้างลิงก์ให้เพื่อนบุก</button>
        <button type="button" class="btn ghost" id="resetDef">ล้างทั้งหมด</button>
        <span class="mute small" id="defStatus"></span>
      </div>
      <div id="linkArea"></div>
    </section>
    <aside class="panel sticky" id="picker"></aside>
  </div>`;

  $('#defName').addEventListener('input', e => { D.name = e.target.value; saveDef(); $('#linkArea').innerHTML = ''; });
  app.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { D.n = +b.dataset.n; saveDef(); renderDefense(); }));
  $('#optShadow').addEventListener('change', e => { D.shadow = e.target.checked; saveDef(); renderDefense(); });
  $('#optEuc').addEventListener('change', e => { D.euc = e.target.checked && D.n === 5; saveDef(); renderDefense(); });
  $('#resetDef').addEventListener('click', () => {
    if (!D.houses.some(h => h.c.some(Boolean)) || window.confirm('ล้างทีมกันทั้งหมด?')) { D = blankDef(); dsel = { h: 0, i: 0 }; saveDef(); renderDefense(); }
  });
  $('#genLink').addEventListener('click', genLink);
  renderDefHouses();
  renderDefPicker();
}

function renderDefHouses() {
  const box = $('#houses');
  box.innerHTML = D.houses.slice(0, D.n).map((h, hi) => `<div class="house ${dsel.h === hi ? 'active' : ''}">
    <div class="house-head"><div class="house-title">บ้าน ${hi + 1} ${D.euc ? banBadge(hi) : ''}</div></div>
    <div class="house-body"><div class="slots">
      ${h.c.map((c, i) => slotHTML({ slug: c, shell: h.s[i], selected: dsel.h === hi && dsel.i === i, h: hi, i, editable: true, shellMode: 'edit' })).join('')}
    </div></div></div>`).join('');
  box.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', e => {
    if (e.target.closest('[data-clear]')) return;
    const [h, i] = b.dataset.slot.split(':').map(Number); dsel = { h, i }; renderDefHouses(); renderDefPicker();
  }));
  box.querySelectorAll('[data-clear]').forEach(x => x.addEventListener('click', e => {
    e.stopPropagation();
    const [h, i] = x.dataset.clear.split(':').map(Number);
    D.houses[h].c[i] = null; D.houses[h].s[i] = null; dsel = { h, i }; changedDef();
  }));
  box.querySelectorAll('[data-shell]').forEach(b => b.addEventListener('click', () => {
    const [h, i] = b.dataset.shell.split(':').map(Number);
    openShell(D.houses[h].s[i], s => { D.houses[h].s[i] = s; changedDef(); });
  }));
  const filled = D.houses.slice(0, D.n).reduce((a, h) => a + h.c.filter(Boolean).length, 0);
  const shells = D.houses.slice(0, D.n).reduce((a, h) => a + h.s.filter(Boolean).length, 0);
  $('#defStatus').textContent = `ตัวละคร ${filled}/${D.n * 3} · เชล ${shells}/${D.n * 3}`;
  $('#genLink').disabled = !defComplete();
}
function changedDef() { saveDef(); $('#linkArea').innerHTML = ''; renderDefHouses(); renderDefPicker(); }

function renderDefPicker() {
  const p = $('#picker');
  const focus = document.activeElement && document.activeElement.id === 'q';
  const used = defUsed();
  const cur = D.houses[dsel.h].c[dsel.i];
  p.innerHTML = `<h2>เลือกตัวละคร</h2>
    <div class="picker-hint">กำลังวาง: <b>บ้าน ${dsel.h + 1} · ช่อง ${dsel.i + 1}</b>${cur ? ` (แทน ${esc(CH[cur].name)})` : ''}</div>
    ${filterBar()}
    <label class="small mute" style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" id="autoShell" ${autoShell ? 'checked' : ''}> เลือกเชลต่อทันทีหลังวางตัว</label>
    <div class="grid chars" id="cgrid">${charGrid(slug => {
      const u = used[slug];
      if (!u) return { cls: '', tag: '' };
      if (u.h === dsel.h && u.i === dsel.i) return { cls: 'inHouse', tag: '' };
      return { cls: 'used', tag: `บ้าน ${u.h + 1}` };
    })}</div>`;
  rerenderPicker = renderDefPicker;
  bindFilterBar(p, renderDefPicker);
  $('#autoShell').addEventListener('change', e => autoShell = e.target.checked);
  if (focus) { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  p.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => {
    if (b.classList.contains('used')) { toast('ตัวนี้ใช้ไปแล้วในบ้านอื่น'); return; }
    const slug = b.dataset.c; const { h, i } = dsel;
    if (D.houses[h].c[i] !== slug) { D.houses[h].c[i] = slug; D.houses[h].s[i] = null; }
    const after = () => { const nx = nextEmptyDef(h, i); if (nx) dsel = nx; changedDef(); };
    if (autoShell) { saveDef(); renderDefHouses(); openShell(D.houses[h].s[i], s => { D.houses[h].s[i] = s; after(); }, after); }
    else after();
  }));
}

function genLink() {
  if (!defComplete()) return;
  const payload = {
    v: 1, d: D.name.trim().slice(0, 40), n: D.n, sh: D.shadow ? 1 : 0, e: D.euc ? 1 : 0,
    h: D.houses.slice(0, D.n).map(h => [...h.c, ...h.s.map(s => s || '')]),
  };
  const url = location.origin + location.pathname + '#b=' + encodeShort(payload);
  const missing = D.houses.slice(0, D.n).reduce((a, h) => a + h.s.filter(s => !s).length, 0);
  $('#linkArea').innerHTML = `<div class="linkbox"><input type="text" id="linkOut" readonly value="${esc(url)}">
      <button type="button" class="btn gold" id="copyLink">คัดลอก</button>
      <a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener" style="text-decoration:none">ลองบุกเอง</a></div>
    ${missing ? `<div class="notice warn" style="margin-top:10px">ยังไม่ได้ใส่เชล ${missing} ช่อง (ส่งลิงก์ได้ ฝั่งบุกจะเห็นเป็น "ไม่มีเชล")</div>` : ''}`;
  $('#copyLink').addEventListener('click', async () => {
    const v = $('#linkOut').value;
    try { await navigator.clipboard.writeText(v); toast('คัดลอกลิงก์แล้ว'); }
    catch (e) { $('#linkOut').select(); toast('กด Ctrl+C เพื่อคัดลอก'); }
  });
  shortenLink(url);
}

/* Shorten with is.gd; keep the full link if it fails. Results cached per link. */
async function shortenLink(url) {
  const out = $('#linkOut'), btn = $('#copyLink');
  const note = document.createElement('div'); note.className = 'small mute'; note.style.marginTop = '6px';
  $('#linkArea').querySelector('.linkbox').after(note);
  const cacheKey = KEY + ':short:' + url;
  let short = localStorage.getItem(cacheKey);
  if (!short) {
    note.textContent = 'กำลังย่อลิงก์...'; btn.disabled = true;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
      const r = await fetch('https://is.gd/create.php?format=json&url=' + encodeURIComponent(url), { signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json();
      if (j && typeof j.shorturl === 'string' && /^https:\/\/is\.gd\/[A-Za-z0-9_]+$/.test(j.shorturl)) { short = j.shorturl; localStorage.setItem(cacheKey, short); }
    } catch (e) { short = null; }
    btn.disabled = false;
  }
  if (!out.isConnected) return;
  if (short) { out.value = short; note.textContent = 'ย่อลิงก์ด้วย is.gd แล้ว'; }
  else note.textContent = 'ย่อลิงก์ไม่สำเร็จ ใช้ลิงก์เต็มแทนได้เลย';
}

/* =====================================================================
   ATTACK DRAFT
   ===================================================================== */
let P = null; let A = null; let asel = { h: 0, i: 0 }; let attackKey = '';

function validPayload(p) {
  if (!p || ![4, 5].includes(p.n) || !Array.isArray(p.h) || p.h.length !== p.n) return false;
  return p.h.every(r => Array.isArray(r) && r.length === 6 && r.slice(0, 3).every(c => CH[c]) && r.slice(3).every(s => !s || SH[s]));
}
function startAttack(code, short) {
  try { P = short ? decodeShort(code) : decode(code); } catch (e) { P = null; }
  if (!validPayload(P)) { renderBadLink(); return; }
  if (P.n !== 5) P.e = 0;
  attackKey = KEY + ':atk:' + code.slice(0, 80);
  try { A = JSON.parse(localStorage.getItem(attackKey)); } catch (e) { A = null; }
  if (!A || !Array.isArray(A.houses) || A.houses.length !== P.n) A = { name: '', houses: Array.from({ length: P.n }, () => [null, null, null]), cur: 0, done: false };
  asel = { h: P.sh ? Math.min(A.cur, P.n - 1) : 0, i: 0 };
  const nx = nextEmptyAtk(asel.h, 0); if (nx) asel = nx;
  if (A.done) renderResult(); else renderAttack();
}
function saveAtk() { localStorage.setItem(attackKey, JSON.stringify(A)); }
function renderBadLink() {
  $('#modeTag').textContent = 'ลิงก์ไม่ถูกต้อง'; $('#modeTag').className = 'mode-tag';
  app.innerHTML = `<section class="panel"><h2>เปิดลิงก์ไม่ได้</h2><p class="mute">ลิงก์อาจถูกตัดไม่ครบ ลองขอลิงก์ใหม่จากฝั่งกันบ้าน</p>
    <a class="btn" href="${esc(location.pathname)}" style="text-decoration:none">ไปหน้าสร้างทีมกันบ้าน</a></section>`;
}
function editableHouse(h) { return !A.done && (P.sh ? h === A.cur : true); }
function visibleHouse(h) { return !P.sh || h <= A.cur || A.done; }
function atkUsed() {
  const m = {}; A.houses.forEach((h, hi) => h.forEach((c, i) => { if (c) m[c] = { h: hi, i }; })); return m;
}
function bannedEl(h) { return P.e ? EUC[h] : null; }
function nextEmptyAtk(fromH, fromI) {
  const order = P.sh ? [0, 1, 2].map(k => ({ h: fromH, i: (fromI + k) % 3 }))
    : [...Array(P.n * 3).keys()].map(k => { const idx = (fromH * 3 + fromI + k) % (P.n * 3); return { h: Math.floor(idx / 3), i: idx % 3 }; });
  return order.find(({ h, i }) => !A.houses[h][i]) || null;
}
function atkComplete() { return A.houses.every(h => h.every(Boolean)); }

function renderAttack() {
  $('#modeTag').textContent = 'ฝั่งบุก'; $('#modeTag').className = 'mode-tag atk';
  app.innerHTML = `<div class="layout">
    <section class="panel">
      <h2>บุกบ้าน${P.d ? ` ${esc(P.d)}` : ''}</h2>
      <div class="opts">
        <span class="opt">${P.n} หลัง</span>
        <span class="opt ${P.sh ? 'on' : ''}">บ้านเงา: ${P.sh ? 'เปิด' : 'ปิด'}</span>
        <span class="opt ${P.e ? 'on' : ''}">บ้านทอง EUC: ${P.e ? 'เปิด' : 'ปิด'}</span>
      </div>
      <div class="notice">${P.sh
        ? 'บ้านเงา: เลือกตัวบุกให้ครบ 3 ตัวแล้วกด <b>ยืนยันบ้านนี้</b> ถึงจะเห็นบ้านถัดไป ยืนยันแล้วแก้ไม่ได้'
        : 'เลือกตัวบุกบ้านละ 3 ตัว ห้ามใช้ตัวซ้ำข้ามบ้าน แก้ได้จนกว่าจะกดยืนยัน'}${P.e ? ' · บ้านทอง EUC: แต่ละหลังห้ามใช้ตัวสีที่กำหนด' : ''}</div>
      <div class="settings"><div class="field"><label>ชื่อฝั่งบุก (ไม่บังคับ)</label><input type="text" id="atkName" maxlength="40" value="${esc(A.name)}" placeholder="ชื่อของคุณ"></div></div>
      <div class="houses" id="houses"></div>
      <div class="actions">
        ${P.sh ? '' : '<button type="button" class="btn" id="finish">ยืนยันและสร้างรูปผลลัพธ์</button>'}
        <button type="button" class="btn ghost" id="restart">เริ่มบุกใหม่</button>
        <a class="btn ghost" href="${esc(location.pathname)}" style="text-decoration:none">สร้างบ้านของตัวเอง</a>
      </div>
    </section>
    <aside class="panel sticky" id="picker"></aside>
  </div>`;
  $('#atkName').addEventListener('input', e => { A.name = e.target.value; saveAtk(); });
  $('#restart').addEventListener('click', () => {
    if (window.confirm('ล้างตัวบุกทั้งหมดแล้วเริ่มใหม่?')) {
      A = { name: A.name, houses: Array.from({ length: P.n }, () => [null, null, null]), cur: 0, done: false }; asel = { h: 0, i: 0 }; saveAtk(); renderAttack();
    }
  });
  const fin = $('#finish');
  if (fin) fin.addEventListener('click', () => { if (!atkComplete()) return; A.done = true; saveAtk(); renderResult(); });
  renderAtkHouses(); renderAtkPicker();
}

function renderAtkHouses() {
  const box = $('#houses');
  box.innerHTML = P.h.map((row, hi) => {
    const vis = visibleHouse(hi), ed = editableHouse(hi);
    const locked = P.sh && hi < A.cur;
    const head = `<div class="house-head"><div class="house-title">บ้าน ${hi + 1} ${P.e ? banBadge(hi) : ''}</div>
      ${locked ? '<span class="small mute">ยืนยันแล้ว</span>' : ''}
      ${P.sh && hi === A.cur ? `<button type="button" class="btn gold" id="confirmHouse" ${A.houses[hi].every(Boolean) ? '' : 'disabled'}>ยืนยันบ้านนี้</button>` : ''}</div>`;
    if (!vis) return `<div class="house hiddenHouse">${head}<div class="lockbox">🔒 ซ่อนอยู่ จะเปิดเมื่อยืนยันบ้านก่อนหน้า</div></div>`;
    return `<div class="house ${ed && asel.h === hi ? 'active' : ''} ${locked ? 'locked' : ''}">${head}
      <div class="house-body">
        <div class="side"><span class="side-label">ทีมกัน</span><div class="slots">
          ${row.slice(0, 3).map((c, i) => slotHTML({ slug: c, shell: row[3 + i] || null, h: hi, i, editable: false, shellMode: 'show' })).join('')}</div></div>
        <div class="vs">VS</div>
        <div class="side"><span class="side-label">ทีมบุก</span><div class="slots">
          ${A.houses[hi].map((c, i) => slotHTML({ slug: c, selected: ed && asel.h === hi && asel.i === i, h: hi, i, editable: ed, shellMode: 'none' })).join('')}</div></div>
      </div></div>`;
  }).join('');
  box.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', e => {
    if (e.target.closest('[data-clear]')) return;
    const [h, i] = b.dataset.slot.split(':').map(Number); asel = { h, i }; renderAtkHouses(); renderAtkPicker();
  }));
  box.querySelectorAll('[data-clear]').forEach(x => x.addEventListener('click', e => {
    e.stopPropagation(); const [h, i] = x.dataset.clear.split(':').map(Number);
    A.houses[h][i] = null; asel = { h, i }; saveAtk(); renderAtkHouses(); renderAtkPicker();
  }));
  const ch = $('#confirmHouse');
  if (ch) ch.addEventListener('click', () => {
    if (!A.houses[A.cur].every(Boolean)) return;
    A.cur++;
    if (A.cur >= P.n) { A.done = true; saveAtk(); renderResult(); return; }
    asel = { h: A.cur, i: 0 }; saveAtk(); renderAtkHouses(); renderAtkPicker();
    toast(`เปิดบ้าน ${A.cur + 1} แล้ว`);
  });
  const fin = $('#finish'); if (fin) fin.disabled = !atkComplete();
}

function renderAtkPicker() {
  const p = $('#picker');
  const focus = document.activeElement && document.activeElement.id === 'q';
  const used = atkUsed(); const ban = bannedEl(asel.h);
  const cur = A.houses[asel.h][asel.i];
  p.innerHTML = `<h2>เลือกตัวบุก</h2>
    <div class="picker-hint">กำลังเลือก: <b>บ้าน ${asel.h + 1} · ช่อง ${asel.i + 1}</b>${cur ? ` (แทน ${esc(CH[cur].name)})` : ''}${ban ? ` · <span style="color:${EL_COLOR[ban]}">ห้ามสี${EL_TH[ban]}</span>` : ''}</div>
    ${filterBar()}
    <div class="grid chars" id="cgrid">${charGrid(slug => {
      const u = used[slug];
      if (u && u.h === asel.h && u.i === asel.i) return { cls: 'inHouse', tag: '' };
      if (u) return { cls: 'used', tag: `บ้าน ${u.h + 1}` };
      if (ban && CH[slug].element === ban) return { cls: 'banned', tag: 'ห้ามสีนี้' };
      return { cls: '', tag: '' };
    })}</div>`;
  rerenderPicker = renderAtkPicker;
  bindFilterBar(p, renderAtkPicker);
  if (focus) { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  p.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => {
    if (b.classList.contains('used')) { toast('ตัวนี้ใช้บุกบ้านอื่นไปแล้ว'); return; }
    if (b.classList.contains('banned')) { toast(`บ้าน ${asel.h + 1} ห้ามบุกด้วยสี${EL_TH[ban]}`); return; }
    if (!editableHouse(asel.h)) return;
    const { h, i } = asel; A.houses[h][i] = b.dataset.c;
    const nx = nextEmptyAtk(h, i); if (nx) asel = nx;
    saveAtk(); renderAtkHouses(); renderAtkPicker();
  }));
}

/* ---------- result image ---------- */
function loadImg(src) {
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fitText(ctx, t, maxW) {
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
async function drawResult() {
  const F = '"Noto Sans Thai", system-ui, sans-serif';
  try { await document.fonts.load(`800 20px "Noto Sans Thai"`); await document.fonts.load(`400 14px "Noto Sans Thai"`); } catch (e) {}
  const slugs = new Set(); P.h.forEach(r => r.slice(0, 3).forEach(c => slugs.add(c))); A.houses.forEach(r => r.forEach(c => slugs.add(c)));
  const shells = new Set(); P.h.forEach(r => r.slice(3).forEach(s => s && shells.add(s)));
  const imgs = {};
  await Promise.all([
    ...[...slugs].map(async s => imgs['c:' + s] = await loadImg(cImg(s))),
    ...[...shells].map(async s => imgs['s:' + s] = await loadImg(sImg(s))),
    ...ELS.map(async e => imgs['e:' + e] = await loadImg(eImg(e))),
  ]);

  const W = 1200, HEAD = 168, ROW = 214, FOOT = 46;
  const H = HEAD + ROW * P.n + FOOT;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#121722'); g.addColorStop(1, '#0c0f15');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // header
  ctx.fillStyle = '#5aa2ff'; ctx.font = `600 16px ${F}`; ctx.fillText('ETR · GvG DRAFT PRACTICE', 60, 50);
  ctx.fillStyle = '#e8ecf3'; ctx.font = `800 34px ${F}`;
  const dn = P.d || 'ฝั่งกัน', an = (A.name || '').trim() || 'ฝั่งบุก';
  ctx.fillText(fitText(ctx, `${an}  บุก  ${dn}`, W - 120), 60, 96);
  let ox = 60; ctx.font = `600 14px ${F}`;
  const chips = [[`${P.n} หลัง`, false], [`บ้านเงา: ${P.sh ? 'เปิด' : 'ปิด'}`, !!P.sh], [`บ้านทอง EUC: ${P.e ? 'เปิด' : 'ปิด'}`, !!P.e]];
  chips.forEach(([t, on]) => {
    const w = ctx.measureText(t).width + 26;
    rr(ctx, ox, 116, w, 28, 14); ctx.fillStyle = on ? '#2d2714' : '#1e2430'; ctx.fill();
    ctx.strokeStyle = on ? '#e8c04a' : '#2a3242'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = on ? '#e8c04a' : '#aab4c6'; ctx.fillText(t, ox + 13, 135); ox += w + 10;
  });
  const d = new Date(); ctx.fillStyle = '#6f7a8e'; ctx.font = `400 13px ${F}`; ctx.textAlign = 'right';
  ctx.fillText(d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }), W - 60, 135); ctx.textAlign = 'left';

  // column labels
  const PW = 120, PH = 132, GAP = 14;
  const labelX = 60, defX = 230, vsX = defX + PW * 3 + GAP * 2 + 50, atkX = vsX + 50;
  ctx.font = `600 12px ${F}`; ctx.fillStyle = '#8b95a8';
  ctx.fillText('ทีมกัน', defX, HEAD - 6); ctx.fillText('ทีมบุก', atkX, HEAD - 6);

  const portrait = (slug, x, y, shell) => {
    const c = CH[slug], im = imgs['c:' + slug];
    ctx.save(); rr(ctx, x, y, PW, PH, 12); ctx.clip();
    ctx.fillStyle = '#11151d'; ctx.fillRect(x, y, PW, PH);
    if (im) { const sw = im.width, sh = Math.min(im.height, sw * PH / PW); const sy = (im.height - sh) * 0.12; ctx.drawImage(im, 0, sy, sw, sh, x, y, PW, PH); }
    ctx.restore();
    rr(ctx, x, y, PW, PH, 12); ctx.strokeStyle = EL_COLOR[c.element]; ctx.lineWidth = 3; ctx.stroke();
    const ei = imgs['e:' + c.element]; if (ei) ctx.drawImage(ei, x + 6, y + 6, 22, 22);
    if (shell) {
      const si = imgs['s:' + shell];
      ctx.beginPath(); ctx.arc(x + PW - 20, y + PH - 20, 22, 0, Math.PI * 2); ctx.fillStyle = '#0b0e13ee'; ctx.fill();
      ctx.strokeStyle = shell ? '#e8c04a' : '#3a4354'; ctx.lineWidth = 2; ctx.stroke();
      if (si) ctx.drawImage(si, x + PW - 38, y + PH - 38, 36, 36);
      else { ctx.fillStyle = '#6f7a8e'; ctx.font = `600 11px ${F}`; ctx.textAlign = 'center'; ctx.fillText('-', x + PW - 20, y + PH - 16); ctx.textAlign = 'left'; }
    }
    ctx.fillStyle = '#e8ecf3'; ctx.font = `600 13px ${F}`; ctx.textAlign = 'center';
    ctx.fillText(fitText(ctx, c.name, PW), x + PW / 2, y + PH + 18);
    if (shell) { ctx.fillStyle = '#c9b56a'; ctx.font = `400 11px ${F}`; ctx.fillText(fitText(ctx, SH[shell].name, PW), x + PW / 2, y + PH + 33); }
    ctx.textAlign = 'left';
  };

  P.h.forEach((row, hi) => {
    const y = HEAD + hi * ROW + 8;
    rr(ctx, 40, y, W - 80, ROW - 16, 14); ctx.fillStyle = hi % 2 ? '#161b25' : '#181e29'; ctx.fill();
    ctx.strokeStyle = '#252d3b'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#e8ecf3'; ctx.font = `800 24px ${F}`; ctx.fillText(`บ้าน ${hi + 1}`, labelX + 12, y + 48);
    if (P.e) {
      const el = EUC[hi]; ctx.font = `600 13px ${F}`;
      const t = `ห้ามสี${EL_TH[el]}`; const w = ctx.measureText(t).width + 34;
      rr(ctx, labelX + 12, y + 64, w, 26, 13); ctx.fillStyle = '#2b1416'; ctx.fill(); ctx.strokeStyle = '#5b2329'; ctx.stroke();
      ctx.beginPath(); ctx.arc(labelX + 26, y + 77, 6, 0, Math.PI * 2); ctx.fillStyle = EL_COLOR[el]; ctx.fill();
      ctx.fillStyle = '#ffb3b3'; ctx.fillText(t, labelX + 38, y + 82);
    }
    const py = y + 18;
    row.slice(0, 3).forEach((c, i) => portrait(c, defX + i * (PW + GAP), py, row[3 + i] || null));
    ctx.fillStyle = '#5a6478'; ctx.font = `800 26px ${F}`; ctx.textAlign = 'center'; ctx.fillText('VS', vsX, py + PH / 2 + 9); ctx.textAlign = 'left';
    A.houses[hi].forEach((c, i) => portrait(c, atkX + i * (PW + GAP), py));
  });

  ctx.fillStyle = '#5a6478'; ctx.font = `400 12px ${F}`;
  ctx.fillText('ฝึกดราฟต์ภายในกิลด์ · ข้อมูลตัวละครจาก prydwen.gg', 60, H - 18);
  return cv;
}

async function renderResult() {
  $('#modeTag').textContent = 'ผลลัพธ์'; $('#modeTag').className = 'mode-tag atk';
  app.innerHTML = `<section class="panel result"><h2>ดราฟต์เสร็จแล้ว</h2>
    <p class="mute small" id="resStatus">กำลังสร้างรูป...</p>
    <div id="resImg"></div>
    <div class="actions">
      <button type="button" class="btn" id="dl" disabled>ดาวน์โหลดรูป</button>
      <button type="button" class="btn gold" id="cp" disabled>คัดลอกรูป</button>
      <button type="button" class="btn ghost" id="again">บุกใหม่อีกรอบ</button>
      <a class="btn ghost" href="${esc(location.pathname)}" style="text-decoration:none">สร้างบ้านของตัวเอง</a>
    </div></section>`;
  $('#again').addEventListener('click', () => {
    A = { name: A.name, houses: Array.from({ length: P.n }, () => [null, null, null]), cur: 0, done: false }; asel = { h: 0, i: 0 }; saveAtk(); renderAttack();
  });
  const cv = await drawResult();
  const url = cv.toDataURL('image/png');
  const img = new Image(); img.src = url; img.alt = 'ผลลัพธ์ดราฟต์'; $('#resImg').appendChild(img);
  $('#resStatus').textContent = 'คลิกขวาที่รูปเพื่อบันทึก หรือใช้ปุ่มด้านล่าง';
  const dl = $('#dl'), cp = $('#cp'); dl.disabled = false; cp.disabled = false;
  dl.addEventListener('click', () => {
    const a = document.createElement('a'); const t = new Date();
    const pad = n => String(n).padStart(2, '0');
    a.download = `gvg-draft-${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}.png`;
    a.href = url; a.click();
  });
  cp.addEventListener('click', () => {
    cv.toBlob(async b => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('คัดลอกรูปแล้ว วางใน Discord ได้เลย'); }
      catch (e) { toast('เบราว์เซอร์นี้คัดลอกรูปไม่ได้ ใช้ปุ่มดาวน์โหลดแทน'); }
    }, 'image/png');
  });
}

/* ---------- router ---------- */
function route() {
  const m = location.hash.match(/^#([db])=([A-Za-z0-9_-]+)/);
  if (m) startAttack(m[2], m[1] === 'b');
  else { D = loadDef(); renderDefense(); }
}
window.addEventListener('hashchange', route);
route();
