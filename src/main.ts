import { Game } from './game';

const game = new Game();

// 개발 서버(npm run dev)에서만: 콘솔·자동 테스트에서 게임 상태를 직접 다룰 수 있게 노출
// 예) __game.world.remaining.fill(0) → 다음 프레임에 전투 승리
if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;

// PWA: 빌드된 버전에서만 서비스 워커를 등록 (오프라인 실행용 캐시)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* 등록 실패해도 게임은 온라인으로 정상 동작 */
    });
  });
}
