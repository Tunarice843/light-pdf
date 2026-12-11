// 편집 상태: 원본 바이트는 그대로 두고 [{원본페이지번호, 추가회전}] 목록만 관리한다.
// 저장·추출·나누기·병합 시에만 pdf-lib로 새 파일을 만든다.

const MAX_HISTORY = 200; // 최소 50단계 요구 → 넉넉히

export class EditState extends EventTarget {
  constructor(pageCount) {
    super();
    this.nextId = 1;
    /** @type {{id:number, src:number, rot:number}[]} src=원본 0부터, rot=추가회전(0/90/180/270) */
    this.pages = Array.from({ length: pageCount }, (_, i) => ({ id: this.nextId++, src: i, rot: 0 }));
    this.undoStack = [];
    this.redoStack = [];
    this.saved = this.#key(this.pages);
  }

  get count() { return this.pages.length; }
  get dirty() { return this.#key(this.pages) !== this.saved; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  #key(pages) { return pages.map((p) => `${p.src}:${p.rot}`).join(','); }
  #snap() { return this.pages.map((p) => ({ ...p })); }
  #emit(kind) { this.dispatchEvent(new CustomEvent('change', { detail: { kind } })); }

  #commit(kind, mutate) {
    const before = this.#snap();
    const changed = mutate();
    if (changed === false) return false;
    this.undoStack.push(before);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
    this.#emit(kind);
    return true;
  }

  indexOf(id) { return this.pages.findIndex((p) => p.id === id); }
  byId(id) { return this.pages.find((p) => p.id === id); }

  rotate(ids, delta) {
    const set = new Set(ids);
    if (!set.size) return false;
    return this.#commit('rotate', () => {
      for (const p of this.pages) if (set.has(p.id)) p.rot = (((p.rot + delta) % 360) + 360) % 360;
    });
  }

  rotateAll(delta) { return this.rotate(this.pages.map((p) => p.id), delta); }

  /** 모든 페이지를 지우는 것은 막는다 → false */
  remove(ids) {
    const set = new Set(ids);
    if (!set.size) return false;
    if (this.pages.every((p) => set.has(p.id))) return false;
    return this.#commit('remove', () => { this.pages = this.pages.filter((p) => !set.has(p.id)); });
  }

  /** ids를 (현재 배열 기준) insertIndex 틈으로 옮긴다. */
  move(ids, insertIndex) {
    const set = new Set(ids);
    if (!set.size) return false;
    const moving = this.pages.filter((p) => set.has(p.id));
    const before = this.pages.slice(0, insertIndex).filter((p) => set.has(p.id)).length;
    const rest = this.pages.filter((p) => !set.has(p.id));
    const at = Math.max(0, Math.min(rest.length, insertIndex - before));
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    if (this.#key(next) === this.#key(this.pages) && next.every((p, i) => p.id === this.pages[i].id)) return false;
    return this.#commit('move', () => { this.pages = next; });
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.#snap());
    this.pages = this.undoStack.pop();
    this.#emit('undo');
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.#snap());
    this.pages = this.redoStack.pop();
    this.#emit('redo');
    return true;
  }

  markSaved() { this.saved = this.#key(this.pages); this.#emit('saved'); }
}

// ── pdf-lib 헬퍼 ─────────────────────────────
let libPromise = null;
export function loadPdfLib() {
  libPromise ??= import('../vendor/pdf-lib/pdf-lib.esm.min.js');
  return libPromise;
}

const norm = (deg) => (((deg % 360) + 360) % 360);

/**
 * 원본을 그대로 불러와 페이지 순서·삭제·회전만 바꿔 저장한다.
 * 원본의 텍스트·링크·양식 필드·주석·북마크가 그대로 남는다(F-14).
 */
export async function buildEditedPdf(bytes, entries, onProgress) {
  const { PDFDocument, PDFName, degrees } = await loadPdfLib();
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = doc.getPages();
  const baseRot = pages.map((p) => norm(p.getRotation().angle));
  // 페이지를 다시 끼워 넣으면 부모 노드가 바뀔 수 있으므로 상속 속성을 페이지에 직접 옮겨 둔다.
  for (const p of pages) {
    for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      const name = PDFName.of(key);
      if (!p.node.get(name)) {
        const v = p.node.getInheritableAttribute(name);
        if (v) p.node.set(name, v);
      }
    }
  }
  for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i);
  entries.forEach((e, i) => {
    const page = pages[e.src];
    doc.addPage(page);
    page.setRotation(degrees(norm(baseRot[e.src] + e.rot)));
    if (onProgress && i % 50 === 0) onProgress(i, entries.length);
  });
  return doc.save();
}

/**
 * 여러 원본에서 페이지를 골라 새 문서를 만든다(추출·나누기·병합).
 * @param {{bytes:Uint8Array, entries:{src:number, rot:number}[]}[]} parts
 */
export async function buildNewPdf(parts, onProgress, isCancelled) {
  const { PDFDocument, degrees } = await loadPdfLib();
  const out = await PDFDocument.create();
  const total = parts.reduce((n, p) => n + p.entries.length, 0);
  let done = 0;
  for (const part of parts) {
    const src = part.doc ?? (await PDFDocument.load(part.bytes, { updateMetadata: false }));
    const CHUNK = 25;
    for (let i = 0; i < part.entries.length; i += CHUNK) {
      if (isCancelled?.()) throw new DOMException('취소됨', 'AbortError');
      const slice = part.entries.slice(i, i + CHUNK);
      const copied = await out.copyPages(src, slice.map((e) => e.src));
      copied.forEach((page, k) => {
        const e = slice[k];
        const base = norm(page.getRotation().angle);
        page.setRotation(degrees(norm(base + e.rot)));
        out.addPage(page);
      });
      done += slice.length;
      onProgress?.(done, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return out.save();
}

/** 한 원본을 여러 번 쓰는 경우(나누기) pdf-lib 문서를 한 번만 불러온다. */
export async function loadLibDoc(bytes) {
  const { PDFDocument } = await loadPdfLib();
  return PDFDocument.load(bytes, { updateMetadata: false });
}
