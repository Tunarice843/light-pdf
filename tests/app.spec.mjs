// 가벼운 PDF — PRD '완료 기준' 자동 테스트 T-01 ~ T-19
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXPECT, gotoApp, openViaButton, waitDoc, addOpenQueue, dropFiles, waitSaved, savedList,
  inspectPdf, pdfTexts, thumbs, pageCount, currentPage, order, fixtureB64,
} from './helpers.mjs';
import { parsePageRanges, parseRangeGroups } from '../js/ranges.js';

const CSS = 96 / 72;
const A4W = 595.28;
const A4H = 841.89;

test('T-01 끌어다 놓기·열기 버튼으로 열리고 파일명·페이지 수가 맞게 표시됨', async ({ page }) => {
  await gotoApp(page);
  // 열기 버튼
  await openViaButton(page, 'korean.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 5');
  await expect(page.locator('#st-page')).toHaveText('1 / 5쪽');
  await expect(page).toHaveTitle(/korean\.pdf/);
  await expect(thumbs(page)).toHaveCount(5);
  // Ctrl+O 로 다른 파일 열기(교체)
  await openViaButton(page, 'rotated.pdf', { viaKey: true });
  await expect(page.locator('#page-count')).toHaveText('/ 3');
  // 끌어다 놓기: 놓는 동안 '여기에 놓아서 열기' 안내
  const r = await dropFiles(page, ['mixed.pdf']);
  expect(r.overlayShown).toBe(true);
  expect(r.overlayHiddenAfter).toBe(true);
  await waitDoc(page, 'mixed.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 4');
  await expect(page).toHaveTitle(/mixed\.pdf/);
  // 2개 이상 놓으면 병합 창이 그 파일들로 채워져 열림
  await dropFiles(page, ['korean.pdf', 'rotated.pdf']);
  await expect(page.locator('#dlg-merge')).toBeVisible();
  await expect(page.locator('#mg-list .file-item')).toHaveCount(3); // 현재 문서 + 2개
  await expect(page.locator('#mg-list .fi-sub').nth(1)).toHaveText('5쪽');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dlg-merge')).toBeHidden();
  // 저장 안 된 편집이 있으면 확인 창
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('#doc-dirty')).toBeVisible();
  await addOpenQueue(page, ['korean.pdf']);
  await page.click('#btn-open');
  await expect(page.locator('#dlg-confirm')).toBeVisible();
  await page.click('#cf-cancel');
  await expect(page.locator('#doc-name')).toHaveText('mixed.pdf');
});

test('T-02 launchQueue로 파일을 넘겨받으면 표시됨(모의 호출)', async ({ page }) => {
  await gotoApp(page, { launchQueue: true });
  const has = await page.evaluate(() => typeof window.__launchConsumer === 'function');
  expect(has).toBe(true);
  await page.evaluate((b64) => {
    const h = window.__mock.handleFor({ name: 'korean.pdf', b64 });
    window.__launchConsumer({ files: [h] });
  }, fixtureB64('korean.pdf'));
  await waitDoc(page, 'korean.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 5');
});

test('T-03 암호 틀리면 재입력, 맞으면 열림, 편집 버튼 비활성', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'encrypted.pdf', { wait: false });
  const dlg = page.locator('#dlg-password');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#pw-error')).toBeHidden();
  await page.fill('#pw-input', '0000');
  await page.press('#pw-input', 'Enter');
  await expect(page.locator('#pw-error')).toBeVisible();
  await expect(page.locator('#pw-error')).toHaveText('암호가 틀렸습니다. 다시 입력하세요.');
  await page.fill('#pw-input', '1234');
  await page.press('#pw-input', 'Enter');
  await waitDoc(page, 'encrypted.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 3');
  for (const id of ['#btn-save', '#btn-rot-left', '#btn-rot-right', '#btn-merge', '#btn-extract', '#btn-split']) {
    await expect(page.locator(id)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator(id)).toHaveAttribute('data-why', /암호가 걸린 PDF는 편집할 수 없습니다/);
  }
  // 말풍선으로 이유를 알림
  await page.hover('#btn-extract');
  await expect(page.locator('#tooltip')).toBeVisible();
  await expect(page.locator('#tooltip')).toContainText('암호가 걸린 PDF는 편집할 수 없습니다');
  // 보기·검색·인쇄는 가능
  await expect(page.locator('#btn-print')).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Control+F');
  await page.fill('#search-input', 'secret');
  await expect(page.locator('#search-count')).toHaveText('1 / 3');
  // 편집 단축키도 막힘
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('#doc-dirty')).toBeHidden();
  // 암호 창에서 취소하면 이전 문서 유지
  await openViaButton(page, 'encrypted.pdf', { wait: false });
  await expect(dlg).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(page.locator('#doc-name')).toHaveText('encrypted.pdf');
});

test('T-04 25%·400%·폭 맞춤·한 페이지 맞춤에서 페이지 크기가 기대값과 일치', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'korean.pdf');
  const box = () => page.locator('#pages .page').first().evaluate((el) => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }));
  const viewerSize = () => page.locator('#viewer').evaluate((el) => ({ w: el.clientWidth, h: el.clientHeight }));
  // 기본값: 폭 맞춤
  await expect(page.locator('#zoom-select')).toHaveValue('fit-width');
  let vs = await viewerSize();
  let b = await box();
  expect(Math.abs(b.w - (vs.w - 32))).toBeLessThanOrEqual(2);
  // 25%
  for (let i = 0; i < 20; i++) await page.keyboard.press('Control+Minus');
  await expect(page.locator('#st-zoom')).toHaveText('배율 25%');
  b = await box();
  expect(Math.abs(b.w - A4W * CSS * 0.25)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(b.h - A4H * CSS * 0.25)).toBeLessThanOrEqual(1.5);
  // 400%
  await page.selectOption('#zoom-select', '4');
  await expect(page.locator('#st-zoom')).toHaveText('배율 400%');
  b = await box();
  expect(Math.abs(b.w - A4W * CSS * 4)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(b.h - A4H * CSS * 4)).toBeLessThanOrEqual(1.5);
  await page.keyboard.press('Control+Equal');
  await expect(page.locator('#st-zoom')).toHaveText('배율 400%'); // 최대값 유지
  // 한 페이지 맞춤
  await page.click('#btn-fit-page');
  vs = await viewerSize();
  b = await box();
  const z = Math.min((vs.w - 32) / (A4W * CSS), (vs.h - 28) / (A4H * CSS));
  expect(Math.abs(b.h - A4H * CSS * z)).toBeLessThanOrEqual(1.5);
  expect(b.h).toBeLessThanOrEqual(vs.h);
  // 폭 맞춤 (Ctrl+0)
  await page.selectOption('#zoom-select', '1');
  await page.keyboard.press('Control+Digit0');
  await expect(page.locator('#zoom-select')).toHaveValue('fit-width');
  b = await box();
  expect(Math.abs(b.w - (vs.w - 32))).toBeLessThanOrEqual(2);
  // 창 크기가 바뀌면 맞춤 다시 적용
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForTimeout(300);
  vs = await viewerSize();
  b = await box();
  expect(Math.abs(b.w - (vs.w - 32))).toBeLessThanOrEqual(2);
  // Ctrl+휠: 브라우저 대신 앱 확대·축소
  const zBefore = await page.evaluate(() => window.__lightPdf.viewer.zoom);
  await page.mouse.move(600, 400);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await expect.poll(() => page.evaluate(() => window.__lightPdf.viewer.zoom)).toBeGreaterThan(zBefore);
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1); // 브라우저 자체 확대는 일어나지 않음
  // 확대해도 보던 페이지 유지
  await page.keyboard.press('End');
  await expect(page.locator('#st-page')).toHaveText('5 / 5쪽');
  await page.keyboard.press('Control+Equal');
  await page.waitForTimeout(200);
  expect(await currentPage(page)).toBe(5);
});

test('T-05 페이지 번호 입력·PageDown·End로 이동, 스크롤 시 번호 갱신', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'pages500.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 500');
  // 열자마자 사이드바에서 1쪽이 현재 페이지로 표시됨(다른 문서를 다시 열어도 마찬가지)
  await expect(page.locator('#thumbs .thumb.current .thumb-num')).toHaveText('1');
  await openViaButton(page, 'pages10.pdf');
  await expect(page.locator('#thumbs .thumb.current .thumb-num')).toHaveText('1');
  await openViaButton(page, 'pages500.pdf');
  await expect(page.locator('#thumbs .thumb.current .thumb-num')).toHaveText('1');
  await page.fill('#page-input', '120');
  await page.press('#page-input', 'Enter');
  await expect(page.locator('#page-input')).toHaveValue('120');
  await expect(page.locator('#st-page')).toHaveText('120 / 500쪽');
  await expect(page.locator('#thumbs .thumb.current .thumb-num')).toHaveText('120');
  await expect(page.locator('#pages .page[data-index="119"] .textLayer')).toContainText('Page 120');
  await page.keyboard.press('PageDown');
  await expect(page.locator('#page-input')).toHaveValue('121');
  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  await expect(page.locator('#page-input')).toHaveValue('119');
  await page.keyboard.press('End');
  await expect(page.locator('#page-input')).toHaveValue('500');
  await page.keyboard.press('Home');
  await expect(page.locator('#page-input')).toHaveValue('1');
  await page.click('#btn-next');
  await expect(page.locator('#page-input')).toHaveValue('2');
  await page.click('#btn-prev');
  await expect(page.locator('#page-input')).toHaveValue('1');
  // 스크롤하면 번호 갱신
  await page.evaluate(() => {
    const v = window.__lightPdf.viewer;
    v.scroller.scrollTop = v.order[249].top + 5;
  });
  await expect(page.locator('#page-input')).toHaveValue('250');
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 4000);
  await expect.poll(async () => Number(await page.inputValue('#page-input'))).toBeGreaterThan(250);
});

test('T-06 500쪽 문서에서 끝까지 스크롤해도 렌더링된 캔버스 수가 일정 수 이하 유지', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'pages500.pdf');
  const LIMIT = 8;
  let max = 0;
  const total = await page.evaluate(() => window.__lightPdf.viewer.scroller.scrollHeight);
  const steps = 60;
  for (let i = 1; i <= steps; i++) {
    await page.evaluate((y) => { window.__lightPdf.viewer.scroller.scrollTop = y; }, (total * i) / steps);
    await page.waitForTimeout(60);
    const n = await page.locator('#pages canvas').count();
    max = Math.max(max, n);
  }
  await expect(page.locator('#page-input')).toHaveValue('500');
  await expect(page.locator('#pages .page[data-index="499"] canvas')).toBeAttached();
  await expect(page.locator('#pages .page[data-index="499"] .textLayer')).toContainText('Page 500');
  const after = await page.locator('#pages canvas').count();
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize || 0);
  test.info().annotations.push({ type: '측정', description: `최대 캔버스 ${max}개, 마지막 ${after}개, JS 힙 ${(heap / 1048576).toFixed(0)}MB` });
  expect(max).toBeLessThanOrEqual(LIMIT);
  expect(after).toBeLessThanOrEqual(LIMIT);
  // 썸네일도 보이는 것만
  const thumbCanvases = await page.locator('#thumbs canvas').count();
  expect(thumbCanvases).toBeLessThan(30);
});

test('T-07 한글 문장을 드래그해 복사하면 클립보드 내용이 원문과 같음', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await gotoApp(page);
  await openViaButton(page, 'korean.pdf');
  const sentence = EXPECT.korean.sentence;
  const span = page.locator('#pages .page[data-index="0"] .textLayer span', { hasText: '뷰어로' }).first();
  await expect(span).toBeVisible();
  const spans = page.locator('#pages .page[data-index="0"] .textLayer > span');
  const all = await spans.evaluateAll((els) => els.map((e) => e.textContent));
  const startIdx = all.findIndex((t) => sentence.startsWith(t) && t.length > 0 && t.includes('가벼운'));
  let endIdx = startIdx;
  while (endIdx < all.length && !all.slice(startIdx, endIdx + 1).join('').replace(/\s/g, '').includes(sentence.replace(/\s/g, ''))) endIdx++;
  const first = await spans.nth(startIdx).boundingBox();
  const last = await spans.nth(endIdx).boundingBox();
  await page.mouse.move(first.x + 1, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move((first.x + last.x + last.width) / 2, first.y + first.height / 2, { steps: 5 });
  await page.mouse.move(last.x + last.width - 0.5, last.y + last.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Control+C');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip.trim()).toBe(sentence);
  // Ctrl+A: 현재 페이지 전체 선택
  await page.click('#pages .page[data-index="0"]', { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+A');
  const sel = await page.evaluate(() => getSelection().toString());
  expect(sel).toContain('가벼운 PDF 테스트 문서');
  expect(sel).toContain('이 문서는 자동 테스트용입니다.');
  expect(sel).not.toContain('둘째 쪽');
  // 임베드하지 않은 CJK 글꼴(CMap 필요)도 글자가 깨지지 않음
  await openViaButton(page, 'korean-nonembed.pdf');
  await expect(page.locator('#pages .page[data-index="0"] .textLayer')).toContainText(EXPECT.nonembed.text.replace(/ /g, '').slice(0, 2));
  const txt = (await page.locator('#pages .page[data-index="0"] .textLayer').textContent()).replace(/\s/g, '');
  expect(txt).toContain(EXPECT.nonembed.text.replace(/\s/g, ''));
});

test('T-08 한글 단어 검색 결과 수가 정확하고 Enter로 다음 결과 페이지 이동', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'korean.pdf');
  await page.keyboard.press('Control+F');
  await expect(page.locator('#searchbar')).toBeVisible();
  await expect(page.locator('#search-input')).toBeFocused();
  await page.keyboard.type('가벼운');
  const n = EXPECT.korean.search['가벼운'];
  await expect(page.locator('#search-count')).toHaveText(`1 / ${n}`);
  await expect(page.locator('#pages .page[data-index="0"] .hl')).toHaveCount(2);
  await expect(page.locator('#pages .hl.cur')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('#search-count')).toHaveText(`2 / ${n}`);
  await page.keyboard.press('Enter');
  await expect(page.locator('#search-count')).toHaveText(`3 / ${n}`);
  await expect.poll(() => currentPage(page)).toBe(2);
  await page.keyboard.press('Enter');
  await expect(page.locator('#search-count')).toHaveText(`4 / ${n}`);
  await expect.poll(() => currentPage(page)).toBe(4);
  await expect(page.locator('#pages .page[data-index="3"] .hl.cur')).toHaveCount(1);
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('#search-count')).toHaveText(`3 / ${n}`);
  await expect.poll(() => currentPage(page)).toBe(2);
  // 대소문자 무시
  await page.fill('#search-input', 'light');
  await expect(page.locator('#search-count')).toHaveText(new RegExp(`/ ${EXPECT.korean.search.light}$`));
  await page.fill('#search-input', '문서');
  await expect(page.locator('#search-count')).toHaveText(new RegExp(`/ ${EXPECT.korean.search['문서']}$`));
  await page.fill('#search-input', '없는단어');
  await expect(page.locator('#search-count')).toHaveText('결과 없음');
  await page.keyboard.press('Escape');
  await expect(page.locator('#searchbar')).toBeHidden();
  await expect(page.locator('#pages .hl')).toHaveCount(0);
});

test('T-09 오른쪽 회전 후 저장 → 회전값 +90, 원래 /Rotate 90 페이지는 180', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'rotated.pdf');
  const before = await inspectPdf(fixtureB64('rotated.pdf'));
  expect(before.rotations).toEqual([0, 90, 0]);
  // 1쪽: 썸네일 선택 후 툴바 오른쪽 회전
  await thumbs(page).nth(0).click();
  await page.click('#btn-rot-right');
  // 2쪽(/Rotate 90): Ctrl+]
  await thumbs(page).nth(1).click();
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('#doc-dirty')).toBeVisible();
  // 화면에 즉시 반영(1쪽은 가로로 넓어짐)
  const dims = await page.locator('#pages .page').first().evaluate((el) => [el.offsetWidth, el.offsetHeight]);
  expect(dims[0]).toBeGreaterThan(dims[1]);
  await page.keyboard.press('Control+S');
  const saved = await waitSaved(page);
  expect(saved.suggestedName).toBe('rotated_편집.pdf');
  const after = await inspectPdf(saved.b64);
  expect(after.count).toBe(3);
  expect(after.rotations).toEqual([90, 180, 0]);
  // 저장 후 '● 수정됨' 지우고 저장한 파일을 현재 문서로
  await expect(page.locator('#doc-dirty')).toBeHidden();
  await expect(page.locator('#doc-name')).toHaveText('rotated_편집.pdf');
  // 저장 창 취소 시 아무 메시지 없이 그대로
  await page.evaluate(() => { window.__mock.cancelSave = true; });
  await page.keyboard.press('Control+BracketLeft');
  await page.keyboard.press('Control+Shift+S');
  await page.waitForTimeout(300);
  await expect(page.locator('#st-msg')).toHaveText('');
  await expect(page.locator('#doc-dirty')).toBeVisible();
});

test('T-10 3·5쪽 삭제 + 1쪽을 맨 뒤로 이동 후 저장 → 페이지 수·순서 일치, 실행 취소 3번이면 원래대로', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1800 }); // 썸네일 8개가 한 화면에 보이도록
  await gotoApp(page);
  await openViaButton(page, 'pages10.pdf');
  // 3쪽 삭제(Delete 키)
  await thumbs(page).nth(2).click();
  await page.keyboard.press('Delete');
  await expect(thumbs(page)).toHaveCount(9);
  // 원래 5쪽 삭제(우클릭 메뉴)
  const idx5 = (await order(page)).indexOf(5);
  await thumbs(page).nth(idx5).click({ button: 'right' });
  await expect(page.locator('#menu')).toBeVisible();
  await page.click('#menu button[data-action="del"]');
  await expect(thumbs(page)).toHaveCount(8);
  expect(await order(page)).toEqual([1, 2, 4, 6, 7, 8, 9, 10]);
  // 1쪽을 끌어서 맨 뒤로 (놓일 위치 선 표시)
  const first = thumbs(page).nth(0);
  const last = thumbs(page).nth(7);
  await last.scrollIntoViewIfNeeded();
  const lb = await last.boundingBox();
  await first.hover();
  await page.mouse.down();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height - 4, { steps: 8 });
  await expect(page.locator('#thumb-drop-line')).toBeVisible();
  await page.mouse.up();
  expect(await order(page)).toEqual([2, 4, 6, 7, 8, 9, 10, 1]);
  await expect(page.locator('#doc-dirty')).toBeVisible();
  await expect(page).toHaveTitle(/^● /);
  // 모든 페이지를 지우는 것은 막음
  await thumbs(page).nth(0).click();
  await thumbs(page).nth(7).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(thumbs(page)).toHaveCount(8);
  await expect(page.locator('#st-msg')).toContainText('모든 페이지를 지울 수는 없습니다');
  // 실행 취소 3번 → 원래대로, 다시 실행 3번
  await page.click('#pages .page[data-index="0"]', { position: { x: 5, y: 5 } });
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Z');
  expect(await order(page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await expect(page.locator('#doc-dirty')).toBeHidden();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Y');
  expect(await order(page)).toEqual([2, 4, 6, 7, 8, 9, 10, 1]);
  // 저장 → 페이지 수·순서
  await page.click('#btn-save');
  const saved = await waitSaved(page);
  const info = await inspectPdf(saved.b64);
  expect(info.count).toBe(8);
  const texts = await pdfTexts(page, saved.b64);
  expect(texts).toEqual(['Page 2', 'Page 4', 'Page 6', 'Page 7', 'Page 8', 'Page 9', 'Page 10', 'Page 1']);
  // 50단계 이상 실행 취소
  await openViaButton(page, 'pages10.pdf');
  for (let i = 0; i < 55; i++) await page.evaluate(() => window.__lightPdf.rotate(90));
  for (let i = 0; i < 55; i++) await page.evaluate(() => window.__lightPdf.undo());
  await expect(page.locator('#doc-dirty')).toBeHidden();
});

test('T-11 3개 파일 순서를 바꿔 병합 → 총 페이지 수·순서 일치, 암호 PDF는 거부', async ({ page }) => {
  await gotoApp(page);
  await page.click('#empty-merge');
  await expect(page.locator('#dlg-merge')).toBeVisible();
  await addOpenQueue(page, ['korean.pdf', 'rotated.pdf', 'mixed.pdf']);
  await page.evaluate(() => {
    const q = window.__mock.openQueue;
    window.__mock.openQueue = [q.flat()];
  });
  await page.click('#mg-add');
  const items = page.locator('#mg-list .file-item');
  await expect(items).toHaveCount(3);
  await expect(page.locator('#mg-list .fi-sub')).toHaveText(['5쪽', '3쪽', '4쪽']);
  await expect(page.locator('#mg-list .fi-thumb img')).toHaveCount(3);
  // mixed.pdf를 맨 위로 끌어 올리기
  const top = await items.nth(0).boundingBox();
  await items.nth(2).hover();
  await page.mouse.down();
  await page.mouse.move(top.x + top.width / 2, top.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#mg-list .fi-name')).toHaveText(['mixed.pdf', 'korean.pdf', 'rotated.pdf']);
  // 암호 PDF를 넣으면 그 파일만 빨간 표시 + 저장 막힘
  await addOpenQueue(page, ['encrypted.pdf']);
  await page.click('#mg-add');
  await expect(items).toHaveCount(4);
  await expect(items.nth(3)).toHaveClass(/bad/);
  await expect(items.nth(3).locator('.fi-sub')).toHaveText('암호가 걸린 PDF는 합칠 수 없습니다');
  await expect(page.locator('#mg-save')).toHaveAttribute('aria-disabled', 'true');
  await items.nth(3).locator('[data-remove]').click();
  await expect(items).toHaveCount(3);
  await expect(page.locator('#mg-save')).not.toHaveAttribute('aria-disabled', 'true');
  await page.click('#mg-save');
  const saved = await waitSaved(page);
  expect(saved.suggestedName).toMatch(/^병합_\d{8}\.pdf$/);
  const info = await inspectPdf(saved.b64);
  expect(info.count).toBe(12);
  expect(info.rotations).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 90, 0]);
  const texts = await pdfTexts(page, saved.b64);
  expect(texts[0]).toContain('Mixed 1');
  expect(texts[3]).toContain('Mixed 4');
  expect(texts[4]).toContain('가벼운 PDF 테스트 문서');
  expect(texts[8]).toContain('다섯째 쪽');
  expect(texts[9]).toContain('Rotated sample 1');
  expect(texts[11]).toContain('Rotated sample 3');
  await expect(page.locator('#mg-done')).toContainText('저장했습니다');
  // '합친 파일 열기'
  await page.click('#mg-open-result');
  await waitDoc(page, saved.name);
  await expect(page.locator('#page-count')).toHaveText('/ 12');
});

test('T-12 1-3, 5, 8~10은 7쪽 추출, 0·600·3-1·가는 오류 표시', async ({ page }) => {
  // 범위 해석 함수 단위 검사
  expect(parsePageRanges('1-3, 5, 8~10', 10)).toEqual({ ok: true, pages: [1, 2, 3, 5, 8, 9, 10] });
  expect(parsePageRanges('１－３，５，８〜１０', 10).pages).toEqual([1, 2, 3, 5, 8, 9, 10]);
  expect(parsePageRanges('3, 1-3, 3', 10).pages).toEqual([3, 1, 2]);
  for (const bad of ['0', '600', '3-1', '가']) expect(parsePageRanges(bad, 500).ok).toBe(false);
  expect(parseRangeGroups('1-3 / 4-10 / 11-20', 20).groups.length).toBe(3);

  await gotoApp(page);
  await openViaButton(page, 'pages10.pdf');
  // 썸네일 선택이 있으면 그 범위로 미리 채움
  await thumbs(page).nth(1).click();
  await thumbs(page).nth(3).click({ modifiers: ['Control'] });
  await page.click('#btn-extract');
  await expect(page.locator('#ex-input')).toHaveValue('2, 4');
  const msg = page.locator('#ex-msg');
  const cases = [
    ['0', /0쪽은 없습니다/],
    ['600', /600쪽은 없습니다/],
    ['3-1', /앞 숫자가 뒤 숫자보다 큽니다/],
    ['가', /알 수 없는 형식/],
  ];
  for (const [input, re] of cases) {
    await page.fill('#ex-input', input);
    await expect(msg).toHaveText(re);
    await expect(msg).toHaveClass(/err/);
    await expect(page.locator('#ex-save')).toHaveAttribute('aria-disabled', 'true');
    const color = await msg.evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe('rgb(198, 40, 40)');
  }
  await page.fill('#ex-input', '1-3, 5, 8~10');
  await expect(msg).toHaveText('7쪽 추출');
  await expect(page.locator('#ex-save')).not.toHaveAttribute('aria-disabled', 'true');
  // 회전 상태 반영 확인을 위해 원래 2쪽을 미리 회전해 둠
  await page.keyboard.press('Escape');
  await thumbs(page).nth(1).click();
  await page.keyboard.press('Control+BracketRight');
  await page.click('#btn-extract');
  await page.fill('#ex-input', '1-3, 5, 8~10');
  await page.click('#ex-save');
  const saved = await waitSaved(page);
  expect(saved.suggestedName).toBe('pages10_p1-3,5,8-10.pdf');
  const info = await inspectPdf(saved.b64);
  expect(info.count).toBe(7);
  expect(info.rotations).toEqual([0, 90, 0, 0, 0, 0, 0]);
  const texts = await pdfTexts(page, saved.b64);
  expect(texts).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 5', 'Page 8', 'Page 9', 'Page 10']);
});

test('T-13 500쪽을 100쪽씩 나누면 5개 파일, 범위별 나누기 파일 수 일치, 같은 이름 있을 때 번호 붙음', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'pages500.pdf');
  // 같은 이름의 파일이 폴더에 이미 있음
  await page.evaluate(() => { window.__mock.dir['pages500_01.pdf'] = 'AAAA'; });
  await page.click('#btn-split');
  await page.fill('#sp-every', '100');
  await expect(page.locator('#sp-msg')).toHaveText('5개 파일이 만들어집니다.');
  await expect(page.locator('#sp-preview li')).toHaveCount(5);
  await expect(page.locator('#sp-preview li').first()).toContainText('pages500_01.pdf');
  await page.click('#sp-save');
  await expect(page.locator('#sp-done')).toHaveText('5개 파일을 저장했습니다', { timeout: 60_000 });
  const dir = await page.evaluate(() => window.__mock.dir);
  expect(Object.keys(dir).sort()).toEqual(['pages500_01 (1).pdf', 'pages500_01.pdf', 'pages500_02.pdf', 'pages500_03.pdf', 'pages500_04.pdf', 'pages500_05.pdf']);
  expect(dir['pages500_01.pdf']).toBe('AAAA'); // 덮어쓰지 않음
  const p1 = await inspectPdf(dir['pages500_01 (1).pdf']);
  const p5 = await inspectPdf(dir['pages500_05.pdf']);
  expect(p1.count).toBe(100);
  expect(p5.count).toBe(100);
  const t5 = await pdfTexts(page, dir['pages500_05.pdf']);
  expect(t5[0]).toBe('Page 401');
  expect(t5[99]).toBe('Page 500');
  // 범위별 나누기
  await page.check('input[name="sp-mode"][value="ranges"]');
  await page.fill('#sp-ranges', '1-3 / 4-10 / 11-20');
  await expect(page.locator('#sp-msg')).toHaveText('3개 파일이 만들어집니다.');
  await page.fill('#sp-ranges', '1-3 / 4-600');
  await expect(page.locator('#sp-msg')).toHaveText(/600쪽은 없습니다/);
  await expect(page.locator('#sp-save')).toHaveAttribute('aria-disabled', 'true');
  await page.fill('#sp-ranges', '1-3 / 4-10 / 11-20');
  await page.evaluate(() => { window.__mock.dir = {}; });
  await page.click('#sp-save');
  await expect(page.locator('#sp-done')).toHaveText('3개 파일을 저장했습니다');
  const dir2 = await page.evaluate(() => window.__mock.dir);
  expect(Object.keys(dir2).sort()).toEqual(['pages500_01.pdf', 'pages500_02.pdf', 'pages500_03.pdf']);
  expect((await inspectPdf(dir2['pages500_02.pdf'])).count).toBe(7);
  // 한 쪽씩
  await page.check('input[name="sp-mode"][value="single"]');
  await expect(page.locator('#sp-msg')).toHaveText('500개 파일이 만들어집니다.');
  await expect(page.locator('#sp-preview li').first()).toContainText('pages500_001.pdf');
  // 폴더 창 취소 → 아무 일 없음
  await page.evaluate(() => { window.__mock.cancelDir = true; window.__mock.dir = {}; });
  await page.click('#sp-save');
  await page.waitForTimeout(300);
  expect(Object.keys(await page.evaluate(() => window.__mock.dir))).toHaveLength(0);
});

test('T-14 저장한 파일에서 텍스트·링크·양식 필드가 그대로 남아 있음', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'links-forms.pdf');
  await thumbs(page).nth(1).click();
  await page.keyboard.press('Control+BracketRight');
  await page.keyboard.press('Control+S');
  const saved = await waitSaved(page);
  const info = await inspectPdf(saved.b64);
  expect(info.count).toBe(2);
  expect(info.rotations).toEqual([0, 90]);
  const form = info.doc.getForm();
  const names = form.getFields().map((f) => f.getName()).sort();
  expect(names).toEqual(['agree', 'name']);
  expect(form.getTextField('name').getText()).toBe('Hong Gildong');
  expect(form.getCheckBox('agree').isChecked()).toBe(true);
  const link = info.annots[0].find((a) => a.subtype === '/Link');
  expect(link?.uri).toBe(EXPECT.linksForms.uri);
  expect(info.annots[0].filter((a) => a.subtype === '/Widget').length).toBe(2);
  const texts = await pdfTexts(page, saved.b64);
  expect(texts[0]).toContain('Link and form test');
  expect(texts[1]).toContain('Second page');
  // 페이지를 이미지로 바꾸지 않음(원본 내용 스트림 유지)
  expect(Buffer.from(saved.b64, 'base64').length).toBeLessThan(50_000);
});

test('T-15 인쇄 버튼 → 페이지 수만큼 인쇄용 이미지 생성 후 window.print 호출', async ({ page }) => {
  await gotoApp(page);
  await openViaButton(page, 'mixed.pdf');
  // 편집 상태 반영: 4쪽 삭제
  await thumbs(page).nth(3).click();
  await page.keyboard.press('Delete');
  await expect(thumbs(page)).toHaveCount(3);
  await page.click('#btn-print');
  await page.waitForFunction(() => window.__mock.printed);
  const printed = await page.evaluate(() => window.__mock.printed);
  expect(printed).toEqual({ pages: 3, images: 3, land: 1 });
  // 150dpi
  const w = await page.evaluate(() => {
    const img = document.querySelector('#print-root img');
    return img ? img.naturalWidth : null;
  });
  if (w !== null) expect(Math.abs(w - Math.floor((595.28 / 72) * 150))).toBeLessThanOrEqual(1);
  // Ctrl+P 도 앱 인쇄
  await page.evaluate(() => { window.__mock.printed = null; });
  await page.keyboard.press('Control+P');
  await page.waitForFunction(() => window.__mock.printed);
  // 준비 중 취소 (편집이 남아 있으므로 확인 창에서 '저장 안 하고 열기')
  await openViaButton(page, 'pages500.pdf', { wait: false });
  await page.click('#cf-ok');
  await waitDoc(page, 'pages500.pdf');
  await page.evaluate(() => { window.__mock.printed = null; });
  await page.click('#btn-print');
  await expect(page.locator('#dlg-print')).toBeVisible();
  await expect(page.locator('#pr-progress .label')).toContainText('/ 500쪽');
  await page.click('#pr-cancel');
  await expect(page.locator('#dlg-print')).toBeHidden();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__mock.printed)).toBeNull();
});

test.describe('서비스워커', () => {
  test.use({ serviceWorkers: 'allow' });

  // 서비스워커 활성화(=앱 파일 214개 캐시 완료)를 실제로 기다린다.
  // waitForFunction에 async 함수를 넘기면 Promise 자체가 참으로 판정돼 기다리지 않으므로 expect.poll을 쓴다.
  // 배포 직후 CDN이 차가우면 캐시에 수십 초 걸릴 수 있다.
  const waitSwActive = (p, { controlled = false } = {}) => expect.poll(() => p.evaluate(async (controlled) => {
    const reg = await navigator.serviceWorker.getRegistration();
    return !!(reg?.active && (!controlled || navigator.serviceWorker.controller));
  }, controlled), { timeout: 120_000, intervals: [250, 500, 1000] }).toBe(true);

  test('T-16 서비스워커 등록 후 네트워크를 끄고 새로고침해도 앱이 열리고 한글 PDF가 표시됨', async ({ page, context }) => {
    test.setTimeout(240_000);
    await gotoApp(page);
    await waitSwActive(page, { controlled: true });
    await expect(page.locator('#st-offline')).toBeVisible();
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys.find((k) => k.startsWith('light-pdf-')));
      return (await c.keys()).length;
    });
    expect(cached).toBeGreaterThan(200);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#empty')).toBeVisible();
    await page.waitForFunction(() => !!window.__lightPdf);
    await openViaButton(page, 'korean.pdf');
    await expect(page.locator('#pages .page[data-index="0"] .textLayer')).toContainText('가벼운 PDF 테스트 문서');
    await openViaButton(page, 'korean-nonembed.pdf'); // CMap도 캐시에서
    const txt = (await page.locator('#pages .page[data-index="0"] .textLayer').textContent()).replace(/\s/g, '');
    expect(txt).toContain(EXPECT.nonembed.text.replace(/\s/g, ''));
    await context.setOffline(false);
  });

  test('T-19 매니페스트 검사: 설치 가능 조건 충족, file_handlers에 .pdf 포함', async ({ page, context, browserName }) => {
    test.setTimeout(240_000);
    await gotoApp(page);
    const m = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
    expect(m.name).toBe('가벼운 PDF');
    expect(m.short_name).toBe('가벼운 PDF');
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('./');
    expect(m.scope).toBe('./');
    expect(m.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(m.icons.some((i) => i.sizes === '512x512')).toBe(true);
    expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    const fh = m.file_handlers?.[0];
    expect(fh.action).toBe('./');
    expect(fh.accept['application/pdf']).toContain('.pdf');
    expect(m.launch_handler.client_mode).toBe('navigate-new');
    for (const icon of m.icons) {
      const res = await page.request.get(new URL(icon.src, page.url()).href);
      expect(res.ok()).toBe(true);
    }
    expect(browserName).toBe('chromium');
    // 설치 가능 여부는 시크릿 창이 아닌 일반 프로필에서만 판정되므로 영구 프로필로 다시 연다
    const dir = mkdtempSync(join(tmpdir(), 'light-pdf-install-'));
    const persistent = await chromium.launchPersistentContext(dir, { channel: test.info().project.use.channel, serviceWorkers: 'allow' });
    try {
      const p = persistent.pages()[0] || (await persistent.newPage());
      await p.goto(page.url());
      await waitSwActive(p);
      const cdp = await persistent.newCDPSession(p);
      const { url, errors } = await cdp.send('Page.getAppManifest');
      expect(url).toMatch(/manifest\.webmanifest$/);
      expect(errors.filter((e) => e.critical)).toEqual([]);
      const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
      expect(installabilityErrors).toEqual([]);
    } finally {
      await persistent.close();
    }
    void context;
  });
});

test('T-17 앱 실행 중 외부 도메인 요청이 0건', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL).origin + '/';
  const external = [];
  const all = [];
  context.on('request', (req) => {
    const u = req.url();
    all.push(u);
    if (!u.startsWith(origin) && !/^(blob:|data:)/.test(u)) external.push(u);
  });
  await gotoApp(page);
  await openViaButton(page, 'korean.pdf');
  await page.keyboard.press('Control+F');
  await page.keyboard.type('문서');
  await expect(page.locator('#search-count')).toHaveText(/\/ /);
  await openViaButton(page, 'korean-nonembed.pdf');
  await openViaButton(page, 'scan.pdf');
  await openViaButton(page, 'links-forms.pdf');
  await page.click('#btn-print');
  await page.waitForFunction(() => window.__mock.printed);
  await page.click('#btn-merge');
  await page.keyboard.press('Escape');
  test.info().annotations.push({ type: '측정', description: `요청 ${all.length}건 중 외부 ${external.length}건` });
  expect(external).toEqual([]);
  // CSP 메타 태그
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("img-src 'self' blob: data:");
  expect(csp).toContain("worker-src 'self' blob:");
});

test('T-18 손상 파일·스캔 PDF에서 안내 문구가 뜨고 앱이 멈추지 않음', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoApp(page);
  await openViaButton(page, 'korean.pdf');
  // 손상된 PDF → 안내 + 이전 문서 유지
  await openViaButton(page, 'corrupt.pdf', { wait: false });
  await expect(page.locator('#st-msg')).toHaveText('PDF 파일을 열 수 없습니다. 파일이 손상됐거나 PDF가 아닙니다.');
  await expect(page.locator('#doc-name')).toHaveText('korean.pdf');
  // PDF가 아닌 파일
  await openViaButton(page, 'not-a-pdf.pdf', { wait: false });
  await expect(page.locator('#st-msg')).toHaveText('PDF 파일을 열 수 없습니다. 파일이 손상됐거나 PDF가 아닙니다.');
  await expect(page.locator('#doc-name')).toHaveText('korean.pdf');
  // 영문 예외명·스택이 화면에 보이지 않음
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/Exception|Error:|at \w+ \(/);
  // 스캔 PDF: 보기는 정상, 글자 선택 안내
  await openViaButton(page, 'scan.pdf');
  await expect(page.locator('#st-msg')).toHaveText('이 페이지는 이미지라 글자를 선택할 수 없습니다');
  await page.keyboard.press('Control+F');
  await page.keyboard.type('계약');
  await expect(page.locator('#search-count')).toHaveText('결과 없음');
  await expect(page.locator('#st-msg')).toHaveText('이 문서는 글자 정보가 없는 스캔본입니다.');
  // 편집은 정상
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('#doc-dirty')).toBeVisible();
  // 앱이 계속 동작 (저장 안 한 편집이 있으면 확인 창)
  await addOpenQueue(page, ['pages10.pdf']);
  await page.click('#btn-open');
  await expect(page.locator('#dlg-confirm')).toBeVisible();
  await page.click('#cf-cancel');
  await page.keyboard.press('Control+Z');
  await openViaButton(page, 'pages10.pdf');
  await expect(page.locator('#page-count')).toHaveText('/ 10');
  expect(errors).toEqual([]);
});
