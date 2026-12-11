// 썸네일 사이드바: 보이는 것만 렌더링, 선택(클릭/Ctrl/Shift), 끌어서 순서 변경, 우클릭 메뉴
import { pdfjs } from './viewer.js';

const THUMB_W = 116; // CSS px (가로 기준)
const THUMB_MAX_H = 150;

export class Thumbnails extends EventTarget {
  constructor(container, dropLine) {
    super();
    this.el = container;
    this.dropLine = dropLine;
    this.ctx = null;
    this.state = null;
    this.items = new Map(); // id → item
    this.selected = new Set();
    this.anchorId = null;
    this.currentId = null;
    this.editable = true;
    this.queue = [];
    this.busy = false;
    this.dragIds = null;

    this.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const it = this.items.get(Number(en.target.dataset.id));
        if (!it) continue;
        it.visible = en.isIntersecting;
        if (en.isIntersecting) this.#enqueue(it);
        else this.#release(it);
      }
      this.#pump();
    }, { root: container, rootMargin: '250px 0px' });

    container.addEventListener('click', (e) => this.#onClick(e));
    container.addEventListener('contextmenu', (e) => this.#onContext(e));
    container.addEventListener('keydown', (e) => this.#onKey(e));
    container.addEventListener('dragstart', (e) => this.#onDragStart(e));
    container.addEventListener('dragover', (e) => this.#onDragOver(e));
    container.addEventListener('dragleave', (e) => { if (!container.contains(e.relatedTarget)) this.#hideLine(); });
    container.addEventListener('drop', (e) => this.#onDrop(e));
    container.addEventListener('dragend', () => this.#endDrag());
  }

  /** gate: 본문 첫 페이지가 그려질 때까지 썸네일 렌더링을 미룬다 */
  setDocument(ctx, state, gate = null) {
    this.clear();
    this.ctx = ctx;
    this.state = state;
    this.gate = gate;
    this.refresh();
  }

  clear() {
    for (const it of this.items.values()) { this.#release(it); this.io.unobserve(it.el); }
    this.items.clear();
    this.el.replaceChildren();
    this.selected.clear();
    this.anchorId = null;
    this.currentId = null;
    this.queue = [];
    this.ctx = null;
    this.state = null;
  }

  setEditable(on) {
    this.editable = on;
    for (const it of this.items.values()) it.el.draggable = on;
  }

  /** 편집 상태가 바뀐 뒤 호출 */
  refresh() {
    if (!this.state) return;
    const keep = new Set();
    const frag = document.createDocumentFragment();
    this.state.pages.forEach((p, i) => {
      let it = this.items.get(p.id);
      if (!it) {
        const el = document.createElement('div');
        el.className = 'thumb';
        el.dataset.id = p.id;
        el.setAttribute('role', 'option');
        el.draggable = this.editable;
        const box = document.createElement('div');
        box.className = 'thumb-box';
        const num = document.createElement('div');
        num.className = 'thumb-num';
        el.append(box, num);
        it = { id: p.id, el, box, num, canvas: null, key: null, task: null, visible: false };
        this.items.set(p.id, it);
        this.io.observe(el);
      }
      it.src = p.src;
      it.rot = p.rot;
      const s = this.ctx.size(p.src);
      const rotation = (s.rotate + p.rot) % 360;
      const [w, h] = rotation % 180 ? [s.h, s.w] : [s.w, s.h];
      let bw = THUMB_W;
      let bh = Math.round((THUMB_W * h) / w);
      if (bh > THUMB_MAX_H) { bh = THUMB_MAX_H; bw = Math.round((THUMB_MAX_H * w) / h); }
      it.box.style.width = `${bw}px`;
      it.box.style.height = `${bh}px`;
      it.bw = bw;
      it.rotation = rotation;
      it.num.textContent = String(i + 1);
      it.el.setAttribute('aria-label', `${i + 1}쪽`);
      it.index = i;
      // 본문이 먼저 현재 페이지를 알려 와도(썸네일이 아직 없을 때) 표시가 빠지지 않게
      const isCur = p.id === this.currentId;
      it.el.classList.toggle('current', isCur);
      if (isCur) it.el.setAttribute('aria-current', 'page'); else it.el.removeAttribute('aria-current');
      keep.add(p.id);
      frag.append(it.el);
      if (it.key && it.key !== this.#key(it)) { this.#release(it); if (it.visible) this.#enqueue(it); }
    });
    for (const [id, it] of this.items) {
      if (!keep.has(id)) { this.#release(it); this.io.unobserve(it.el); it.el.remove(); this.items.delete(id); this.selected.delete(id); }
    }
    this.el.append(frag);
    this.#paintSelection();
    this.#pump();
  }

  sizesChanged() { if (this.state) this.refresh(); }

  setCurrent(id) {
    if (this.currentId === id) return;
    const prev = this.items.get(this.currentId);
    prev?.el.classList.remove('current');
    prev?.el.removeAttribute('aria-current');
    this.currentId = id;
    const it = this.items.get(id);
    if (!it) return;
    it.el.classList.add('current');
    it.el.setAttribute('aria-current', 'page');
    // 사이드바 안에서 보이도록
    const r = it.el.getBoundingClientRect();
    const cr = this.el.getBoundingClientRect();
    if (cr.height && (r.top < cr.top || r.bottom > cr.bottom)) {
      this.el.scrollTop += r.top - cr.top - cr.height / 2 + r.height / 2;
    }
  }

  // ── 선택 ──
  get selectedIds() {
    return this.state ? this.state.pages.filter((p) => this.selected.has(p.id)).map((p) => p.id) : [];
  }
  selectedIndexes() {
    return this.state ? this.state.pages.map((p, i) => (this.selected.has(p.id) ? i : -1)).filter((i) => i >= 0) : [];
  }
  clearSelection() { this.selected.clear(); this.#paintSelection(); this.#emit('selection'); }
  select(ids) { this.selected = new Set(ids); this.#paintSelection(); this.#emit('selection'); }

  #paintSelection() {
    for (const it of this.items.values()) {
      const on = this.selected.has(it.id);
      it.el.classList.toggle('selected', on);
      it.el.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  #onClick(e) {
    const el = e.target.closest('.thumb');
    if (!el) return;
    const id = Number(el.dataset.id);
    if (e.shiftKey && this.anchorId != null && this.items.has(this.anchorId)) {
      const a = this.state.indexOf(this.anchorId);
      const b = this.state.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const range = this.state.pages.slice(lo, hi + 1).map((p) => p.id);
      if (e.ctrlKey) range.forEach((x) => this.selected.add(x)); else this.selected = new Set(range);
    } else if (e.ctrlKey || e.metaKey) {
      if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
      this.anchorId = id;
    } else {
      this.selected = new Set([id]);
      this.anchorId = id;
    }
    this.#paintSelection();
    this.el.focus({ preventScroll: true });
    this.#emit('selection');
    this.#emit('navigate', { index: this.state.indexOf(id) });
  }

  #onContext(e) {
    const el = e.target.closest('.thumb');
    if (!el) return;
    e.preventDefault();
    const id = Number(el.dataset.id);
    if (!this.selected.has(id)) {
      this.selected = new Set([id]);
      this.anchorId = id;
      this.#paintSelection();
      this.#emit('selection');
    }
    this.el.focus({ preventScroll: true });
    this.#emit('contextmenu', { x: e.clientX, y: e.clientY });
  }

  #onKey(e) {
    if (!this.state) return;
    if (e.key === 'Delete') {
      e.preventDefault();
      this.#emit('delete');
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const cur = this.currentId != null ? this.state.indexOf(this.currentId) : 0;
      const n = Math.max(0, Math.min(this.state.count - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      const id = this.state.pages[n].id;
      if (e.shiftKey) { this.selected.add(id); } else { this.selected = new Set([id]); this.anchorId = id; }
      this.#paintSelection();
      this.#emit('selection');
      this.#emit('navigate', { index: n });
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const it = this.items.get(this.currentId);
      const r = (it?.el || this.el).getBoundingClientRect();
      if (this.currentId != null && !this.selected.has(this.currentId)) this.select([this.currentId]);
      this.#emit('contextmenu', { x: r.left + 20, y: r.top + 20 });
    }
  }

  // ── 끌어서 순서 변경 ──
  #onDragStart(e) {
    const el = e.target.closest?.('.thumb');
    if (!el || !this.editable) { e.preventDefault(); return; }
    const id = Number(el.dataset.id);
    if (!this.selected.has(id)) {
      this.selected = new Set([id]);
      this.anchorId = id;
      this.#paintSelection();
      this.#emit('selection');
    }
    this.dragIds = this.selectedIds;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-light-pdf-pages', this.dragIds.join(','));
    for (const x of this.dragIds) this.items.get(x)?.el.classList.add('dragging');
  }

  #dropIndex(clientY) {
    const pages = this.state.pages;
    for (let i = 0; i < pages.length; i++) {
      const r = this.items.get(pages[i].id).el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return i;
    }
    return pages.length;
  }

  #onDragOver(e) {
    if (!this.dragIds) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const idx = this.#dropIndex(e.clientY);
    this.dropIdx = idx;
    const pages = this.state.pages;
    const cr = this.el.getBoundingClientRect();
    let y;
    if (idx < pages.length) y = this.items.get(pages[idx].id).el.getBoundingClientRect().top - 4;
    else y = this.items.get(pages[pages.length - 1].id).el.getBoundingClientRect().bottom + 1;
    const sr = this.el.parentElement.getBoundingClientRect();
    this.dropLine.hidden = false;
    this.dropLine.style.top = `${Math.max(cr.top, Math.min(cr.bottom, y)) - sr.top}px`;
    // 가장자리에서 자동 스크롤
    if (e.clientY < cr.top + 30) this.el.scrollTop -= 12;
    else if (e.clientY > cr.bottom - 30) this.el.scrollTop += 12;
  }

  #onDrop(e) {
    if (!this.dragIds) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = this.#dropIndex(e.clientY);
    const ids = this.dragIds;
    this.#endDrag();
    this.#emit('move', { ids, index: idx });
  }

  #endDrag() {
    if (this.dragIds) for (const x of this.dragIds) this.items.get(x)?.el.classList.remove('dragging');
    this.dragIds = null;
    this.#hideLine();
  }

  #hideLine() { this.dropLine.hidden = true; }

  // ── 렌더링 (한 번에 하나씩) ──
  #key(it) { return `${it.src}|${it.rotation}|${it.bw}|${window.devicePixelRatio}`; }

  #enqueue(it) {
    if (it.key === this.#key(it) || this.queue.includes(it)) return;
    this.queue.push(it);
  }

  async #pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      // 기다리는 동안 다른 문서가 열려 gate가 바뀌면 새 gate도 기다린다
      while (this.gate) { const g = this.gate; await g; if (this.gate === g) this.gate = null; }
      while (this.queue.length) {
        // 화면에 보이는 것 먼저
        const it = this.queue.shift();
        if (!it.visible || !this.items.has(it.id) || !this.ctx) continue;
        const key = this.#key(it);
        if (it.key === key) continue;
        await this.#render(it, key);
      }
    } finally {
      this.busy = false;
    }
  }

  async #render(it, key) {
    const ctx = this.ctx;
    let page;
    try { page = await ctx.getPage(it.src); } catch { return; }
    if (ctx !== this.ctx) return;
    const rotation = (page.rotate + it.rot) % 360;
    const vp1 = page.getViewport({ scale: 1, rotation });
    const dpr = window.devicePixelRatio || 1;
    const scale = (it.bw / vp1.width) * dpr;
    const viewport = page.getViewport({ scale, rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    try {
      it.task = page.render({ canvas, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE });
      await it.task.promise;
    } catch {
      canvas.width = 0; canvas.height = 0;
      return;
    } finally {
      it.task = null;
    }
    if (!this.items.has(it.id) || !it.visible || ctx !== this.ctx) { canvas.width = 0; canvas.height = 0; return; }
    if (it.canvas) { it.canvas.width = 0; it.canvas.height = 0; it.canvas.remove(); }
    it.box.append(canvas);
    it.canvas = canvas;
    it.key = key;
  }

  #release(it) {
    if (it.task) { it.task.cancel(); it.task = null; }
    if (it.canvas) { it.canvas.width = 0; it.canvas.height = 0; it.canvas.remove(); it.canvas = null; }
    it.key = null;
  }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
