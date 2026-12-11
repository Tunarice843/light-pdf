// 개발용: icons/icon.svg로 PWA 아이콘 PNG를 만든다(Playwright Chromium 사용).
// 사용법: node tools/make-icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ICONS = fileURLToPath(new URL('../icons/', import.meta.url));
const svg = readFileSync(`${ICONS}icon.svg`, 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

// maskable: 모서리 없이 꽉 찬 배경 + 안전 영역(80%) 안에 그림
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2a6fe6"/>
  <g transform="translate(51.2 51.2) scale(0.8)">${inner.replace(/<rect width="512" height="512" rx="112" fill="url\(#bg\)"\/>/, '')}</g>
</svg>`;

// 파일 형식 아이콘(탐색기의 PDF 파일 모양)
const fileIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <path d="M60 16h96l52 52v160a14 14 0 0 1-14 14H60a14 14 0 0 1-14-14V30a14 14 0 0 1 14-14z" fill="#fff" stroke="#9aa6b8" stroke-width="6"/>
  <path d="M156 16v40a12 12 0 0 0 12 12h40" fill="#e6edf8" stroke="#9aa6b8" stroke-width="6" stroke-linejoin="round"/>
  <rect x="30" y="140" width="150" height="66" rx="10" fill="#2a6fe6"/>
  <text x="105" y="188" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">PDF</text>
</svg>`;

const jobs = [
  ['icon-192.png', svg, 192],
  ['icon-512.png', svg, 512],
  ['maskable-192.png', maskable, 192],
  ['maskable-512.png', maskable, 512],
  ['file-pdf-256.png', fileIcon, 256],
];

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, code, size] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  const sized = code.replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${sized}</body></html>`);
  await page.screenshot({ path: `${ICONS}${name}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('made', name);
}
await browser.close();
