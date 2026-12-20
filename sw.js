self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

// 2026-12-20: 페이지(index.html)는 늘 새로 받는다 — GitHub Pages 가 10분 캐시를 붙여 새 버전이 안 보이던 것.
// 큰 파일(pck 조각 · wasm)은 이름에 해시가 있어 따로 브라우저 저장소에 둔다.
self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate' &&
      new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(fetch(event.request, { cache: 'reload' }));
  }
});
