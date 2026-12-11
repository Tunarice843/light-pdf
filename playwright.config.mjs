// Playwright 설정 (테스트 전용). 실행: npm test
import { defineConfig } from '@playwright/test';

const PORT = 4173;
// 배포 주소에서 검사할 때: BASE_URL=https://<아이디>.github.io/light-pdf/ (이때 로컬 서버는 띄우지 않음)
const BASE_URL = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.mjs$/,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL: BASE_URL || `http://localhost:${PORT}/light-pdf/`,
    // 기본은 이 PC에 설치된 Edge(Chromium). Playwright Chromium을 쓰려면 PW_CHANNEL=chromium
    channel: process.env.PW_CHANNEL || 'msedge',
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: BASE_URL ? undefined : {
    command: `node tools/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}/light-pdf/`,
    reuseExistingServer: true,
  },
});
