// 일부 페이지 추출(F-12)
import { $, openDialog, closeDialog, setDisabled, isDisabled, status, friendlyError, baseName } from './ui.js';
import { parsePageRanges, formatPageList } from './ranges.js';
import { buildNewPdf } from './edit-state.js';
import { saveAs } from './files.js';

export class Extract {
  constructor(app) {
    this.app = app;
    this.dlg = $('#dlg-extract');
    this.input = $('#ex-input');
    this.msg = $('#ex-msg');
    this.saveBtn = $('#ex-save');
    this.result = null;
    this.input.addEventListener('input', () => this.validate());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.save(); }
    });
    this.saveBtn.addEventListener('click', () => this.save());
  }

  open() {
    const app = this.app;
    if (!app.ctx) return;
    $('#ex-total').textContent = String(app.state.count);
    const sel = app.thumbs.selectedIndexes().map((i) => i + 1);
    this.input.value = sel.length ? formatPageList(sel) : '';
    openDialog(this.dlg);
    this.validate();
    this.input.focus();
    this.input.select();
  }

  validate() {
    const max = this.app.state.count;
    const r = parsePageRanges(this.input.value, max);
    this.result = r.ok ? r.pages : null;
    if (!this.input.value.trim()) {
      this.msg.textContent = '예: 1-3, 5, 8-10';
      this.msg.className = 'field-msg';
      this.input.classList.remove('invalid');
      setDisabled(this.saveBtn, true, '추출할 페이지를 입력하세요');
      return;
    }
    if (r.ok) {
      this.msg.textContent = `${r.pages.length}쪽 추출`;
      this.msg.className = 'field-msg good';
      this.input.classList.remove('invalid');
      setDisabled(this.saveBtn, false);
    } else {
      this.msg.textContent = r.error;
      this.msg.className = 'field-msg err';
      this.input.classList.add('invalid');
      setDisabled(this.saveBtn, true, '페이지 범위를 고쳐 주세요');
    }
  }

  async save() {
    if (isDisabled(this.saveBtn) || !this.result) return;
    const app = this.app;
    const pages = this.result;
    const label = formatPageList(pages, ',');
    const short = label.length > 60 ? `${label.slice(0, 60)}…` : label;
    const name = `${baseName(app.ctx.name)}_p${short}.pdf`;
    const entries = pages.map((n) => app.state.pages[n - 1]).map((p) => ({ src: p.src, rot: p.rot }));
    setDisabled(this.saveBtn, true);
    try {
      const res = await saveAs(name, () => buildNewPdf([{ bytes: app.ctx.bytes, entries }]), { startIn: app.ctx.handle || undefined });
      if (!res) return;
      closeDialog(this.dlg);
      status(res.downloaded ? `${pages.length}쪽을 다운로드 폴더에 저장했습니다: ${res.name}` : `${pages.length}쪽을 추출해 저장했습니다: ${res.name}`);
    } catch (e) {
      const msg = friendlyError(e, '저장하지 못했습니다. 다른 위치나 이름으로 저장해 보세요.');
      if (msg) { this.msg.textContent = msg; this.msg.className = 'field-msg err'; }
    } finally {
      if (this.dlg.open) this.validate();
    }
  }
}
