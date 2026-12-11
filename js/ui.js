// 공통 UI: 아이콘, 말풍선, 대화상자, 메뉴, 상태줄 메시지
const S = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

export const ICONS = {
  sidebar: S('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M5.5 8h1.5M5.5 11h1.5M5.5 14h1.5"/>'),
  open: S('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v10a2 2 0 0 0 2 2h12.5a2 2 0 0 0 1.9-1.4L21.8 12a1 1 0 0 0-1-1.3H8.2a2 2 0 0 0-1.9 1.4L3.2 19"/>'),
  save: S('<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2z"/><path d="M8 3v5h7V3"/><rect x="7" y="13" width="10" height="6" rx="1"/>'),
  print: S('<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/><path d="M17.5 12h.01"/>'),
  up: S('<path d="M6 15l6-6 6 6"/>'),
  down: S('<path d="M6 9l6 6 6-6"/>'),
  minus: S('<circle cx="11" cy="11" r="7"/><path d="M8 11h6M20 20l-4-4"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  zoomIn: S('<circle cx="11" cy="11" r="7"/><path d="M8 11h6M11 8v6M20 20l-4-4"/>'),
  fitWidth: S('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M7 12h10M7 12l2.5-2.5M7 12l2.5 2.5M17 12l-2.5-2.5M17 12l-2.5 2.5"/>'),
  fitPage: S('<rect x="6" y="3" width="12" height="18" rx="1.5"/><path d="M12 7v10M12 7l-2.2 2.2M12 7l2.2 2.2M12 17l-2.2-2.2M12 17l2.2-2.2"/>'),
  rotL: S('<path d="M4 4v5h5"/><path d="M4.6 9A8 8 0 1 1 6 16.5"/>'),
  rotR: S('<path d="M20 4v5h-5"/><path d="M19.4 9A8 8 0 1 0 18 16.5"/>'),
  caret: S('<path d="M7 10l5 5 5-5"/>', 'stroke-width="2.4"'),
  merge: S('<rect x="3" y="3" width="8" height="10" rx="1"/><rect x="13" y="3" width="8" height="10" rx="1"/><path d="M7 13v3a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-3"/><path d="M12 18v3"/>'),
  extract: S('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6M9 14l3 3 3-3"/>'),
  split: S('<rect x="4" y="3" width="16" height="7" rx="1"/><rect x="4" y="14" width="16" height="7" rx="1"/><path d="M2 12h3M8 12h3M13 12h3M19 12h3" stroke-dasharray="0"/>'),
  search: S('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
  more: S('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  install: S('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  trash: S('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  grip: S('<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>'),
  doc: S('<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/><path d="M8 13h8M8 16.5h8M8 9.5h3"/>', 'stroke-width="1.4"'),
};

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function applyIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.dataset.iconDone) continue;
    const svg = ICONS[el.dataset.icon];
    if (!svg) continue;
    el.insertAdjacentHTML('afterbegin', svg);
    el.dataset.iconDone = '1';
    if (!el.getAttribute('aria-label') && el.dataset.tip && !el.textContent.trim()) {
      el.setAttribute('aria-label', el.dataset.tip.replace(/\s*\(.*\)$/, ''));
    }
  }
}

// ── 비활성 상태 (말풍선이 계속 보이도록 disabled 대신 aria-disabled) ──
export function setDisabled(el, disabled, reason = '') {
  if (!el) return;
  if (disabled) {
    el.setAttribute('aria-disabled', 'true');
    if (reason) el.dataset.why = reason; else delete el.dataset.why;
  } else {
    el.removeAttribute('aria-disabled');
    delete el.dataset.why;
  }
}
export const isDisabled = (el) => el?.getAttribute('aria-disabled') === 'true';

// ── 말풍선 ──
export function initTooltips() {
  const tip = $('#tooltip');
  let timer = 0;
  let current = null;
  const hide = () => { clearTimeout(timer); tip.hidden = true; current = null; };
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el === current) return;
    hide();
    if (!el) return;
    current = el;
    timer = setTimeout(() => {
      if (!current || !current.isConnected) return;
      const text = current.dataset.why ? `${current.dataset.tip.replace(/\s*\(.*\)$/, '')} — ${current.dataset.why}` : current.dataset.tip;
      tip.textContent = text;
      tip.classList.toggle('wrap', text.length > 40);
      tip.hidden = false;
      const r = current.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      let x = r.left + r.width / 2 - tr.width / 2;
      x = Math.max(6, Math.min(x, innerWidth - tr.width - 6));
      let y = r.bottom + 6;
      if (y + tr.height > innerHeight - 4) y = r.top - tr.height - 6;
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
    }, 450);
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  window.addEventListener('blur', hide);
}

// ── 상태줄 메시지 ──
let msgTimer = 0;
export function status(text, kind = 'info', ms = 6000) {
  const el = $('#st-msg');
  if (!el) return;
  clearTimeout(msgTimer);
  el.textContent = text || '';
  el.className = kind === 'info' ? '' : kind;
  el.dataset.kind = kind;
  if (text && ms > 0) msgTimer = setTimeout(() => { if (el.textContent === text) { el.textContent = ''; el.className = ''; } }, ms);
}
// 페이지별 안내(스캔 페이지 등) — 일시 메시지가 없을 때만 표시
export function pageHint(text) {
  const el = $('#st-msg');
  if (!el) return;
  if (el.dataset.kind && el.dataset.kind !== 'hint' && el.textContent) return;
  clearTimeout(msgTimer);
  el.textContent = text || '';
  el.className = text ? 'warn' : '';
  el.dataset.kind = text ? 'hint' : '';
}

// ── 대화상자 ──
export function openDialog(dlg) {
  if (!dlg.open) dlg.showModal();
}
export function closeDialog(dlg) {
  if (dlg.open) dlg.close();
}
export function anyDialogOpen() {
  return !!document.querySelector('dialog[open]');
}
export function initDialogs() {
  for (const dlg of document.querySelectorAll('dialog')) {
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { e.preventDefault(); dlg.close('cancel'); }
    });
  }
}

const confirmDlg = () => $('#dlg-confirm');
export function confirmBox({ title, message, ok = '확인', cancel = '취소', danger = false }) {
  const dlg = confirmDlg();
  $('#cf-title').textContent = title;
  $('#cf-desc').textContent = message;
  const okBtn = $('#cf-ok');
  const cancelBtn = $('#cf-cancel');
  okBtn.textContent = ok;
  cancelBtn.textContent = cancel;
  cancelBtn.hidden = cancel === null;
  okBtn.classList.toggle('btn-danger', danger);
  return new Promise((resolve) => {
    const done = (v) => {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onClose = () => done(false);
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dlg.addEventListener('close', onClose);
    openDialog(dlg);
    okBtn.focus();
  });
}
export const alertBox = (title, message) => confirmBox({ title, message, ok: '확인', cancel: null });

// ── 팝업 메뉴 ──
let menuCleanup = null;
export function showMenu(items, x, y, anchor = null) {
  hideMenu();
  const menu = $('#menu');
  menu.innerHTML = '';
  for (const it of items) {
    if (it === '-') { const s = document.createElement('div'); s.className = 'menu-sep'; menu.append(s); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (it.icon) b.dataset.icon = it.icon;
    b.dataset.action = it.id || '';
    const label = document.createElement('span');
    label.textContent = it.label;
    b.append(label);
    if (it.key) { const k = document.createElement('span'); k.className = 'menu-key'; k.textContent = it.key; b.append(k); }
    if (it.disabled) setDisabled(b, true, it.why || '');
    if (it.why && it.disabled) { b.dataset.tip = it.label; }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isDisabled(b)) return;
      hideMenu();
      it.run?.();
    });
    menu.append(b);
  }
  applyIcons(menu);
  menu.hidden = false;
  const mr = menu.getBoundingClientRect();
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    x = r.left; y = r.bottom + 4;
  }
  x = Math.max(4, Math.min(x, innerWidth - mr.width - 4));
  y = Math.max(4, Math.min(y, innerHeight - mr.height - 4));
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const first = menu.querySelector('button:not([aria-disabled="true"])');
  first?.focus({ preventScroll: true });
  const onDown = (e) => { if (!menu.contains(e.target)) hideMenu(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const btns = Array.from(menu.querySelectorAll('button:not([aria-disabled="true"])'));
      const i = btns.indexOf(document.activeElement);
      const n = e.key === 'ArrowDown' ? (i + 1) % btns.length : (i - 1 + btns.length) % btns.length;
      btns[n]?.focus();
    }
  };
  setTimeout(() => {
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', hideMenu);
  });
  menuCleanup = () => {
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', hideMenu);
  };
}
export function hideMenu() {
  const menu = $('#menu');
  if (menu) menu.hidden = true;
  menuCleanup?.();
  menuCleanup = null;
}
export const menuOpen = () => !$('#menu').hidden;

// ── 진행률 ──
export function setProgress(el, done, total, label) {
  el.hidden = false;
  const pct = total ? Math.round((done / total) * 100) : 0;
  el.querySelector('.bar').style.width = `${pct}%`;
  el.querySelector('.label').textContent = label ?? `${pct}%`;
}

// ── 오류 문구 ──
export function friendlyError(err, fallback) {
  const name = err?.name || '';
  const msg = String(err?.message || '');
  if (name === 'AbortError') return null; // 사용자가 취소
  if (err instanceof RangeError || /out of memory|allocation failed|Array buffer allocation/i.test(msg)) {
    return '파일이 너무 커서 처리하지 못했습니다.';
  }
  return fallback;
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
export const tick = () => new Promise((r) => setTimeout(r, 0));

export function baseName(name) {
  return String(name || '문서').replace(/\.pdf$/i, '');
}
export function todayStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}
