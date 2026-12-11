// 문서 보기: 연속 스크롤, 보이는 페이지 ±1쪽만 렌더링, 확대·축소·맞춤, 텍스트 레이어
import * as pdfjs from '../vendor/pdfjs/pdf.mjs';

const ROOT = new URL('../', import.meta.url);
const V = (p) => new URL(p, ROOT).href;
pdfjs.GlobalWorkerOptions.workerSrc = V('vendor/pdfjs/pdf.worker.mjs');

export { pdfjs };
export const CSS_UNITS = 96 / 72;
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4];
export const H_PAD = 16;
export const V_PAD = 14;
export const GAP = 12;
const MAX_CANVAS_PIXELS = 16777216; // 4096×4096
const KEEP_AROUND = 1; // 보이는 페이지 앞뒤 1쪽

let sharedWorker = null;
function worker() {
  if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new pdfjs.PDFWorker({ name: 'light-pdf' });
  return sharedWorker;
}

export function pdfOptions(extra = {}) {
  return {
    cMapUrl: V('vendor/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: V('vendor/pdfjs/standard_fonts/'),
    wasmUrl: V('vendor/pdfjs/wasm/'),
    iccUrl: V('vendor/pdfjs/iccs/'),
    enableXfa: false,
    worker: worker(),
    ...extra,
  };
}

/**
 * PDF 열기. 암호가 필요하면 askPassword(wrong:boolean) → Promise<string|null>.
 * 취소하면 null, PDF가 아니면 예외.
 */
export async function openPdf(bytes, askPassword) {
  const task = pdfjs.getDocument(pdfOptions({ data: bytes.slice() }));
  let password = null;
  let cancelled = false;
  if (askPassword) {
    task.onPassword = async (update, reason) => {
      const pw = await askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
      if (pw == null) { cancelled = true; task.destroy(); return; }
      password = pw;
      update(pw);
    };
  } else {
    task.onPassword = () => { cancelled = 'password'; task.destroy(); };
  }
  try {
    const pdf = await task.promise;
    let encrypted = password != null;
    try {
      const meta = await pdf.getMetadata();
      encrypted = encrypted || !!meta?.info?.EncryptFilterName;
    } catch { /* 메타데이터 없음 */ }
    return { pdf, password, encrypted, needsPassword: password != null };
  } catch (e) {
    if (cancelled === 'password') { const err = new Error('password'); err.name = 'PasswordException'; throw err; }
    if (cancelled) return null;
    throw e;
  }
}

/** 열린 문서 하나에 대한 캐시(페이지 객체, 텍스트, 크기) */
export class DocContext {
  constructor(pdf, info) {
    this.pdf = pdf;
    Object.assign(this, info); // bytes, name, handle, password, encrypted
    this.numPages = pdf.numPages;
    this.pages = new Map();
    this.texts = new Map();
    this.sizes = new Array(this.numPages).fill(null);
    this.defaultSize = { w: 612, h: 792, rotate: 0 };
    this.destroyed = false;
  }

  getPage(src) {
    let p = this.pages.get(src);
    if (!p) {
      p = this.pdf.getPage(src + 1).then((page) => {
        if (!this.sizes[src]) this.sizes[src] = sizeOf(page);
        return page;
      });
      this.pages.set(src, p);
      p.catch(() => this.pages.delete(src));
    }
    return p;
  }

  getText(src) {
    let t = this.texts.get(src);
    if (!t) {
      t = this.getPage(src).then((page) => page.getTextContent());
      this.texts.set(src, t);
      t.catch(() => this.texts.delete(src));
    }
    return t;
  }

  async hasText(src) {
    try {
      const tc = await this.getText(src);
      return tc.items.some((it) => it.str && it.str.trim());
    } catch { return false; }
  }

  size(src) { return this.sizes[src] || this.defaultSize; }

  async init() {
    const first = await this.getPage(0);
    this.defaultSize = sizeOf(first);
  }

  /** 모든 페이지 크기를 뒤에서 천천히 읽는다. 다른 크기가 있으면 onChange 호출 */
  async loadAllSizes(onChange) {
    let changed = false;
    for (let i = 0; i < this.numPages; i++) {
      if (this.destroyed) return;
      if (!this.sizes[i]) {
        try {
          const page = await this.getPage(i);
          const s = sizeOf(page);
          const d = this.defaultSize;
          if (s.w !== d.w || s.h !== d.h || s.rotate !== d.rotate) changed = true;
        } catch { this.sizes[i] = this.defaultSize; }
      }
      if (changed && (i % 40 === 39 || i === this.numPages - 1)) { changed = false; onChange?.(); }
    }
  }

  async destroy() {
    this.destroyed = true;
    try { await this.pdf.loadingTask.destroy(); } catch { /* 무시 */ }
  }
}

function sizeOf(page) {
  const vp = page.getViewport({ scale: 1, rotation: 0 });
  return { w: vp.width, h: vp.height, rotate: page.rotate || 0 };
}

const isCancel = (e) => e instanceof pdfjs.RenderingCancelledException || e?.name === 'RenderingCancelledException' || e?.name === 'AbortException';

function freeCanvas(c) {
  if (!c) return;
  c.width = 0; c.height = 0;
  c.remove();
}

export class Viewer extends EventTarget {
  constructor(scroller, pagesEl) {
    super();
    this.scroller = scroller;
    this.pagesEl = pagesEl;
    this.ctx = null;
    this.state = null;
    this.zoom = 1;
    this.mode = 'fit-width';
    this.views = new Map();
    this.order = [];
    this.current = 0;
    this.pendingNav = null;
    this.raf = 0;
    this.dpr = window.devicePixelRatio || 1;
    this.lastWidth = 0;
    this.lastHeight = 0;

    scroller.addEventListener('scroll', () => {
      if (this.pendingNav && Math.abs(this.scroller.scrollTop - this.pendingNav.top) > 2) this.pendingNav = null;
      this.schedule();
    }, { passive: true });
    new ResizeObserver(() => this.#onResize()).observe(scroller);
    this.#watchDpr();
    document.addEventListener('pointerup', () => {
      for (const v of this.views.values()) v.textDiv?.classList.remove('selecting');
    });
  }

  #watchDpr() {
    const mq = matchMedia(`(resolution: ${this.dpr}dppx)`);
    mq.addEventListener('change', () => {
      this.dpr = window.devicePixelRatio || 1;
      this.#watchDpr();
      this.schedule();
    }, { once: true });
  }

  get count() { return this.order.length; }

  setDocument(ctx, state) {
    this.clear();
    this.ctx = ctx;
    this.state = state;
    this.current = 0;
    this.firstPaintDone = false;
    this.#syncViews();
    this.mode = 'fit-width';
    this.zoom = this.#fitZoom('fit-width');
    this.#layout();
    this.scroller.scrollTop = 0;
    this.scroller.scrollLeft = 0;
    this.#emit('zoomchange');
    this.#emit('pagechange');
    this.schedule();
  }

  clear() {
    for (const v of this.views.values()) this.#release(v);
    this.views.clear();
    this.order = [];
    this.pagesEl.replaceChildren();
    this.pagesEl.style.height = '0px';
    this.ctx = null;
    this.state = null;
  }

  /** 편집 상태가 바뀐 뒤 호출 */
  refresh() {
    if (!this.ctx) return;
    const curId = this.order[this.current]?.id;
    const anchor = this.#captureAnchor();
    this.#syncViews();
    if (this.mode !== 'custom') this.zoom = this.#fitZoom(this.mode);
    this.#layout();
    let idx = curId != null ? this.order.findIndex((v) => v.id === curId) : -1;
    if (idx < 0) idx = Math.min(this.current, this.order.length - 1);
    if (anchor && this.order.find((v) => v.id === anchor.id)) this.#restoreAnchor(anchor);
    this.current = Math.max(0, idx);
    this.#emit('pagechange');
    this.#emit('zoomchange');
    this.schedule();
  }

  relayout() {
    const anchor = this.#captureAnchor();
    if (this.mode !== 'custom') this.zoom = this.#fitZoom(this.mode);
    this.#layout();
    this.#restoreAnchor(anchor);
    this.schedule();
  }

  #syncViews() {
    const next = [];
    const keep = new Set();
    for (const p of this.state.pages) {
      let v = this.views.get(p.id);
      if (!v) {
        const el = document.createElement('div');
        el.className = 'page';
        el.dataset.id = p.id;
        v = { id: p.id, src: p.src, rot: p.rot, el, canvas: null, textDiv: null, textLayer: null, task: null, key: null, pending: null, errorEl: null, rotation: null };
        this.views.set(p.id, v);
      }
      v.rot = p.rot;
      v.src = p.src;
      keep.add(p.id);
      next.push(v);
    }
    for (const [id, v] of this.views) {
      if (!keep.has(id)) { this.#release(v); v.el.remove(); this.views.delete(id); }
    }
    this.order = next;
    // DOM 순서 맞추기 (절대 위치라 순서는 접근성용)
    const frag = document.createDocumentFragment();
    for (const v of next) frag.append(v.el);
    this.pagesEl.append(frag);
    next.forEach((v, i) => { v.el.dataset.index = i; v.el.setAttribute('aria-label', `${i + 1}쪽`); });
  }

  /** 회전까지 반영한 100% 기준 크기(CSS px) */
  pageBox(v) {
    const s = this.ctx.size(v.src);
    const rotation = (s.rotate + v.rot) % 360;
    const w = s.w * CSS_UNITS;
    const h = s.h * CSS_UNITS;
    return rotation % 180 ? { w: h, h: w, rotation } : { w, h, rotation };
  }

  #layout() {
    const z = this.zoom;
    let y = V_PAD;
    let maxW = 0;
    for (const v of this.order) {
      const b = this.pageBox(v);
      v.w = Math.floor(b.w * z);
      v.h = Math.floor(b.h * z);
      v.top = y;
      y += v.h + GAP;
      maxW = Math.max(maxW, v.w);
      if (v.rotation !== null && v.rotation !== b.rotation) {
        // 방향이 바뀌면 늘어난 이전 그림 대신 빈 페이지를 잠깐 보여준다
        this.#release(v);
      }
      v.rotation = b.rotation;
    }
    const totalH = this.order.length ? y - GAP + V_PAD : 0;
    const width = Math.max(this.scroller.clientWidth, maxW + 2 * H_PAD);
    this.pagesEl.style.width = `${width}px`;
    this.pagesEl.style.height = `${totalH}px`;
    for (const v of this.order) {
      v.left = Math.max(H_PAD, Math.floor((width - v.w) / 2));
      const st = v.el.style;
      st.width = `${v.w}px`;
      st.height = `${v.h}px`;
      st.top = `${v.top}px`;
      st.left = `${v.left}px`;
      st.setProperty('--total-scale-factor', String(z * CSS_UNITS));
    }
  }

  #fitZoom(mode, index = this.current) {
    const v = this.order[index] || this.order[0];
    if (!v) return 1;
    const b = this.pageBox(v);
    const cw = this.scroller.clientWidth - 2 * H_PAD;
    const ch = this.scroller.clientHeight - 2 * V_PAD;
    let z = cw / b.w;
    if (mode === 'fit-page') z = Math.min(z, ch / b.h);
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
  }

  #captureAnchor(point) {
    if (!this.order.length) return null;
    const ax = point?.x ?? this.scroller.clientWidth / 2;
    const ay = point?.y ?? 0;
    const Y = this.scroller.scrollTop + ay;
    const X = this.scroller.scrollLeft + ax;
    const i = this.#indexAtY(Y);
    const v = this.order[i];
    return {
      id: v.id, ax, ay,
      fy: Math.min(1.05, Math.max(-0.05, (Y - v.top) / v.h)),
      fx: (X - v.left) / v.w,
    };
  }

  #restoreAnchor(a) {
    if (!a) return;
    const v = this.views.get(a.id);
    if (!v || !v.el.isConnected) return;
    this.scroller.scrollTop = v.top + a.fy * v.h - a.ay;
    this.scroller.scrollLeft = v.left + a.fx * v.w - a.ax;
    this.pendingNav = null;
  }

  #indexAtY(Y) {
    const o = this.order;
    let lo = 0;
    let hi = o.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (o[mid].top <= Y) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  // ── 배율 ──
  setZoom(z, point) {
    z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
    this.mode = 'custom';
    this.#applyZoom(z, point);
  }

  setMode(mode) {
    this.mode = mode;
    const keepIndex = this.current;
    this.#applyZoom(this.#fitZoom(mode), null);
    if (mode === 'fit-page') this.goTo(keepIndex);
  }

  zoomIn(point) {
    const z = ZOOM_STEPS.find((s) => s > this.zoom + 0.001) ?? ZOOM_MAX;
    this.setZoom(z, point);
  }

  zoomOut(point) {
    const z = [...ZOOM_STEPS].reverse().find((s) => s < this.zoom - 0.001) ?? ZOOM_MIN;
    this.setZoom(z, point);
  }

  #applyZoom(z, point) {
    if (!this.ctx) return;
    const anchor = this.#captureAnchor(point);
    this.zoom = z;
    this.#layout();
    this.#restoreAnchor(anchor);
    this.#emit('zoomchange');
    this.schedule();
  }

  #onResize() {
    const w = this.scroller.clientWidth;
    const h = this.scroller.clientHeight;
    if (w === this.lastWidth && h === this.lastHeight) return;
    this.lastWidth = w;
    this.lastHeight = h;
    if (!this.ctx || !w) return;
    const anchor = this.#captureAnchor();
    if (this.mode !== 'custom') {
      this.zoom = this.#fitZoom(this.mode);
      this.#emit('zoomchange');
    }
    this.#layout();
    this.#restoreAnchor(anchor);
    this.schedule();
  }

  // ── 이동 ──
  goTo(index) {
    if (!this.order.length) return;
    index = Math.max(0, Math.min(this.order.length - 1, index));
    const v = this.order[index];
    this.scroller.scrollTop = Math.max(0, v.top - (index === 0 ? V_PAD : GAP / 2));
    this.pendingNav = { index, top: this.scroller.scrollTop };
    if (this.current !== index) {
      this.current = index;
      this.#emit('pagechange');
    }
    this.schedule();
  }

  next() { this.goTo(this.current + 1); }
  prev() { this.goTo(this.current - 1); }

  /** 페이지 안의 특정 요소가 보이게 스크롤 */
  revealElement(el) {
    const r = el.getBoundingClientRect();
    const sr = this.scroller.getBoundingClientRect();
    const pad = 60;
    if (r.top < sr.top + pad || r.bottom > sr.bottom - pad) {
      this.scroller.scrollTop += r.top - sr.top - sr.height / 3;
    }
    if (r.left < sr.left || r.right > sr.right) {
      this.scroller.scrollLeft += r.left - sr.left - sr.width / 3;
    }
  }

  // ── 렌더링 ──
  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.#update(); });
  }

  #update() {
    if (!this.ctx || !this.order.length) return;
    const top = this.scroller.scrollTop;
    const bottom = top + this.scroller.clientHeight;
    const first = this.#indexAtY(top);
    let last = first;
    while (last + 1 < this.order.length && this.order[last + 1].top < bottom) last++;

    // 현재 페이지: 화면에 가장 많이 보이는 페이지
    let cur = first;
    if (this.pendingNav && this.pendingNav.index >= first - 1 && this.pendingNav.index <= last + 1) {
      cur = this.pendingNav.index;
    } else {
      let best = -1;
      for (let i = first; i <= last; i++) {
        const v = this.order[i];
        const vis = Math.min(bottom, v.top + v.h) - Math.max(top, v.top);
        if (vis > best + 1) { best = vis; cur = i; }
      }
    }
    if (cur !== this.current) {
      this.current = cur;
      this.#emit('pagechange');
    }

    const lo = Math.max(0, first - KEEP_AROUND);
    const hi = Math.min(this.order.length - 1, last + KEEP_AROUND);
    for (const v of this.order) {
      const i = Number(v.el.dataset.index);
      if ((i < lo || i > hi) && (v.canvas || v.task || v.pending || v.textDiv || v.errorEl)) this.#release(v);
    }
    const want = [];
    for (let i = first; i <= last; i++) want.push(this.order[i]);
    // 보이는 페이지를 다 그린 다음에 앞뒤 1쪽을 미리 그린다(첫 표시를 빠르게)
    const visibleDone = want.every((v) => v.key === this.#keyFor(v) || v.errorEl);
    if (visibleDone) {
      if (lo < first) want.push(this.order[lo]);
      if (hi > last) want.push(this.order[hi]);
      if (!this.firstPaintDone) { this.firstPaintDone = true; this.#emit('firstpaint'); }
    }
    for (const v of want) this.#ensure(v);
  }

  #keyFor(v) { return `${this.zoom}|${v.rotation}|${this.dpr}`; }

  #ensure(v) {
    const key = this.#keyFor(v);
    // 같은 조건에서 이미 실패한 페이지는 스크롤할 때마다 다시 그리지 않는다
    if (v.key === key || v.pending === key || v.errKey === key) return;
    this.#render(v, key);
  }

  async #render(v, key) {
    v.pending = key;
    if (v.task) { v.task.cancel(); v.task = null; }
    let page;
    try {
      page = await this.ctx.getPage(v.src);
    } catch {
      if (v.pending === key) { v.pending = null; this.#showError(v, key); }
      return;
    }
    if (v.pending !== key || !this.ctx) return;
    const rotation = (page.rotate + v.rot) % 360;
    const viewport = page.getViewport({ scale: this.zoom * CSS_UNITS, rotation });
    let out = this.dpr;
    const px = viewport.width * viewport.height;
    if (px * out * out > MAX_CANVAS_PIXELS) out = Math.sqrt(MAX_CANVAS_PIXELS / px);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width * out));
    canvas.height = Math.max(1, Math.floor(viewport.height * out));
    let task;
    try {
      task = page.render({
        canvas,
        viewport,
        transform: out !== 1 ? [out, 0, 0, out, 0, 0] : undefined,
        annotationMode: pdfjs.AnnotationMode.ENABLE,
      });
      v.task = task;
      await task.promise;
    } catch (e) {
      if (v.task === task) v.task = null;
      freeCanvas(canvas);
      if (isCancel(e) || v.pending !== key) return;
      v.pending = null;
      this.#showError(v, key);
      return;
    }
    if (v.task === task) v.task = null;
    if (v.pending !== key || !v.el.isConnected) { freeCanvas(canvas); return; }
    v.errorEl?.remove();
    v.errorEl = null;
    if (v.canvas) freeCanvas(v.canvas);
    v.el.prepend(canvas);
    v.canvas = canvas;
    v.key = key;
    v.pending = null;
    this.#emit('pagerendered', { view: v });
    this.schedule();
    this.#renderText(v, viewport, key);
  }

  async #renderText(v, viewport, key) {
    let tc;
    try { tc = await this.ctx.getText(v.src); } catch { return; }
    if (v.key !== key) return;
    v.textLayer?.cancel();
    v.textDiv?.remove();
    const div = document.createElement('div');
    div.className = 'textLayer';
    const tl = new pdfjs.TextLayer({ textContentSource: tc, container: div, viewport });
    v.textLayer = tl;
    v.textDiv = div;
    v.el.append(div);
    try { await tl.render(); } catch { return; }
    if (v.textDiv !== div) return;
    const end = document.createElement('div');
    end.className = 'endOfContent';
    div.append(end);
    div.addEventListener('pointerdown', () => div.classList.add('selecting'));
    v.textItems = tc.items;
    this.#emit('textlayer', { view: v });
  }

  #showError(v, key) {
    v.errKey = key;
    if (v.errorEl) return;
    const d = document.createElement('div');
    d.className = 'page-error';
    d.textContent = '이 페이지를 표시할 수 없습니다';
    v.el.append(d);
    v.errorEl = d;
    this.schedule();
  }

  #release(v) {
    if (v.task) { v.task.cancel(); v.task = null; }
    v.pending = null;
    if (v.canvas) { freeCanvas(v.canvas); v.canvas = null; }
    if (v.textLayer) { v.textLayer.cancel(); v.textLayer = null; }
    if (v.textDiv) { v.textDiv.remove(); v.textDiv = null; }
    if (v.errorEl) { v.errorEl.remove(); v.errorEl = null; }
    v.errKey = null;
    v.key = null;
    this.ctx?.pages.get(v.src)?.then((p) => { try { p.cleanup(); } catch { /* 렌더 중 */ } }, () => {});
  }

  rerenderAll() {
    for (const v of this.views.values()) v.key = null;
    this.schedule();
  }

  viewAt(index) { return this.order[index]; }
  viewById(id) { return this.views.get(id); }
  get currentView() { return this.order[this.current]; }

  /** 현재 페이지 텍스트 전체 선택 (Ctrl+A) */
  selectCurrentPageText() {
    const v = this.currentView;
    if (!v?.textDiv) return false;
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(v.textDiv);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
