// 본문 검색(F-09): 입력 즉시 전체 검색, 모든 결과 강조, 현재 결과는 다른 색
import { $, status } from './ui.js';

// 소문자로 바꾸되 글자 수는 그대로 둔다('İ'처럼 길이가 바뀌는 글자는 원래대로). 강조 위치가 어긋나지 않게.
const fold = (s) => {
  const lower = s.toLowerCase();
  if (lower.length === s.length) return lower;
  return Array.from(s, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join('');
};

export class Search {
  constructor(viewer) {
    this.viewer = viewer;
    this.ctx = null;
    this.state = null;
    this.bar = $('#searchbar');
    this.input = $('#search-input');
    this.countEl = $('#search-count');
    this.query = '';
    this.matches = []; // {id, src, start, end}
    this.bySrc = new Map(); // src → [{start,end,idx}]
    this.cur = -1;
    this.token = 0;
    this.pageText = new Map(); // src → {text, starts}
    this.timer = 0;
    this.decorated = new Map(); // view id → div 목록

    this.input.addEventListener('input', () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.run(this.input.value), 120);
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(this.timer);
        if (this.input.value !== this.query) { this.run(this.input.value).then(() => this.step(e.shiftKey ? -1 : 1, true)); return; }
        this.step(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
    $('#search-next').addEventListener('click', () => this.step(1));
    $('#search-prev').addEventListener('click', () => this.step(-1));
    $('#search-close').addEventListener('click', () => this.close());
    viewer.addEventListener('textlayer', (e) => this.decorate(e.detail.view));
  }

  get isOpen() { return !this.bar.hidden; }

  setDocument(ctx, state) {
    this.ctx = ctx;
    this.state = state;
    this.pageText.clear();
    this.reset();
    if (this.isOpen && this.input.value) this.run(this.input.value);
  }

  clear() {
    this.ctx = null;
    this.state = null;
    this.pageText.clear();
    this.reset();
    this.close();
  }

  open() {
    if (!this.ctx) return;
    this.bar.hidden = false;
    this.input.focus();
    this.input.select();
    if (this.input.value && this.input.value !== this.query) this.run(this.input.value);
  }

  close() {
    if (this.bar.hidden) return;
    this.bar.hidden = true;
    this.query = '';
    this.reset();
    this.viewer.scroller.focus({ preventScroll: true });
  }

  reset() {
    this.token++;
    this.matches = [];
    this.bySrc.clear();
    this.cur = -1;
    this.countEl.textContent = '';
    this.countEl.classList.remove('none');
    this.#undecorateAll();
  }

  /** 편집으로 페이지 순서가 바뀌면 결과 순서를 다시 맞춘다 */
  reorder() {
    if (!this.query || !this.state) return;
    this.run(this.query, true);
  }

  async #textOf(src) {
    let t = this.pageText.get(src);
    if (t) return t;
    const tc = await this.ctx.getText(src);
    const starts = [];
    let text = '';
    for (const it of tc.items) {
      starts.push(text.length);
      const s = it.str ?? '';
      text += s;
      if (it.hasEOL) text += ' ';
    }
    t = { text: fold(text).replace(/\s/g, ' '), starts, items: tc.items, has: /\S/.test(text) };
    this.pageText.set(src, t);
    return t;
  }

  async run(raw, keepCurrent = false) {
    const q = fold(String(raw ?? '')).replace(/\s+/g, ' ').trim();
    const prevMatch = keepCurrent ? this.matches[this.cur] : null;
    this.reset();
    this.query = q;
    if (!q || !this.ctx) return;
    const token = this.token;
    this.countEl.textContent = '검색 중…';
    const pages = this.state.pages.slice();
    const startIdx = this.viewer.current;
    let anyText = false;
    let firstAtOrAfter = -1;
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      let t;
      try { t = await this.#textOf(p.src); } catch { continue; }
      if (token !== this.token) return;
      anyText ||= t.has;
      let list = this.bySrc.get(p.src);
      if (!list) {
        list = [];
        let pos = t.text.indexOf(q);
        while (pos !== -1) {
          list.push({ start: pos, end: pos + q.length });
          pos = t.text.indexOf(q, pos + q.length);
        }
        this.bySrc.set(p.src, list);
      }
      for (const m of list) {
        m.idx = this.matches.length;
        m.id = p.id;
        this.matches.push({ id: p.id, src: p.src, start: m.start, end: m.end, page: i });
        if (firstAtOrAfter < 0 && i >= startIdx) firstAtOrAfter = m.idx;
      }
      if (i % 20 === 19) this.#showCount(true);
    }
    if (token !== this.token) return;
    if (!this.matches.length) {
      this.countEl.textContent = '결과 없음';
      this.countEl.classList.add('none');
      if (!anyText) status('이 문서는 글자 정보가 없는 스캔본입니다.', 'warn', 8000);
      return;
    }
    if (prevMatch) {
      const same = this.matches.findIndex((m) => m.src === prevMatch.src && m.start === prevMatch.start);
      this.cur = same >= 0 ? same : 0;
    } else {
      this.cur = firstAtOrAfter >= 0 ? firstAtOrAfter : 0;
    }
    this.#showCount();
    this.#redecorateVisible();
    if (!keepCurrent) this.#reveal();
  }

  #showCount(partial = false) {
    const n = this.matches.length;
    this.countEl.classList.toggle('none', n === 0 && !partial);
    this.countEl.textContent = partial ? `${n}개 찾는 중…` : n ? `${this.cur + 1} / ${n}` : '결과 없음';
  }

  step(dir, fromStart = false) {
    if (!this.matches.length) return;
    if (fromStart) {
      // 방금 검색이 끝나 현재 결과가 이미 정해진 경우 그대로 보여준다
    } else {
      this.cur = (this.cur + dir + this.matches.length) % this.matches.length;
    }
    this.#showCount();
    this.#redecorateVisible();
    this.#reveal();
  }

  #reveal() {
    const m = this.matches[this.cur];
    if (!m) return;
    const index = this.state.indexOf(m.id);
    const v = this.viewer.viewById(m.id);
    const el = v?.textDiv?.querySelector('.hl.cur');
    if (el) { this.viewer.revealElement(el); return; }
    this.pendingReveal = m;
    this.viewer.goTo(index);
  }

  // ── 강조 표시 ──
  #redecorateVisible() {
    for (const v of this.viewer.views.values()) if (v.textDiv) this.decorate(v);
  }

  #undecorateAll() {
    for (const v of this.viewer.views.values()) this.#undecorate(v);
  }

  #undecorate(v) {
    const list = this.decorated.get(v.id);
    if (!list || !v.textLayer) { this.decorated.delete(v.id); return; }
    const strs = v.textLayer.textContentItemsStr;
    const divs = v.textLayer.textDivs;
    for (const i of list) if (divs[i]) divs[i].textContent = strs[i];
    this.decorated.delete(v.id);
  }

  decorate(v) {
    this.#undecorate(v);
    if (!this.query || !this.matches.length || !v.textLayer) return;
    const list = this.bySrc.get(v.src);
    const t = this.pageText.get(v.src);
    if (!list?.length || !t) return;
    const divs = v.textLayer.textDivs;
    const strs = v.textLayer.textContentItemsStr;
    if (divs.length !== t.starts.length) return; // 텍스트 레이어 구조가 다르면 강조 생략
    const curM = this.matches[this.cur];
    const touched = new Map(); // item → [{a,b,cur}]
    for (const m of list) {
      const isCur = curM && curM.id === v.id && curM.start === m.start;
      // 이 결과가 걸치는 항목들
      let i = upperBound(t.starts, m.start) - 1;
      for (; i < t.starts.length && t.starts[i] < m.end; i++) {
        if (i < 0) continue;
        const s = t.starts[i];
        const len = strs[i].length;
        const a = Math.max(0, m.start - s);
        const b = Math.min(len, m.end - s);
        if (b <= a) continue;
        if (!touched.has(i)) touched.set(i, []);
        touched.get(i).push({ a, b, cur: isCur });
      }
    }
    let curEl = null;
    for (const [i, parts] of touched) {
      const div = divs[i];
      const str = strs[i];
      div.textContent = '';
      let pos = 0;
      for (const { a, b, cur } of parts) {
        if (a > pos) div.append(str.slice(pos, a));
        const span = document.createElement('span');
        span.className = cur ? 'hl cur' : 'hl';
        span.textContent = str.slice(a, b);
        div.append(span);
        if (cur && !curEl) curEl = span;
        pos = b;
      }
      if (pos < str.length) div.append(str.slice(pos));
    }
    this.decorated.set(v.id, [...touched.keys()]);
    if (curEl && this.pendingReveal && this.pendingReveal.id === v.id) {
      this.pendingReveal = null;
      this.viewer.revealElement(curEl);
    }
  }
}

function upperBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= x) lo = mid + 1; else hi = mid;
  }
  return lo;
}
