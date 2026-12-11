/* 가벼운 PDF 서비스워커 — 앱 파일 전부를 미리 캐시하고 캐시 우선으로 응답한다. */
/* global PRECACHE_VERSION, PRECACHE_LIST */
importScripts('./precache-list.js');

const CACHE = `light-pdf-${PRECACHE_VERSION}`;
const scope = self.registration.scope; // 예: https://<아이디>.github.io/light-pdf/
const abs = (p) => new URL(p, scope).href;
const INDEX = abs('index.html');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 브라우저 HTTP 캐시를 건너뛰고 새로 받아 둔다
    await cache.addAll(PRECACHE_LIST.map((p) => new Request(abs(p), { cache: 'reload' })));
    // 첫 설치면 바로 활성화, 업데이트면 사용자가 '지금 적용'을 누를 때까지 대기
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('light-pdf-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 외부 요청은 없지만 혹시 몰라 관여하지 않음
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      // 앱 페이지(파일 열기 포함)는 항상 캐시된 index.html
      const hit = (await cache.match(req, { ignoreSearch: true })) || (await cache.match(INDEX));
      if (hit) return hit;
    } else {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
    }
    try {
      return await fetch(req);
    } catch (e) {
      if (req.mode === 'navigate') {
        const fallback = await cache.match(INDEX);
        if (fallback) return fallback;
      }
      throw e;
    }
  })());
});
