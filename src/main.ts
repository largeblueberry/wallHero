import { Game } from './game';

new Game();

// PWA: 빌드된 버전에서만 서비스 워커를 등록 (오프라인 실행용 캐시)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* 등록 실패해도 게임은 온라인으로 정상 동작 */
    });
  });
}
