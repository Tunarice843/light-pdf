// 가벼운 PDF — 앱 시작점: 화면 요소를 묶고 단축키·열기·저장 흐름을 관리한다.
import {
  $, $$, applyIcons, initTooltips, initDialogs, setDisabled, isDisabled, status, pageHint,
  confirmBox, showMenu, hideMenu, menuOpen, anyDialogOpen, friendlyError, baseName,
} from './ui.js';
import { Viewer, DocContext, openPdf } from './viewer.js';
import { EditState, buildEditedPdf } from './edit-state.js';
import { Thumbnails } from './thumbnails.js';
import { Search } from './search.js';
import * as files from './files.js';
import { Merge } from './merge.js';
import { Extract } from './extract.js';
import { Split } from './split.js';
import { Printer } from './print.js';
import { initPwa } from './pwa.js';

const BIG_FILE = 200 * 1024 * 1024;
const MSG_BAD_PDF = 'PDF 파일을 열 수 없습니다. 파일이 손상됐거나 PDF가 아닙니다.';
const MSG_SAVE_FAIL = '저장하지 못했습니다. 다른 위치나 이름으로 저장해 보세요.';

const isTextField = (el) => !!el && (el.isContentEditable || (el.tagName === 'INPUT' && !['radio', 'checkbox', 'button'].includes(el.type)) || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');

class App {
  constructor() {
    applyIcons();
    initTooltips();
    initDialogs();
    this.ctx = null;
    this.state = null;
    this.loading = false;
    this.saving = false;
    this.viewer = new Viewer($('#viewer'), $('#pages'));
    this.thumbs = new Thumbnails($('#thumbs'), $('#thumb-drop-line'));
    this.search = new Search(this.viewer);
    this.merge = new Merge(this);
    this.extract = new Extract(this);
    this.split = new Split(this);
    this.printer = new Printer(this);
    this.onEdit = (e) => this.#afterEdit(e.detail.kind);

    this.#bindToolbar();
    this.#bindViewer();
    this.#bindThumbs();
    this.#bindKeys();
    this.#bindWindow();
    files.initDropZone({
      onFiles: (srcs) => this.openSources(srcs),
      isBlocked: () => anyDialogOpen(),
      onDialogDrop: (srcs) => { if (this.merge.isOpen) this.merge.addSources(srcs); },
    });
    files.initLaunchQueue((handles) => this.openSources(handles));
    initPwa({ isDirty: () => this.dirty });
    this.updateUi();
  }

  get dirty() { return !!this.state?.dirty; }
  get editable() { return !!this.ctx && !this.ctx.encrypted; }

  // ── 열기 ─────────────────────────────
  async openSources(sources) {
    sources = Array.from(sources || []);
    if (!sources.length) return;
    if (sources.length >= 2) {
      const pdfs = sources.filter((s) => files.isPdfName(s.name));
      if (pdfs.length >= 2) { this.merge.open(pdfs); return; }
      if (pdfs.length === 1) { await this.openSource(pdfs[0]); return; }
    }
    await this.openSource(sources[0]);
  }

  async openSource(src) {
    // 확인 창·큰 파일 읽기 동안에도 다른 열기가 끼어들지 않게 처음부터 막는다
    if (this.loading) return;
    this.loading = true;
    let data;
    try {
      if (this.dirty && !(await this.#confirmDiscard())) return;
      let size = 0;
      try { size = await files.sizeOf(src); } catch { /* 모름 */ }
      if (size > BIG_FILE) {
        const ok = await confirmBox({
          title: '아주 큰 파일입니다',
          message: `이 파일은 ${Math.round(size / 1048576)}MB입니다. 200MB가 넘는 파일은 느리거나 열리지 않을 수 있습니다. 그래도 열까요?`,
          ok: '열기',
        });
        if (!ok) return;
      }
      try {
        data = await files.normalizeSource(src);
      } catch (e) {
        status(friendlyError(e, '파일을 읽지 못했습니다. 다시 시도해 보세요.'), 'error', 10000);
        return;
      }
    } finally {
      this.loading = false;
    }
    await this.openData(data, { skipConfirm: true });
  }

  /** 바이트에서 문서 열기. 실패하면 이전 문서를 그대로 둔다. */
  async openData({ name, bytes, handle }, { skipConfirm = false, keepPage = null } = {}) {
    if (this.loading) return false;
    if (!skipConfirm && this.dirty && !(await this.#confirmDiscard())) return false;
    this.loading = true;
    status('여는 중…', 'info', 0);
    let opened;
    try {
      opened = await openPdf(bytes, (wrong) => this.#askPassword(name, wrong));
    } catch (e) {
      this.loading = false;
      status(friendlyError(e, MSG_BAD_PDF) || MSG_BAD_PDF, 'error', 12000);
      return false;
    }
    if (!opened) { this.loading = false; status(''); return false; }
    const ctx = new DocContext(opened.pdf, {
      bytes, name, handle: handle || null,
      password: opened.password, encrypted: opened.encrypted, needsPassword: opened.needsPassword,
    });
    try {
      await ctx.init();
    } catch (e) {
      this.loading = false;
      ctx.destroy();
      status(friendlyError(e, MSG_BAD_PDF) || MSG_BAD_PDF, 'error', 12000);
      return false;
    }
    const old = this.ctx;
    this.state?.removeEventListener('change', this.onEdit);
    this.ctx = ctx;
    this.state = new EditState(ctx.numPages);
    this.state.addEventListener('change', this.onEdit);
    this.thumbs.setEditable(this.editable);
    // 첫 페이지를 가장 먼저 그리고, 썸네일·전체 페이지 크기 읽기는 그 뒤에
    const firstPaint = new Promise((resolve) => {
      const on = () => { this.viewer.removeEventListener('firstpaint', on); resolve(); };
      this.viewer.addEventListener('firstpaint', on);
      setTimeout(on, 3000);
    });
    this.viewer.setDocument(ctx, this.state);
    this.thumbs.setDocument(ctx, this.state, firstPaint);
    this.search.setDocument(ctx, this.state);
    old?.destroy();
    this.loading = false;
    status('');
    pageHint('');
    this.updateUi();
    if (keepPage != null) this.viewer.goTo(Math.min(keepPage, this.state.count - 1));
    this.viewer.scroller.focus({ preventScroll: true });
    firstPaint.then(() => ctx.loadAllSizes(() => { this.viewer.relayout(); this.thumbs.sizesChanged(); }));
    if (ctx.encrypted) {
      status(ctx.needsPassword
        ? '암호가 걸린 PDF입니다. 보기·검색·복사·인쇄만 할 수 있습니다.'
        : '보안이 설정된 PDF입니다. 보기·검색·복사·인쇄만 할 수 있습니다.', 'warn', 10000);
    }
    return true;
  }

  #askPassword(name, wrong) {
    const dlg = $('#dlg-password');
    const input = $('#pw-input');
    const form = dlg.querySelector('form');
    $('#pw-desc').textContent = `'${name}' 문서를 열려면 암호를 입력하세요.`;
    $('#pw-error').hidden = !wrong;
    input.value = '';
    status('');
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        form.removeEventListener('submit', onSubmit);
        dlg.removeEventListener('close', onClose);
        if (dlg.open) dlg.close();
        resolve(v);
      };
      const onSubmit = (e) => { e.preventDefault(); finish(input.value); };
      const onClose = () => finish(null);
      form.addEventListener('submit', onSubmit);
      dlg.addEventListener('close', onClose);
      dlg.showModal();
      input.focus();
    });
  }

  #confirmDiscard() {
    return confirmBox({
      title: '저장하지 않은 편집이 있습니다',
      message: '편집한 내용을 저장하지 않았습니다. 저장하지 않고 다른 파일을 열까요?',
      ok: '저장 안 하고 열기',
      cancel: '취소',
    });
  }

  async openViaPicker() {
    let picked;
    try { picked = await files.pickPdfFiles(); } catch { picked = []; }
    if (picked.length) await this.openSources(picked);
  }

  // ── 저장 ─────────────────────────────
  async save() {
    if (!this.ctx || this.saving) return; // 저장 창이 떠 있는 동안 Ctrl+S를 또 누른 경우
    if (!this.editable) { status(this.#lockReason(), 'warn'); return; }
    const ctx = this.ctx;
    const entries = this.state.pages.map((p) => ({ src: p.src, rot: p.rot }));
    const keep = this.viewer.current;
    this.saving = true;
    try {
      const res = await files.saveAs(`${baseName(ctx.name)}_편집.pdf`, () => buildEditedPdf(ctx.bytes, entries), { startIn: ctx.handle || undefined });
      if (!res) return; // 취소: 아무 메시지 없이
      await this.openData({ name: res.name, bytes: res.bytes, handle: res.handle }, { skipConfirm: true, keepPage: keep });
      status(res.downloaded ? `다운로드 폴더에 저장했습니다: ${res.name}` : `저장했습니다: ${res.name}`);
    } catch (e) {
      const msg = friendlyError(e, MSG_SAVE_FAIL);
      if (msg) status(msg, 'error', 12000);
    } finally {
      this.saving = false;
    }
  }

  // ── 편집 ─────────────────────────────
  #targets() {
    const sel = this.thumbs.selectedIds;
    if (sel.length) return sel;
    const v = this.viewer.currentView;
    return v ? [v.id] : [];
  }

  rotate(delta, all = false) {
    if (!this.ctx) return;
    if (!this.editable) { status(this.#lockReason(), 'warn'); return; }
    if (all) this.state.rotateAll(delta); else this.state.rotate(this.#targets(), delta);
  }

  deleteSelected() {
    if (!this.ctx || !this.editable) return;
    const ids = this.thumbs.selectedIds.length ? this.thumbs.selectedIds : this.#targets();
    if (!ids.length) return;
    if (ids.length >= this.state.count) {
      status('모든 페이지를 지울 수는 없습니다. 한 쪽 이상은 남겨 두세요.', 'warn');
      return;
    }
    const idx = this.state.indexOf(ids[0]);
    if (this.state.remove(ids)) {
      const next = this.state.pages[Math.min(idx, this.state.count - 1)];
      this.thumbs.select(next ? [next.id] : []);
      status(`${ids.length}쪽을 삭제했습니다. 되돌리려면 Ctrl+Z`);
    }
  }

  undo() { if (this.editable && this.state?.undo()) status('실행 취소했습니다'); }
  redo() { if (this.editable && this.state?.redo()) status('다시 실행했습니다'); }

  #afterEdit(kind) {
    if (kind === 'saved') { this.updateUi(); return; }
    this.viewer.refresh();
    this.thumbs.refresh();
    if (kind !== 'rotate') this.search.reorder();
    this.updateUi();
  }

  #lockReason() {
    return this.ctx?.needsPassword
      ? '암호가 걸린 PDF는 편집할 수 없습니다(보기·검색·복사·인쇄만 가능)'
      : '보안이 설정된 PDF는 편집할 수 없습니다(보기·검색·복사·인쇄만 가능)';
  }

  #pageMenu(x, y) {
    const lock = !this.editable;
    const why = lock ? this.#lockReason() : '';
    const n = this.thumbs.selectedIds.length || 1;
    showMenu([
      { id: 'rl', label: '왼쪽으로 회전', icon: 'rotL', key: 'Ctrl+[', disabled: lock, why, run: () => this.rotate(-90) },
      { id: 'rr', label: '오른쪽으로 회전', icon: 'rotR', key: 'Ctrl+]', disabled: lock, why, run: () => this.rotate(90) },
      '-',
      { id: 'del', label: n > 1 ? `선택한 ${n}개 페이지 삭제` : '페이지 삭제', icon: 'trash', key: 'Delete', disabled: lock, why, run: () => this.deleteSelected() },
      { id: 'ex', label: '선택한 페이지 추출…', icon: 'extract', disabled: lock, why, run: () => this.extract.open() },
    ], x, y);
  }

  // ── 화면 상태 ─────────────────────────
  updateUi() {
    const has = !!this.ctx;
    document.body.classList.toggle('no-doc', !has);
    const why = has && !this.editable ? this.#lockReason() : '';
    for (const el of $$('.needs-edit')) setDisabled(el, has && !this.editable, why);
    setDisabled($('#btn-merge'), has && !this.editable, why);
    $('#doc-name').textContent = has ? this.ctx.name : '가벼운 PDF';
    $('#doc-name').title = has ? this.ctx.name : '';
    $('#doc-dirty').hidden = !this.dirty;
    document.title = has ? `${this.dirty ? '● ' : ''}${this.ctx.name} — 가벼운 PDF` : '가벼운 PDF';
    this.#updatePage();
    this.#updateZoom();
  }

  #updatePage() {
    const n = this.state?.count || 0;
    const cur = n ? this.viewer.current + 1 : 0;
    const input = $('#page-input');
    if (document.activeElement !== input) input.value = n ? String(cur) : '';
    $('#page-count').textContent = `/ ${n}`;
    $('#st-page').textContent = n ? `${cur} / ${n}쪽` : '';
    setDisabled($('#btn-prev'), !n || cur <= 1);
    setDisabled($('#btn-next'), !n || cur >= n);
    const v = this.viewer.currentView;
    if (v) {
      this.thumbs.setCurrent(v.id);
      const ctx = this.ctx;
      const id = v.id;
      ctx.hasText(v.src).then((hasText) => {
        if (this.ctx !== ctx || this.viewer.currentView?.id !== id) return;
        pageHint(hasText ? '' : '이 페이지는 이미지라 글자를 선택할 수 없습니다');
      });
    }
  }

  #updateZoom() {
    const sel = $('#zoom-select');
    const v = this.viewer;
    const pct = Math.round(v.zoom * 100);
    const custom = sel.querySelector('option[value="custom"]');
    if (v.mode === 'fit-width' || v.mode === 'fit-page') {
      sel.value = v.mode;
    } else {
      const preset = Array.from(sel.options).find((o) => o.value !== 'custom' && !o.value.startsWith('fit') && Math.abs(Number(o.value) - v.zoom) < 0.001);
      if (preset) sel.value = preset.value;
      else { custom.textContent = `${pct}%`; custom.hidden = false; sel.value = 'custom'; }
    }
    if (sel.value !== 'custom') custom.hidden = true;
    $('#btn-fit-width').setAttribute('aria-pressed', String(v.mode === 'fit-width'));
    $('#btn-fit-page').setAttribute('aria-pressed', String(v.mode === 'fit-page'));
    $('#st-zoom').textContent = this.ctx ? `배율 ${pct}%` : '';
    setDisabled($('#btn-zoom-in'), !this.ctx || v.zoom >= 4 - 1e-6);
    setDisabled($('#btn-zoom-out'), !this.ctx || v.zoom <= 0.25 + 1e-6);
  }

  // ── 바인딩 ───────────────────────────
  #bindToolbar() {
    const on = (id, fn) => $(id).addEventListener('click', (e) => { if (isDisabled(e.currentTarget)) return; fn(e); });
    on('#btn-sidebar', () => this.toggleSidebar());
    on('#btn-open', () => this.openViaPicker());
    on('#empty-open', () => this.openViaPicker());
    on('#btn-save', () => this.save());
    on('#btn-print', () => this.printer.print());
    on('#btn-prev', () => this.viewer.prev());
    on('#btn-next', () => this.viewer.next());
    on('#btn-zoom-in', () => this.viewer.zoomIn());
    on('#btn-zoom-out', () => this.viewer.zoomOut());
    on('#btn-fit-width', () => this.viewer.setMode('fit-width'));
    on('#btn-fit-page', () => this.viewer.setMode('fit-page'));
    on('#btn-rot-left', () => this.rotate(-90));
    on('#btn-rot-right', () => this.rotate(90));
    on('#btn-rot-menu', (e) => showMenu([
      { id: 'all-l', label: '전체 왼쪽으로 회전', icon: 'rotL', run: () => this.rotate(-90, true) },
      { id: 'all-r', label: '전체 오른쪽으로 회전', icon: 'rotR', run: () => this.rotate(90, true) },
    ], 0, 0, e.currentTarget));
    on('#btn-merge', () => this.merge.open());
    on('#empty-merge', () => this.merge.open());
    on('#btn-extract', () => this.extract.open());
    on('#btn-split', () => this.split.open());
    on('#btn-search', () => this.search.open());
    on('#btn-more', (e) => {
      const lock = this.ctx && !this.editable;
      const why = lock ? this.#lockReason() : '';
      showMenu([
        { id: 'merge', label: '합치기', icon: 'merge', disabled: lock, why, run: () => this.merge.open() },
        { id: 'extract', label: '추출', icon: 'extract', disabled: !this.ctx || lock, why, run: () => this.extract.open() },
        { id: 'split', label: '나누기', icon: 'split', disabled: !this.ctx || lock, why, run: () => this.split.open() },
      ], 0, 0, e.currentTarget);
    });

    const pageInput = $('#page-input');
    pageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const n = parseInt(String(pageInput.value).normalize('NFKC'), 10);
        if (Number.isFinite(n) && this.state) {
          this.viewer.goTo(Math.max(1, Math.min(this.state.count, n)) - 1);
          this.viewer.scroller.focus({ preventScroll: true });
        }
        this.#updatePage();
      } else if (e.key === 'Escape') {
        pageInput.blur();
      }
    });
    pageInput.addEventListener('focus', () => pageInput.select());
    pageInput.addEventListener('blur', () => this.#updatePage());

    $('#zoom-select').addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'fit-width' || val === 'fit-page') this.viewer.setMode(val);
      else if (val !== 'custom') this.viewer.setZoom(Number(val));
      this.viewer.scroller.focus({ preventScroll: true });
    });
  }

  toggleSidebar(force) {
    const hidden = force !== undefined ? !force : !document.body.classList.contains('sidebar-hidden');
    document.body.classList.toggle('sidebar-hidden', hidden);
    $('#btn-sidebar').setAttribute('aria-pressed', String(!hidden));
  }

  #bindViewer() {
    this.viewer.addEventListener('pagechange', () => this.#updatePage());
    this.viewer.addEventListener('zoomchange', () => this.#updateZoom());
    const sc = this.viewer.scroller;
    sc.addEventListener('pointerdown', (e) => {
      // 문서 본문을 누르면 썸네일 선택 해제(회전 대상이 현재 페이지가 되도록)
      if (e.button === 0 && this.thumbs.selected.size) this.thumbs.clearSelection();
    });
  }

  #bindThumbs() {
    const t = this.thumbs;
    t.addEventListener('navigate', (e) => this.viewer.goTo(e.detail.index));
    t.addEventListener('delete', () => this.deleteSelected());
    t.addEventListener('move', (e) => { if (this.editable) this.state.move(e.detail.ids, e.detail.index); });
    t.addEventListener('contextmenu', (e) => this.#pageMenu(e.detail.x, e.detail.y));
  }

  #bindKeys() {
    window.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const code = e.code;
      const inField = isTextField(e.target);
      if (menuOpen()) return;
      const dlg = anyDialogOpen();
      // 브라우저 기본 기능(열기·저장·인쇄·찾기)은 항상 가로챈다
      if (ctrl && !e.altKey && ['KeyO', 'KeyS', 'KeyP', 'KeyF'].includes(code)) {
        e.preventDefault();
        if (dlg) return;
        if (code === 'KeyO') this.openViaPicker();
        else if (code === 'KeyS') this.save();
        else if (code === 'KeyP') this.printer.print();
        else if (code === 'KeyF') this.search.open();
        return;
      }
      if (dlg) return;
      if (ctrl && !e.altKey) {
        const isPlus = code === 'Equal' || code === 'NumpadAdd' || e.key === '+' || e.key === '=';
        const isMinus = code === 'Minus' || code === 'NumpadSubtract' || e.key === '-';
        if (isPlus || isMinus || code === 'Digit0' || code === 'Numpad0') {
          e.preventDefault(); // 브라우저 확대·축소 대신
          if (!this.ctx) return;
          if (isPlus) this.viewer.zoomIn();
          else if (isMinus) this.viewer.zoomOut();
          else this.viewer.setMode('fit-width');
          return;
        }
        if (code === 'BracketRight' || code === 'BracketLeft') {
          e.preventDefault();
          this.rotate(code === 'BracketRight' ? 90 : -90);
          return;
        }
        if (!inField && (code === 'KeyZ' || code === 'KeyY')) {
          e.preventDefault();
          if (code === 'KeyY' || e.shiftKey) this.redo(); else this.undo();
          return;
        }
        if (!inField && code === 'KeyA' && this.ctx && document.activeElement !== $('#thumbs')) {
          e.preventDefault();
          this.viewer.selectCurrentPageText();
          return;
        }
        return;
      }
      if (e.key === 'Escape' && this.search.isOpen) { e.preventDefault(); this.search.close(); return; }
      if (inField || !this.ctx || e.altKey) return;
      const v = this.viewer;
      switch (e.key) {
        case 'PageDown': e.preventDefault(); v.next(); break;
        case 'PageUp': e.preventDefault(); v.prev(); break;
        case 'Home': e.preventDefault(); v.goTo(0); break;
        case 'End': e.preventDefault(); v.goTo(v.count - 1); break;
        default: break;
      }
    }, true);

    // Ctrl+휠: 브라우저 확대 대신 앱 확대·축소
    let acc = 0;
    window.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (!this.ctx || anyDialogOpen()) return;
      const sc = this.viewer.scroller;
      const r = sc.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      acc += e.deltaY;
      if (Math.abs(acc) < 40) return;
      const point = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (acc < 0) this.viewer.zoomIn(point); else this.viewer.zoomOut(point);
      acc = 0;
    }, { passive: false });
  }

  #bindWindow() {
    window.addEventListener('beforeunload', (e) => {
      if (this.dirty) { e.preventDefault(); e.returnValue = ''; }
    });
    const mq = matchMedia('(max-width: 899.98px)');
    const applyNarrow = () => {
      const narrow = mq.matches;
      document.body.classList.toggle('narrow', narrow);
      this.toggleSidebar(!narrow);
      hideMenu();
    };
    mq.addEventListener('change', applyNarrow);
    applyNarrow();
  }
}

const app = new App();
// 테스트·문제 확인용
window.__lightPdf = app;
