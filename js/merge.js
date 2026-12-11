// 여러 PDF 병합(F-11)
import { $, openDialog, closeDialog, setDisabled, isDisabled, setProgress, status, friendlyError, todayStamp, applyIcons } from './ui.js';
import { openPdf, pdfjs } from './viewer.js';
import { buildNewPdf } from './edit-state.js';
import { pickPdfFiles, normalizeSource, saveAs } from './files.js';

let seq = 0;

export class Merge {
  constructor(app) {
    this.app = app;
    this.dlg = $('#dlg-merge');
    this.listEl = $('#mg-list');
    this.items = [];
    this.saving = false;
    this.result = null;
    this.dragKey = null;

    $('#mg-add').addEventListener('click', () => this.#add());
    $('#mg-save').addEventListener('click', () => this.save());
    $('#mg-open-result').addEventListener('click', () => this.#openResult());
    this.listEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      const gone = this.items.find((it) => it.key === b.dataset.remove);
      if (gone?.thumbUrl) URL.revokeObjectURL(gone.thumbUrl);
      this.items = this.items.filter((it) => it !== gone);
      this.#render();
    });
    this.dlg.addEventListener('close', () => {
      for (const it of this.items) if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
      this.items = [];
      this.dlg.classList.remove('drag-over');
    });
    // 목록 안 끌어서 순서 바꾸기
    this.listEl.addEventListener('dragstart', (e) => {
      const li = e.target.closest('.file-item');
      if (!li) return;
      this.dragKey = li.dataset.key;
      li.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-light-pdf-merge', this.dragKey);
    });
    this.listEl.addEventListener('dragover', (e) => {
      if (!this.dragKey) return;
      e.preventDefault();
      const { li, after } = this.#target(e);
      for (const x of this.listEl.children) x.classList.remove('drop-before', 'drop-after');
      if (li) li.classList.add(after ? 'drop-after' : 'drop-before');
    });
    this.listEl.addEventListener('drop', (e) => {
      if (!this.dragKey) return;
      e.preventDefault();
      e.stopPropagation();
      const { li, after } = this.#target(e);
      const from = this.items.findIndex((x) => x.key === this.dragKey);
      const moving = this.items[from];
      if (li && moving && li.dataset.key !== moving.key) {
        this.items.splice(from, 1);
        let to = this.items.findIndex((x) => x.key === li.dataset.key);
        if (after) to++;
        this.items.splice(to, 0, moving);
      }
      this.dragKey = null;
      this.#render();
    });
    this.listEl.addEventListener('dragend', () => {
      this.dragKey = null;
      for (const x of this.listEl.children) x.classList.remove('drop-before', 'drop-after', 'dragging');
    });
    this.dlg.addEventListener('dragenter', (e) => {
      if (Array.from(e.dataTransfer?.types || []).includes('Files')) this.dlg.classList.add('drag-over');
    });
    this.dlg.addEventListener('dragleave', (e) => { if (!this.dlg.contains(e.relatedTarget)) this.dlg.classList.remove('drag-over'); });
    this.dlg.addEventListener('drop', () => this.dlg.classList.remove('drag-over'));
  }

  get isOpen() { return this.dlg.open; }

  #target(e) {
    const lis = Array.from(this.listEl.children);
    for (const li of lis) {
      const r = li.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) return { li, after: false };
    }
    return { li: lis[lis.length - 1], after: true };
  }

  async open(sources = []) {
    this.items = [];
    this.result = null;
    $('#mg-done').hidden = true;
    $('#mg-open-result').hidden = true;
    $('#mg-progress').hidden = true;
    $('#mg-error').hidden = true;
    const app = this.app;
    if (app.ctx && app.editable) {
      const it = { key: `m${++seq}`, kind: 'current', name: app.ctx.name, pages: app.state.count, status: 'ok' };
      this.items.push(it);
      this.#currentThumb(it);
    }
    this.#render();
    openDialog(this.dlg);
    if (sources.length) await this.addSources(sources);
  }

  async #add() {
    let picked;
    try { picked = await pickPdfFiles({ multiple: true }); } catch { picked = []; }
    if (picked.length) await this.addSources(picked);
  }

  async addSources(sources) {
    const fresh = sources.map((s) => ({ key: `m${++seq}`, kind: 'file', name: s.name || 'PDF', status: 'loading', src: s }));
    this.items.push(...fresh);
    this.#render();
    for (const it of fresh) {
      try {
        const data = await normalizeSource(it.src);
        it.name = data.name;
        it.bytes = data.bytes;
        it.handle = data.handle;
        let opened;
        try {
          opened = await openPdf(data.bytes, null);
        } catch (e) {
          if (e?.name === 'PasswordException') { it.status = 'bad'; it.error = '암호가 걸린 PDF는 합칠 수 없습니다'; continue; }
          it.status = 'bad'; it.error = 'PDF 파일을 열 수 없습니다(손상됐거나 PDF가 아님)'; continue;
        }
        if (opened.encrypted) {
          it.status = 'bad'; it.error = '암호가 걸린 PDF는 합칠 수 없습니다';
          await opened.pdf.loadingTask.destroy();
          continue;
        }
        it.pages = opened.pdf.numPages;
        it.status = 'ok';
        try { it.thumbUrl = await thumbFromPdf(opened.pdf, 0, 0); } catch { /* 썸네일 없음 */ }
        // 읽는 동안 목록에서 빠졌거나 창이 닫혔으면 썸네일을 바로 버린다
        if (it.thumbUrl && !this.items.includes(it)) { URL.revokeObjectURL(it.thumbUrl); it.thumbUrl = null; }
        await opened.pdf.loadingTask.destroy();
      } catch (e) {
        it.status = 'bad';
        it.error = friendlyError(e, '파일을 읽지 못했습니다');
      } finally {
        delete it.src;
        if (this.items.includes(it)) this.#render();
      }
    }
  }

  async #currentThumb(it) {
    const app = this.app;
    const first = app.state.pages[0];
    try {
      const page = await app.ctx.getPage(first.src);
      it.thumbUrl = await thumbFromPage(page, first.rot);
      if (!this.items.includes(it)) { URL.revokeObjectURL(it.thumbUrl); it.thumbUrl = null; return; }
      this.#render();
    } catch { /* 무시 */ }
  }

  #render() {
    const ul = this.listEl;
    ul.replaceChildren();
    for (const it of this.items) {
      const li = document.createElement('li');
      li.className = 'file-item';
      li.dataset.key = it.key;
      li.draggable = true;
      if (it.status === 'bad') li.classList.add('bad');
      const grip = document.createElement('span');
      grip.className = 'fi-grip';
      grip.dataset.icon = 'grip';
      const th = document.createElement('div');
      th.className = 'fi-thumb';
      if (it.thumbUrl) { const img = document.createElement('img'); img.src = it.thumbUrl; img.alt = ''; th.append(img); }
      const main = document.createElement('div');
      main.className = 'fi-main';
      const nm = document.createElement('div');
      nm.className = 'fi-name';
      nm.textContent = it.kind === 'current' ? `${it.name} (현재 문서)` : it.name;
      nm.title = it.name;
      const sub = document.createElement('div');
      sub.className = 'fi-sub';
      sub.textContent = it.status === 'loading' ? '읽는 중…' : it.status === 'bad' ? it.error : `${it.pages}쪽`;
      main.append(nm, sub);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'tb tb-sm';
      rm.dataset.icon = 'close';
      rm.dataset.remove = it.key;
      rm.dataset.tip = '목록에서 빼기';
      rm.setAttribute('aria-label', `${it.name} 빼기`);
      li.append(grip, th, main, rm);
      ul.append(li);
    }
    applyIcons(ul);
    $('#mg-empty').hidden = this.items.length > 0;
    const ok = this.items.filter((x) => x.status === 'ok').length;
    const bad = this.items.some((x) => x.status === 'bad');
    const loading = this.items.some((x) => x.status === 'loading');
    const err = $('#mg-error');
    if (bad) { err.hidden = false; err.textContent = '빨간 표시된 파일은 합칠 수 없습니다. ×를 눌러 목록에서 빼 주세요.'; }
    else err.hidden = true;
    const why = loading ? '파일을 읽는 중입니다' : bad ? '빨간 표시된 파일을 빼 주세요' : ok < 2 ? '파일을 2개 이상 추가하세요' : '';
    setDisabled($('#mg-save'), !!why || this.saving, why);
  }

  async save() {
    const btn = $('#mg-save');
    if (isDisabled(btn) || this.saving) return;
    const items = this.items.filter((x) => x.status === 'ok');
    const total = items.reduce((n, x) => n + x.pages, 0);
    const prog = $('#mg-progress');
    $('#mg-done').hidden = true;
    $('#mg-open-result').hidden = true;
    this.saving = true;
    setDisabled(btn, true);
    try {
      const app = this.app;
      const parts = items.map((it) => it.kind === 'current'
        ? { bytes: app.ctx.bytes, entries: app.state.pages.map((p) => ({ src: p.src, rot: p.rot })) }
        : { bytes: it.bytes, entries: Array.from({ length: it.pages }, (_, i) => ({ src: i, rot: 0 })) });
      const res = await saveAs(`병합_${todayStamp()}.pdf`, async () => {
        setProgress(prog, 0, total, `합치는 중… 0 / ${total}쪽`);
        const bytes = await buildNewPdf(parts, (d, t) => setProgress(prog, d, t, `합치는 중… ${d} / ${t}쪽`));
        setProgress(prog, total, total, '저장하는 중…');
        return bytes;
      }, { startIn: app.ctx?.handle || undefined });
      if (!res) { prog.hidden = true; return; }
      prog.hidden = true;
      this.result = res;
      const done = $('#mg-done');
      done.hidden = false;
      done.textContent = res.downloaded ? `다운로드 폴더에 저장했습니다: ${res.name} (${total}쪽)` : `저장했습니다: ${res.name} (${total}쪽)`;
      $('#mg-open-result').hidden = false;
      status(`합친 파일을 저장했습니다: ${res.name}`, 'info');
    } catch (e) {
      prog.hidden = true;
      const msg = friendlyError(e, '저장하지 못했습니다. 다른 위치나 이름으로 저장해 보세요.');
      if (msg) { const err = $('#mg-error'); err.hidden = false; err.textContent = msg; }
    } finally {
      this.saving = false;
      this.#render();
    }
  }

  async #openResult() {
    const r = this.result;
    if (!r) return;
    closeDialog(this.dlg);
    await this.app.openData({ name: r.name, bytes: r.bytes, handle: r.handle });
  }
}

async function thumbFromPdf(pdf, index, rot) {
  const page = await pdf.getPage(index + 1);
  return thumbFromPage(page, rot);
}

async function thumbFromPage(page, rot) {
  const rotation = (page.rotate + rot) % 360;
  const vp1 = page.getViewport({ scale: 1, rotation });
  const scale = Math.min(80 / vp1.width, 104 / vp1.height);
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  await page.render({ canvas, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  canvas.width = 0; canvas.height = 0;
  return URL.createObjectURL(blob);
}
