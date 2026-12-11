// 테스트 공통 도구: 파일 선택·저장·폴더 창을 가짜 함수로 바꾸고, 저장된 바이트를 꺼내 검사한다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import { PDFDocument, PDFName } from '../vendor/pdf-lib/pdf-lib.esm.min.js';

const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
export const EXPECT = JSON.parse(readFileSync(FIX + 'expect.json', 'utf8'));
export const fixtureB64 = (name) => readFileSync(FIX + name).toString('base64');
export const fixtureBytes = (name) => new Uint8Array(readFileSync(FIX + name));

/** 페이지가 열리기 전에 가짜 파일 API를 심는다 */
export async function installMocks(page, { launchQueue = false } = {}) {
  await page.addInitScript(({ launchQueue }) => {
    const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bytesToB64 = (u8) => {
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const abort = () => new DOMException('사용자가 취소함', 'AbortError');
    const toBytes = async (d) => {
      if (d instanceof Uint8Array) return d;
      if (d instanceof ArrayBuffer) return new Uint8Array(d);
      if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      return new Uint8Array(await new Blob([d]).arrayBuffer());
    };
    const concat = (chunks) => {
      const n = chunks.reduce((a, c) => a + c.length, 0);
      const out = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      return out;
    };
    const M = (window.__mock = { openQueue: [], saved: [], dir: {}, saveOpts: [], printed: null, cancelSave: false, cancelDir: false });
    const fileHandle = (name, getBytes, onWrite) => ({
      kind: 'file',
      name,
      async getFile() { return new File([getBytes()], name, { type: 'application/pdf' }); },
      async createWritable() {
        const chunks = [];
        return {
          async write(d) { chunks.push(await toBytes(d)); },
          async close() { onWrite(concat(chunks)); },
          async abort() {},
        };
      },
      async isSameEntry(o) { return o === this; },
    });
    M.handleFor = ({ name, b64 }) => fileHandle(name, () => b64ToBytes(b64), () => {});
    window.showOpenFilePicker = async (opts) => {
      M.openOpts = opts;
      const next = M.openQueue.shift();
      if (!next) throw abort();
      return next.map((f) => M.handleFor(f));
    };
    window.showSaveFilePicker = async (opts) => {
      M.saveOpts.push({ suggestedName: opts.suggestedName, startIn: !!opts.startIn });
      if (M.cancelSave) throw abort();
      const name = M.saveAs || opts.suggestedName;
      let data = null;
      return fileHandle(name, () => data, (bytes) => { data = bytes; M.saved.push({ name, suggestedName: opts.suggestedName, b64: bytesToB64(bytes) }); });
    };
    window.showDirectoryPicker = async (opts) => {
      M.dirOpts = opts;
      if (M.cancelDir) throw abort();
      return {
        kind: 'directory',
        name: 'out',
        async getFileHandle(name, o = {}) {
          if (!(name in M.dir) && !o.create) throw new DOMException('없음', 'NotFoundError');
          if (!(name in M.dir)) M.dir[name] = null;
          return fileHandle(name, () => b64ToBytes(M.dir[name] || ''), (bytes) => { M.dir[name] = bytesToB64(bytes); });
        },
      };
    };
    window.print = () => {
      M.printed = {
        pages: document.querySelectorAll('#print-root .print-page').length,
        images: document.querySelectorAll('#print-root .print-page img').length,
        land: document.querySelectorAll('#print-root .print-page.land').length,
      };
    };
    if (launchQueue) {
      Object.defineProperty(window, 'launchQueue', {
        configurable: true,
        value: { setConsumer(fn) { window.__launchConsumer = fn; } },
      });
    }
  }, { launchQueue });
}

export async function gotoApp(page, opts) {
  await installMocks(page, opts);
  await page.goto('./');
  await expect(page.locator('#empty')).toBeVisible();
  await page.waitForFunction(() => !!window.__lightPdf);
}

/** 열기 버튼(또는 Ctrl+O)으로 파일 열기 */
export async function openViaButton(page, name, { wait = true, viaKey = false } = {}) {
  await page.evaluate(({ name, b64 }) => window.__mock.openQueue.push([{ name, b64 }]), { name, b64: fixtureB64(name) });
  if (viaKey) await page.keyboard.press('Control+O');
  else if (await page.locator('#empty').isVisible()) await page.click('#empty-open');
  else await page.click('#btn-open');
  if (!wait) return;
  await waitDoc(page, name);
}

export async function waitDoc(page, name) {
  await expect(page.locator('#doc-name')).toHaveText(name);
  await expect(page.locator('#pages .page canvas').first()).toBeAttached();
}

export async function addOpenQueue(page, names) {
  await page.evaluate((files) => window.__mock.openQueue.push(files), names.map((name) => ({ name, b64: fixtureB64(name) })));
}

/** 창에 파일을 끌어다 놓는다 (dragenter → 안내 표시 확인 → drop) */
export async function dropFiles(page, names, target = 'body') {
  const files = names.map((name) => ({ name, b64: fixtureB64(name) }));
  return page.evaluate(async ({ files, target }) => {
    const dt = new DataTransfer();
    for (const f of files) {
      const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bytes], f.name, { type: 'application/pdf' }));
    }
    const el = document.querySelector(target);
    const fire = (type) => el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 400, clientY: 300 }));
    fire('dragenter');
    fire('dragover');
    const overlay = document.querySelector('#drop-overlay');
    const shown = !overlay.hidden && overlay.textContent.includes('여기에 놓아서 열기');
    fire('drop');
    return { overlayShown: shown, overlayHiddenAfter: overlay.hidden };
  }, { files, target });
}

export async function savedList(page) {
  return page.evaluate(() => window.__mock.saved.map((s) => ({ name: s.name, suggestedName: s.suggestedName, b64: s.b64 })));
}

export async function waitSaved(page, n = 1) {
  await page.waitForFunction((n) => window.__mock.saved.length >= n, n);
  const list = await savedList(page);
  return list[n - 1];
}

/** pdf-lib으로 다시 열어 페이지 수·회전값 확인 */
export async function inspectPdf(b64) {
  const doc = await PDFDocument.load(Buffer.from(b64, 'base64'));
  const pages = doc.getPages();
  return {
    doc,
    count: pages.length,
    rotations: pages.map((p) => ((p.getRotation().angle % 360) + 360) % 360),
    sizes: pages.map((p) => { const { width, height } = p.getSize(); return [Math.round(width), Math.round(height)]; }),
    annots: pages.map((p) => {
      const arr = p.node.Annots();
      if (!arr) return [];
      return arr.asArray().map((ref) => {
        const a = doc.context.lookup(ref);
        const sub = a.get(PDFName.of('Subtype'))?.toString();
        const act = a.get(PDFName.of('A'));
        const uri = act ? doc.context.lookup(act)?.get(PDFName.of('URI'))?.decodeText?.() : undefined;
        return { subtype: sub, uri };
      });
    }),
  };
}

/** 앱 안의 pdf.js로 저장된 PDF의 쪽별 텍스트를 뽑는다 */
export async function pdfTexts(page, b64) {
  return page.evaluate(async (b64) => {
    const pdfjs = await import(new URL('vendor/pdfjs/pdf.mjs', location.href).href);
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const doc = await pdfjs.getDocument({
      data,
      cMapUrl: new URL('vendor/pdfjs/cmaps/', location.href).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', location.href).href,
    }).promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      out.push(tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim());
    }
    await doc.loadingTask.destroy();
    return out;
  }, b64);
}

export const thumbs = (page) => page.locator('#thumbs .thumb');
export const pageCount = (page) => page.evaluate(() => window.__lightPdf.state?.count ?? 0);
export const currentPage = (page) => page.evaluate(() => window.__lightPdf.viewer.current + 1);
export const order = (page) => page.evaluate(() => window.__lightPdf.state.pages.map((p) => p.src + 1));
