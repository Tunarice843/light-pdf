// Playwright 설정 (테스트 전용). 실행: npm test
import { defineConfig } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.mjs$/,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL: `http://localhost:${PORT}/light-pdf/`,
    // 기본은 이 PC에 설치된 Edge(Chromium). Playwright Chromium을 쓰려면 PW_CHANNEL=chromium
    channel: process.env.PW_CHANNEL || 'msedge',
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node tools/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}/light-pdf/`,
    reuseExistingServer: true,
  },
});
