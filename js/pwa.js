// 설치 버튼, 서비스워커 등록, 새 버전 안내, 오프라인 표시
import { $, openDialog, closeDialog, status } from './ui.js';

export function initPwa({ isDirty }) {
  // ── 설치 버튼 ──
  let deferred = null;
  const installBtn = $('#btn-install');
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    if (!standalone()) installBtn.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installBtn.hidden = true;
    status('앱을 설치했습니다. 이제 PDF를 더블클릭해 열 수 있습니다(처음 한 번은 허용 창이 뜹니다).', 'info', 10000);
  });
  installBtn.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch { /* 무시 */ }
    deferred = null;
    installBtn.hidden = true;
  });

  // ── 서비스워커 ──
  if (!('serviceWorker' in navigator)) return;
  const offline = $('#st-offline');
  const markReady = () => { if (navigator.serviceWorker.controller) offline.hidden = false; };
  let applying = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    markReady();
    if (applying) location.reload();
  });

  const dlg = $('#dlg-update');
  const stBtn = $('#st-update');
  let waiting = null;
  const showUpdate = (w) => {
    waiting = w;
    stBtn.hidden = false;
    $('#up-desc').textContent = isDirty()
      ? '저장하지 않은 편집이 있습니다. 먼저 저장한 뒤 적용하세요. (상태줄의 \'새 버전 적용\'으로 나중에 적용할 수 있습니다)'
      : '지금 적용하면 앱이 잠깐 새로 열립니다.';
    openDialog(dlg);
  };
  const apply = () => {
    if (!waiting) return;
    if (isDirty()) {
      closeDialog(dlg);
      status('저장하지 않은 편집이 있어 지금은 새 버전을 적용하지 않습니다. 저장한 뒤 상태줄의 \'새 버전 적용\'을 누르세요.', 'warn', 12000);
      return;
    }
    applying = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
    closeDialog(dlg);
  };
  $('#up-apply').addEventListener('click', apply);
  stBtn.addEventListener('click', () => { if (waiting) showUpdate(waiting); });

  const register = async () => {
    let reg;
    try {
      reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    } catch {
      return; // 등록 실패(예: 파일로 직접 연 경우) — 온라인 기능은 그대로 동작
    }
    if (!reg) return;
    markReady();
    const track = (w) => {
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
        if (w.state === 'activated') markReady();
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    track(reg.installing);
    reg.addEventListener('updatefound', () => track(reg.installing));
    navigator.serviceWorker.ready.then(markReady);
    // 앱을 열 때마다 새 버전 확인(오프라인이면 조용히 실패)
    reg.update().catch(() => {});
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
