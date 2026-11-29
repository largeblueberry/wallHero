// 서비스 워커 템플릿. 빌드할 때 vite.config.ts가 버전과 파일 목록을 채워 dist/sw.js 로 만든다.
// 설치 시 게임 파일 전체를 폰에 캐시 → 이후 비행기 모드에서도 실행된다.
const CACHE = 'wallhero-__VERSION__';
const ASSETS = __ASSETS__;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wallhero-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 캐시 우선: 있으면 캐시에서, 없으면 네트워크. 오프라인 페이지 이동은 index.html로.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(e.request).catch(() =>
          e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error(),
        ),
    ),
  );
});
