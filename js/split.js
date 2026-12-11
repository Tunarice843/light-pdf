// PDF 나누기(F-13): N쪽씩 / 범위별 / 한 쪽씩 → 폴더 한 번 골라 모두 저장
import { $, $$, openDialog, setDisabled, isDisabled, setProgress, status, friendlyError, baseName } from './ui.js';
import { parseRangeGroups } from './ranges.js';
import { buildNewPdf, loadLibDoc } from './edit-state.js';
import { pickDirectory, uniqueFileHandle, writeHandle, downloadBytes } from './files.js';

const PREVIEW_MAX = 200;

export class Split {
  constructor(app) {
    this.app = app;
    this.dlg = $('#dlg-split');
    this.msg = $('#sp-msg');
    this.preview = $('#sp-preview');
    this.saveBtn = $('#sp-save');
    this.plan = null;
    this.busy = false;
    for (const r of $$('input[name="sp-mode"]')) r.addEventListener('change', () => this.update());
    $('#sp-every').addEventListener('input', () => { this.#setMode('every'); this.update(); });
    $('#sp-ranges').addEventListener('input', () => { this.#setMode('ranges'); this.update(); });
    $('#sp-ranges').addEventListener('focus', () => { this.#setMode('ranges'); this.update(); });
    $('#sp-every').addEventListener('focus', () => { this.#setMode('every'); this.update(); });
    this.saveBtn.addEventListener('click', () => this.save());
  }

  #setMode(m) { const r = $(`input[name="sp-mode"][value="${m}"]`); if (r && !r.checked) r.checked = true; }
  get mode() { return $('input[name="sp-mode"]:checked').value; }

  open() {
    if (!this.app.ctx) return;
    $('#sp-total').textContent = String(this.app.state.count);
    $('#sp-done').hidden = true;
    $('#sp-progress').hidden = true;
    openDialog(this.dlg);
    this.update();
  }

  /** 파일 목록 만들기: [[쪽번호...], ...] */
  groups() {
    const max = this.app.state.count;
    const mode = this.mode;
    if (mode === 'every') {
      const raw = $('#sp-every').value.trim();
      const n = Number(raw);
      if (!/^\d+$/.test(raw) || n < 1) return { ok: false, error: '몇 쪽씩 나눌지 1 이상의 숫자로 입력하세요.' };
      const out = [];
      for (let s = 1; s <= max; s += n) out.push(Array.from({ length: Math.min(n, max - s + 1) }, (_, i) => s + i));
      return { ok: true, groups: out };
    }
    if (mode === 'single') return { ok: true, groups: Array.from({ length: max }, (_, i) => [i + 1]) };
    return parseRangeGroups($('#sp-ranges').value, max);
  }

  names(count) {
    const base = baseName(this.app.ctx.name);
    const width = Math.max(2, String(count).length);
    return Array.from({ length: count }, (_, i) => `${base}_${String(i + 1).padStart(width, '0')}.pdf`);
  }

  update() {
    const r = this.groups();
    this.preview.replaceChildren();
    $('#sp-ranges').classList.toggle('invalid', !r.ok && this.mode === 'ranges' && !!$('#sp-ranges').value.trim());
    if (!r.ok) {
      this.plan = null;
      const empty = this.mode === 'ranges' && !$('#sp-ranges').value.trim();
      this.msg.textContent = empty ? '예: 1-3 / 4-10 / 11-20 (빗금으로 파일을 구분)' : r.error;
      this.msg.className = empty ? 'field-msg' : 'field-msg err';
      setDisabled(this.saveBtn, true, '나누는 방법을 바르게 입력하세요');
      return;
    }
    const names = this.names(r.groups.length);
    this.plan = r.groups.map((pages, i) => ({ pages, name: names[i] }));
    this.msg.textContent = `${this.plan.length}개 파일이 만들어집니다.`;
    this.msg.className = 'field-msg good';
    const frag = document.createDocumentFragment();
    this.plan.slice(0, PREVIEW_MAX).forEach((p) => {
      const li = document.createElement('li');
      const first = p.pages[0];
      const last = p.pages[p.pages.length - 1];
      const span = p.pages.length === 1 ? `${first}쪽` : (last - first + 1 === p.pages.length ? `${first}-${last}쪽` : `${p.pages.length}쪽`);
      li.textContent = `${p.name}  ·  ${span}`;
      frag.append(li);
    });
    if (this.plan.length > PREVIEW_MAX) {
      const li = document.createElement('li');
      li.textContent = `… 외 ${this.plan.length - PREVIEW_MAX}개`;
      frag.append(li);
    }
    this.preview.append(frag);
    setDisabled(this.saveBtn, this.busy);
  }

  async save() {
    if (isDisabled(this.saveBtn) || !this.plan || this.busy) return;
    const app = this.app;
    const plan = this.plan;
    // 폴더 창이 떠 있는 동안 다시 누르면 '창이 이미 열려 있음' 오류가 나므로 먼저 막는다
    this.busy = true;
    setDisabled(this.saveBtn, true);
    let dir;
    try {
      dir = await pickDirectory(app.ctx.handle || undefined);
    } catch (e) {
      this.busy = false;
      this.update();
      this.#fail(e);
      return;
    }
    if (!dir) { this.busy = false; this.update(); return; } // 취소
    const prog = $('#sp-progress');
    $('#sp-done').hidden = true;
    try {
      const doc = await loadLibDoc(app.ctx.bytes);
      const reserved = new Set();
      let saved = 0;
      for (const part of plan) {
        setProgress(prog, saved, plan.length, `저장하는 중… ${saved} / ${plan.length}`);
        const entries = part.pages.map((n) => app.state.pages[n - 1]).map((p) => ({ src: p.src, rot: p.rot }));
        const bytes = await buildNewPdf([{ doc, entries }]);
        if (dir === 'download') {
          downloadBytes(bytes, part.name);
        } else {
          const fh = await uniqueFileHandle(dir, part.name, reserved);
          await writeHandle(fh, bytes);
        }
        saved++;
      }
      prog.hidden = true;
      const done = $('#sp-done');
      done.hidden = false;
      done.textContent = `${saved}개 파일을 저장했습니다`;
      status(`${saved}개 파일을 저장했습니다`);
    } catch (e) {
      prog.hidden = true;
      this.#fail(e);
    } finally {
      this.busy = false;
      this.update();
    }
  }

  #fail(e) {
    const msg = friendlyError(e, '저장하지 못했습니다. 다른 폴더를 골라 보세요.');
    if (!msg) return;
    this.msg.textContent = msg;
    this.msg.className = 'field-msg err';
  }
}
