// 파일 열기·저장, launchQueue(더블클릭으로 열기), 끌어다 놓기
import { $, status } from './ui.js';

const PDF_TYPES = [{ description: 'PDF 문서', accept: { 'application/pdf': ['.pdf'] } }];
export const hasFsApi = () => typeof window.showSaveFilePicker === 'function';

export const isPdfName = (name) => /\.pdf$/i.test(name || '');

/** 핸들 또는 File → {name, bytes, handle} */
export async function readSource(src) {
  if (src && typeof src.getFile === 'function') {
    const file = await src.getFile();
    return { name: file.name || src.name, bytes: new Uint8Array(await file.arrayBuffer()), handle: src, size: file.size };
  }
  return { name: src.name, bytes: new Uint8Array(await src.arrayBuffer()), handle: null, size: src.size };
}

export async function sizeOf(src) {
  if (src && typeof src.getFile === 'function') return (await src.getFile()).size;
  return src.size;
}

/** 열기 창 (.pdf만). 취소하면 [] */
export async function pickPdfFiles({ multiple = false } = {}) {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      return await window.showOpenFilePicker({ types: PDF_TYPES, excludeAcceptAllOption: true, multiple, id: 'light-pdf-open' });
    } catch (e) {
      if (e?.name === 'AbortError') return [];
      throw e;
    }
  }
  // 지원하지 않는 브라우저: <input type=file>
  return new Promise((resolve) => {
    const input = $('#file-fallback');
    input.multiple = multiple;
    input.value = '';
    input.onchange = () => resolve(Array.from(input.files || []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/**
 * 다른 이름으로 저장 창을 먼저 띄우고(사용자 동작 유효시간 안에), 그다음 bytes를 만들어 쓴다.
 * @param {string} suggestedName
 * @param {() => Promise<Uint8Array>} makeBytes
 * @returns {Promise<{handle, name, bytes} | null>} 취소 시 null
 */
export async function saveAs(suggestedName, makeBytes, { startIn } = {}) {
  if (!hasFsApi()) {
    const bytes = await makeBytes();
    downloadBytes(bytes, suggestedName);
    status('이 브라우저는 저장 위치를 고를 수 없어 다운로드 폴더에 저장했습니다.', 'warn', 10000);
    return { handle: null, name: suggestedName, bytes, downloaded: true };
  }
  let handle;
  const opts = { suggestedName, types: PDF_TYPES, excludeAcceptAllOption: true, id: 'light-pdf-save' };
  if (startIn) opts.startIn = startIn;
  try {
    handle = await window.showSaveFilePicker(opts);
  } catch (e) {
    if (e?.name === 'AbortError') return null;
    if (startIn) {
      // startIn 핸들이 더는 유효하지 않으면 기본 위치로
      delete opts.startIn;
      try { handle = await window.showSaveFilePicker(opts); } catch (e2) { if (e2?.name === 'AbortError') return null; throw e2; }
    } else throw e;
  }
  const bytes = await makeBytes();
  await writeHandle(handle, bytes);
  return { handle, name: handle.name, bytes };
}

export async function writeHandle(handle, bytes) {
  const w = await handle.createWritable();
  try {
    await w.write(bytes);
    await w.close();
  } catch (e) {
    try { await w.abort(); } catch { /* 무시 */ }
    throw e;
  }
}

export function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** 폴더 선택 창. 취소 시 null */
export async function pickDirectory(startIn) {
  if (typeof window.showDirectoryPicker !== 'function') return 'download';
  const opts = { mode: 'readwrite', id: 'light-pdf-split' };
  if (startIn) opts.startIn = startIn;
  try {
    return await window.showDirectoryPicker(opts);
  } catch (e) {
    if (e?.name === 'AbortError') return null;
    if (startIn) {
      delete opts.startIn;
      try { return await window.showDirectoryPicker(opts); } catch (e2) { if (e2?.name === 'AbortError') return null; throw e2; }
    }
    throw e;
  }
}

/** 같은 이름이 있으면 '이름 (1).pdf'처럼 번호를 붙인다(덮어쓰지 않음). */
export async function uniqueFileHandle(dir, name, reserved = new Set()) {
  const m = /^(.*?)(\.[^.]*)?$/.exec(name);
  const stem = m[1];
  const ext = m[2] || '';
  for (let n = 0; n < 10000; n++) {
    const candidate = n === 0 ? name : `${stem} (${n})${ext}`;
    if (reserved.has(candidate.toLowerCase())) continue;
    let exists = true;
    try { await dir.getFileHandle(candidate); } catch (e) {
      if (e?.name === 'NotFoundError') exists = false;
      else if (e?.name === 'TypeMismatchError') exists = true; // 같은 이름의 폴더
      else throw e;
    }
    if (!exists) {
      reserved.add(candidate.toLowerCase());
      return dir.getFileHandle(candidate, { create: true });
    }
  }
  throw new Error('파일 이름을 정하지 못했습니다');
}

/** Windows에서 PDF 더블클릭 → launchQueue로 파일 받기 */
export function initLaunchQueue(onFiles) {
  if ('launchQueue' in window && window.launchQueue?.setConsumer) {
    window.launchQueue.setConsumer((params) => {
      const files = Array.from(params?.files || []);
      if (files.length) onFiles(files);
    });
  }
}

/** 창 전체 끌어다 놓기 */
export function initDropZone({ onFiles, isBlocked, onDialogDrop }) {
  const overlay = $('#drop-overlay');
  let depth = 0;
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const hide = () => { depth = 0; overlay.hidden = true; };

  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    if (!isBlocked()) overlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0 || e.relatedTarget === null && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) hide();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hide();
    const sources = collectDropped(e.dataTransfer);
    if (!sources.length) return;
    if (isBlocked()) { onDialogDrop?.(sources); return; }
    onFiles(sources);
  });
}

/** DataTransfer → [핸들 또는 File] (가능하면 핸들: 저장 창이 원본 폴더에서 시작) */
export function collectDropped(dt) {
  const out = [];
  const items = Array.from(dt.items || []).filter((it) => it.kind === 'file');
  if (items.length && typeof items[0].getAsFileSystemHandle === 'function') {
    const pending = items.map((it) => ({ file: it.getAsFile(), handleP: it.getAsFileSystemHandle() }));
    for (const p of pending) out.push(new DroppedSource(p.file, p.handleP));
    return out;
  }
  for (const f of Array.from(dt.files || [])) out.push(f);
  return out;
}

/** 드롭된 파일: File은 바로 쓰고, 핸들은 나중에 받아 둔다 */
class DroppedSource {
  constructor(file, handleP) {
    this.file = file;
    this.name = file?.name || '';
    this.size = file?.size || 0;
    this.handleP = Promise.resolve(handleP).catch(() => null);
  }
  async getFile() { return this.file; }
  async resolveHandle() {
    const h = await this.handleP;
    return h && h.kind === 'file' ? h : null;
  }
}

export async function normalizeSource(src) {
  if (src instanceof DroppedSource) {
    const handle = await src.resolveHandle();
    return { name: src.name, bytes: new Uint8Array(await src.file.arrayBuffer()), handle, size: src.size };
  }
  return readSource(src);
}
