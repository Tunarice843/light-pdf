// 인쇄(F-15): 현재 편집 상태대로 모든 페이지를 150dpi 이미지로 만든 뒤 브라우저 인쇄 창
import { $, openDialog, closeDialog, setProgress, status, friendlyError } from './ui.js';
import { pdfjs } from './viewer.js';

const DPI = 150;

export class Printer {
  constructor(app) {
    this.app = app;
    this.dlg = $('#dlg-print');
    this.root = $('#print-root');
    this.cancelled = false;
    this.busy = false;
    this.urls = [];
    $('#pr-cancel').addEventListener('click', () => { this.cancelled = true; closeDialog(this.dlg); });
    this.dlg.addEventListener('cancel', () => { this.cancelled = true; });
    window.addEventListener('afterprint', () => this.cleanup());
  }

  async print() {
    const app = this.app;
    if (!app.ctx || this.busy) return;
    this.busy = true;
    this.cancelled = false;
    this.cleanup();
    const pages = app.state.pages.slice();
    const ctx = app.ctx;
    const prog = $('#pr-progress');
    setProgress(prog, 0, pages.length, `0 / ${pages.length}쪽`);
    openDialog(this.dlg);
    const frag = document.createDocumentFragment();
    try {
      for (let i = 0; i < pages.length; i++) {
        if (this.cancelled) break;
        const p = pages[i];
        const page = await ctx.getPage(p.src);
        let rotation = (page.rotate + p.rot) % 360;
        const probe = page.getViewport({ scale: 1, rotation });
        // 가로 페이지: 이미지를 90° 돌려 세로 칸에 꽉 채우고, 그 용지는 @page lp-land(가로)로 돌려 바로 세운다
        const land = probe.width > probe.height;
        if (land) rotation = (rotation + 90) % 360;
        const viewport = page.getViewport({ scale: DPI / 72, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const div = document.createElement('div');
        div.className = 'print-page';
        if (land) div.classList.add('land');
        try {
          await page.render({
            canvas,
            viewport,
            intent: 'print',
            annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE,
          }).promise;
          const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
          const url = URL.createObjectURL(blob);
          this.urls.push(url);
          const img = document.createElement('img');
          img.src = url;
          img.alt = '';
          div.append(img);
        } catch {
          div.textContent = '이 페이지를 표시할 수 없습니다';
        } finally {
          canvas.width = 0; canvas.height = 0;
        }
        frag.append(div);
        setProgress(prog, i + 1, pages.length, `${i + 1} / ${pages.length}쪽`);
      }
      if (this.cancelled) { this.cleanup(); return; }
      this.root.append(frag);
      // 이미지 디코딩을 마친 뒤 인쇄 창을 연다
      await Promise.all(Array.from(this.root.querySelectorAll('img')).map((img) => img.decode().catch(() => {})));
      closeDialog(this.dlg);
      if (this.cancelled) { this.cleanup(); return; }
      window.print();
      // print()가 바로 돌아오는 환경 대비: 다음 인쇄 전에 정리됨
    } catch (e) {
      closeDialog(this.dlg);
      this.cleanup();
      const msg = friendlyError(e, '인쇄를 준비하지 못했습니다. 다시 시도해 보세요.');
      if (msg) status(msg, 'error');
    } finally {
      this.busy = false;
    }
  }

  cleanup() {
    this.root.replaceChildren();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }
}
