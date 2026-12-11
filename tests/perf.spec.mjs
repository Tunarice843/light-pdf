// PRD '성능 목표' 측정 (P-1 ~ P-5). 측정값은 테스트 결과의 annotation으로 남는다.
import { test, expect } from '@playwright/test';
import { EXPECT, gotoApp, addOpenQueue, openViaButton, waitSaved, inspectPdf, fixtureB64 } from './helpers.mjs';

const note = (desc) => test.info().annotations.push({ type: '측정', description: desc });

test.describe('성능', () => {
  test.use({ serviceWorkers: 'allow' });

  test('P-1 앱 처음 표시(설치 후) 1초 이내', async ({ page }) => {
    await gotoApp(page);
    // async 함수는 Promise가 참으로 판정돼 기다리지 않으므로 동기 함수로 기다린다
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    const t0 = Date.now();
    await page.reload();
    await expect(page.locator('#empty .empty-card')).toBeVisible();
    await page.waitForFunction(() => !!window.__lightPdf);
    const ms = Date.now() - t0;
    const nav = await page.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd));
    // 다시 연 화면이 설치된 서비스워커(캐시)에서 나왔는지
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    note(`다시 열기 ${ms}ms (DOMContentLoaded ${nav}ms)`);
    console.log(`P-1 ${ms}ms`);
    expect(ms).toBeLessThan(1000);
  });
});

test('P-2 10MB·100쪽 PDF 첫 페이지 표시 2초 이내', async ({ page }) => {
  await gotoApp(page);
  // 파일 준비(테스트용 base64 → 바이트 변환)는 시간 측정 전에 끝내 둔다. 실제 열기 창은 디스크에서 바로 읽는다.
  await page.evaluate((b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], 'big100.pdf', { type: 'application/pdf' });
    window.showOpenFilePicker = async () => [{ kind: 'file', name: 'big100.pdf', getFile: async () => file }];
  }, fixtureB64('big100.pdf'));
  const t0 = Date.now();
  await page.click('#empty-open');
  await expect(page.locator('#pages .page[data-index="0"] canvas')).toBeAttached({ timeout: 10_000 });
  const ms = Date.now() - t0;
  note(`${EXPECT.big100.mb}MB·100쪽 첫 페이지 ${ms}ms`);
  console.log(`P-2 ${ms}ms`);
  expect(ms).toBeLessThan(2000);
});

test('P-3 500쪽 PDF 스크롤 멈춤 없음, 탭 메모리 1GB 미만', async ({ page, context }) => {
  await gotoApp(page);
  await openViaButton(page, 'pages500.pdf');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  let worst = 0;
  for (let i = 0; i < 80; i++) {
    const t = await page.evaluate(async () => {
      const sc = window.__lightPdf.viewer.scroller;
      const t0 = performance.now();
      sc.scrollTop += sc.clientHeight * 3;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    });
    worst = Math.max(worst, t);
  }
  const { metrics } = await cdp.send('Performance.getMetrics');
  const heap = metrics.find((m) => m.name === 'JSHeapUsedSize').value;
  note(`스크롤 한 번 최악 ${worst.toFixed(0)}ms, JS 힙 ${(heap / 1048576).toFixed(0)}MB`);
  console.log(`P-3 worst ${worst}ms heap ${Math.round(heap/1048576)}MB`);
  expect(worst).toBeLessThan(250);
  expect(heap).toBeLessThan(1024 * 1048576);
});

test('P-4 100쪽 문서 전체 검색 3초 이내', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'pages100.pdf');
  await page.keyboard.press('Control+F');
  const t0 = Date.now();
  await page.fill('#search-input', 'lazy dog');
  await expect(page.locator('#search-count')).toHaveText('1 / 3000');
  const ms = Date.now() - t0;
  note(`100쪽 검색 ${ms}ms (결과 3000개)`);
  console.log(`P-4 ${ms}ms`);
  expect(ms).toBeLessThan(3000);
});

test('P-5 3개 파일(총 300쪽) 병합 10초 이내', async ({ page }) => {
  await gotoApp(page);
  await page.click('#empty-merge');
  await addOpenQueue(page, ['pages100.pdf', 'pages100.pdf', 'pages100.pdf']);
  await page.evaluate(() => { const q = window.__mock.openQueue; window.__mock.openQueue = [q.flat()]; });
  await page.click('#mg-add');
  await expect(page.locator('#mg-list .fi-sub')).toHaveText(['100쪽', '100쪽', '100쪽']);
  const t0 = Date.now();
  await page.click('#mg-save');
  const saved = await waitSaved(page);
  const ms = Date.now() - t0;
  const info = await inspectPdf(saved.b64);
  expect(info.count).toBe(300);
  note(`300쪽 병합 ${ms}ms`);
  console.log(`P-5 ${ms}ms`);
  expect(ms).toBeLessThan(10_000);
});
